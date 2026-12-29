import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import express from 'express';
import cors from 'cors';
import { AppError } from './errors.js';
import { createRateLimits, realClientIp, trustProxyHops } from './rateLimits.js';
import { createShortCache } from './shortCache.js';
import { preparedAnswer } from './preparedAnswers.js';
import { indexPage, staticFiles } from './staticFiles.js';
import * as defaultDb from './db.js';
import {
  MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH, OTP_TTL_MS, OTP_MAX_ATTEMPTS, OTP_RESEND_COOLDOWN_MS,
  EMAIL_RE, USERNAME_RE, normalizeEmail, deriveUsernameFromEmail, deriveDisplayNameFromEmail,
  hashPassword, verifyPassword, verifyBearerSecret,
  generateOtpCode, hashOtpCode, verifyOtpCode, canAutoLinkByEmail, sanitizeReturnTo, createPkcePair,
  isGoogleAuthConfigured, isResendConfigured, resolveAppBaseUrl, buildGoogleAuthUrl,
  exchangeGoogleCode as defaultExchangeGoogleCode,
  sendAuthCodeEmail as defaultSendAuthCodeEmail,
} from './authProvider.js';
import { buildFigureQuiz, figuresNaming } from './figureQuiz.js';
import { readAiPolicy, withAiUsage } from './aiUsage.js';
import { normalizeProgress } from './progressRules.js';
import { normalizeChat } from './chatRules.js';
import { ACUPOINTS, CUN_NOTE } from './acupoints.js';
import {
  answerChat as defaultAnswerChat, generateQuiz as defaultGenerateQuiz, generateDailyQuiz,
  getAiGenerationStatus, isGeminiConfigured, isUnsplashConfigured, lookUpBooks, readyAnswer,
  searchUnsplashPhotos as defaultSearchUnsplashPhotos,
} from './aiAgent.js';
import {
  assertIngestReady as defaultAssertIngestReady, buildChunks, ingestChunks as defaultIngestChunks,
  deleteDocumentVectors, namespaceFor, SHARED_NAMESPACE, checkPinecone as defaultCheckPinecone,
} from './vectorDb.js';
import { checkFile, decodeBase64, extractFromFile, extractFromUrl, preparePages, MAX_TEXT_CHARS } from './knowledgeSources.js';
import {
  assertNotEnded, vietnamStamp,
  validateQuestions, normalizeQuestionCount, validateTitle, validateSchedule, validateQuizStatus, getQuizAvailability,
  computeScore, normalizeName, normalizePlayId, playerKey, toPublicQuiz, normalizeHashtags,
  normalizeQuizCategory, QUIZ_CATEGORIES, DAILY_QUIZ_EPOCH, DAILY_QUIZ_ROLLOVER_HOUR_VN, dailyQuizWindow, pickDailyTopic, usesLibraryTopic,
  isQuizOwner, normalizeChoice, answerResult, pickFiftyFiftyWrongIndices, inferQuestionType, NEXT_QUESTION_DELAY_MS, TIME_LIMIT_MS,
} from './quizRules.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(__dirname, '../frontend');
const PORT = Number(process.env.PORT || 3000);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_COOKIE = 'qlv_admin_session';
const OAUTH_COOKIE = 'qlv_oauth_state';
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_RENEW_THRESHOLD_MS = 15 * 24 * 60 * 60 * 1000;
const OAUTH_COOKIE_MAX_AGE_MS = 10 * 60 * 1000;
const KNOWLEDGE_UPLOAD_PATH = '/api/knowledge';
const UPLOAD_PART_PATH_RE = /^\/api\/knowledge\/uploads\/[0-9a-f-]{36}\/parts\/\d+$/i;
const UPLOAD_PART_BYTES = 3 * 1024 * 1024;   // 3 MB thành 4 MB base64, vừa giới hạn 4,5 MB mỗi yêu cầu của Vercel
const DAILY_RETRY_COOLDOWN_MS = 15 * 60 * 1000;

// Lớp bảo vệ thứ hai cho SPA (frontend có inline script + MeshoptDecoder WASM + ảnh HTTPS).
const CSP_HEADER = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' blob: data:",
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  "frame-src 'none'",
  "media-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self' https://accounts.google.com",
].join('; ');

function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  res.setHeader('Content-Security-Policy', CSP_HEADER);
  if (req.secure || process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
}

export function createApp(deps = {}) {
const db = deps.db || defaultDb;
const checkPinecone = deps.checkPinecone || defaultCheckPinecone;
const assertIngestReady = deps.assertIngestReady || defaultAssertIngestReady;
const ingestChunks = deps.ingestChunks || defaultIngestChunks;
const answerChat = deps.answerChat || defaultAnswerChat;
const generateQuiz = deps.generateQuiz || defaultGenerateQuiz;
const searchUnsplashPhotos = deps.searchUnsplashPhotos || defaultSearchUnsplashPhotos;
const sendAuthCodeEmail = deps.sendAuthCodeEmail || defaultSendAuthCodeEmail;
const exchangeGoogleCode = deps.exchangeGoogleCode || defaultExchangeGoogleCode;
const app = express();
app.set('trust proxy', trustProxyHops());
app.disable('x-powered-by');
app.use(securityHeaders);
app.use(realClientIp);
if (process.env.CORS_ORIGIN) app.use(cors({ origin: process.env.CORS_ORIGIN.split(',').map((s) => s.trim()) }));
// Tài liệu dán hoặc file nhỏ gửi thẳng trong một yêu cầu; file lớn được trình duyệt chia thành từng phần.
const jsonDefault = express.json({ limit: '200kb' });
const jsonKnowledge = express.json({ limit: '12mb' });
const jsonUploadPart = express.json({ limit: '5mb' });
const jsonQuiz = express.json({ limit: '4mb' });
const isLargeQuizWrite = (req) => (req.method === 'POST' || req.method === 'PUT') && /^\/api\/quizzes(?:\/[0-9a-f-]{36})?$/i.test(req.path);
app.use((req, res, next) => ((req.method === 'POST' && req.path === KNOWLEDGE_UPLOAD_PATH) || (req.method === 'PUT' && UPLOAD_PART_PATH_RE.test(req.path)) || isLargeQuizWrite(req) ? next() : jsonDefault(req, res, next)));

const {
  ai: aiLimiter, chat: chatLimiter, ingest: ingestLimiter, lead: leadLimiter, play: playLimiter, sync: syncLimiter,
  login: loginLimiter, register: registerLimiter, otp: otpLimiter, cron: cronLimiter,
} = createRateLimits();
// Cả lớp mở cùng một quiz trong vài giây. Máy chủ khác trên Vercel không biết quiz vừa sửa, nên chỉ nhớ rất ngắn.
const playQuizCache = createShortCache({ ttlMs: 5_000 });
const publicListCache = createShortCache({ ttlMs: 5_000 });
function forgetQuiz(id) {
  if (id) playQuizCache.delete(id.toLowerCase());
  publicListCache.clear();
}
const DAILY_QUIZ_ENABLED = String(process.env.DAILY_QUIZ_ENABLED ?? 'true').trim().toLowerCase() !== 'false';
const DAILY_QUIZ_EPOCH_CFG = process.env.DAILY_QUIZ_EPOCH || DAILY_QUIZ_EPOCH;
const DAILY_QUIZ_HOUR_CFG = Number(process.env.DAILY_QUIZ_HOUR_VN ?? DAILY_QUIZ_ROLLOVER_HOUR_VN);
let dailyInFlight = null;
let dailyCooldownUntil = 0;

function currentDailyWindow(now = new Date()) {
  return dailyQuizWindow(now, { epoch: DAILY_QUIZ_EPOCH_CFG, rolloverHourVn: DAILY_QUIZ_HOUR_CFG });
}

function formatPublicListItem(q) {
  const availability = getQuizAvailability(q);
  const category = normalizeQuizCategory(q.category, { topic: q.topic, title: q.title });
  return {
    id: q.id,
    title: q.title,
    topic: q.topic || null,
    hashtags: q.hashtags || null,
    category,
    categoryLabel: QUIZ_CATEGORIES[category] || QUIZ_CATEGORIES.khac,
    source: q.source,
    questionCount: Number(q.question_count) || 5,
    playCount: Number(q.play_count) || 0,
    leadCount: Number(q.lead_count) || 0,
    authorName: q.author_name || (q.daily_date ? 'MedFai AI' : 'Cộng đồng'),
    isDaily: Boolean(q.daily_date),
    dailyDate: q.daily_date || null,
    dailyNumber: q.daily_number ? Number(q.daily_number) : null,
    playable: availability.playable,
    availabilityState: availability.state,
    startsAt: q.starts_at || null,
    endsAt: q.ends_at || null,
    createdAt: q.created_at,
  };
}

// Đảm bảo hôm nay (theo mốc 06:00 GMT+7) đã có Daily Quiz; chống sinh trùng bằng in-flight promise + UNIQUE(daily_date).
// Danh sách này chỉ để tránh hỏi lặp, đọc lỗi thì vẫn soạn quiz bình thường.
async function askedQuestions(ownerId, topic) {
  try {
    return await db.listAskedQuestions({ ownerId, topic });
  } catch (err) {
    console.error('[quiz] Không đọc được câu đã hỏi:', err.message);
    return [];
  }
}

async function ensureTodayDailyQuiz({ force = false } = {}) {
  const win = currentDailyWindow();
  if (!db.isDbConfigured()) {
    return { status: 'unavailable', date: win.dailyDate, number: win.dailyNumber, nextRolloverAt: win.nextRolloverAt.toISOString(), quiz: null };
  }
  const existing = await db.getDailyQuizByDate(win.dailyDate);
  if (existing) {
    return { status: 'ready', date: win.dailyDate, number: existing.daily_number || win.dailyNumber, nextRolloverAt: win.nextRolloverAt.toISOString(), quiz: formatPublicListItem(existing) };
  }
  if (!DAILY_QUIZ_ENABLED || !getAiGenerationStatus().ok) {
    return { status: 'unavailable', date: win.dailyDate, number: win.dailyNumber, nextRolloverAt: win.nextRolloverAt.toISOString(), quiz: null };
  }
  if (!force && Date.now() < dailyCooldownUntil) {
    return { status: 'unavailable', date: win.dailyDate, number: win.dailyNumber, nextRolloverAt: win.nextRolloverAt.toISOString(), quiz: null };
  }
  if (!dailyInFlight) {
    dailyInFlight = (async () => {
      try {
        const recentTopics = await db.getRecentDailyTopics(14);
        const sharedDocuments = await searchableDocuments(null);
        const picked = pickDailyTopic(recentTopics, Math.random, { libraryOnly: sharedDocuments.length > 0 && usesLibraryTopic(win.dailyNumber) });
        const asked = await askedQuestions(null, picked.topic);
        const generated = await withAiUsage({ kind: 'daily_quiz', db }, () => generateDailyQuiz(picked, win.dailyNumber, sharedDocuments, asked));
        const saved = await db.createDailyQuiz({
          dailyDate: win.dailyDate,
          dailyNumber: win.dailyNumber,
          title: generated.title,
          topic: generated.topic,
          category: generated.category,
          hashtags: generated.hashtags,
          questions: generated.questions,
          ragUsed: generated.ragUsed,
        });
        console.log(`[dailyQuiz] Đã tạo ${saved?.title || `Daily Quiz ${win.dailyNumber}`} (${win.dailyDate}).`);
        return saved;
      } catch (err) {
        dailyCooldownUntil = Date.now() + DAILY_RETRY_COOLDOWN_MS;
        console.error('[dailyQuiz] Không tạo được Daily Quiz hôm nay:', err.message);
        return null;
      } finally {
        dailyInFlight = null;
      }
    })();
  }
  const saved = await dailyInFlight;
  return saved
    ? { status: 'ready', date: win.dailyDate, number: saved.daily_number || win.dailyNumber, nextRolloverAt: win.nextRolloverAt.toISOString(), quiz: formatPublicListItem(saved) }
    : { status: 'unavailable', date: win.dailyDate, number: win.dailyNumber, nextRolloverAt: win.nextRolloverAt.toISOString(), quiz: null };
}

function triggerDailyQuizBackground() {
  if (!DAILY_QUIZ_ENABLED || !db.isDbConfigured() || !getAiGenerationStatus().ok) return false;
  if (dailyInFlight) return true;
  if (Date.now() < dailyCooldownUntil) return false;
  ensureTodayDailyQuiz().catch(() => {});
  return true;
}

// ---------- Middleware ----------

function sessionCookie(req, token, maxAge) {
  const secure = req.secure || process.env.NODE_ENV === 'production' ? 'Secure; ' : '';
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${Math.floor(maxAge / 1000)}; HttpOnly; ${secure}SameSite=Lax`;
}

function oauthCookie(req, value, maxAge) {
  const secure = req.secure || process.env.NODE_ENV === 'production' ? 'Secure; ' : '';
  return `${OAUTH_COOKIE}=${encodeURIComponent(value)}; Path=/api/auth/google; Max-Age=${Math.floor(maxAge / 1000)}; HttpOnly; ${secure}SameSite=Lax`;
}

function appendSetCookie(res, cookie) {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) res.setHeader('Set-Cookie', cookie);
  else res.setHeader('Set-Cookie', Array.isArray(existing) ? [...existing, cookie] : [existing, cookie]);
}

function readCookie(req, name) {
  const pair = String(req.headers.cookie || '').split(';').map((item) => item.trim())
    .find((item) => item.startsWith(`${name}=`));
  if (!pair) return '';
  try {
    return decodeURIComponent(pair.slice(pair.indexOf('=') + 1));
  } catch {
    return '';
  }
}

function readSessionToken(req) {
  return readCookie(req, SESSION_COOKIE);
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

function formatAccount(account, identities = []) {
  return {
    id: account.id,
    username: account.username,
    email: account.email || null,
    emailVerified: Boolean(account.email_verified_at),
    displayName: account.display_name,
    avatarUrl: account.avatar_url || null,
    hasPassword: Boolean(account.has_password ?? account.password_hash),
    providers: identities.map((item) => item.provider),
  };
}

async function issueSession(req, res, accountId) {
  await db.deleteExpiredAdminSessions();
  const token = randomBytes(32).toString('base64url');
  await db.createAdminSession({
    accountId,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + SESSION_MAX_AGE_MS),
  });
  appendSetCookie(res, sessionCookie(req, token, SESSION_MAX_AGE_MS));
  return token;
}

async function createAccountWithUniqueUsername({
  preferredUsername = '',
  email = null,
  emailVerifiedAt = null,
  displayName,
  avatarUrl = null,
  passwordHash = null,
}) {
  const base = preferredUsername || deriveUsernameFromEmail(email || 'user');
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const candidate = attempt === 0 ? base : deriveUsernameFromEmail(base, randomBytes(2).toString('hex'));
    try {
      return await db.createAdminAccount({
        username: candidate,
        email,
        emailVerifiedAt,
        displayName,
        avatarUrl,
        passwordHash,
      });
    } catch (err) {
      // Chỉ thử lại khi trùng tên đăng nhập tự sinh (admin_accounts_username_key);
      // trùng uq_admin_accounts_email (sql/schema.sql) hoặc ràng buộc 23505 khác thì dừng ngay.
      if (err?.code === '23505' && !preferredUsername && err?.constraint === 'admin_accounts_username_key' && attempt < 5) continue;
      if (err?.code === '23505') throw new AppError(409, 'Tên đăng nhập hoặc email này đã được sử dụng.');
      throw err;
    }
  }
  throw new AppError(500, 'Không tạo được tên tài khoản duy nhất. Vui lòng thử lại.');
}

async function issueOtpChallenge({ purpose, email, accountId = null, throwOnCooldown = true }) {
  await db.deleteExpiredAuthChallenges().catch(() => {});
  const id = randomUUID();
  const code = generateOtpCode();
  const codeHash = hashOtpCode(id, code);
  const expiresAt = new Date(Date.now() + OTP_TTL_MS);
  const created = await db.createAuthChallengeWithCooldown({
    id, purpose, email, accountId, codeHash, expiresAt, cooldownMs: OTP_RESEND_COOLDOWN_MS,
  });
  if (!created.ok) {
    if (!throwOnCooldown) return { sent: false, waitSec: created.waitSec };
    throw new AppError(429, `Vui lòng đợi ${created.waitSec} giây trước khi gửi lại mã.`);
  }
  try {
    await sendAuthCodeEmail({ to: email, code, purpose });
  } catch (err) {
    await db.consumeAuthChallenge(id).catch(() => {});
    throw err;
  }
  return { sent: true };
}

async function verifyOtpChallenge({ purpose, email, code, expectedAccountId = null }) {
  const result = await db.verifyAndConsumeAuthChallenge({
    purpose,
    email,
    code,
    maxAttempts: OTP_MAX_ATTEMPTS,
    expectedAccountId,
    verifyCode: verifyOtpCode,
  });
  if (result.ok) return result.challenge;
  if (result.reason === 'account_mismatch') {
    throw new AppError(400, 'Mã xác nhận không khớp phiên hiện tại. Hãy gửi lại mã mới.');
  }
  if (result.reason === 'too_many_attempts') {
    throw new AppError(400, 'Bạn đã nhập sai quá 5 lần. Hãy yêu cầu mã mới.');
  }
  if (result.reason === 'invalid_code') {
    throw new AppError(400, `Mã xác nhận không đúng (còn ${OTP_MAX_ATTEMPTS - result.attempts} lần thử).`);
  }
  throw new AppError(400, 'Mã xác nhận đã hết hạn hoặc không tồn tại. Hãy gửi lại mã mới.');
}

function buildAuthRedirect(returnTo, params = {}) {
  const safe = sanitizeReturnTo(returnTo);
  const hashIdx = safe.indexOf('#');
  const pathPart = hashIdx >= 0 ? safe.slice(0, hashIdx) : safe;
  const hashPart = hashIdx >= 0 ? safe.slice(hashIdx) : '';
  const url = new URL(pathPart || '/', 'http://medfai.local');
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  });
  return `${url.pathname}${url.search}${hashPart}`;
}

async function requireAdmin(req, res, next) {
  const token = readSessionToken(req);
  if (!token) return next(new AppError(401, 'Bạn cần đăng nhập tài khoản MedFai.'));
  const tokenHash = hashToken(token);
  const account = await db.getAdminSessionAccount(tokenHash);
  if (!account) {
    appendSetCookie(res, sessionCookie(req, '', 0));
    return next(new AppError(401, 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'));
  }
  // Tự gia hạn phiên 30 ngày khi còn dưới 15 ngày để người học thường xuyên không bị đăng xuất giữa chừng.
  const remainingMs = new Date(account.session_expires_at).getTime() - Date.now();
  if (remainingMs < SESSION_RENEW_THRESHOLD_MS) {
    const nextExpiry = new Date(Date.now() + SESSION_MAX_AGE_MS);
    db.extendAdminSession(tokenHash, nextExpiry).catch(() => {});
    appendSetCookie(res, sessionCookie(req, token, SESSION_MAX_AGE_MS));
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

// Dùng cho người chơi: quiz đã công khai được nhớ vài giây. Chủ quiz xem, sửa, xoá vẫn qua loadQuiz để luôn thấy bản mới.
async function loadPlayQuiz(req, _res, next) {
  if (!UUID_RE.test(req.params.id)) return next(new AppError(404, 'Không tìm thấy quiz.'));
  const quiz = await playQuizCache.get(req.params.id.toLowerCase(), () => db.getQuiz(req.params.id), (found) => found?.status === 'published');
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

function assertEmailVerifiedIfRequired(req) {
  if (readAiPolicy().requireEmailVerified && !req.admin?.email_verified_at) {
    throw new AppError(403, 'Vui lòng xác minh email của tài khoản trước khi sử dụng tính năng AI.');
  }
}

function effectiveChatLimit(account, policy = readAiPolicy()) {
  if (account?.email_verified_at) return policy.chatDailyLimit;
  if (policy.chatDailyLimit === 0) return 0;
  return Math.min(policy.chatDailyLimit, policy.unverifiedChatDailyLimit ?? 5);
}

// ---------- Hệ thống ----------

app.get('/api/health', async (_req, res) => {
  const [database, rawPinecone] = await Promise.all([db.checkDb(), checkPinecone()]);
  let pinecone = rawPinecone;
  if (!rawPinecone?.ok && rawPinecone?.message && !rawPinecone.message.startsWith('Chưa cấu hình')) {
    console.error('[health] Lỗi kết nối Pinecone:', rawPinecone.message);
    pinecone = { ok: false, message: 'Chưa kết nối được Pinecone' };
  }
  const aiStatus = getAiGenerationStatus();
  // Công cụ theo dõi web chỉ nhìn mã HTTP. Chỉ database hỏng mới tính là web hỏng: thiếu AI hay Pinecone thì vẫn học và làm quiz được.
  res.status(database.ok ? 200 : 503).json({
    ...(database.ok ? {} : { error: 'Chưa lưu được dữ liệu' }),
    database,
    pinecone,
    ai: aiStatus,
    gemini: isGeminiConfigured() ? { ok: true } : { ok: false, message: 'Chưa cấu hình GEMINI_API_KEY' },
    unsplash: isUnsplashConfigured() ? { ok: true } : { ok: false, message: 'Chưa cấu hình UNSPLASH_ACCESS_KEY' },
    adminAccount: true,
  });
});

// ---------- Tài khoản & xác thực (Mật khẩu, Google OAuth 2.0, Email OTP 6 số) ----------

app.get('/api/auth/providers', (_req, res) => {
  res.json({
    providers: {
      google: isGoogleAuthConfigured(),
      emailOtp: isResendConfigured(),
      password: true,
    },
  });
});

app.get('/api/auth/google', async (req, res) => {
  const returnTo = sanitizeReturnTo(req.query?.returnTo);
  const mode = req.query?.mode === 'link' ? 'link' : 'login';
  if (!isGoogleAuthConfigured()) {
    const msg = 'Máy chủ chưa cấu hình đăng nhập Google (thiếu GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET trong file .env).';
    if (String(req.headers.accept || '').includes('application/json')) throw new AppError(503, msg);
    return res.redirect(302, buildAuthRedirect(returnTo, { auth_error: msg }));
  }

  let linkAccountId = null;
  if (mode === 'link') {
    const token = readSessionToken(req);
    const current = token ? await db.getAdminSessionAccount(hashToken(token)) : null;
    if (!current) {
      return res.redirect(302, buildAuthRedirect(returnTo, { auth_error: 'Bạn cần đăng nhập trước khi liên kết Google.' }));
    }
    linkAccountId = current.id;
  }

  const state = randomBytes(24).toString('base64url');
  const nonce = randomBytes(24).toString('base64url');
  const { codeVerifier, codeChallenge } = createPkcePair();
  const redirectUri = `${resolveAppBaseUrl(req)}/api/auth/google/callback`;
  const payload = JSON.stringify({ state, nonce, codeVerifier, returnTo, mode, linkAccountId });
  appendSetCookie(res, oauthCookie(req, Buffer.from(payload, 'utf8').toString('base64url'), OAUTH_COOKIE_MAX_AGE_MS));
  res.redirect(302, buildGoogleAuthUrl({ redirectUri, state, codeChallenge, nonce }));
});

app.get('/api/auth/google/callback', async (req, res) => {
  const rawCookie = readCookie(req, OAUTH_COOKIE);
  appendSetCookie(res, oauthCookie(req, '', 0));
  let saved = null;
  try {
    if (rawCookie) saved = JSON.parse(Buffer.from(rawCookie, 'base64url').toString('utf8'));
  } catch {
    saved = null;
  }
  const returnTo = sanitizeReturnTo(saved?.returnTo);

  if (req.query?.error) {
    const msg = req.query.error === 'access_denied'
      ? 'Bạn đã huỷ đăng nhập bằng Google.'
      : 'Đăng nhập Google chưa thành công. Vui lòng thử lại.';
    return res.redirect(302, buildAuthRedirect(returnTo, { auth_error: msg }));
  }
  const code = String(req.query?.code || '');
  const state = String(req.query?.state || '');
  if (!saved || !code || !state || state !== saved.state) {
    return res.redirect(302, buildAuthRedirect(returnTo, { auth_error: 'Phiên đăng nhập Google đã hết hạn. Vui lòng bấm lại.' }));
  }

  try {
    const redirectUri = `${resolveAppBaseUrl(req)}/api/auth/google/callback`;
    const profile = await exchangeGoogleCode({
      code,
      codeVerifier: saved.codeVerifier,
      redirectUri,
      expectedNonce: saved.nonce,
    });

    if (saved.mode === 'link') {
      const token = readSessionToken(req);
      const current = token ? await db.getAdminSessionAccount(hashToken(token)) : null;
      if (!current || current.id !== saved.linkAccountId) {
        return res.redirect(302, buildAuthRedirect(returnTo, { auth_error: 'Phiên đăng nhập đã thay đổi. Vui lòng thử liên kết lại.' }));
      }
      const existingIdentity = await db.findAccountIdentity('google', profile.sub);
      if (existingIdentity && existingIdentity.id !== current.id) {
        return res.redirect(302, buildAuthRedirect(returnTo, { auth_error: 'Tài khoản Google này đã liên kết với một tài khoản MedFai khác.' }));
      }
      await db.linkAccountIdentity({
        accountId: current.id,
        provider: 'google',
        providerUserId: profile.sub,
        providerEmail: profile.email,
      });
      if (!current.email && profile.email && profile.emailVerified) {
        const emailOwner = await db.getAdminAccountByEmail(profile.email);
        if (!emailOwner) {
          await db.updateAdminAccountEmail(current.id, profile.email, new Date()).catch((err) => {
            if (err?.code !== '23505') throw err;
          });
        }
      }
      if (!current.avatar_url && profile.picture) {
        await db.updateAdminAccountProfile(current.id, { avatarUrl: profile.picture });
      }
      return res.redirect(302, buildAuthRedirect(returnTo, { auth: 'linked' }));
    }

    let account = await db.findAccountIdentity('google', profile.sub);
    let flag = 'ok';
    if (account) {
      if (!account.is_active) {
        return res.redirect(302, buildAuthRedirect(returnTo, { auth_error: 'Tài khoản này đang bị tạm khoá.' }));
      }
      if (!account.avatar_url && profile.picture) {
        await db.updateAdminAccountProfile(account.id, { avatarUrl: profile.picture });
      }
    } else if (profile.email) {
      const byEmail = await db.getAdminAccountByEmail(profile.email);
      if (byEmail) {
        if (!byEmail.is_active) {
          return res.redirect(302, buildAuthRedirect(returnTo, { auth_error: 'Tài khoản này đang bị tạm khoá.' }));
        }
        if (!canAutoLinkByEmail(byEmail, profile.emailVerified)) {
          return res.redirect(302, buildAuthRedirect(returnTo, {
            auth_error: 'Email này đã có tài khoản nhưng chưa xác minh. Hãy đăng nhập bằng mật khẩu hoặc mã Email rồi liên kết Google.',
          }));
        }
        await db.linkAccountIdentity({
          accountId: byEmail.id,
          provider: 'google',
          providerUserId: profile.sub,
          providerEmail: profile.email,
        });
        if (!byEmail.avatar_url && profile.picture) {
          await db.updateAdminAccountProfile(byEmail.id, { avatarUrl: profile.picture });
        }
        account = byEmail;
      }
    }

    if (!account) {
      const displayName = (profile.name && profile.name.length >= 2)
        ? profile.name
        : deriveDisplayNameFromEmail(profile.email || 'medfai');
      account = await createAccountWithUniqueUsername({
        email: profile.email,
        emailVerifiedAt: profile.email && profile.emailVerified ? new Date() : null,
        displayName,
        avatarUrl: profile.picture,
        passwordHash: null,
      });
      await db.linkAccountIdentity({
        accountId: account.id,
        provider: 'google',
        providerUserId: profile.sub,
        providerEmail: profile.email,
      });
      flag = 'welcome';
    }

    await issueSession(req, res, account.id);
    return res.redirect(302, buildAuthRedirect(returnTo, { auth: flag }));
  } catch (err) {
    const msg = err instanceof AppError ? err.message : 'Đăng nhập Google chưa hoàn tất. Vui lòng thử lại.';
    return res.redirect(302, buildAuthRedirect(returnTo, { auth_error: msg }));
  }
});

app.post('/api/auth/email-otp/request', otpLimiter, async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!email) throw new AppError(400, 'Vui lòng nhập địa chỉ email hợp lệ.');
  await issueOtpChallenge({ purpose: 'email_login', email });
  res.json({ ok: true, cooldownSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000) });
});

app.post('/api/auth/email-otp/verify', loginLimiter, async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const code = String(req.body?.code || '').trim();
  const requestedName = String(req.body?.displayName || '').trim();
  if (!email) throw new AppError(400, 'Vui lòng nhập địa chỉ email hợp lệ.');
  if (!/^\d{6}$/.test(code)) throw new AppError(400, 'Mã xác nhận phải gồm đúng 6 chữ số.');

  await verifyOtpChallenge({ purpose: 'email_login', email, code });

  let account = await db.getAdminAccountByEmail(email);
  let isNew = false;
  if (account) {
    if (!account.is_active) throw new AppError(403, 'Tài khoản này đang bị tạm khoá.');
    if (!account.email_verified_at) account = await db.secureVerifiedAccount(account.id);
  } else {
    const displayName = requestedName.length >= 2 && requestedName.length <= 100
      ? requestedName
      : deriveDisplayNameFromEmail(email);
    account = await createAccountWithUniqueUsername({
      email,
      emailVerifiedAt: new Date(),
      displayName,
      passwordHash: null,
    });
    isNew = true;
  }

  await issueSession(req, res, account.id);
  const identities = await db.listAccountIdentities(account.id);
  res.status(isNew ? 201 : 200).json({ account: formatAccount(account, identities), isNew });
});

app.post('/api/auth/password-reset/request', otpLimiter, async (req, res) => {
  if (!isResendConfigured()) {
    throw new AppError(503, 'Máy chủ chưa cấu hình gửi email (thiếu RESEND_API_KEY hoặc EMAIL_FROM trong file .env).');
  }
  const identifier = String(req.body?.identifier || req.body?.email || '').trim().toLowerCase();
  if (!USERNAME_RE.test(identifier) && !EMAIL_RE.test(identifier)) {
    throw new AppError(400, 'Vui lòng nhập tên đăng nhập hoặc email hợp lệ.');
  }
  const account = await db.getAdminAccountByIdentifier(identifier);
  if (account?.is_active && account.email) {
    // Không trả 429 khi còn thời gian chờ gửi lại để phản hồi luôn đồng nhất, tránh lộ sự tồn tại của tài khoản/email.
    await issueOtpChallenge({
      purpose: 'password_reset',
      email: account.email,
      accountId: account.id,
      throwOnCooldown: false,
    });
  }
  res.json({
    ok: true,
    cooldownSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000),
    message: 'Nếu tài khoản có email liên kết, mã 6 số đã được gửi tới hộp thư của bạn.',
  });
});

app.post('/api/auth/password-reset/confirm', loginLimiter, async (req, res) => {
  const identifier = String(req.body?.identifier || req.body?.email || '').trim().toLowerCase();
  const code = String(req.body?.code || '').trim();
  const newPassword = String(req.body?.newPassword || '');
  if (!USERNAME_RE.test(identifier) && !EMAIL_RE.test(identifier)) {
    throw new AppError(400, 'Vui lòng nhập tên đăng nhập hoặc email hợp lệ.');
  }
  if (!/^\d{6}$/.test(code)) throw new AppError(400, 'Mã xác nhận phải gồm đúng 6 chữ số.');
  if (newPassword.length < MIN_PASSWORD_LENGTH || newPassword.length > MAX_PASSWORD_LENGTH) {
    throw new AppError(400, `Mật khẩu mới phải dài từ ${MIN_PASSWORD_LENGTH} đến ${MAX_PASSWORD_LENGTH} ký tự.`);
  }

  const account = await db.getAdminAccountByIdentifier(identifier);
  if (!account?.is_active || !account.email) {
    throw new AppError(400, 'Mã xác nhận không đúng hoặc đã hết hạn.');
  }
  await verifyOtpChallenge({ purpose: 'password_reset', email: account.email, code, expectedAccountId: account.id });
  if (!account.email_verified_at) await db.secureVerifiedAccount(account.id);
  await db.updateAdminAccountPassword(account.id, await hashPassword(newPassword));
  // Thu hồi toàn bộ phiên cũ sau khi đổi mật khẩu rồi cấp phiên mới cho thiết bị hiện tại.
  await db.deleteAllAdminSessions(account.id);
  await issueSession(req, res, account.id);
  const refreshed = await db.getAdminAccountById(account.id);
  const identities = await db.listAccountIdentities(account.id);
  res.json({ account: formatAccount(refreshed, identities) });
});

app.post('/api/auth/email/request-verify', requireAdmin, otpLimiter, async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!email) throw new AppError(400, 'Vui lòng nhập địa chỉ email hợp lệ.');
  const existing = await db.getAdminAccountByEmail(email);
  if (existing && existing.id !== req.admin.id) {
    throw new AppError(409, 'Email này đã được dùng bởi tài khoản khác.');
  }
  await issueOtpChallenge({ purpose: 'email_verify', email, accountId: req.admin.id });
  res.json({ ok: true, cooldownSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000) });
});

app.post('/api/auth/email/confirm', requireAdmin, loginLimiter, async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const code = String(req.body?.code || '').trim();
  if (!email) throw new AppError(400, 'Vui lòng nhập địa chỉ email hợp lệ.');
  if (!/^\d{6}$/.test(code)) throw new AppError(400, 'Mã xác nhận phải gồm đúng 6 chữ số.');
  await verifyOtpChallenge({ purpose: 'email_verify', email, code, expectedAccountId: req.admin.id });
  const existing = await db.getAdminAccountByEmail(email);
  if (existing && existing.id !== req.admin.id) {
    throw new AppError(409, 'Email này đã được dùng bởi tài khoản khác.');
  }
  let updated;
  try {
    updated = await db.updateAdminAccountEmail(req.admin.id, email, new Date());
  } catch (err) {
    if (err?.code === '23505') throw new AppError(409, 'Email này đã được dùng bởi tài khoản khác.');
    throw err;
  }
  const identities = await db.listAccountIdentities(req.admin.id);
  res.json({ account: formatAccount(updated, identities) });
});

app.post('/api/auth/password/set', requireAdmin, loginLimiter, async (req, res) => {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  if (newPassword.length < MIN_PASSWORD_LENGTH || newPassword.length > MAX_PASSWORD_LENGTH) {
    throw new AppError(400, `Mật khẩu mới phải dài từ ${MIN_PASSWORD_LENGTH} đến ${MAX_PASSWORD_LENGTH} ký tự.`);
  }
  const full = await db.getAdminAccountById(req.admin.id);
  if (!full?.is_active) throw new AppError(401, 'Phiên đăng nhập không hợp lệ.');
  if (full.password_hash) {
    if (!(await verifyPassword(currentPassword, full.password_hash))) {
      throw new AppError(401, 'Mật khẩu hiện tại không đúng.');
    }
  }
  await db.updateAdminAccountPassword(full.id, await hashPassword(newPassword));
  await db.deleteAllAdminSessions(full.id);
  await issueSession(req, res, full.id);
  const refreshed = await db.getAdminAccountById(full.id);
  const identities = await db.listAccountIdentities(full.id);
  res.json({ account: formatAccount(refreshed, identities) });
});

app.post('/api/admin/login', loginLimiter, async (req, res) => {
  const identifier = String(req.body?.identifier || req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if ((!USERNAME_RE.test(identifier) && !EMAIL_RE.test(identifier)) || password.length > MAX_PASSWORD_LENGTH) {
    throw new AppError(401, 'Tên đăng nhập hoặc mật khẩu không đúng.');
  }
  const account = await db.getAdminAccountByIdentifier(identifier);
  if (!account?.is_active) {
    throw new AppError(401, 'Tên đăng nhập hoặc mật khẩu không đúng.');
  }
  if (!account.password_hash) {
    throw new AppError(401, 'Tài khoản này đăng nhập bằng Google hoặc mã Email. Hãy dùng một trong hai cách đó hoặc chọn Quên mật khẩu để đặt mật khẩu.');
  }
  if (!(await verifyPassword(password, account.password_hash))) {
    throw new AppError(401, 'Tên đăng nhập hoặc mật khẩu không đúng.');
  }
  await issueSession(req, res, account.id);
  const identities = await db.listAccountIdentities(account.id);
  res.json({ account: formatAccount(account, identities) });
});

app.post('/api/admin/register', registerLimiter, async (req, res) => {
  const currentToken = readSessionToken(req);
  if (currentToken && await db.getAdminSessionAccount(hashToken(currentToken))) {
    throw new AppError(403, 'Bạn đã đăng nhập. Hãy đăng xuất trước khi tạo tài khoản mới.');
  }

  const rawUsername = String(req.body?.username || '').trim().toLowerCase();
  const rawEmail = String(req.body?.email || '').trim().toLowerCase();
  const email = rawEmail ? normalizeEmail(rawEmail) : null;
  const displayName = String(req.body?.displayName || '').trim();
  const password = String(req.body?.password || '');

  if (rawEmail && !email) {
    throw new AppError(400, 'Email không hợp lệ.');
  }
  if (!rawUsername && !email) {
    throw new AppError(400, 'Vui lòng nhập email hoặc tên đăng nhập.');
  }
  if (rawUsername && !USERNAME_RE.test(rawUsername)) {
    throw new AppError(400, 'Tên đăng nhập chỉ gồm chữ thường, số và dấu gạch dưới, dài 3-50 ký tự.');
  }
  if (displayName.length < 2 || displayName.length > 100) {
    throw new AppError(400, 'Tên hiển thị phải dài từ 2 đến 100 ký tự.');
  }
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw new AppError(400, `Mật khẩu phải dài từ ${MIN_PASSWORD_LENGTH} đến ${MAX_PASSWORD_LENGTH} ký tự.`);
  }
  if (rawUsername && await db.getAdminAccountByIdentifier(rawUsername)) {
    throw new AppError(409, 'Tên đăng nhập này đã được sử dụng.');
  }
  if (email && await db.getAdminAccountByIdentifier(email)) {
    throw new AppError(409, 'Email này đã được sử dụng.');
  }

  const account = await createAccountWithUniqueUsername({
    preferredUsername: rawUsername,
    email,
    emailVerifiedAt: null,
    displayName,
    passwordHash: await hashPassword(password),
  });
  await issueSession(req, res, account.id);
  res.status(201).json({ account: formatAccount(account, []) });
});

app.get('/api/admin/me', requireAdmin, async (req, res) => {
  const identities = await db.listAccountIdentities(req.admin.id);
  res.json({ account: formatAccount(req.admin, identities) });
});

app.post('/api/admin/logout', requireAdmin, async (req, res) => {
  await db.deleteAdminSession(hashToken(readSessionToken(req)));
  appendSetCookie(res, sessionCookie(req, '', 0));
  res.json({ ok: true });
});

// Trình duyệt gửi toàn bộ tiến độ đang có, máy chủ gộp với bản đã lưu rồi trả về bản đã gộp.
app.post('/api/progress/sync', requireAdmin, syncLimiter, async (req, res) => {
  // Tab cũ còn giữ dữ liệu của tài khoản khác thì không được gộp vào tài khoản đang đăng nhập.
  if (req.body?.accountId !== req.admin.id) throw new AppError(409, 'Tài khoản đã đổi. Vui lòng tải lại trang.');
  const incoming = normalizeProgress(req.body?.progress);
  res.json({ progress: await db.syncProgress(req.admin.id, incoming, { firstTime: req.body?.firstTime === true }) });
});

app.get('/api/unsplash/search', requireAdmin, playLimiter, async (req, res) => {
  assertEmailVerifiedIfRequired(req);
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
      questionCount: Number(q.question_count) || 5,
      playCount: q.play_count,
      leadCount: q.lead_count,
      startsAt: q.starts_at,
      endsAt: q.ends_at,
      hashtags: q.hashtags || null,
      category: normalizeQuizCategory(q.category, { topic: q.topic, title: q.title }),
      isPublic: q.is_public !== false,
      isDaily: Boolean(q.daily_date),
      dailyDate: q.daily_date || null,
      dailyNumber: q.daily_number || null,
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
  const isPublic = req.body?.isPublic !== undefined ? Boolean(req.body.isPublic) : true;
  const category = normalizeQuizCategory(req.body?.category, { topic: req.body?.topic, title });
  const hashtags = normalizeHashtags(req.body?.hashtags);
  const { startsAt, endsAt } = validateSchedule(req.body);
  assertNotEnded(status, endsAt);
  const quiz = await db.createQuiz({
    ownerId: req.admin.id,
    title,
    topic: req.body?.topic,
    hashtags,
    category,
    isPublic,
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
  assertEmailVerifiedIfRequired(req);
  const topic = String(req.body?.topic || '').replace(/\s+/g, ' ').trim();
  if (topic.length < 2 || topic.length > 150) throw new AppError(400, 'Chủ đề phải dài từ 2 đến 150 ký tự.');
  const { startsAt, endsAt } = validateSchedule(req.body);
  const status = validateQuizStatus(req.body?.status, 'draft');
  assertNotEnded(status, endsAt);
  const streakBonus = req.body?.streakBonus !== undefined ? Boolean(req.body.streakBonus) : true;
  const boostsEnabled = req.body?.boostsEnabled !== undefined ? Boolean(req.body.boostsEnabled) : true;
  const isPublic = req.body?.isPublic !== undefined ? Boolean(req.body.isPublic) : true;
  const hashtags = normalizeHashtags(req.body?.hashtags);
  const autoImages = req.body?.autoImages !== false;
  // 3–10 câu, mặc định 5 khi không truyền hoặc không hợp lệ.
  const questionCount = normalizeQuestionCount(req.body?.questionCount);
  const documents = await searchableDocuments(req.admin.id);
  const asked = await askedQuestions(req.admin.id, topic);
  const generated = await withAiUsage({ accountId: req.admin.id, kind: 'generate_quiz', db },
    () => generateQuiz(topic, { documents, questionCount, autoImages, asked }));
  const title = req.body?.title ? validateTitle(req.body.title) : generated.title;
  const category = normalizeQuizCategory(req.body?.category, { topic, title });
  const quiz = await db.createQuiz({
    ownerId: req.admin.id,
    title,
    topic,
    hashtags,
    category,
    isPublic,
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

// Quiz nháp từ hình trong sách: che một tên trên hình, không gọi AI nên không tính vào hạn mức AI.
app.post('/api/quizzes/from-figures', requireAdmin, aiLimiter, async (req, res) => {
  const topic = String(req.body?.topic || '').replace(/\s+/g, ' ').trim();
  if (topic.length < 2 || topic.length > 150) throw new AppError(400, 'Chủ đề phải dài từ 2 đến 150 ký tự.');
  const title = validateTitle(req.body?.title || `Nhìn hình đoán tên: ${topic}`);
  const count = normalizeQuestionCount(req.body?.questionCount);
  const built = await buildFigureQuiz(await db.listBookFigures(), topic, count, db.getBookFigureImages);
  const quiz = await db.createQuiz({
    ownerId: req.admin.id,
    title,
    topic,
    hashtags: normalizeHashtags(req.body?.hashtags),
    category: normalizeQuizCategory(req.body?.category || 'giai-phau', { topic, title }),
    isPublic: req.body?.isPublic !== undefined ? Boolean(req.body.isPublic) : true,
    source: 'manual',
    questions: validateQuestions(built.questions, { count: built.questions.length }),
    status: 'draft',
  });
  res.status(201).json({ quiz, sources: built.sources, warnings: built.warnings });
});

// Danh sách quiz công khai kiểu VNOI + thông tin Daily Quiz hôm nay (không cần đăng nhập).
// Đặt trước các route /api/quizzes/:id để "public" không bị bắt vào :id.
app.get('/api/quizzes/public', playLimiter, async (req, res) => {
  const rawCat = String(req.query?.category || '').trim().toLowerCase();
  const category = rawCat && Object.prototype.hasOwnProperty.call(QUIZ_CATEGORIES, rawCat) ? rawCat : null;
  const onlyDaily = req.query?.daily === '1' || req.query?.daily === 'true';
  const search = String(req.query?.q || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const sort = ['newest', 'popular', 'questions'].includes(req.query?.sort) ? req.query.sort : 'newest';
  const limit = Math.min(50, Math.max(5, Number(req.query?.limit) || 15));
  const page = Math.max(1, Math.floor(Number(req.query?.page) || 1));
  const offset = (page - 1) * limit;

  const win = currentDailyWindow();
  const filters = { category, onlyDaily, search, sort, limit, offset };
  // Chưa có Daily Quiz hôm nay thì không nhớ, để quiz vừa soạn xong hiện ra ngay.
  const [{ items, total, categoryCounts }, todayDaily] = await publicListCache.get(
    JSON.stringify([win.dailyDate, filters]),
    () => Promise.all([db.listPublicQuizzes(filters), db.getDailyQuizByDate(win.dailyDate)]),
    ([, daily]) => Boolean(daily),
  );

  let dailyStatus = 'ready';
  if (!todayDaily) {
    dailyStatus = triggerDailyQuizBackground() ? 'generating' : 'unavailable';
  }

  res.json({
    quizzes: items.map(formatPublicListItem),
    total,
    page,
    limit,
    categoryCounts,
    daily: {
      date: win.dailyDate,
      number: todayDaily?.daily_number || win.dailyNumber,
      nextRolloverAt: win.nextRolloverAt.toISOString(),
      status: dailyStatus,
      quiz: todayDaily ? formatPublicListItem(todayDaily) : null,
    },
  });
});

async function cronDailyQuizHandler(req, res) {
  const secret = String(process.env.CRON_SECRET || '').trim();
  if (!secret) {
    throw new AppError(503, 'Máy chủ chưa cấu hình mã CRON_SECRET cho tác vụ Daily Quiz (thiếu CRON_SECRET trong file .env).');
  }
  if (!verifyBearerSecret(req.headers.authorization, secret)) {
    throw new AppError(401, 'Thiếu hoặc sai header Authorization: Bearer <CRON_SECRET>.');
  }
  const daily = deps.ensureTodayDailyQuiz
    ? await deps.ensureTodayDailyQuiz({ force: true })
    : await ensureTodayDailyQuiz({ force: true });
  res.json({ daily });
}
app.get('/api/cron/daily-quiz', cronLimiter, cronDailyQuizHandler);
app.post('/api/cron/daily-quiz', cronLimiter, cronDailyQuizHandler);

app.get('/api/quizzes/:id/detail', requireAdmin, loadQuiz, (req, res) => {
  if (!isQuizOwner(req.quiz, req.admin.id)) {
    throw new AppError(403, 'Bạn không có quyền xem chi tiết quiz này.');
  }
  res.json({ quiz: req.quiz });
});

async function updateQuizHandler(req, res) {
  if (!isQuizOwner(req.quiz, req.admin.id)) {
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
  const category = req.body?.category !== undefined
    ? normalizeQuizCategory(req.body.category, { topic, title })
    : normalizeQuizCategory(req.quiz.category, { topic, title });
  const isPublic = req.body?.isPublic !== undefined
    ? Boolean(req.body.isPublic)
    : (req.quiz.is_public !== false);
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
  if (!isPublished) assertNotEnded(status, endsAt);

  const quiz = await db.updateQuiz({
    id: req.quiz.id,
    ownerId: req.admin.id,
    title,
    topic,
    hashtags,
    category,
    isPublic,
    questions,
    streakBonus,
    boostsEnabled,
    status,
    startsAt,
    endsAt,
  });
  if (!quiz) throw new AppError(404, 'Không tìm thấy quiz để cập nhật.');
  forgetQuiz(quiz.id);
  res.json({ quiz });
}
app.put('/api/quizzes/:id', requireAdmin, jsonQuiz, loadQuiz, updateQuizHandler);
app.post('/api/quizzes/:id', requireAdmin, jsonQuiz, loadQuiz, updateQuizHandler);

// Xoá vĩnh viễn (kèm lượt chơi và điểm người chơi): chỉ chủ quiz, kể cả quiz cũ chưa có chủ cũng không cho xoá.
app.delete('/api/quizzes/:id', requireAdmin, loadQuiz, async (req, res) => {
  if (!isQuizOwner(req.quiz, req.admin.id)) throw new AppError(403, 'Bạn không có quyền xoá quiz này.');
  if (!(await db.deleteQuiz(req.quiz.id, req.admin.id))) throw new AppError(404, 'Không tìm thấy quiz để xoá.');
  forgetQuiz(req.quiz.id);
  res.json({ quiz: { id: req.quiz.id } });
});

const SHARED_LIBRARY_ADMINS = new Set(
  String(process.env.SHARED_LIBRARY_ADMINS || '').split(',').map((name) => name.trim().toLowerCase()).filter(Boolean)
);
const MAX_CHARS_PER_ACCOUNT = Number(process.env.KNOWLEDGE_MAX_CHARS_PER_ACCOUNT || 5_000_000);
const INGEST_STEP_CHUNKS = 100;   // mỗi yêu cầu nạp 100 đoạn (~75.000 ký tự) để không quá thời gian chạy của Vercel

const canManageShared = (admin) => SHARED_LIBRARY_ADMINS.has(admin.username.toLowerCase());
// Tài liệu nạp trước khi có cột vector_namespace thì nằm ở ngăn riêng hiện tại của chủ tài liệu.
const documentNamespace = (d) => d.vector_namespace || namespaceFor(d.owner_id);

async function searchableDocuments(ownerId) {
  const rows = await db.listSearchableDocuments(ownerId);
  return rows.map((d) => ({ id: d.id, namespace: documentNamespace(d), embedded: d.embedded, shared: d.shared }));
}

const toPublicDocument = (d) => ({
  id: d.id,
  title: d.title,
  sourceType: d.source_type,
  sourceName: d.source_name,
  charCount: d.char_count,
  pageCount: d.page_count,
  chunkCount: d.chunk_count,
  embeddedCount: d.embedded_count,
  ready: d.embedded_count >= d.chunk_count,
  shared: d.scope === 'shared',
  createdAt: d.created_at,
});

const removeVectors = (doc) => deleteDocumentVectors({ namespace: documentNamespace(doc), docId: doc.id, chunkCount: doc.chunk_count });

// Tạo vector cho loạt đoạn tiếp theo của một tài liệu rồi ghi lại tiến độ.
async function ingestNextStep(doc) {
  if (doc.embedded_count >= doc.chunk_count) return doc;
  const chunks = await db.getKnowledgeChunks(doc.id, doc.embedded_count, INGEST_STEP_CHUNKS);
  await ingestChunks({
    namespace: documentNamespace(doc), docId: doc.id, title: doc.title, sourceType: doc.source_type, startIndex: doc.embedded_count, chunks,
  });
  const updated = await db.advanceKnowledgeDocument(doc.id, doc.embedded_count + chunks.length);
  if (!updated) {
    await removeVectors(doc).catch(() => {});
    throw new AppError(404, 'Tài liệu đã bị xoá trong lúc đang nạp.');
  }
  return updated;
}

async function loadOwnUpload(req, id) {
  const upload = UUID_RE.test(id) ? await db.getKnowledgeUpload(id, req.admin.id) : null;
  if (!upload) throw new AppError(404, 'Không tìm thấy file đang tải lên. Vui lòng chọn lại file.');
  return upload;
}

app.get('/api/knowledge', requireAdmin, async (req, res) => {
  const [documents, shared] = await Promise.all([db.listKnowledgeDocuments(req.admin.id), db.listSharedKnowledgeDocuments()]);
  res.json({ documents: documents.map(toPublicDocument), shared: shared.map(toPublicDocument), canManageShared: canManageShared(req.admin) });
});

app.post('/api/knowledge/uploads', requireAdmin, ingestLimiter, async (req, res) => {
  assertEmailVerifiedIfRequired(req);
  assertIngestReady();
  const size = Number(req.body?.size);
  const { name } = checkFile(req.body?.name, size);
  const uploadId = await db.createKnowledgeUpload({ ownerId: req.admin.id, fileName: name, byteSize: size });
  res.status(201).json({ uploadId, partBytes: UPLOAD_PART_BYTES });
});

app.put('/api/knowledge/uploads/:id/parts/:index', requireAdmin, ingestLimiter, jsonUploadPart, async (req, res) => {
  assertEmailVerifiedIfRequired(req);
  const index = Number(req.params.index);
  if (!Number.isInteger(index) || index < 0) throw new AppError(400, 'Phần file tải lên không hợp lệ.');
  const upload = await loadOwnUpload(req, req.params.id);
  const expected = Math.min(UPLOAD_PART_BYTES, upload.byte_size - index * UPLOAD_PART_BYTES);
  const data = decodeBase64(req.body?.dataBase64);
  if (expected <= 0 || data.length !== expected) throw new AppError(400, 'Phần file tải lên không hợp lệ.');
  await db.saveKnowledgeUploadPart(upload.id, index, data);
  res.json({ ok: true });
});

async function readSource(req, body) {
  if (body.url) return { sourceType: 'url', ...(await extractFromUrl(body.url)) };
  if (body.file) return { sourceType: 'file', ...(await extractFromFile(body.file.name, decodeBase64(body.file.dataBase64))) };
  if (body.text) return { sourceType: 'text', title: '', pages: [{ text: String(body.text) }], sourceName: null };
  const upload = await loadOwnUpload(req, String(body.uploadId));
  const buffer = await db.readKnowledgeUpload(upload.id);
  if (buffer.length !== upload.byte_size) throw new AppError(400, 'File chưa tải lên đủ. Vui lòng thử lại.');
  const source = await extractFromFile(upload.file_name, buffer).finally(() => db.deleteKnowledgeUpload(upload.id));
  return { sourceType: 'file', ...source };
}

// Body: { title?, shared?, và đúng một nguồn: text | url | file: { name, dataBase64 } | uploadId }.
// Tài liệu dài chỉ nạp loạt đoạn đầu ở đây (`ready: false`), trình duyệt gọi /continue tới khi xong.
app.post(KNOWLEDGE_UPLOAD_PATH, requireAdmin, aiLimiter, jsonKnowledge, async (req, res) => {
  assertEmailVerifiedIfRequired(req);
  const body = req.body || {};
  const given = ['text', 'url', 'file', 'uploadId'].filter((k) => body[k]);
  if (given.length !== 1) throw new AppError(400, 'Hãy chọn đúng một nguồn: dán văn bản, tải file hoặc nhập link.');
  const shared = body.shared === true;
  if (shared && !canManageShared(req.admin)) throw new AppError(403, 'Tài khoản này không được nạp vào kho y khoa chung.');
  assertIngestReady();

  const source = await readSource(req, body);
  const title = String(body.title || '').replace(/\s+/g, ' ').trim() || String(source.title || '').replace(/\s+/g, ' ').trim().slice(0, 150);
  if (title.length < 2 || title.length > 150) throw new AppError(400, 'Tiêu đề tài liệu phải dài từ 2 đến 150 ký tự.');
  const { pages, charCount, truncated, emptyPages, quizPages, pageCount } = preparePages(source.pages);
  if (charCount < 50) throw new AppError(400, 'Nội dung lấy được quá ngắn (tối thiểu 50 ký tự).');
  if (!shared && await db.sumKnowledgeChars(req.admin.id) + charCount > MAX_CHARS_PER_ACCOUNT) {
    throw new AppError(413, `Kho tài liệu của bạn đã đầy (tối đa ${MAX_CHARS_PER_ACCOUNT.toLocaleString('vi-VN')} ký tự). Hãy xoá bớt tài liệu cũ.`);
  }

  const created = await db.createKnowledgeDocument({
    id: randomUUID(), ownerId: req.admin.id, scope: shared ? 'shared' : 'private', title, sourceType: source.sourceType,
    sourceName: source.sourceName, charCount, pageCount, chunks: buildChunks(pages),
    vectorNamespace: shared ? SHARED_NAMESPACE : namespaceFor(req.admin.id),
  });
  let document;
  try {
    // Chỉ bọc loạt đầu: mỗi tài liệu tính là một lượt, các lần /continue không tính thêm vào hạn mức ngày.
    document = await withAiUsage({ accountId: req.admin.id, kind: 'ingest_document', db }, () => ingestNextStep(created));
  } catch (err) {
    // Loạt đầu đã lỗi thì coi như chưa nạp, không để lại tài liệu trống trong danh sách.
    await removeVectors(created).catch(() => {});
    await db.deleteKnowledgeDocument(created.id);
    throw err;
  }
  const warnings = [];
  if (truncated) warnings.push(`Tài liệu quá dài nên chỉ nạp ${MAX_TEXT_CHARS.toLocaleString('vi-VN')} ký tự đầu tiên. Hãy tách phần sau thành file khác.`);
  if (emptyPages) warnings.push(`${emptyPages}/${pageCount} trang không có chữ đọc được (thường là ảnh scan) nên chưa được nạp.`);
  if (quizPages) warnings.push(`Đã bỏ phần câu hỏi trắc nghiệm ở ${quizPages} trang để AI không lấy nhầm phương án sai làm kiến thức.`);
  res.status(201).json({ document: toPublicDocument(document), warnings });
});

async function loadManagedDocument(req) {
  const doc = UUID_RE.test(req.params.id) ? await db.getKnowledgeDocument(req.params.id, req.admin.id, canManageShared(req.admin)) : null;
  if (!doc) throw new AppError(404, 'Không tìm thấy tài liệu trong kho của tài khoản này.');
  return doc;
}

app.post('/api/knowledge/:id/continue', requireAdmin, ingestLimiter, async (req, res) => {
  assertEmailVerifiedIfRequired(req);
  const doc = await loadManagedDocument(req);
  const document = await withAiUsage({ accountId: req.admin.id, kind: 'ingest_continue', db }, () => ingestNextStep(doc));
  res.json({ document: toPublicDocument(document) });
});

app.delete('/api/knowledge/:id', requireAdmin, async (req, res) => {
  const doc = await loadManagedDocument(req);
  await removeVectors(doc);
  await db.deleteKnowledgeDocument(doc.id);
  res.json({ ok: true });
});

// ---------- Mèo bác sĩ ----------

app.post('/api/chat', requireAdmin, chatLimiter, async (req, res) => {
  const chat = normalizeChat(req.body);
  const limit = effectiveChatLimit(req.admin);
  // Không gọi AI thì không tính lượt, nên không có `remaining`.
  const prepared = await preparedAnswer(chat.question, db.findSharedPassage);
  if (prepared) return res.json({ reply: prepared, limit });
  const documents = await searchableDocuments(req.admin.id);
  const ready = await readyAnswer(chat, documents);
  if (ready) return res.json({ reply: ready, limit });
  // progress: true = trả về từng dòng JSON: { found } ngay khi tìm xong sách, { text, order } nhiều lần khi AI đang viết, rồi { done } hoặc { error, status }.
  const send = (event) => {
    if (!res.headersSent) res.set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store, no-transform' });
    res.write(`${JSON.stringify(event)}\n`);
  };
  const live = req.body.progress === true ? { onFound: (found) => send({ found }), onText: send } : {};
  try {
    const answer = await withAiUsage({ accountId: req.admin.id, kind: 'chat', db }, async ({ usedToday, limit: effectiveLimit }) => {
      const chatLimit = effectiveLimit ?? limit;
      return { reply: await answerChat(chat, documents, live), limit: chatLimit, remaining: Math.max(0, chatLimit - usedToday - 1) };
    });
    if (!res.headersSent) return res.json(answer);
    send({ done: answer });
  } catch (err) {
    if (!res.headersSent) throw err;
    // Đã gửi mã 200 nên lỗi phải nằm trong nội dung.
    if (!(err instanceof AppError)) console.error('[server] Lỗi khi trả lời trò chuyện:', err);
    send(err instanceof AppError ? { error: err.message, status: err.status } : { error: 'Máy chủ gặp sự cố. Vui lòng thử lại sau.', status: 500 });
  }
  res.end();
});

app.get('/api/chat/passages', requireAdmin, playLimiter, async (req, res) => {
  const q = String(req.query?.q || '').replace(/\s+/g, ' ').trim();
  if (q.length < 2 || q.length > 150) throw new AppError(400, 'Từ khoá phải dài từ 2 đến 150 ký tự.');
  res.json({ passages: await lookUpBooks(q, await searchableDocuments(req.admin.id)) });
});

// Danh sách hình (không kèm ảnh) hiếm khi đổi, nên giữ lại để không đọc cả bảng cho từng câu hỏi.
const FIGURES_KEPT_MS = 10 * 60_000;
let keptFigures = { until: 0, rows: [] };

app.get('/api/chat/figures', requireAdmin, playLimiter, async (req, res) => {
  const names = [req.query?.q ?? []].flat().slice(0, 3).map((q) => String(q).replace(/\s+/g, ' ').trim()).filter((q) => q.length > 1 && q.length <= 100);
  if (!names.length) throw new AppError(400, 'Thiếu tên bộ phận cần xem hình.');
  if (Date.now() > keptFigures.until) keptFigures = { until: Date.now() + FIGURES_KEPT_MS, rows: await db.listBookFigures() };
  res.json({ figures: figuresNaming(keptFigures.rows, names) });
});

app.get('/api/chat/figures/:id', requireAdmin, playLimiter, async (req, res) => {
  const { id } = req.params;
  const image = UUID_RE.test(id) && (await db.getBookFigureImages([id])).get(id);
  if (!image) throw new AppError(404, 'Không tìm thấy hình này.');
  res.set('Cache-Control', 'private, max-age=604800').type('png').send(image);
});

// Tra cứu của mèo bác sĩ dùng được khi chưa đăng nhập, giống các file dữ liệu trong frontend/data.
app.get('/api/acupoints', playLimiter, (_req, res) => {
  res.set('Cache-Control', 'public, max-age=3600').json({ acupoints: ACUPOINTS, cunNote: CUN_NOTE });
});

app.get('/api/quizzes/:id/leads.csv', requireAdmin, loadQuiz, async (req, res) => {
  // Chỉ chủ quiz được tải danh sách người chơi; trả 404 để không lộ quiz của tài khoản khác.
  if (!isQuizOwner(req.quiz, req.admin.id)) throw new AppError(404, 'Không tìm thấy quiz.');
  const leads = await db.getLeads(req.quiz.id);
  // Chặn CSV/formula injection khi mở bằng Excel.
  const cell = (v) => {
    let s = v instanceof Date ? vietnamStamp(v) : String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const header = ['Họ tên', 'Điểm cao nhất', 'Số câu đúng', 'Thời gian (giây)', 'Số lượt chơi', 'Lần đầu', 'Lần cuối'];
  const lines = leads.map((l) =>
    [l.full_name, l.score, l.correct_count, l.completion_time, l.play_count, l.created_at, l.updated_at].map(cell).join(',')
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="leads-${req.quiz.id}.csv"`);
  res.send(`﻿${[header.map(cell).join(','), ...lines].join('\r\n')}`);
});

// ---------- Người chơi (công khai) ----------

app.get('/api/quizzes/:id', playLimiter, loadPlayQuiz, requirePlayableQuiz, (req, res) => {
  // Số mili giây còn lại thay cho mốc giờ: đồng hồ điện thoại có thể chạy sai.
  const endsInMs = req.quiz.ends_at ? Math.max(0, new Date(req.quiz.ends_at).getTime() - Date.now()) : null;
  res.json({ quiz: { ...toPublicQuiz(req.quiz), ...(endsInMs === null ? {} : { endsInMs }) } });
});

app.post('/api/quizzes/:id/attempts', playLimiter, loadPlayQuiz, requirePlayableQuiz, async (req, res) => {
  const attemptId = randomUUID();
  try {
    await db.createQuizAttempt({ attemptId, quizId: req.quiz.id });
  } catch (err) {
    // Quiz vừa bị xoá trong lúc bản nhớ tạm còn hạn.
    if (err?.code !== '23503') throw err;
    forgetQuiz(req.quiz.id);
    throw new AppError(404, 'Không tìm thấy quiz. Có thể đường dẫn đã sai hoặc quiz đã bị xoá.');
  }
  res.status(201).json({ attemptId });
});

const questionElapsedMs = (attempt) => Math.min(
  TIME_LIMIT_MS,
  Math.max(0, Math.round(Date.now() - new Date(attempt.question_started_at).getTime()))
);

const fiftyRemoved = (q, attemptId, index) => pickFiftyFiftyWrongIndices(q, `${attemptId}:${index}`);

// Quyền trợ giúp đã dùng, để tải lại trang thì câu đang mở vẫn đóng băng giờ hoặc vẫn gạch hai đáp án.
function publicBoosts({ freeze, shield, fifty } = {}, questions, attemptId) {
  return {
    ...(freeze ? { freeze } : {}),
    ...(shield ? { shield } : {}),
    ...(fifty ? { fifty: { ...fifty, removeIndices: fiftyRemoved(questions[fifty.index], attemptId, fifty.index) } } : {}),
  };
}

// Lượt chơi dở dang (F5 giữa chừng): trả câu đang chơi, thời gian đã trôi và kết quả các câu đã trả lời.
app.get('/api/quizzes/:id/attempts/:attemptId', playLimiter, loadPlayQuiz, async (req, res) => {
  const attemptId = normalizePlayId(req.params.attemptId);
  const attempt = attemptId ? await db.getQuizAttempt(attemptId, req.quiz.id) : null;
  if (!attempt) throw new AppError(404, 'Không tìm thấy lượt chơi.');
  const completed = Boolean(attempt.completed_at);
  const elapsedMs = completed ? 0 : questionElapsedMs(attempt);
  res.json({
    attempt: {
      attemptId,
      currentIndex: attempt.current_index,
      completed,
      elapsedMs,
      // Đã trả lời câu trước nhưng chưa bấm "Câu tiếp": trình duyệt gọi /next trước khi hiện câu này.
      waitingNext: !completed && attempt.current_index > 0 && !attempt.answers[attempt.current_index - 1]?.opened,
      answered: attempt.answers.map((a, i) => ({
        choice: a.choice,
        elapsedMs: a.elapsedMs,
        freeze: Boolean(a.freeze),
        shield: Boolean(a.shield),
        fifty: Boolean(a.fifty),
        correct: answerResult(req.quiz.questions[i], a.choice).correct,
      })),
      boosts: publicBoosts({
        ...(attempt.boosts || {}),
        ...(attempt.fifty_question_index !== null && attempt.fifty_question_index !== undefined
          ? { fifty: { index: attempt.fifty_question_index } }
          : {}),
      }, req.quiz.questions, attemptId),
    },
  });
});

const BOOST_NAMES = { freeze: 'Đóng băng giờ', shield: 'Giữ chuỗi', fifty: 'Chém 50% sai' };

// Ghi ngay lúc bấm, không đợi tới lúc trả lời: tải lại trang trước khi trả lời cũng không lấy lại được quyền đã dùng.
async function useBoost(req, boost) {
  if ((req.quiz.boosts_enabled ?? true) === false) {
    throw new AppError(403, 'Quiz này không cho phép sử dụng quyền trợ giúp.');
  }
  const attemptId = normalizePlayId(req.body?.attemptId);
  const index = Number(req.body?.questionIndex);
  const q = req.quiz.questions[index];
  if (!attemptId || !Number.isInteger(index) || !q) throw new AppError(400, 'Lượt chơi không hợp lệ.');
  if (boost === 'fifty' && inferQuestionType(q) !== 'single') {
    throw new AppError(400, 'Trợ giúp loại 50% đáp án sai không áp dụng cho câu hỏi Đúng/Sai hoặc Chọn nhiều đáp án.');
  }
  const attempt = await db.getQuizAttempt(attemptId, req.quiz.id);
  if (!attempt || attempt.completed_at || attempt.current_index !== index) {
    throw new AppError(409, 'Lượt chơi đã hết hạn hoặc câu hỏi không đúng thứ tự.');
  }
  if (boost === 'fifty') {
    const usedOnOther = (attempt.fifty_question_index !== null && attempt.fifty_question_index !== undefined && attempt.fifty_question_index !== index)
      || attempt.answers.some((a) => a?.fifty);
    if (usedOnOther) {
      throw new AppError(409, `Bạn đã dùng quyền ${BOOST_NAMES.fifty} trong lượt chơi này rồi.`);
    }
    const updated = await db.recordAttemptFifty({ attemptId, quizId: req.quiz.id, questionIndex: index });
    if (!updated) {
      const latest = await db.getQuizAttempt(attemptId, req.quiz.id);
      if (!latest || latest.completed_at || latest.current_index !== index) {
        throw new AppError(409, 'Lượt chơi đã hết hạn hoặc câu hỏi không đúng thứ tự.');
      }
      throw new AppError(409, `Bạn đã dùng quyền ${BOOST_NAMES.fifty} trong lượt chơi này rồi.`);
    }
    const boostsWithFifty = {
      ...(updated.boosts || {}),
      fifty: { index: updated.fifty_question_index ?? index },
    };
    return publicBoosts(boostsWithFifty, req.quiz.questions, attemptId);
  }
  const use = { index, ...(boost === 'freeze' ? { elapsedMs: questionElapsedMs(attempt) } : {}) };
  const boosts = attempt.answers.some((a) => a?.[boost]) ? {}
    : await db.recordAttemptBoost({ attemptId, quizId: req.quiz.id, questionIndex: index, boost, use });
  if (!boosts) throw new AppError(409, 'Lượt chơi đã hết hạn hoặc câu hỏi không đúng thứ tự.');
  // Gọi lại cho đúng câu đã dùng (mất mạng giữa chừng) thì trả như lần đầu.
  if (boosts[boost]?.index !== index) throw new AppError(409, `Bạn đã dùng quyền ${BOOST_NAMES[boost]} trong lượt chơi này rồi.`);
  return publicBoosts(boosts, req.quiz.questions, attemptId);
}

app.post('/api/quizzes/:id/boost-fifty', playLimiter, loadPlayQuiz, requirePlayableQuiz, async (req, res) => {
  const { fifty } = await useBoost(req, 'fifty');
  res.json({ removeIndices: fifty.removeIndices });
});

app.post('/api/quizzes/:id/boost', playLimiter, loadPlayQuiz, requirePlayableQuiz, async (req, res) => {
  const { boost } = req.body || {};
  if (boost !== 'freeze' && boost !== 'shield') throw new AppError(400, 'Quyền trợ giúp không hợp lệ.');
  res.json({ boosts: await useBoost(req, boost) });
});

app.post('/api/quizzes/:id/check', playLimiter, loadPlayQuiz, requirePlayableQuiz, async (req, res) => {
  const attemptId = normalizePlayId(req.body?.attemptId);
  const index = Number(req.body?.questionIndex);
  const q = req.quiz.questions[index];
  if (!attemptId || !Number.isInteger(index) || !q) throw new AppError(400, 'Lượt chơi không hợp lệ.');
  const choice = normalizeChoice(q, req.body?.choice);
  const attempt = await db.getQuizAttempt(attemptId, req.quiz.id);
  if (!attempt) throw new AppError(409, 'Lượt chơi đã hết hạn hoặc câu hỏi không đúng thứ tự.');
  // Gửi lại câu đã ghi nhận (mất mạng, bấm "Thử lại"): trả kết quả đã lưu, không ghi lần hai.
  const recorded = attempt.answers[index];
  if (recorded) return res.json({ ...answerResult(q, recorded.choice), elapsedMs: recorded.elapsedMs, replayed: true });
  if (attempt.completed_at || attempt.current_index !== index) {
    throw new AppError(409, 'Lượt chơi đã hết hạn hoặc câu hỏi không đúng thứ tự.');
  }
  const completed = index === req.quiz.questions.length - 1;
  const elapsedMs = questionElapsedMs(attempt);
  const allowBoosts = Boolean(req.quiz.boosts_enabled ?? true);
  // Quyền đã ghi lúc bấm thì theo bản ghi đó; lời báo lúc bấm bị mất thì theo cờ gửi kèm đáp án.
  const usedHere = (boost) => {
    if (!allowBoosts || attempt.answers.some((a) => a?.[boost])) return false;
    if (boost === 'fifty' && attempt.fifty_question_index !== null && attempt.fifty_question_index !== undefined) {
      return attempt.fifty_question_index === index;
    }
    return attempt.boosts?.[boost] ? attempt.boosts[boost].index === index : Boolean(req.body?.[boost]);
  };
  const freeze = usedHere('freeze');
  const shield = usedHere('shield');
  const fifty = usedHere('fifty') && inferQuestionType(q) === 'single';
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
    if (raced) return res.json({ ...answerResult(q, raced.choice), elapsedMs: raced.elapsedMs, replayed: true });
    throw new AppError(409, 'Lượt chơi đã hết hạn hoặc đã được gửi.');
  }
  // Thời gian chính thức của câu, để điểm trên màn chơi khớp điểm cuối dù mạng chậm.
  res.json({ ...answerResult(q, choice), elapsedMs });
});

// Người chơi bấm "Câu tiếp": đồng hồ của câu questionIndex bắt đầu từ đây. Gọi lại thì trả thời gian đã trôi, không đặt lại đồng hồ.
app.post('/api/quizzes/:id/next', playLimiter, loadPlayQuiz, requirePlayableQuiz, async (req, res) => {
  const attemptId = normalizePlayId(req.body?.attemptId);
  const index = Number(req.body?.questionIndex);
  if (!attemptId || !Number.isInteger(index) || index < 1 || !req.quiz.questions[index]) {
    throw new AppError(400, 'Lượt chơi không hợp lệ.');
  }
  const opened = await db.openNextQuestion({ attemptId, quizId: req.quiz.id, questionIndex: index });
  if (opened) return res.json({ elapsedMs: 0 });
  const attempt = await db.getQuizAttempt(attemptId, req.quiz.id);
  if (!attempt || attempt.completed_at || attempt.current_index !== index) {
    throw new AppError(409, 'Lượt chơi đã hết hạn hoặc câu hỏi không đúng thứ tự.');
  }
  res.json({ elapsedMs: questionElapsedMs(attempt) });
});

// Quiz hết giờ khi đang làm dở: bài được nộp luôn, câu chưa trả lời tính là bỏ trống. Gọi lại với lượt đã xong thì không đổi gì.
// Trả kèm quiz vì lúc này GET /api/quizzes/:id đã bị chặn, mà màn kết quả cần tên và số câu.
app.post('/api/quizzes/:id/finish', playLimiter, loadPlayQuiz, async (req, res) => {
  const attemptId = normalizePlayId(req.body?.attemptId);
  if (!attemptId) throw new AppError(400, 'Thiếu mã lượt chơi.');
  // Lần đọc sau chỉ cần khi câu đang trả lời được ghi đúng lúc này.
  for (let turn = 0; turn < 3; turn += 1) {
    const attempt = await db.getQuizAttempt(attemptId, req.quiz.id);
    if (!attempt) throw new AppError(404, 'Không tìm thấy lượt chơi.');
    if (!attempt.completed_at) {
      if (getQuizAvailability(req.quiz).state !== 'expired') throw new AppError(409, 'Quiz chưa hết giờ, bạn làm tiếp nhé.');
      const blanks = req.quiz.questions.slice(attempt.current_index).map(() => ({ choice: null, elapsedMs: TIME_LIMIT_MS }));
      if (!await db.finishAttempt({ attemptId, quizId: req.quiz.id, questionIndex: attempt.current_index, blanks })) continue;
    }
    return res.json({ quiz: toPublicQuiz(req.quiz) });
  }
  throw new AppError(409, 'Chưa nộp được bài, bạn thử lại nhé.');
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

app.post('/api/quizzes/:id/preview-score', playLimiter, loadPlayQuiz, async (req, res) => {
  const { attemptId, result } = await getCompletedAttempt(req);
  const [{ rank, total }] = await Promise.all([
    db.getRank(req.quiz.id, result.score, result.completionTime),
    countPlay(req.quiz.id, attemptId, result),
  ]);
  // Người đã có tên trên bảng (trình duyệt báo returning) không được tính thêm lần nữa.
  const returning = req.body?.returning === true;
  res.json({ ...result, rank, totalPlayers: returning ? Math.max(total, rank) : total + 1 });
});

app.post('/api/quizzes/:id/leads', leadLimiter, loadPlayQuiz, async (req, res) => {
  const fullName = normalizeName(req.body?.fullName);
  const player = playerKey(req.quiz.id, req.body?.playerId);
  const { attemptId, result } = await getCompletedAttempt(req);
  await countPlay(req.quiz.id, attemptId, result);
  const best = await db.submitAttemptLead({ attemptId, quizId: req.quiz.id, fullName, player, ...result });
  const { rank, total } = await db.getRank(req.quiz.id, best.score, best.completion_time);
  res.status(201).json({
    current: result,
    best: { score: best.score, correctCount: best.correct_count, completionTime: best.completion_time },
    playCount: best.play_count,
    rank,
    totalPlayers: total,
  });
});

app.get('/api/quizzes/:id/leaderboard', playLimiter, loadPlayQuiz, async (req, res) => {
  const player = req.query.player ? playerKey(req.quiz.id, req.query.player) : null;
  const rows = await db.getLeaderboard(req.quiz.id);
  res.json({
    // Đủ để xem bảng của quiz đã hết hạn, vì lúc đó GET /api/quizzes/:id trả 403.
    quiz: {
      id: req.quiz.id, title: req.quiz.title, questionCount: req.quiz.questions.length,
      endedAt: getQuizAvailability(req.quiz).state === 'expired' ? new Date(req.quiz.ends_at).toISOString() : null,
    },
    leaderboard: rows.map((r, i) => ({
      rank: i + 1,
      fullName: r.full_name,
      isYou: r.player === player,
      score: r.score,
      correctCount: r.correct_count,
      completionTime: r.completion_time,
    })),
    updatedAt: new Date().toISOString(),
  });
});

app.use('/api', (_req, _res, next) => next(new AppError(404, 'Không tìm thấy API.')));

// ---------- Frontend tĩnh ----------

app.use(staticFiles(FRONTEND_DIR));
app.get('/{*splat}', indexPage(FRONTEND_DIR));

// ---------- Xử lý lỗi ----------

app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Dữ liệu gửi lên không đúng định dạng JSON.' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Dữ liệu gửi lên quá lớn.' });
  if (err instanceof AppError) return res.status(err.status).json({ error: err.message });
  console.error('[server] Lỗi không mong muốn:', err);
  res.status(500).json({ error: 'Máy chủ gặp sự cố. Vui lòng thử lại sau.' });
});

app.locals.ensureTodayDailyQuiz = ensureTodayDailyQuiz;
app.locals.currentDailyWindow = currentDailyWindow;
app.locals.dailyQuizEnabled = DAILY_QUIZ_ENABLED;
return app;
}

export const app = createApp();
export default app;

export function startServer(targetApp = app) {
  let dailyBootTimer = null;
  let dailyRolloverTimer = null;

  // Lịch hằng ngày lúc 06:00 GMT+7 khi máy chủ chạy liên tục. Trên Vercel máy chủ có lúc ngủ nên dùng `crons` trong vercel.json.
  function scheduleNextDailyRollover() {
    clearTimeout(dailyRolloverTimer);
    if (!targetApp.locals.dailyQuizEnabled) return;
    const win = targetApp.locals.currentDailyWindow();
    // Cộng thêm 1,5 giây để chắc chắn đã bước qua mốc 06:00:00 GMT+7.
    const delayMs = win.msUntilNextRollover + 1_500;
    dailyRolloverTimer = setTimeout(async () => {
      try {
        await targetApp.locals.ensureTodayDailyQuiz({ force: true });
      } catch (err) {
        console.error('[dailyQuiz] Lỗi lịch tạo hằng ngày:', err.message);
      } finally {
        scheduleNextDailyRollover();
      }
    }, delayMs);
    dailyRolloverTimer.unref?.();
  }

  const server = targetApp.listen(PORT, () => {
    console.log(`MedFai đang chạy tại http://localhost:${PORT}`);
    if (!defaultDb.isDbConfigured()) console.warn('  ⚠ Thiếu DATABASE_URL — chưa thể lưu quiz/lead.');
    const aiStatus = getAiGenerationStatus();
    if (!aiStatus.ok) {
      const missing = aiStatus.provider === 'motapis' ? 'MOTAPIS_API_KEY' : 'GEMINI_API_KEY';
      console.warn(`  ⚠ Thiếu ${missing} — tính năng AI tạo quiz bị tắt.`);
    }
    if (!process.env.PINECONE_API_KEY || !process.env.PINECONE_INDEX) console.warn('  ⚠ Thiếu cấu hình Pinecone — AI sẽ chạy không có RAG.');
    if (!isGoogleAuthConfigured()) console.warn('  ⚠ Thiếu GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET — đăng nhập Google chưa bật.');
    if (!isResendConfigured()) console.warn('  ⚠ Thiếu RESEND_API_KEY / EMAIL_FROM — gửi mã OTP email và quên mật khẩu chưa bật.');
    if (!String(process.env.CRON_SECRET || '').trim()) console.warn('  ⚠ Thiếu CRON_SECRET — endpoint /api/cron/daily-quiz đang tạm tắt.');
    if (process.env.NODE_ENV === 'production' && !String(process.env.APP_BASE_URL || '').trim()) {
      console.warn('  ⚠ Thiếu APP_BASE_URL trong môi trường production — đăng nhập Google sẽ trả 503.');
    }
    try {
      const policy = readAiPolicy();
      if (policy.dailyBudgetVnd !== null && (policy.inputPrice === null || policy.outputPrice === null)) {
        console.warn('  ⚠ Đã đặt AI_DAILY_BUDGET_VND nhưng thiếu AI_PRICE_INPUT_VND / AI_PRICE_OUTPUT_VND — chưa tính được chi phí nên trần chi tiêu không có tác dụng.');
      }
    } catch (err) {
      console.warn(`  ⚠ ${err.message}`);
    }
    if (targetApp.locals.dailyQuizEnabled && defaultDb.isDbConfigured() && aiStatus.ok) {
      dailyBootTimer = setTimeout(() => { targetApp.locals.ensureTodayDailyQuiz().catch(() => {}); }, 3_000);
      dailyBootTimer.unref?.();
      scheduleNextDailyRollover();
    }
  });

  async function shutdown() {
    clearTimeout(dailyBootTimer);
    clearTimeout(dailyRolloverTimer);
    server.close();
    await defaultDb.closeDb();
    process.exit(0);
  }
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  return server;
}

const entryPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const currentPath = fileURLToPath(import.meta.url);
const isDirectRun = Boolean(entryPath) && (
  process.platform === 'win32'
    ? entryPath.toLowerCase() === currentPath.toLowerCase()
    : entryPath === currentPath
);
if (isDirectRun && !process.env.VERCEL) {
  startServer(app);
}
