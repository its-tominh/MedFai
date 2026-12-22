import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { AppError } from './errors.js';
import * as db from './db.js';
import { generateQuiz, getAiGenerationStatus, isGeminiConfigured, isUnsplashConfigured, searchUnsplashPhotos } from './aiAgent.js';
import { ingestDocument, deleteDocumentVectors, checkPinecone } from './vectorDb.js';
import { extractFromFile, extractFromUrl, prepareText } from './knowledgeSources.js';
import {
  validateQuestions, normalizeQuestionCount, validateTitle, validateSchedule, validateQuizStatus, getQuizAvailability,
  computeScore, normalizePhone, normalizeName, normalizePlayId, maskPhone, toPublicQuiz, normalizeHashtags,
  normalizeChoice, answerResult, pickFiftyFiftyWrongIndices, inferQuestionType, NEXT_QUESTION_DELAY_MS, TIME_LIMIT_MS,
} from './quizRules.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(__dirname, '../frontend');
const PORT = Number(process.env.PORT || 3000);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_COOKIE = 'qlv_admin_session';
const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const scryptAsync = promisify(scrypt);

const app = express();
app.set('trust proxy', Number(process.env.TRUST_PROXY || 0));
app.disable('x-powered-by');
if (process.env.CORS_ORIGIN) app.use(cors({ origin: process.env.CORS_ORIGIN.split(',').map((s) => s.trim()) }));
// Nạp tài liệu gửi file dạng base64 (tối đa 8 MB ≈ 11 MB sau mã hoá) nên route này có giới hạn riêng.
const KNOWLEDGE_UPLOAD_PATH = '/api/knowledge';
const jsonDefault = express.json({ limit: '200kb' });
const jsonKnowledge = express.json({ limit: '12mb' });
const jsonQuiz = express.json({ limit: '4mb' });
const isLargeQuizWrite = (req) => (req.method === 'POST' || req.method === 'PUT') && /^\/api\/quizzes(?:\/[0-9a-f-]{36})?$/i.test(req.path);
app.use((req, res, next) => ((req.method === 'POST' && req.path === KNOWLEDGE_UPLOAD_PATH) || isLargeQuizWrite(req) ? next() : jsonDefault(req, res, next)));

const limiter = (windowMs, limit, message) =>
  rateLimit({ windowMs, limit, standardHeaders: 'draft-8', legacyHeaders: false, message: { error: message } });
const aiLimiter = limiter(60_000, 6, 'Bạn gọi AI quá nhanh. Vui lòng đợi 1 phút rồi thử lại.');
const leadLimiter = limiter(60_000, 10, 'Bạn gửi thông tin quá nhiều lần. Vui lòng thử lại sau.');
const playLimiter = limiter(60_000, 120, 'Thao tác quá nhanh. Vui lòng thử lại sau.');
const loginLimiter = limiter(60_000, 5, 'Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau ít phút.');
const registerLimiter = limiter(60_000, 3, 'Bạn tạo tài khoản quá nhiều lần. Vui lòng thử lại sau ít phút.');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------- Middleware ----------

async function verifyPassword(password, storedHash) {
  const [scheme, salt, encoded] = String(storedHash || '').split(':');
  if (scheme !== 'scrypt' || !salt || !encoded) return false;
  const storedKey = Buffer.from(encoded, 'hex');
  const candidateKey = await scryptAsync(password, salt, 64);
  return storedKey.length === candidateKey.length && timingSafeEqual(storedKey, candidateKey);
}

async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await scryptAsync(password, salt, 64);
  return `scrypt:${salt}:${key.toString('hex')}`;
}

function sessionCookie(req, token, maxAge) {
  const secure = req.secure || process.env.NODE_ENV === 'production' ? 'Secure; ' : '';
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${Math.floor(maxAge / 1000)}; HttpOnly; ${secure}SameSite=Strict`;
}

function readSessionToken(req) {
  const pair = String(req.headers.cookie || '').split(';').map((item) => item.trim())
    .find((item) => item.startsWith(`${SESSION_COOKIE}=`));
  return pair ? decodeURIComponent(pair.slice(pair.indexOf('=') + 1)) : '';
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

async function requireAdmin(req, res, next) {
  const token = readSessionToken(req);
  if (!token) return next(new AppError(401, 'Bạn cần đăng nhập tài khoản admin.'));
  const account = await db.getAdminSessionAccount(hashToken(token));
  if (!account) {
    res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
    return next(new AppError(401, 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'));
  }
  req.admin = account;
  next();
}

async function loadQuiz(req, _res, next) {
  if (!UUID_RE.test(req.params.id)) return next(new AppError(404, 'Không tìm thấy quiz.'));
  const quiz = await db.getQuiz(req.params.id);
  if (!quiz) return next(new AppError(404, 'Không tìm thấy quiz. Có thể đường dẫn đã sai hoặc quiz đã bị xoá.'));
  req.quiz = quiz;
  next();
}

function requirePlayableQuiz(req, _res, next) {
  const availability = getQuizAvailability(req.quiz);
  if (!availability.playable) {
    return next(new AppError(403, availability.message));
  }
  next();
}

// ---------- Hệ thống ----------

app.get('/api/health', async (_req, res) => {
  const [database, pinecone] = await Promise.all([db.checkDb(), checkPinecone()]);
  const aiStatus = getAiGenerationStatus();
  res.json({
    database,
    pinecone,
    ai: aiStatus,
    gemini: isGeminiConfigured() ? { ok: true } : { ok: false, message: 'Chưa cấu hình GEMINI_API_KEY' },
    unsplash: isUnsplashConfigured() ? { ok: true } : { ok: false, message: 'Chưa cấu hình UNSPLASH_ACCESS_KEY' },
    adminAccount: true,
  });
});

// ---------- Quản trị (tài khoản + phiên cookie) ----------

app.post('/api/admin/login', loginLimiter, async (req, res) => {
  const identifier = String(req.body?.identifier || req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if ((!/^[a-z0-9_]{3,50}$/.test(identifier) && !EMAIL_RE.test(identifier)) || password.length > 256) {
    throw new AppError(401, 'Tên đăng nhập hoặc mật khẩu không đúng.');
  }
  const account = await db.getAdminAccountByIdentifier(identifier);
  if (!account?.is_active || !(await verifyPassword(password, account.password_hash))) {
    throw new AppError(401, 'Tên đăng nhập hoặc mật khẩu không đúng.');
  }
  await db.deleteExpiredAdminSessions();
  const token = randomBytes(32).toString('base64url');
  await db.createAdminSession({ accountId: account.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + SESSION_MAX_AGE_MS) });
  res.setHeader('Set-Cookie', sessionCookie(req, token, SESSION_MAX_AGE_MS));
  res.json({ account: { id: account.id, username: account.username, email: account.email, displayName: account.display_name } });
});

app.post('/api/admin/register', registerLimiter, async (req, res) => {
  const currentToken = readSessionToken(req);
  if (currentToken && await db.getAdminSessionAccount(hashToken(currentToken))) {
    throw new AppError(403, 'Bạn đã đăng nhập. Hãy đăng xuất trước khi tạo tài khoản mới.');
  }

  const username = String(req.body?.username || '').trim().toLowerCase();
  const email = String(req.body?.email || '').trim().toLowerCase() || null;
  const displayName = String(req.body?.displayName || '').trim();
  const password = String(req.body?.password || '');

  if (!/^[a-z0-9_]{3,50}$/.test(username)) {
    throw new AppError(400, 'Tên đăng nhập chỉ gồm chữ thường, số và dấu gạch dưới, dài 3-50 ký tự.');
  }
  if (displayName.length < 2 || displayName.length > 100) {
    throw new AppError(400, 'Tên hiển thị phải dài từ 2 đến 100 ký tự.');
  }
  if (email && (email.length > 254 || !EMAIL_RE.test(email))) {
    throw new AppError(400, 'Email không hợp lệ.');
  }
  if (password.length < 12 || password.length > 256) {
    throw new AppError(400, 'Mật khẩu phải dài từ 12 đến 256 ký tự.');
  }
  if (await db.getAdminAccountByIdentifier(username) || (email && await db.getAdminAccountByIdentifier(email))) {
    throw new AppError(409, 'Tên đăng nhập này đã được sử dụng.');
  }

  const account = await db.createAdminAccount({
    username, email,
    displayName,
    passwordHash: await hashPassword(password),
  });
  res.status(201).json({
    account: { id: account.id, username: account.username, email: account.email, displayName: account.display_name },
  });
});

app.get('/api/admin/me', requireAdmin, (req, res) => {
  res.json({ account: req.admin });
});

app.post('/api/admin/logout', requireAdmin, async (req, res) => {
  await db.deleteAdminSession(hashToken(readSessionToken(req)));
  res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
  res.json({ ok: true });
});

app.get('/api/unsplash/search', requireAdmin, playLimiter, async (req, res) => {
  const q = String(req.query?.q || '').replace(/\s+/g, ' ').trim();
  if (q.length < 2) {
    throw new AppError(400, 'Vui lòng nhập từ khoá tìm ảnh (ít nhất 2 ký tự).');
  }
  const photos = await searchUnsplashPhotos(q, { perPage: 8 });
  res.json({ photos });
});

app.get('/api/quizzes', requireAdmin, async (req, res) => {
  const quizzes = await db.listQuizzes(req.admin.id);
  // Giữ lead_count/created_at cũ cho client cũ; playCount/leadCount là tên trường mới.
  res.json({
    quizzes: quizzes.map((q) => ({
      ...q,
      playCount: q.play_count,
      leadCount: q.lead_count,
      startsAt: q.starts_at,
      endsAt: q.ends_at,
      hashtags: q.hashtags || null,
      streakBonus: Boolean(q.streak_bonus ?? true),
      boostsEnabled: Boolean(q.boosts_enabled ?? true),
    })),
  });
});

app.post('/api/quizzes', requireAdmin, jsonQuiz, async (req, res) => {
  const title = validateTitle(req.body?.title);
  const questions = validateQuestions(req.body?.questions);
  const status = validateQuizStatus(req.body?.status, 'draft');
  const streakBonus = req.body?.streakBonus !== undefined ? Boolean(req.body.streakBonus) : true;
  const boostsEnabled = req.body?.boostsEnabled !== undefined ? Boolean(req.body.boostsEnabled) : true;
  const hashtags = normalizeHashtags(req.body?.hashtags);
  const { startsAt, endsAt } = validateSchedule(req.body);
  const quiz = await db.createQuiz({
    ownerId: req.admin.id,
    title,
    topic: req.body?.topic,
    hashtags,
    source: 'manual',
    questions,
    streakBonus,
    boostsEnabled,
    status,
    startsAt,
    endsAt,
  });
  res.status(201).json({ quiz });
});

app.post('/api/quizzes/generate', requireAdmin, aiLimiter, async (req, res) => {
  const topic = String(req.body?.topic || '').replace(/\s+/g, ' ').trim();
  if (topic.length < 2 || topic.length > 150) throw new AppError(400, 'Chủ đề phải dài từ 2 đến 150 ký tự.');
  const { startsAt, endsAt } = validateSchedule(req.body);
  const status = validateQuizStatus(req.body?.status, 'draft');
  const streakBonus = req.body?.streakBonus !== undefined ? Boolean(req.body.streakBonus) : true;
  const boostsEnabled = req.body?.boostsEnabled !== undefined ? Boolean(req.body.boostsEnabled) : true;
  const hashtags = normalizeHashtags(req.body?.hashtags);
  const autoImages = req.body?.autoImages !== false;
  // 3–10 câu, mặc định 5 khi không truyền hoặc không hợp lệ.
  const questionCount = normalizeQuestionCount(req.body?.questionCount);
  const documentCount = await db.countKnowledgeDocuments(req.admin.id);
  const generated = await generateQuiz(topic, { ownerId: req.admin.id, documentCount, questionCount, autoImages });
  const title = req.body?.title ? validateTitle(req.body.title) : generated.title;
  const quiz = await db.createQuiz({
    ownerId: req.admin.id,
    title,
    topic,
    hashtags,
    source: 'ai',
    questions: generated.questions,
    ragUsed: generated.ragUsed,
    streakBonus,
    boostsEnabled,
    status,
    startsAt,
    endsAt,
  });
  res.status(201).json({ quiz, sources: generated.sources, warnings: generated.warnings });
});

app.get('/api/quizzes/:id/detail', requireAdmin, loadQuiz, (req, res) => {
  if (req.quiz.owner_id && req.quiz.owner_id !== req.admin.id) {
    throw new AppError(403, 'Bạn không có quyền xem chi tiết quiz này.');
  }
  res.json({ quiz: req.quiz });
});

async function updateQuizHandler(req, res) {
  if (req.quiz.owner_id && req.quiz.owner_id !== req.admin.id) {
    throw new AppError(403, 'Bạn không có quyền chỉnh sửa quiz này.');
  }

  const isPublished = req.quiz.status === 'published';
  if (isPublished && req.body?.questions !== undefined) {
    throw new AppError(400, 'Quiz đã công khai không thể sửa bộ câu hỏi. Bạn chỉ có thể chỉnh thời hạn mở/đóng.');
  }
  if (isPublished && req.body?.status === 'draft') {
    throw new AppError(400, 'Quiz đã công khai không thể chuyển ngược về bản nháp.');
  }

  const title = !isPublished && req.body?.title !== undefined ? validateTitle(req.body.title) : req.quiz.title;
  const topic = !isPublished && req.body?.topic !== undefined
    ? (String(req.body.topic || '').replace(/\s+/g, ' ').trim() || null)
    : req.quiz.topic;
  const hashtags = req.body?.hashtags !== undefined
    ? normalizeHashtags(req.body.hashtags)
    : (req.quiz.hashtags || null);
  const questions = !isPublished && req.body?.questions !== undefined
    ? validateQuestions(req.body.questions)
    : req.quiz.questions;
  const status = isPublished ? 'published' : validateQuizStatus(req.body?.status, req.quiz.status || 'draft');
  const streakBonus = req.body?.streakBonus !== undefined ? Boolean(req.body.streakBonus) : Boolean(req.quiz.streak_bonus ?? true);
  const boostsEnabled = req.body?.boostsEnabled !== undefined ? Boolean(req.body.boostsEnabled) : Boolean(req.quiz.boosts_enabled ?? true);
  const { startsAt, endsAt } = validateSchedule({
    startsAt: req.body?.startsAt !== undefined ? req.body.startsAt : req.quiz.starts_at,
    endsAt: req.body?.endsAt !== undefined ? req.body.endsAt : req.quiz.ends_at,
  });

  const quiz = await db.updateQuiz({
    id: req.quiz.id,
    ownerId: req.admin.id,
    title,
    topic,
    hashtags,
    questions,
    streakBonus,
    boostsEnabled,
    status,
    startsAt,
    endsAt,
  });
  if (!quiz) throw new AppError(404, 'Không tìm thấy quiz để cập nhật.');
  res.json({ quiz });
}
app.put('/api/quizzes/:id', requireAdmin, jsonQuiz, loadQuiz, updateQuizHandler);
app.post('/api/quizzes/:id', requireAdmin, jsonQuiz, loadQuiz, updateQuizHandler);

// Xoá vĩnh viễn (kèm lượt chơi và SĐT khách): chỉ chủ quiz, kể cả quiz cũ chưa có chủ cũng không cho xoá.
app.delete('/api/quizzes/:id', requireAdmin, loadQuiz, async (req, res) => {
  if (req.quiz.owner_id !== req.admin.id) throw new AppError(403, 'Bạn không có quyền xoá quiz này.');
  if (!(await db.deleteQuiz(req.quiz.id, req.admin.id))) throw new AppError(404, 'Không tìm thấy quiz để xoá.');
  res.json({ quiz: { id: req.quiz.id } });
});

const toPublicDocument = (d) => ({
  id: d.id,
  title: d.title,
  sourceType: d.source_type,
  sourceName: d.source_name,
  charCount: d.char_count,
  chunkCount: d.chunk_count,
  createdAt: d.created_at,
});

app.get('/api/knowledge', requireAdmin, async (req, res) => {
  const documents = await db.listKnowledgeDocuments(req.admin.id);
  res.json({ documents: documents.map(toPublicDocument) });
});

// Body: { title?, text } | { title?, url } | { title?, file: { name, dataBase64 } } — đúng một nguồn.
app.post(KNOWLEDGE_UPLOAD_PATH, requireAdmin, aiLimiter, jsonKnowledge, async (req, res) => {
  const body = req.body || {};
  const given = ['text', 'url', 'file'].filter((k) => body[k]);
  if (given.length !== 1) throw new AppError(400, 'Hãy chọn đúng một nguồn: dán văn bản, tải file hoặc nhập link.');

  let source;
  if (body.file) source = { sourceType: 'file', ...(await extractFromFile(body.file)) };
  else if (body.url) source = { sourceType: 'url', ...(await extractFromUrl(body.url)) };
  else source = { sourceType: 'text', title: '', text: String(body.text), sourceName: null };

  const title = String(body.title || '').replace(/\s+/g, ' ').trim() || String(source.title || '').replace(/\s+/g, ' ').trim().slice(0, 150);
  if (title.length < 2 || title.length > 150) throw new AppError(400, 'Tiêu đề tài liệu phải dài từ 2 đến 150 ký tự.');
  const { text, truncated } = prepareText(source.text);
  if (text.length < 50) throw new AppError(400, 'Nội dung lấy được quá ngắn (tối thiểu 50 ký tự).');

  const { docId, chunkCount } = await ingestDocument({ ownerId: req.admin.id, title, text, sourceType: source.sourceType });
  let document;
  try {
    document = await db.createKnowledgeDocument({
      id: docId, ownerId: req.admin.id, title, sourceType: source.sourceType,
      sourceName: source.sourceName, charCount: text.length, chunkCount,
    });
  } catch (err) {
    await deleteDocumentVectors({ ownerId: req.admin.id, docId, chunkCount }).catch(() => {});
    throw err;
  }
  const warnings = truncated ? ['Tài liệu quá dài nên chỉ nạp 100.000 ký tự đầu tiên.'] : [];
  res.status(201).json({ document: toPublicDocument(document), warnings });
});

app.delete('/api/knowledge/:id', requireAdmin, async (req, res) => {
  if (!UUID_RE.test(req.params.id)) throw new AppError(404, 'Không tìm thấy tài liệu.');
  const doc = await db.getKnowledgeDocument(req.params.id, req.admin.id);
  if (!doc) throw new AppError(404, 'Không tìm thấy tài liệu trong kho của tài khoản này.');
  await deleteDocumentVectors({ ownerId: req.admin.id, docId: doc.id, chunkCount: doc.chunk_count });
  await db.deleteKnowledgeDocument(doc.id, req.admin.id);
  res.json({ ok: true });
});

app.get('/api/quizzes/:id/leads.csv', requireAdmin, loadQuiz, async (req, res) => {
  // Chỉ chủ quiz được tải SĐT khách; trả 404 để không lộ quiz của tài khoản khác.
  if (req.quiz.owner_id !== req.admin.id) throw new AppError(404, 'Không tìm thấy quiz.');
  const leads = await db.getLeads(req.quiz.id);
  // Chặn CSV/formula injection khi mở bằng Excel.
  const cell = (v) => {
    let s = v instanceof Date ? v.toISOString() : String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const header = ['Họ tên', 'Số điện thoại', 'Điểm cao nhất', 'Số câu đúng', 'Thời gian (giây)', 'Số lượt chơi', 'Lần đầu', 'Lần cuối'];
  const lines = leads.map((l) =>
    [l.full_name, l.phone, l.score, l.correct_count, l.completion_time, l.play_count, l.created_at, l.updated_at].map(cell).join(',')
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="leads-${req.quiz.id}.csv"`);
  res.send(`﻿${[header.map(cell).join(','), ...lines].join('\r\n')}`);
});

// ---------- Người chơi (công khai) ----------

app.get('/api/quizzes/:id', playLimiter, loadQuiz, requirePlayableQuiz, (req, res) => {
  res.json({ quiz: toPublicQuiz(req.quiz) });
});

app.post('/api/quizzes/:id/attempts', playLimiter, loadQuiz, requirePlayableQuiz, async (req, res) => {
  const attemptId = randomUUID();
  await db.createQuizAttempt({ attemptId, quizId: req.quiz.id });
  res.status(201).json({ attemptId });
});

// Lượt chơi dở dang (F5 giữa chừng): trả câu đang chơi, thời gian đã trôi và kết quả các câu đã trả lời.
app.get('/api/quizzes/:id/attempts/:attemptId', playLimiter, loadQuiz, async (req, res) => {
  const attemptId = normalizePlayId(req.params.attemptId);
  const attempt = attemptId ? await db.getQuizAttempt(attemptId, req.quiz.id) : null;
  if (!attempt) throw new AppError(404, 'Không tìm thấy lượt chơi.');
  const completed = Boolean(attempt.completed_at);
  const elapsedMs = completed ? 0 : Math.min(
    TIME_LIMIT_MS,
    Math.max(0, Math.round(Date.now() - new Date(attempt.question_started_at).getTime()))
  );
  res.json({
    attempt: {
      attemptId,
      currentIndex: attempt.current_index,
      completed,
      elapsedMs,
      answered: attempt.answers.map((a, i) => ({
        choice: a.choice,
        elapsedMs: a.elapsedMs,
        freeze: Boolean(a.freeze),
        shield: Boolean(a.shield),
        fifty: Boolean(a.fifty),
        correct: answerResult(req.quiz.questions[i], a.choice).correct,
      })),
    },
  });
});

app.post('/api/quizzes/:id/boost-fifty', playLimiter, loadQuiz, requirePlayableQuiz, async (req, res) => {
  if ((req.quiz.boosts_enabled ?? true) === false) {
    throw new AppError(403, 'Quiz này không cho phép sử dụng quyền trợ giúp.');
  }
  const attemptId = normalizePlayId(req.body?.attemptId);
  const index = Number(req.body?.questionIndex);
  const q = req.quiz.questions[index];
  if (!attemptId || !Number.isInteger(index) || !q) throw new AppError(400, 'Lượt chơi không hợp lệ.');
  if (inferQuestionType(q) !== 'single') {
    throw new AppError(400, 'Trợ giúp loại 50% đáp án sai không áp dụng cho câu hỏi Đúng/Sai hoặc Chọn nhiều đáp án.');
  }
  const attempt = await db.getQuizAttempt(attemptId, req.quiz.id);
  if (!attempt || attempt.completed_at || attempt.current_index !== index) {
    throw new AppError(409, 'Lượt chơi đã hết hạn hoặc câu hỏi không đúng thứ tự.');
  }
  if (attempt.answers.some((a) => a?.fifty)) {
    throw new AppError(409, 'Bạn đã sử dụng trợ giúp Loại 50% sai trong lượt chơi này rồi.');
  }
  const removeIndices = pickFiftyFiftyWrongIndices(q, `${attemptId}:${index}`);
  res.json({ removeIndices });
});

app.post('/api/quizzes/:id/check', playLimiter, loadQuiz, requirePlayableQuiz, async (req, res) => {
  const attemptId = normalizePlayId(req.body?.attemptId);
  const index = Number(req.body?.questionIndex);
  const q = req.quiz.questions[index];
  if (!attemptId || !Number.isInteger(index) || !q) throw new AppError(400, 'Lượt chơi không hợp lệ.');
  const choice = normalizeChoice(q, req.body?.choice);
  const attempt = await db.getQuizAttempt(attemptId, req.quiz.id);
  if (!attempt) throw new AppError(409, 'Lượt chơi đã hết hạn hoặc câu hỏi không đúng thứ tự.');
  // Gửi lại câu đã ghi nhận (mất mạng, bấm "Thử lại"): trả kết quả đã lưu, không ghi lần hai.
  const recorded = attempt.answers[index];
  if (recorded) return res.json({ ...answerResult(q, recorded.choice), replayed: true });
  if (attempt.completed_at || attempt.current_index !== index) {
    throw new AppError(409, 'Lượt chơi đã hết hạn hoặc câu hỏi không đúng thứ tự.');
  }
  const completed = index === req.quiz.questions.length - 1;
  const elapsedMs = Math.min(
    TIME_LIMIT_MS,
    Math.max(0, Math.round(Date.now() - new Date(attempt.question_started_at).getTime()))
  );
  const allowBoosts = Boolean(req.quiz.boosts_enabled ?? true);
  const freeze = allowBoosts && Boolean(req.body?.freeze) && !attempt.answers.some((a) => a?.freeze);
  const shield = allowBoosts && Boolean(req.body?.shield) && !attempt.answers.some((a) => a?.shield);
  const fifty = allowBoosts && Boolean(req.body?.fifty) && !attempt.answers.some((a) => a?.fifty) && inferQuestionType(q) === 'single';
  const answerPayload = {
    choice,
    elapsedMs,
    ...(freeze ? { freeze: true } : {}),
    ...(shield ? { shield: true } : {}),
    ...(fifty ? { fifty: true } : {}),
  };
  const saved = await db.recordAttemptAnswer({
    attemptId, quizId: req.quiz.id, questionIndex: index,
    answer: answerPayload, completed, nextDelayMs: NEXT_QUESTION_DELAY_MS,
  });
  if (!saved) {
    // Hai request cùng câu chạy song song: request thua trả lại kết quả request thắng đã lưu.
    const latest = await db.getQuizAttempt(attemptId, req.quiz.id);
    const raced = latest?.answers?.[index];
    if (raced) return res.json({ ...answerResult(q, raced.choice), replayed: true });
    throw new AppError(409, 'Lượt chơi đã hết hạn hoặc đã được gửi.');
  }
  res.json(answerResult(q, choice));
});

async function getCompletedAttempt(req) {
  const attemptId = normalizePlayId(req.body?.attemptId);
  if (!attemptId) throw new AppError(400, 'Thiếu mã lượt chơi.');
  const attempt = await db.getQuizAttempt(attemptId, req.quiz.id);
  if (!attempt || !attempt.completed_at || attempt.answers.length !== req.quiz.questions.length) {
    throw new AppError(409, 'Lượt chơi chưa hoàn tất hoặc không hợp lệ.');
  }
  const answers = attempt.answers.map((answer) => ({
    choice: answer.choice,
    elapsedMs: answer.elapsedMs,
    freeze: Boolean(answer.freeze),
    shield: Boolean(answer.shield),
    fifty: Boolean(answer.fifty),
  }));
  const result = computeScore(req.quiz.questions, answers, {
    streakBonus: Boolean(req.quiz.streak_bonus ?? true),
    boostsEnabled: Boolean(req.quiz.boosts_enabled ?? true),
  });

  return { attemptId, answers, result };
}

async function countPlay(quizId, playId, result) {
  try {
    await db.recordPlay({ playId, quizId, score: result.score, correctCount: result.correctCount });
  } catch (err) {
    console.error('[plays] Không ghi được lượt chơi:', err.message);
  }
}

app.post('/api/quizzes/:id/preview-score', playLimiter, loadQuiz, async (req, res) => {
  const { attemptId, result } = await getCompletedAttempt(req);
  await countPlay(req.quiz.id, attemptId, result);
  const { rank, total } = await db.getRank(req.quiz.id, result.score, result.completionTime);
  // Người đã có tên trên bảng (trình duyệt báo returning) không được tính thêm lần nữa.
  // Không nhận SĐT ở đây để route công khai này không thành công cụ dò "SĐT X đã chơi quiz Y chưa".
  const returning = req.body?.returning === true;
  res.json({ ...result, rank, totalPlayers: returning ? Math.max(total, rank) : total + 1 });
});

app.post('/api/quizzes/:id/leads', leadLimiter, loadQuiz, async (req, res) => {
  const fullName = normalizeName(req.body?.fullName);
  const phone = normalizePhone(req.body?.phone);
  const { attemptId, result } = await getCompletedAttempt(req);
  await countPlay(req.quiz.id, attemptId, result);
  const best = await db.saveLeadScore({ quizId: req.quiz.id, fullName, phone, ...result });
  const { rank, total } = await db.getRank(req.quiz.id, best.score, best.completion_time);
  res.status(201).json({
    current: result,
    best: { score: best.score, correctCount: best.correct_count, completionTime: best.completion_time },
    playCount: best.play_count,
    rank,
    totalPlayers: total,
  });
});

app.get('/api/quizzes/:id/leaderboard', playLimiter, loadQuiz, async (req, res) => {
  const rows = await db.getLeaderboard(req.quiz.id);
  res.json({
    quiz: { id: req.quiz.id, title: req.quiz.title },
    leaderboard: rows.map((r, i) => ({
      rank: i + 1,
      fullName: r.full_name,
      phoneMasked: maskPhone(r.phone),
      score: r.score,
      correctCount: r.correct_count,
      completionTime: r.completion_time,
    })),
    updatedAt: new Date().toISOString(),
  });
});

app.use('/api', (_req, _res, next) => next(new AppError(404, 'Không tìm thấy API.')));

// ---------- Frontend tĩnh ----------

app.use(express.static(FRONTEND_DIR, { extensions: ['html'] }));
app.get('/{*splat}', (_req, res) => res.sendFile(path.join(FRONTEND_DIR, 'index.html')));

// ---------- Xử lý lỗi ----------

app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Dữ liệu gửi lên không đúng định dạng JSON.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Dữ liệu gửi lên quá lớn.' });
  if (err instanceof AppError) return res.status(err.status).json({ error: err.message });
  console.error('[server] Lỗi không mong muốn:', err);
  res.status(500).json({ error: 'Máy chủ gặp sự cố. Vui lòng thử lại sau.' });
});

const server = app.listen(PORT, () => {
  console.log(`LaziFai đang chạy tại http://localhost:${PORT}`);
  if (!db.isDbConfigured()) console.warn('  ⚠ Thiếu DATABASE_URL — chưa thể lưu quiz/lead.');
  const aiStatus = getAiGenerationStatus();
  if (!aiStatus.ok) {
    const missing = aiStatus.provider === 'motapis' ? 'MOTAPIS_API_KEY' : 'GEMINI_API_KEY';
    console.warn(`  ⚠ Thiếu ${missing} — tính năng AI tạo quiz bị tắt.`);
  }
  if (!process.env.PINECONE_API_KEY || !process.env.PINECONE_INDEX) console.warn('  ⚠ Thiếu cấu hình Pinecone — AI sẽ chạy không có RAG.');

});

async function shutdown() {
  server.close();
  await db.closeDb();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
