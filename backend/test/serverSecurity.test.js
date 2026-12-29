import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createApp } from '../server.js';
import { pgSslConfig } from '../db.js';
import { AppError } from '../errors.js';

function sampleQuestions() {
  return [
    { questionType: 'single', question: 'Động mạch chủ xuất phát từ ngăn tim nào?', options: ['Tâm thất trái', 'Tâm thất phải', 'Tâm nhĩ trái', 'Tâm nhĩ phải'], correctIndex: 0, explanation: 'Tâm thất trái bơm máu vào động mạch chủ.' },
    { questionType: 'single', question: 'Xương đùi thuộc vùng nào của cơ thể?', options: ['Chi trên', 'Chi dưới', 'Đầu mặt', 'Lồng ngực'], correctIndex: 1, explanation: 'Xương đùi là xương dài nhất ở chi dưới.' },
    { questionType: 'boolean', question: 'Tĩnh mạch phổi dẫn máu giàu oxy về tâm nhĩ trái.', options: ['Đúng', 'Sai'], correctIndex: 0, explanation: 'Bốn tĩnh mạch phổi đổ máu giàu oxy về tâm nhĩ trái.' },
  ];
}

// Mô phỏng tầng db.js trong bộ nhớ kèm khoá tuần tự (tương đương pg_advisory_xact_lock / FOR UPDATE)
// để kiểm thử tích hợp HTTP cho các route bảo mật trong server.js mà không cần kết nối Neon ở CI.
function createMemoryDb() {
  const accounts = new Map();
  const sessions = new Map();
  const quizzes = new Map();
  const attempts = new Map();
  const leads = new Map(); // `${quizId}:${player}` -> row
  const challenges = [];
  const plays = new Set();
  const locks = new Map();
  const knowledgeDocs = new Map();
  const knowledgeChunks = new Map(); // docId -> chunks[]
  const knowledgeUploads = new Map();
  const knowledgeUploadParts = new Map(); // `${uploadId}:${index}` -> Buffer
  const aiUsage = [];
  let forceEmailConflictOnce = false;
  let forcedCreateConflict = null;
  let createAccountCalls = 0;

  async function withLock(key, fn) {
    const prev = locks.get(key) || Promise.resolve();
    let release;
    const next = new Promise((resolve) => { release = resolve; });
    locks.set(key, prev.then(() => next));
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }

  const dailyId = randomUUID();
  quizzes.set(dailyId, {
    id: dailyId,
    owner_id: null,
    title: 'Daily Quiz #1 — Giải phẫu tim',
    topic: 'Giải phẫu tim',
    hashtags: '#DailyQuiz',
    category: 'giai-phau',
    is_public: true,
    daily_date: '2026-12-25',
    daily_number: 1,
    source: 'ai',
    questions: sampleQuestions(),
    rag_used: false,
    streak_bonus: true,
    boosts_enabled: true,
    status: 'published',
    starts_at: null,
    ends_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });

  const db = {
    dailyId,
    setForceEmailConflictOnce() { forceEmailConflictOnce = true; },
    // Giữ lỗi 23505 liên tục cho tới khi xoá, mô phỏng đúng race condition khi bản ghi cạnh tranh đã commit vào DB.
    setForceCreateConflict(constraint) { forcedCreateConflict = constraint === null ? null : { constraint }; },
    getCreateAccountCalls() { return createAccountCalls; },
    resetCreateAccountCalls() { createAccountCalls = 0; },
    setAccountActive(id, isActive) {
      const acc = accounts.get(id);
      if (acc) acc.is_active = Boolean(isActive);
    },
    isDbConfigured: () => true,
    async checkDb() { return { ok: true }; },
    async deleteExpiredAdminSessions() {},
    async deleteExpiredAuthChallenges() {},
    async listAccountIdentities() { return []; },
    async findAccountIdentity() { return null; },
    async linkAccountIdentity() { return null; },
    async getAdminAccountByIdentifier(identifier) {
      const id = identifier.toLowerCase();
      for (const acc of accounts.values()) {
        if (acc.username.toLowerCase() === id || acc.email?.toLowerCase() === id) return acc;
      }
      return null;
    },
    async getAdminAccountById(id) {
      return accounts.get(id) || null;
    },
    async getAdminAccountByEmail(email) {
      const target = email.toLowerCase();
      for (const acc of accounts.values()) {
        if (acc.email?.toLowerCase() === target) return acc;
      }
      return null;
    },
    async createAdminAccount({ username, email = null, emailVerifiedAt = null, displayName, avatarUrl = null, passwordHash = null }) {
      createAccountCalls += 1;
      if (forcedCreateConflict) {
        throw Object.assign(new AppError(500, 'Lỗi cơ sở dữ liệu.'), {
          code: '23505',
          constraint: forcedCreateConflict.constraint,
        });
      }
      for (const acc of accounts.values()) {
        if (email && acc.email?.toLowerCase() === email.toLowerCase()) {
          throw Object.assign(new AppError(500, 'Lỗi cơ sở dữ liệu.'), {
            code: '23505',
            constraint: 'uq_admin_accounts_email',
          });
        }
        if (acc.username.toLowerCase() === username.toLowerCase()) {
          throw Object.assign(new AppError(500, 'Lỗi cơ sở dữ liệu.'), {
            code: '23505',
            constraint: 'admin_accounts_username_key',
          });
        }
      }
      const acc = {
        id: randomUUID(),
        username,
        email,
        email_verified_at: emailVerifiedAt,
        display_name: displayName,
        avatar_url: avatarUrl,
        password_hash: passwordHash,
        has_password: Boolean(passwordHash),
        is_active: true,
        created_at: new Date().toISOString(),
      };
      accounts.set(acc.id, acc);
      return acc;
    },
    async updateAdminAccountPassword(accountId, passwordHash) {
      const acc = accounts.get(accountId);
      if (!acc) return null;
      acc.password_hash = passwordHash;
      acc.has_password = Boolean(passwordHash);
      return { id: acc.id };
    },
    async deleteAllAdminSessions(accountId) {
      for (const [tokenHash, session] of sessions.entries()) {
        if (session.account_id === accountId) sessions.delete(tokenHash);
      }
    },
    async updateAdminAccountEmail(accountId, email, emailVerifiedAt) {
      if (forceEmailConflictOnce) {
        forceEmailConflictOnce = false;
        throw Object.assign(new AppError(500, 'Lỗi cơ sở dữ liệu.'), { code: '23505' });
      }
      const acc = accounts.get(accountId);
      if (!acc) return null;
      acc.email = email;
      acc.email_verified_at = emailVerifiedAt;
      return acc;
    },
    async secureVerifiedAccount(accountId) {
      const acc = accounts.get(accountId);
      if (!acc) return null;
      acc.email_verified_at = new Date();
      acc.password_hash = null;
      acc.has_password = false;
      return acc;
    },
    async createAdminSession({ accountId, tokenHash, expiresAt }) {
      const row = { id: randomUUID(), account_id: accountId, token_hash: tokenHash, expires_at: expiresAt };
      sessions.set(tokenHash, row);
      return row;
    },
    async getAdminSessionAccount(tokenHash) {
      const session = sessions.get(tokenHash);
      if (!session || new Date(session.expires_at).getTime() <= Date.now()) return null;
      const acc = accounts.get(session.account_id);
      if (!acc || !acc.is_active) return null;
      return { ...acc, session_expires_at: session.expires_at };
    },
    async extendAdminSession(tokenHash, expiresAt) {
      const session = sessions.get(tokenHash);
      if (session) session.expires_at = expiresAt;
    },
    async deleteAdminSession(tokenHash) {
      sessions.delete(tokenHash);
    },
    async createAuthChallengeWithCooldown({ id, purpose, email, accountId = null, codeHash, expiresAt, cooldownMs }) {
      const cleanEmail = email.toLowerCase();
      return withLock(`otp:${purpose}:${cleanEmail}`, async () => {
        await new Promise((r) => setTimeout(r, 15));
        const latest = [...challenges].reverse().find((c) => c.purpose === purpose && c.email === cleanEmail);
        if (latest && !latest.consumed_at) {
          const elapsed = Date.now() - latest.created_at.getTime();
          if (elapsed < cooldownMs) {
            return { ok: false, waitSec: Math.ceil((cooldownMs - elapsed) / 1000) };
          }
        }
        const row = {
          id, purpose, email: cleanEmail, account_id: accountId, code_hash: codeHash,
          attempts: 0, expires_at: expiresAt, consumed_at: null, created_at: new Date(),
        };
        challenges.push(row);
        return { ok: true, challenge: row };
      });
    },
    async verifyAndConsumeAuthChallenge({ purpose, email, code, maxAttempts, expectedAccountId = null, verifyCode }) {
      const cleanEmail = email.toLowerCase();
      return withLock(`otp:${purpose}:${cleanEmail}`, async () => {
        await new Promise((r) => setTimeout(r, 15));
        const challenge = [...challenges].reverse().find((c) => c.purpose === purpose && c.email === cleanEmail);
        if (!challenge || challenge.consumed_at || new Date(challenge.expires_at).getTime() <= Date.now()) {
          return { ok: false, reason: 'expired' };
        }
        if (expectedAccountId && challenge.account_id !== expectedAccountId) {
          return { ok: false, reason: 'account_mismatch' };
        }
        if (challenge.attempts >= maxAttempts) {
          return { ok: false, reason: 'too_many_attempts', attempts: challenge.attempts };
        }
        if (!verifyCode(challenge.id, code, challenge.code_hash)) {
          challenge.attempts += 1;
          return {
            ok: false,
            reason: challenge.attempts >= maxAttempts ? 'too_many_attempts' : 'invalid_code',
            attempts: challenge.attempts,
          };
        }
        challenge.consumed_at = new Date();
        return { ok: true, challenge };
      });
    },
    async consumeAuthChallenge(id) {
      const found = challenges.find((c) => c.id === id && !c.consumed_at);
      if (!found) return false;
      found.consumed_at = new Date();
      return true;
    },
    async createQuiz({ ownerId, title, topic, hashtags = null, category = null, isPublic = true, source, questions, ragUsed = false, streakBonus = true, boostsEnabled = true, status = 'draft', startsAt = null, endsAt = null }) {
      const quiz = {
        id: randomUUID(),
        owner_id: ownerId,
        title,
        topic: topic || null,
        hashtags,
        category,
        is_public: Boolean(isPublic),
        daily_date: null,
        daily_number: null,
        source,
        questions,
        rag_used: ragUsed,
        streak_bonus: Boolean(streakBonus),
        boosts_enabled: Boolean(boostsEnabled),
        status,
        starts_at: startsAt,
        ends_at: endsAt,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      quizzes.set(quiz.id, quiz);
      return quiz;
    },
    async getQuiz(id) {
      return quizzes.get(id) || null;
    },
    async updateQuiz({ id, ownerId, title, topic, hashtags, category, isPublic, questions, streakBonus, boostsEnabled, status, startsAt, endsAt }) {
      const q = quizzes.get(id);
      if (!q || q.owner_id !== ownerId) return null;
      Object.assign(q, {
        title, topic, hashtags, category, is_public: Boolean(isPublic), questions,
        streak_bonus: Boolean(streakBonus), boosts_enabled: Boolean(boostsEnabled),
        status, starts_at: startsAt, ends_at: endsAt, updated_at: new Date().toISOString(),
      });
      return q;
    },
    async deleteQuiz(id, ownerId) {
      const q = quizzes.get(id);
      if (!q || q.owner_id !== ownerId) return false;
      quizzes.delete(id);
      return true;
    },
    async getLeaderboard() { return []; },
    async getLeads(quizId) {
      return [...leads.values()].filter((l) => l.quiz_id === quizId);
    },
    async createQuizAttempt({ attemptId, quizId }) {
      const row = {
        id: attemptId,
        quiz_id: quizId,
        current_index: 0,
        answers: [],
        question_started_at: new Date(),
        completed_at: null,
        lead_submitted_at: null,
        lead_player: null,
        boosts: {},
        fifty_question_index: null,
      };
      attempts.set(attemptId, row);
      return row;
    },
    async getQuizAttempt(attemptId, quizId) {
      const row = attempts.get(attemptId);
      return row && row.quiz_id === quizId ? row : null;
    },
    async recordAttemptBoost({ attemptId, quizId, questionIndex, boost, use }) {
      const row = attempts.get(attemptId);
      if (!row || row.quiz_id !== quizId || row.current_index !== questionIndex || row.completed_at) return null;
      row.boosts = { [boost]: use, ...row.boosts };
      return row.boosts;
    },
    async recordAttemptFifty({ attemptId, quizId, questionIndex }) {
      const row = attempts.get(attemptId);
      if (!row || row.quiz_id !== quizId || row.current_index !== questionIndex || row.completed_at) return null;
      if (row.fifty_question_index !== null && row.fifty_question_index !== questionIndex) return null;
      row.fifty_question_index = questionIndex;
      row.boosts = { fifty: { index: questionIndex }, ...row.boosts };
      return { boosts: row.boosts, fifty_question_index: row.fifty_question_index };
    },
    async recordAttemptAnswer({ attemptId, quizId, questionIndex, answer, completed, nextDelayMs = 0 }) {
      const row = attempts.get(attemptId);
      if (!row || row.quiz_id !== quizId || row.current_index !== questionIndex || row.completed_at) return null;
      row.answers = [...row.answers, answer];
      row.current_index = questionIndex + 1;
      if (completed) row.completed_at = new Date();
      else row.question_started_at = new Date(Date.now() + nextDelayMs);
      return row;
    },
    async finishAttempt({ attemptId, quizId, questionIndex, blanks }) {
      const row = attempts.get(attemptId);
      if (!row || row.quiz_id !== quizId || row.current_index !== questionIndex || row.completed_at) return null;
      row.answers = [...row.answers, ...blanks];
      row.current_index += blanks.length;
      row.completed_at = new Date();
      return row;
    },
    async openNextQuestion({ attemptId, quizId, questionIndex }) {
      const row = attempts.get(attemptId);
      if (!row || row.quiz_id !== quizId || row.current_index !== questionIndex || row.completed_at) return null;
      if (row.answers[questionIndex - 1].opened) return null;
      row.answers[questionIndex - 1].opened = true;
      row.question_started_at = new Date();
      return row;
    },
    async recordPlay({ playId }) {
      plays.add(playId);
    },
    async submitAttemptLead({ attemptId, quizId, fullName, player, score, correctCount, completionTime }) {
      return withLock(`attempt:${attemptId}`, async () => {
        await new Promise((r) => setTimeout(r, 15));
        const attempt = attempts.get(attemptId);
        if (!attempt || attempt.quiz_id !== quizId || !attempt.completed_at) {
          throw new AppError(409, 'Lượt chơi chưa hoàn tất hoặc không hợp lệ.');
        }
        const key = `${quizId}:${player}`;
        if (!attempt.lead_submitted_at) {
          attempt.lead_submitted_at = new Date();
          attempt.lead_player = player;
          const prev = leads.get(key);
          if (!prev) {
            const created = {
              quiz_id: quizId, full_name: fullName, phone: player,
              score, correct_count: correctCount, completion_time: completionTime,
              play_count: 1, created_at: new Date(), updated_at: new Date(),
            };
            leads.set(key, created);
            return created;
          }
          const better = score > prev.score || (score === prev.score && completionTime < prev.completion_time);
          prev.full_name = fullName;
          prev.play_count += 1;
          prev.updated_at = new Date();
          if (better) {
            prev.score = score;
            prev.correct_count = correctCount;
            prev.completion_time = completionTime;
          }
          return prev;
        }
        if (attempt.lead_player !== player) {
          throw new AppError(409, 'Lượt chơi này đã được lưu điểm cho người chơi khác.');
        }
        const existing = leads.get(key);
        if (!existing) throw new AppError(409, 'Lượt chơi này đã được lưu điểm trước đó.');
        return existing;
      });
    },
    async getRank(quizId, score, completionTime) {
      const list = [...leads.values()].filter((l) => l.quiz_id === quizId);
      const betterCount = list.filter((l) => l.score > score || (l.score === score && l.completion_time < completionTime)).length;
      return { rank: betterCount + 1, total: list.length };
    },
    getAiUsageRows() { return aiUsage; },
    async listAskedQuestions() { return []; },
    async listKnowledgeDocuments(ownerId) {
      return [...knowledgeDocs.values()].filter((d) => d.scope === 'private' && d.owner_id === ownerId);
    },
    async listSharedKnowledgeDocuments() {
      return [...knowledgeDocs.values()].filter((d) => d.scope === 'shared');
    },
    async listSearchableDocuments(ownerId) {
      return [...knowledgeDocs.values()]
        .filter((d) => d.scope === 'shared' || d.owner_id === ownerId)
        .map((d) => ({ ...d, shared: d.scope === 'shared', embedded: (d.embedded_count ?? d.chunk_count) > 0 }));
    },
    async sumKnowledgeChars(ownerId) {
      return [...knowledgeDocs.values()].filter((d) => d.scope === 'private' && d.owner_id === ownerId)
        .reduce((sum, d) => sum + d.char_count, 0);
    },
    async createKnowledgeDocument({ id, ownerId, scope, title, sourceType, sourceName, charCount, pageCount, vectorNamespace, chunks }) {
      const doc = {
        id, owner_id: ownerId, scope, title, source_type: sourceType, source_name: sourceName || null,
        char_count: charCount, page_count: pageCount, vector_namespace: vectorNamespace,
        chunk_count: chunks.length, embedded_count: 0, created_at: new Date().toISOString(),
      };
      knowledgeDocs.set(id, doc);
      knowledgeChunks.set(id, chunks);
      return doc;
    },
    async getKnowledgeDocument(id, ownerId, canManageShared = false) {
      const d = knowledgeDocs.get(id);
      if (!d) return null;
      if ((d.scope === 'private' && d.owner_id === ownerId) || (d.scope === 'shared' && canManageShared)) return d;
      return null;
    },
    async getKnowledgeChunks(documentId, from, limit) {
      return (knowledgeChunks.get(documentId) || []).slice(from, from + limit);
    },
    async advanceKnowledgeDocument(id, embeddedCount) {
      const d = knowledgeDocs.get(id);
      if (!d) return null;
      d.embedded_count = Math.max(d.embedded_count, embeddedCount);
      return d;
    },
    async deleteKnowledgeDocument(id) {
      knowledgeDocs.delete(id);
      knowledgeChunks.delete(id);
    },
    async createKnowledgeUpload({ ownerId, fileName, byteSize }) {
      const id = randomUUID();
      knowledgeUploads.set(id, { id, owner_id: ownerId, file_name: fileName, byte_size: byteSize });
      return id;
    },
    async getKnowledgeUpload(id, ownerId) {
      const u = knowledgeUploads.get(id);
      return u && u.owner_id === ownerId ? u : null;
    },
    async saveKnowledgeUploadPart(uploadId, partIndex, data) {
      knowledgeUploadParts.set(`${uploadId}:${partIndex}`, data);
    },
    async readKnowledgeUpload(uploadId) {
      const entries = [...knowledgeUploadParts.entries()]
        .filter(([k]) => k.startsWith(`${uploadId}:`))
        .sort((a, b) => Number(a[0].split(':')[1]) - Number(b[0].split(':')[1]));
      return Buffer.concat(entries.map(([, buf]) => buf));
    },
    async deleteKnowledgeUpload(uploadId) {
      knowledgeUploads.delete(uploadId);
      for (const k of [...knowledgeUploadParts.keys()]) {
        if (k.startsWith(`${uploadId}:`)) knowledgeUploadParts.delete(k);
      }
    },
    async findSharedPassage() { return null; },
    async startAiUsage({ accountId, kind, policy, since }) {
      return withLock(`ai:${accountId || 'system'}`, async () => {
        const spent = aiUsage
          .filter((r) => new Date(r.created_at).getTime() >= since.day.getTime() && r.cost_vnd !== null)
          .reduce((s, r) => s + Number(r.cost_vnd || 0), 0);
        if (policy.dailyBudgetVnd !== null && spent >= policy.dailyBudgetVnd) {
          throw new AppError(429, 'AI đã dùng hết ngân sách hôm nay. Vui lòng thử lại vào ngày mai.');
        }
        let usedToday = 0;
        let effectiveLimit = null;
        if (accountId) {
          const acc = accounts.get(accountId);
          const verified = Boolean(acc?.email_verified_at);
          if (!verified && policy.requireEmailVerified) {
            throw new AppError(403, 'Vui lòng xác minh email của tài khoản trước khi sử dụng tính năng AI.');
          }
          const matching = aiUsage.filter((r) => r.account_id === accountId && r.kind === kind
            && new Date(r.created_at).getTime() >= since.month.getTime()
            && (r.status === 'ok' || r.status === 'running'));
          const running = matching.filter((r) => r.status === 'running').length;
          const today = matching.filter((r) => new Date(r.created_at).getTime() >= since.day.getTime()).length;
          const month = matching.length;
          if (kind === 'generate_quiz') {
            if (policy.blockParallel && running > 0) {
              throw new AppError(409, 'AI đang soạn một quiz khác cho tài khoản này. Vui lòng đợi quiz đó xong rồi tạo tiếp.');
            }
            if (policy.limitsEnabled) {
              const unverifiedCap = policy.unverifiedDailyLimit ?? 1;
              effectiveLimit = verified
                ? policy.dailyLimit
                : (policy.dailyLimit === null ? unverifiedCap : Math.min(policy.dailyLimit, unverifiedCap));
              if (effectiveLimit !== null && today >= effectiveLimit) {
                throw new AppError(429, `Bạn đã dùng hết ${effectiveLimit} lượt tạo quiz bằng AI hôm nay.`);
              }
              if (policy.monthlyLimit !== null && month >= policy.monthlyLimit) {
                throw new AppError(429, `Bạn đã dùng hết ${policy.monthlyLimit} lượt tạo quiz bằng AI tháng này.`);
              }
            } else if (!verified) {
              effectiveLimit = policy.unverifiedDailyLimit ?? 1;
              if (today >= effectiveLimit) {
                throw new AppError(429, `Tài khoản chưa xác minh email chỉ được tạo tối đa ${effectiveLimit} quiz AI mỗi ngày.`);
              }
            }
          }
          if (kind === 'ingest_document' && !verified) {
            effectiveLimit = policy.unverifiedDailyLimit ?? 1;
            if (today >= effectiveLimit) {
              throw new AppError(429, `Tài khoản chưa xác minh email chỉ được nạp tối đa ${effectiveLimit} tài liệu mỗi ngày.`);
            }
          }
          if (kind === 'chat') {
            if (running > 0) throw new AppError(409, 'Mình đang trả lời câu trước. Bạn đợi một chút nhé.');
            const unverifiedChat = policy.unverifiedChatDailyLimit ?? 5;
            effectiveLimit = verified
              ? policy.chatDailyLimit
              : (policy.chatDailyLimit === 0 ? 0 : Math.min(policy.chatDailyLimit, unverifiedChat));
            if (today >= effectiveLimit) {
              throw new AppError(429, `Đã hết ${effectiveLimit} lượt hỏi AI hôm nay.`);
            }
          }
          usedToday = today;
        }
        const row = {
          id: aiUsage.length + 1, account_id: accountId, kind, status: 'running',
          model: null, input_tokens: null, output_tokens: null, cost_vnd: null,
          created_at: new Date(), finished_at: null,
        };
        aiUsage.push(row);
        return { id: row.id, spentToday: spent, usedToday, limit: effectiveLimit };
      });
    },
    async finishAiUsage({ id, status, model, inputTokens, outputTokens, costVnd }) {
      const row = aiUsage.find((r) => r.id === id);
      if (row) Object.assign(row, { status, model, input_tokens: inputTokens, output_tokens: outputTokens, cost_vnd: costVnd, finished_at: new Date() });
    },
  };

  return db;
}

function startTestServer(t, options = {}) {
  const db = options.db || createMemoryDb();
  const sentEmails = [];
  const app = createApp({
    db,
    sendAuthCodeEmail: async (payload) => { sentEmails.push(payload); },
    ensureTodayDailyQuiz: async () => ({ status: 'ready', date: '2026-12-25', number: 1, quiz: { id: db.dailyId } }),
    ...options,
  });
  const server = app.listen(0);
  t.after(() => server.close());
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const req = (urlPath, init = {}) => fetch(`${baseUrl}${urlPath}`, init);
  return { baseUrl, db, sentEmails, req };
}

function extractCookie(res, name) {
  const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [res.headers.get('set-cookie')].filter(Boolean);
  for (const header of setCookies) {
    const first = header.split(';')[0];
    if (first.startsWith(`${name}=`)) return first;
  }
  return '';
}

test('SEC-05: pgSslConfig mặc định xác thực chứng chỉ TLS và chỉ tắt khi đặt DATABASE_SSL_ALLOW_SELF_SIGNED=true', () => {
  assert.equal(pgSslConfig({}), undefined);
  assert.equal(pgSslConfig({ DATABASE_SSL: 'false' }), undefined);
  assert.deepEqual(pgSslConfig({ DATABASE_SSL: 'true' }), { rejectUnauthorized: true });
  assert.deepEqual(
    pgSslConfig({ DATABASE_SSL: 'true', DATABASE_SSL_ALLOW_SELF_SIGNED: 'true' }),
    { rejectUnauthorized: false },
  );
});

test('SEC-01: Tài khoản tự đăng ký không đọc/sửa/xoá/xuất CSV Daily Quiz hoặc quiz của người khác', async (t) => {
  const { db, req } = startTestServer(t);

  // Chưa đăng nhập -> 401
  assert.equal((await req(`/api/quizzes/${db.dailyId}/detail`)).status, 401);
  assert.equal((await req(`/api/quizzes/${db.dailyId}/leads.csv`)).status, 401);

  // Đăng ký tài khoản A
  const regA = await req('/api/admin/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'user_alpha', displayName: 'User Alpha', password: 'Password123!' }),
  });
  assert.equal(regA.status, 201);
  const cookieA = extractCookie(regA, 'qlv_admin_session');
  assert.ok(cookieA);

  // User A thử chiếm Daily Quiz (owner_id = null)
  assert.equal((await req(`/api/quizzes/${db.dailyId}/detail`, { headers: { Cookie: cookieA } })).status, 403);
  assert.equal((await req(`/api/quizzes/${db.dailyId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: cookieA },
    body: JSON.stringify({ hashtags: '#hacked' }),
  })).status, 403);
  assert.equal((await req(`/api/quizzes/${db.dailyId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookieA },
    body: JSON.stringify({ hashtags: '#hacked' }),
  })).status, 403);
  assert.equal((await req(`/api/quizzes/${db.dailyId}`, {
    method: 'DELETE',
    headers: { Cookie: cookieA },
  })).status, 403);
  assert.equal((await req(`/api/quizzes/${db.dailyId}/leads.csv`, { headers: { Cookie: cookieA } })).status, 404);

  // User A tạo quiz của chính mình -> có toàn quyền
  const createRes = await req('/api/quizzes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookieA },
    body: JSON.stringify({ title: 'Quiz Giải phẫu chi trên', questions: sampleQuestions(), status: 'draft' }),
  });
  assert.equal(createRes.status, 201);
  const { quiz: ownQuiz } = await createRes.json();
  assert.equal((await req(`/api/quizzes/${ownQuiz.id}/detail`, { headers: { Cookie: cookieA } })).status, 200);
  assert.equal((await req(`/api/quizzes/${ownQuiz.id}/leads.csv`, { headers: { Cookie: cookieA } })).status, 200);

  // User B đăng ký -> bị chặn mọi thao tác trên quiz của User A
  const regB = await req('/api/admin/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'user_beta', displayName: 'User Beta', password: 'Password123!' }),
  });
  assert.equal(regB.status, 201);
  const cookieB = extractCookie(regB, 'qlv_admin_session');

  assert.equal((await req(`/api/quizzes/${ownQuiz.id}/detail`, { headers: { Cookie: cookieB } })).status, 403);
  assert.equal((await req(`/api/quizzes/${ownQuiz.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: cookieB },
    body: JSON.stringify({ title: 'Đổi tên trái phép' }),
  })).status, 403);
  assert.equal((await req(`/api/quizzes/${ownQuiz.id}`, {
    method: 'DELETE',
    headers: { Cookie: cookieB },
  })).status, 403);
  assert.equal((await req(`/api/quizzes/${ownQuiz.id}/leads.csv`, { headers: { Cookie: cookieB } })).status, 404);
});

test('SEC-02: /api/cron/daily-quiz bắt buộc CRON_SECRET qua Authorization: Bearer, từ chối ?secret=', async (t) => {
  const prevSecret = process.env.CRON_SECRET;
  const { req } = startTestServer(t);
  try {
    delete process.env.CRON_SECRET;
    assert.equal((await req('/api/cron/daily-quiz')).status, 503);
    assert.equal((await req('/api/cron/daily-quiz', { method: 'POST' })).status, 503);

    process.env.CRON_SECRET = 'super-secret-cron-token-2026';
    assert.equal((await req('/api/cron/daily-quiz')).status, 401);
    assert.equal((await req('/api/cron/daily-quiz?secret=super-secret-cron-token-2026')).status, 401);
    assert.equal((await req('/api/cron/daily-quiz', {
      headers: { Authorization: 'Bearer wrong-token' },
    })).status, 401);

    const okGet = await req('/api/cron/daily-quiz', {
      headers: { Authorization: 'Bearer super-secret-cron-token-2026' },
    });
    assert.equal(okGet.status, 200);
    const okPost = await req('/api/cron/daily-quiz', {
      method: 'POST',
      headers: { Authorization: 'Bearer super-secret-cron-token-2026' },
    });
    assert.equal(okPost.status, 200);
  } finally {
    if (prevSecret !== undefined) process.env.CRON_SECRET = prevSecret;
    else delete process.env.CRON_SECRET;
  }
});

test('SEC-03: Chống race condition OTP 6 số (xác minh song song, gửi lại song song, và 23505 ở email/confirm)', async (t) => {
  const { db, sentEmails, req } = startTestServer(t);

  // Gửi lại OTP song song: chỉ 1 yêu cầu thành công, yêu cầu còn lại gặp cooldown 429
  const [req1, req2] = await Promise.all([
    req('/api/auth/email-otp/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'race@medfai.edu.vn' }),
    }),
    req('/api/auth/email-otp/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'race@medfai.edu.vn' }),
    }),
  ]);
  assert.deepEqual([req1.status, req2.status].sort(), [200, 429]);
  assert.equal(sentEmails.length, 1);
  const validCode = sentEmails[0].code;

  // Gửi 2 request xác minh cùng mã OTP hợp lệ song song: chỉ 1 request thành công
  const [v1, v2] = await Promise.all([
    req('/api/auth/email-otp/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'race@medfai.edu.vn', code: validCode }),
    }),
    req('/api/auth/email-otp/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'race@medfai.edu.vn', code: validCode }),
    }),
  ]);
  assert.deepEqual([v1.status, v2.status].sort(), [201, 400]);

  // Kiểm tra giới hạn 5 lần thử sai song song: gửi 5 mã sai cùng lúc -> mã đúng sau đó phải bị khoá (400)
  const reqBrute = await req('/api/auth/email-otp/request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'brute@medfai.edu.vn' }),
  });
  assert.equal(reqBrute.status, 200);
  const bruteCode = sentEmails[1].code;
  const wrongCode = bruteCode === '000000' ? '111111' : '000000';
  const wrongAttempts = await Promise.all(Array.from({ length: 5 }, () => req('/api/auth/email-otp/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'brute@medfai.edu.vn', code: wrongCode }),
  })));
  for (const res of wrongAttempts) assert.equal(res.status, 400);
  const lockedEvenWithValid = await req('/api/auth/email-otp/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'brute@medfai.edu.vn', code: bruteCode }),
  });
  assert.equal(lockedEvenWithValid.status, 400);

  // Kiểm tra bắt lỗi trùng email 23505 ở POST /api/auth/email/confirm -> trả 409 thay vì 500
  const okVerify = v1.status === 201 ? v1 : v2;
  const cookie = extractCookie(okVerify, 'qlv_admin_session');
  const reqLink = await req('/api/auth/email/request-verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ email: 'newlink@medfai.edu.vn' }),
  });
  assert.equal(reqLink.status, 200);
  const linkCode = sentEmails[2].code;
  db.setForceEmailConflictOnce();
  const confirmConflict = await req('/api/auth/email/confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ email: 'newlink@medfai.edu.vn', code: linkCode }),
  });
  assert.equal(confirmConflict.status, 409);
});

test('SEC-04: Chống replay attemptId trên POST /api/quizzes/:id/leads (cùng player idempotent, khác player 409)', async (t) => {
  const { db, req } = startTestServer(t);

  async function completeAttempt() {
    const start = await req(`/api/quizzes/${db.dailyId}/attempts`, { method: 'POST' });
    assert.equal(start.status, 201);
    const { attemptId } = await start.json();
    const answers = [0, 1, 0];
    for (let i = 0; i < answers.length; i += 1) {
      const check = await req(`/api/quizzes/${db.dailyId}/check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ attemptId, questionIndex: i, choice: answers[i] }),
      });
      assert.equal(check.status, 200);
    }
    return attemptId;
  }

  const attemptId = await completeAttempt();
  const playerA = randomUUID();
  const playerB = randomUUID();

  // Lần đầu lưu điểm cho Player A -> 201, playCount = 1
  const first = await req(`/api/quizzes/${db.dailyId}/leads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fullName: 'Nguyễn Minh Anh', playerId: playerA, attemptId }),
  });
  assert.equal(first.status, 201);
  const firstBody = await first.json();
  assert.equal(firstBody.playCount, 1);

  // Player A gửi lại cùng attemptId (mạng chậm/F5) -> 201 idempotent, playCount vẫn là 1
  const retrySame = await req(`/api/quizzes/${db.dailyId}/leads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fullName: 'Nguyễn Minh Anh', playerId: playerA, attemptId }),
  });
  assert.equal(retrySame.status, 201);
  const retryBody = await retrySame.json();
  assert.equal(retryBody.playCount, 1);

  // Player B replay cùng attemptId -> bị chặn với 409
  const replayOther = await req(`/api/quizzes/${db.dailyId}/leads`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fullName: 'Kẻ Gian Lận', playerId: playerB, attemptId }),
  });
  assert.equal(replayOther.status, 409);

  // Gửi song song 2 người chơi khác nhau trên cùng attemptId mới -> chỉ 1 thành công, 1 bị chặn 409
  const attemptId2 = await completeAttempt();
  const [rA, rB] = await Promise.all([
    req(`/api/quizzes/${db.dailyId}/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName: 'Người Chơi Một', playerId: randomUUID(), attemptId: attemptId2 }),
    }),
    req(`/api/quizzes/${db.dailyId}/leads`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fullName: 'Người Chơi Hai', playerId: randomUUID(), attemptId: attemptId2 }),
    }),
  ]);
  assert.deepEqual([rA.status, rB.status].sort(), [201, 409]);
});

test('SEC-06: Security headers, CSP tương thích 3D/WASM, cookie % hỏng không trả 500, và bắt buộc APP_BASE_URL ở production', async (t) => {
  const prevEnv = process.env.NODE_ENV;
  const prevBaseUrl = process.env.APP_BASE_URL;
  const prevGoogleId = process.env.GOOGLE_CLIENT_ID;
  const prevGoogleSecret = process.env.GOOGLE_CLIENT_SECRET;
  const { req } = startTestServer(t);

  try {
    process.env.NODE_ENV = 'development';
    const apiRes = await req('/api/auth/providers');
    assert.equal(apiRes.status, 200);
    assert.equal(apiRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(apiRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(apiRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.ok(apiRes.headers.get('permissions-policy'));
    const csp = apiRes.headers.get('content-security-policy') || '';
    assert.match(csp, /script-src[^;]*'wasm-unsafe-eval'/);
    assert.doesNotMatch(csp, /(?:script|connect)-src[^;]*https:/, 'mã và dữ liệu chỉ lấy từ máy chủ của MedFai');
    assert.match(csp, /worker-src[^;]*blob:/);
    assert.match(csp, /child-src[^;]*blob:/);
    assert.match(csp, /frame-src 'none'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.equal(apiRes.headers.get('strict-transport-security'), null);

    // Trang HTML cũng nhận đủ security headers
    const htmlRes = await req('/');
    assert.equal(htmlRes.status, 200);
    assert.equal(htmlRes.headers.get('x-frame-options'), 'DENY');
    assert.ok(htmlRes.headers.get('content-security-policy'));

    // Cookie chứa chuỗi % hỏng không làm sập máy chủ 500
    const badSession = await req('/api/admin/me', { headers: { Cookie: 'qlv_admin_session=%E0%A4%A' } });
    assert.equal(badSession.status, 401);

    const badOauth = await req('/api/auth/google/callback?code=abc&state=xyz', {
      headers: { Cookie: 'qlv_oauth_state=%E0%A4%A' },
      redirect: 'manual',
    });
    assert.equal(badOauth.status, 302);
    assert.match(badOauth.headers.get('location') || '', /auth_error=/);

    // Ở production: có HSTS và thiếu APP_BASE_URL thì /api/auth/google trả 503
    process.env.NODE_ENV = 'production';
    delete process.env.APP_BASE_URL;
    process.env.GOOGLE_CLIENT_ID = 'test-client-id';
    process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
    const prodRes = await req('/api/auth/providers');
    assert.match(prodRes.headers.get('strict-transport-security') || '', /max-age=31536000/);

    const googleMissingBase = await req('/api/auth/google', {
      headers: { Accept: 'application/json' },
      redirect: 'manual',
    });
    assert.equal(googleMissingBase.status, 503);
  } finally {
    if (prevEnv !== undefined) process.env.NODE_ENV = prevEnv;
    else delete process.env.NODE_ENV;
    if (prevBaseUrl !== undefined) process.env.APP_BASE_URL = prevBaseUrl;
    else delete process.env.APP_BASE_URL;
    if (prevGoogleId !== undefined) process.env.GOOGLE_CLIENT_ID = prevGoogleId;
    else delete process.env.GOOGLE_CLIENT_ID;
    if (prevGoogleSecret !== undefined) process.env.GOOGLE_CLIENT_SECRET = prevGoogleSecret;
    else delete process.env.GOOGLE_CLIENT_SECRET;
  }
});

test('Đăng ký tự động: chỉ thử lại khi trùng admin_accounts_username_key, dừng ngay khi trùng uq_admin_accounts_email hoặc 23505 khác', async (t) => {
  const schemaSql = readFileSync(new URL('../sql/schema.sql', import.meta.url), 'utf8');
  assert.match(schemaSql, /username\s+VARCHAR\(50\)\s+NOT NULL\s+UNIQUE\b/);
  assert.match(schemaSql, /CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_accounts_email\b/);

  const { db, sentEmails, req } = startTestServer(t, {
    exchangeGoogleCode: async () => ({
      sub: 'google-sub-race-1',
      email: 'race.google@medfai.edu.vn',
      emailVerified: true,
      name: 'Học viên Google Race',
      picture: null,
    }),
  });

  // Tạo sẵn tài khoản có username "bac_si_an" nhưng email khác để kích hoạt trùng username tự sinh
  const existing = await req('/api/admin/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      username: 'bac_si_an',
      email: 'khac@medfai.edu.vn',
      displayName: 'Bác sĩ An',
      password: 'Password123!',
    }),
  });
  assert.equal(existing.status, 201);

  // 1) Trùng username tự sinh (admin_accounts_username_key) -> thử lại với hậu tố ngẫu nhiên và tạo thành công (2 lần gọi DB)
  db.resetCreateAccountCalls();
  const retryUsername = await req('/api/admin/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'bac.si.an@medfai.edu.vn',
      displayName: 'Bác sĩ An 2',
      password: 'Password123!',
    }),
  });
  assert.equal(retryUsername.status, 201);
  const { account: retriedAccount } = await retryUsername.json();
  assert.notEqual(retriedAccount.username, 'bac_si_an');
  assert.match(retriedAccount.username, /^bac_si_an_[0-9a-f]{4}$/);
  assert.equal(db.getCreateAccountCalls(), 2);

  // 2) Trùng email do race condition (uq_admin_accounts_email) ở /api/admin/register -> dừng ngay sau 1 lần gọi DB và trả 409
  db.resetCreateAccountCalls();
  db.setForceCreateConflict('uq_admin_accounts_email');
  try {
    const registerRace = await req('/api/admin/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'race.register@medfai.edu.vn',
        displayName: 'Người Dùng Race',
        password: 'Password123!',
      }),
    });
    assert.equal(registerRace.status, 409);
    assert.equal(db.getCreateAccountCalls(), 1);
  } finally {
    db.setForceCreateConflict(null);
  }

  // 3) Trùng email do race condition (uq_admin_accounts_email) ở /api/auth/email-otp/verify -> dừng ngay sau 1 lần gọi DB và trả 409
  const otpReq = await req('/api/auth/email-otp/request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'race.otp@medfai.edu.vn' }),
  });
  assert.equal(otpReq.status, 200);
  const otpCode = sentEmails.at(-1).code;
  db.resetCreateAccountCalls();
  db.setForceCreateConflict('uq_admin_accounts_email');
  try {
    const otpVerifyRace = await req('/api/auth/email-otp/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'race.otp@medfai.edu.vn', code: otpCode }),
    });
    assert.equal(otpVerifyRace.status, 409);
    assert.equal(db.getCreateAccountCalls(), 1);
  } finally {
    db.setForceCreateConflict(null);
  }

  // 4) Trùng email do race condition (uq_admin_accounts_email) ở /api/auth/google/callback -> dừng ngay sau 1 lần gọi DB và chuyển hướng auth_error
  const oauthPayload = Buffer.from(JSON.stringify({
    state: 'google-race-state',
    nonce: 'google-race-nonce',
    codeVerifier: 'verifier',
    returnTo: '/#study',
    mode: 'login',
    linkAccountId: null,
  }), 'utf8').toString('base64url');
  db.resetCreateAccountCalls();
  db.setForceCreateConflict('uq_admin_accounts_email');
  try {
    const googleRace = await req('/api/auth/google/callback?code=fake-code&state=google-race-state', {
      headers: { Cookie: `qlv_oauth_state=${oauthPayload}` },
      redirect: 'manual',
    });
    assert.equal(googleRace.status, 302);
    assert.match(googleRace.headers.get('location') || '', /auth_error=/);
    assert.equal(db.getCreateAccountCalls(), 1);
  } finally {
    db.setForceCreateConflict(null);
  }

  // 5) Fail-closed: nếu DB trả về tên constraint 23505 khác (vd. index cũ hoặc undefined) cũng dừng ngay sau 1 lần gọi DB và trả 409
  for (const constraint of ['idx_admin_accounts_email_lower', undefined]) {
    db.resetCreateAccountCalls();
    db.setForceCreateConflict(constraint);
    try {
      const res = await req('/api/admin/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: `legacy.${constraint || 'none'}@medfai.edu.vn`,
          displayName: 'Người Dùng Legacy',
          password: 'Password123!',
        }),
      });
      assert.equal(res.status, 409);
      assert.equal(db.getCreateAccountCalls(), 1);
    } finally {
      db.setForceCreateConflict(null);
    }
  }
});

test('POST /api/auth/password-reset/request: phản hồi đồng nhất 200 dù tài khoản tồn tại hay không, vẫn giữ cooldown gửi email', async (t) => {
  const prevResendKey = process.env.RESEND_API_KEY;
  const prevEmailFrom = process.env.EMAIL_FROM;
  const { db, sentEmails, req } = startTestServer(t);

  try {
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.EMAIL_FROM = 'MedFai <no-reply@medfai.edu.vn>';

    // Định dạng identifier sai -> 400
    const invalid = await req('/api/auth/password-reset/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'a' }),
    });
    assert.equal(invalid.status, 400);

    // Tạo 3 loại tài khoản: có email hoạt động, không có email, và bị khoá
    const regActive = await req('/api/admin/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'reset_active',
        email: 'reset.active@medfai.edu.vn',
        displayName: 'Học viên Hoạt động',
        password: 'Password123!',
      }),
    });
    assert.equal(regActive.status, 201);

    const regNoEmail = await req('/api/admin/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'reset_no_email',
        displayName: 'Học viên Không Email',
        password: 'Password123!',
      }),
    });
    assert.equal(regNoEmail.status, 201);

    const regInactive = await req('/api/admin/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'reset_inactive',
        email: 'reset.inactive@medfai.edu.vn',
        displayName: 'Học viên Bị Khoá',
        password: 'Password123!',
      }),
    });
    assert.equal(regInactive.status, 201);
    const { account: inactiveAcc } = await regInactive.json();
    db.setAccountActive(inactiveAcc.id, false);

    // Tài khoản tồn tại: gọi liên tiếp theo email, chữ hoa + field `email` và username -> đều trả 200 giống hệt nhau, chỉ gửi 1 email
    const r1 = await req('/api/auth/password-reset/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'reset.active@medfai.edu.vn' }),
    });
    const r2 = await req('/api/auth/password-reset/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: '  RESET.ACTIVE@MEDFAI.EDU.VN  ' }),
    });
    const r3 = await req('/api/auth/password-reset/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'reset_active' }),
    });
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(r3.status, 200);
    const body1 = await r1.json();
    assert.deepEqual(await r2.json(), body1);
    assert.deepEqual(await r3.json(), body1);
    assert.equal(sentEmails.length, 1);
    assert.equal(sentEmails[0].to, 'reset.active@medfai.edu.vn');
    assert.equal(sentEmails[0].purpose, 'password_reset');

    // Thiếu cấu hình gửi email -> 503 đồng nhất cho cả tài khoản tồn tại lẫn không tồn tại (dùng server riêng để không chạm otpLimiter 10/giờ)
    const { req: unconfReq } = startTestServer(t, { db });
    delete process.env.RESEND_API_KEY;
    delete process.env.EMAIL_FROM;
    const unconfExisting = await unconfReq('/api/auth/password-reset/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'reset.active@medfai.edu.vn' }),
    });
    const unconfMissing = await unconfReq('/api/auth/password-reset/request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'ghost@medfai.edu.vn' }),
    });
    assert.equal(unconfExisting.status, 503);
    assert.equal(unconfMissing.status, 503);
    assert.deepEqual(await unconfExisting.json(), await unconfMissing.json());
    process.env.RESEND_API_KEY = 're_test_key';
    process.env.EMAIL_FROM = 'MedFai <no-reply@medfai.edu.vn>';

    // Tài khoản không tồn tại, tài khoản không có email và tài khoản bị khoá -> đều trả 200 với nội dung giống hệt
    for (const identifier of ['ghost@medfai.edu.vn', 'ghost_user', 'reset_no_email', 'reset.inactive@medfai.edu.vn']) {
      const res = await req('/api/auth/password-reset/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier }),
      });
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), body1);
    }
    assert.equal(sentEmails.length, 1);

    // Mã OTP đã gửi ở lần đầu vẫn đặt lại mật khẩu thành công
    const confirm = await req('/api/auth/password-reset/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'reset.active@medfai.edu.vn',
        code: sentEmails[0].code,
        newPassword: 'NewPassword456!',
      }),
    });
    assert.equal(confirm.status, 200);

    // Kiểm tra hồi quy: /api/auth/email/request-verify vẫn giữ cooldown 429 (không bị ảnh hưởng bởi throwOnCooldown: false)
    const { req: verifyReq } = startTestServer(t);
    const regVerify = await verifyReq('/api/admin/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'verify_cd',
        displayName: 'Học viên Cooldown',
        password: 'Password123!',
      }),
    });
    assert.equal(regVerify.status, 201);
    const verifyCookie = extractCookie(regVerify, 'qlv_admin_session');
    const vReq1 = await verifyReq('/api/auth/email/request-verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: verifyCookie },
      body: JSON.stringify({ email: 'verify.cd@medfai.edu.vn' }),
    });
    const vReq2 = await verifyReq('/api/auth/email/request-verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: verifyCookie },
      body: JSON.stringify({ email: 'verify.cd@medfai.edu.vn' }),
    });
    assert.equal(vReq1.status, 200);
    assert.equal(vReq2.status, 429);

    // Gọi song song 2 lần trên một tài khoản khác (server mới để không đụng otpLimiter 10/giờ) -> cả hai đều 200, chỉ gửi 1 email
    const { sentEmails: raceEmails, req: raceReq } = startTestServer(t);
    const regRace = await raceReq('/api/admin/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'reset_race',
        email: 'reset.race@medfai.edu.vn',
        displayName: 'Học viên Song Song',
        password: 'Password123!',
      }),
    });
    assert.equal(regRace.status, 201);

    const [p1, p2] = await Promise.all([
      raceReq('/api/auth/password-reset/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'reset.race@medfai.edu.vn' }),
      }),
      raceReq('/api/auth/password-reset/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'reset.race@medfai.edu.vn' }),
      }),
    ]);
    assert.equal(p1.status, 200);
    assert.equal(p2.status, 200);
    assert.deepEqual(await p1.json(), body1);
    assert.deepEqual(await p2.json(), body1);
    assert.equal(raceEmails.length, 1);
  } finally {
    if (prevResendKey !== undefined) process.env.RESEND_API_KEY = prevResendKey;
    else delete process.env.RESEND_API_KEY;
    if (prevEmailFrom !== undefined) process.env.EMAIL_FROM = prevEmailFrom;
    else delete process.env.EMAIL_FROM;
  }
});

test('POST /api/quizzes/:id/finish: quiz hết giờ giữa lượt thì nộp bài, câu còn lại là bỏ trống', async (t) => {
  const { db, req } = startTestServer(t);
  const call = async (path, body) => {
    const res = await req(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    return { status: res.status, body: await res.json() };
  };
  const quiz = await db.getQuiz(db.dailyId);
  quiz.ends_at = new Date(Date.now() + 60_000).toISOString();
  const base = `/api/quizzes/${db.dailyId}`;
  const { endsInMs } = (await call(base)).body.quiz;
  assert.ok(endsInMs > 0 && endsInMs <= 60_000);
  const { body: { attemptId } } = await call(`${base}/attempts`, {});
  await call(`${base}/check`, { attemptId, questionIndex: 0, choice: quiz.questions[0].correctIndex });

  assert.equal((await call(`${base}/finish`, { attemptId })).status, 409, 'chưa hết giờ thì chưa nộp thay được');
  quiz.ends_at = new Date(Date.now() - 1000).toISOString();
  assert.equal((await call(`${base}/next`, { attemptId, questionIndex: 1 })).status, 403);
  assert.equal((await call(`${base}/finish`, { attemptId: randomUUID() })).status, 404);

  const done = await call(`${base}/finish`, { attemptId });
  assert.equal(done.status, 200);
  assert.equal(done.body.quiz.questions.length, quiz.questions.length);
  assert.ok(!JSON.stringify(done.body).includes('correctIndex'), 'không lộ đáp án');
  assert.equal((await call(`${base}/finish`, { attemptId })).status, 200, 'gọi lại không lỗi');
  const row = await db.getQuizAttempt(attemptId, db.dailyId);
  assert.equal(row.answers.length, quiz.questions.length);
  assert.equal(row.answers.at(-1).choice, null);

  const { status, body } = await call(`${base}/preview-score`, { attemptId });
  assert.equal(status, 200);
  assert.equal(body.correctCount, 1);
  assert.ok(body.score >= 100 && body.score <= 390);
});

test('POST /api/quizzes/:id/next: đồng hồ câu sau chạy từ lúc bấm "Câu tiếp", mỗi câu chỉ đặt lại một lần', async (t) => {
  const { db, req } = startTestServer(t);
  const call = async (path, body) => {
    const res = await req(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    return { status: res.status, body: await res.json() };
  };
  const base = `/api/quizzes/${db.dailyId}`;
  const { body: { attemptId } } = await call(`${base}/attempts`, {});
  const next = (questionIndex) => call(`${base}/next`, { attemptId, questionIndex });
  const row = await db.getQuizAttempt(attemptId, db.dailyId);

  assert.equal((await next(1)).status, 409, 'chưa trả lời câu 1 thì chưa mở được câu 2');
  assert.equal((await next(0)).status, 400);
  await call(`${base}/check`, { attemptId, questionIndex: 0, choice: 0 });
  assert.equal((await call(`${base}/attempts/${attemptId}`)).body.attempt.waitingNext, true);

  row.question_started_at = new Date(Date.now() - 20_000);   // đọc giải thích 20 giây
  assert.deepEqual((await next(1)).body, { elapsedMs: 0 });
  assert.equal((await call(`${base}/attempts/${attemptId}`)).body.attempt.waitingNext, false);

  row.question_started_at = new Date(Date.now() - 10_000);
  const again = await next(1);
  assert.ok(again.body.elapsedMs >= 10_000, 'gọi lại không được thêm giờ');
  await call(`${base}/check`, { attemptId, questionIndex: 1, choice: 0 });
  assert.ok(row.answers[1].elapsedMs >= 10_000);
});

test('trợ giúp ghi ở máy chủ ngay khi bấm: tải lại trang vẫn còn, mỗi quyền một lần, có tính vào điểm', async (t) => {
  const { db, req } = startTestServer(t);
  const call = async (path, body) => {
    const res = await req(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    return { status: res.status, body: await res.json() };
  };
  const quiz = await db.getQuiz(db.dailyId);
  const base = `/api/quizzes/${db.dailyId}`;
  const { body: { attemptId } } = await call(`${base}/attempts`, {});
  const row = await db.getQuizAttempt(attemptId, db.dailyId);
  const boost = (questionIndex, name) => call(`${base}/boost`, { attemptId, questionIndex, boost: name });

  assert.equal((await boost(0, 'la')).status, 400);
  assert.equal((await boost(1, 'freeze')).status, 409, 'câu chưa mở');

  row.question_started_at = new Date(Date.now() - 6_000);
  const { boosts } = (await boost(0, 'freeze')).body;
  assert.equal(boosts.freeze.index, 0);
  assert.ok(boosts.freeze.elapsedMs >= 6_000 && boosts.freeze.elapsedMs < 8_000);

  const fifty = await call(`${base}/boost-fifty`, { attemptId, questionIndex: 0 });
  const again = await call(`${base}/boost-fifty`, { attemptId, questionIndex: 0 });
  assert.equal(fifty.status, 200);
  assert.deepEqual(again.body, fifty.body, 'bấm lại cùng câu thì bỏ đúng hai đáp án cũ');

  const resumed = (await call(`${base}/attempts/${attemptId}`)).body.attempt;
  assert.deepEqual(resumed.boosts.freeze, boosts.freeze);
  assert.equal(resumed.boosts.fifty.removeIndices.length, 2);
  assert.ok(!resumed.boosts.fifty.removeIndices.includes(quiz.questions[0].correctIndex));

  // Không gửi kèm "freeze" như sau khi tải lại trang: máy chủ vẫn tính theo lần bấm đã ghi.
  row.question_started_at = new Date(Date.now() - 20_000);
  const checked = await call(`${base}/check`, { attemptId, questionIndex: 0, choice: quiz.questions[0].correctIndex });
  assert.equal(checked.body.elapsedMs, row.answers[0].elapsedMs, 'trang nhận đúng số giờ máy chủ dùng để tính điểm');
  assert.equal(row.answers[0].freeze, true);
  assert.equal(row.answers[0].fifty, true);

  await call(`${base}/next`, { attemptId, questionIndex: 1 });
  assert.equal((await boost(1, 'freeze')).status, 409, 'quyền đã dùng ở câu trước');
  assert.equal((await call(`${base}/boost-fifty`, { attemptId, questionIndex: 1 })).status, 409);
});

test('GET /api/quizzes/:id/leaderboard: quiz đã hết hạn vẫn xem được bảng, kèm giờ kết thúc', async (t) => {
  const { db, req } = startTestServer(t);
  const quiz = await db.getQuiz(db.dailyId);
  const board = async () => (await req(`/api/quizzes/${db.dailyId}/leaderboard`)).json();
  quiz.ends_at = new Date(Date.now() + 60_000).toISOString();
  assert.deepEqual((await board()).quiz, { id: db.dailyId, title: quiz.title, questionCount: quiz.questions.length, endedAt: null });
  quiz.ends_at = new Date(Date.now() - 1000).toISOString();
  assert.equal((await req(`/api/quizzes/${db.dailyId}`)).status, 403);
  assert.equal((await board()).quiz.endedAt, quiz.ends_at);
});

test('GET /api/health: database hỏng thì trả 503 kèm lời báo, chạy lại được thì về 200', async (t) => {
  const { db, req } = startTestServer(t);
  assert.equal((await req('/api/health')).status, 200);
  db.checkDb = async () => ({ ok: false, message: 'Không kết nối được tới PostgreSQL.' });
  const down = await req('/api/health');
  assert.equal(down.status, 503);
  const body = await down.json();
  assert.equal(body.error, 'Chưa lưu được dữ liệu');
  assert.equal(body.database.ok, false);
  assert.ok('ai' in body && 'pinecone' in body, 'vẫn báo đủ trạng thái các dịch vụ');
  db.checkDb = async () => ({ ok: true });
  assert.equal((await req('/api/health')).status, 200);
});

test('A1: boost-fifty lưu fifty_question_index trên attempt, gửi fifty:false ở /check vẫn ghi nhận và chặn Q1 bằng 409', async (t) => {
  const { db, req } = startTestServer(t);
  const call = async (path, body) => {
    const res = await req(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    return { status: res.status, body: await res.json() };
  };
  const base = `/api/quizzes/${db.dailyId}`;
  const { body: { attemptId } } = await call(`${base}/attempts`, {});

  const fifty0 = await call(`${base}/boost-fifty`, { attemptId, questionIndex: 0 });
  assert.equal(fifty0.status, 200);
  assert.equal(fifty0.body.removeIndices.length, 2);

  const attemptRow = await db.getQuizAttempt(attemptId, db.dailyId);
  assert.equal(attemptRow.fifty_question_index, 0);

  // Gọi lại trên cùng Q0 -> idempotent, trả về đúng 2 đáp án đã loại
  const fifty0Again = await call(`${base}/boost-fifty`, { attemptId, questionIndex: 0 });
  assert.equal(fifty0Again.status, 200);
  assert.deepEqual(fifty0Again.body, fifty0.body);

  // GET /attempts/:attemptId hiển thị boosts.fifty từ fifty_question_index
  const resumed = await call(`${base}/attempts/${attemptId}`);
  assert.equal(resumed.status, 200);
  assert.equal(resumed.body.attempt.boosts.fifty.index, 0);
  assert.deepEqual(resumed.body.attempt.boosts.fifty.removeIndices, fifty0.body.removeIndices);

  // Client cố tình gửi fifty: false khi nộp Q0 -> server vẫn ghi fifty: true theo fifty_question_index
  const check0 = await call(`${base}/check`, { attemptId, questionIndex: 0, choice: 0, fifty: false });
  assert.equal(check0.status, 200);
  assert.equal(attemptRow.answers[0].fifty, true);

  // Chuyển sang Q1 qua /next rồi thử boost-fifty ở Q1 -> 409
  const next1 = await call(`${base}/next`, { attemptId, questionIndex: 1 });
  assert.equal(next1.status, 200);
  const fifty1 = await call(`${base}/boost-fifty`, { attemptId, questionIndex: 1 });
  assert.equal(fifty1.status, 409);
});

test('A4-route & A5-quota: /continue ghi ai_usage ingest_continue; hạn mức theo xác minh email, upload index<0 và ẩn lỗi Pinecone', async (t) => {
  const envNames = ['AI_LIMITS_ENABLED', 'AI_UNVERIFIED_DAILY_LIMIT', 'AI_UNVERIFIED_CHAT_DAILY_LIMIT', 'AI_REQUIRE_EMAIL_VERIFIED', 'AI_DAILY_BUDGET_VND', 'AI_CHAT_DAILY_LIMIT'];
  const savedEnv = Object.fromEntries(envNames.map((n) => [n, process.env[n]]));
  t.after(() => envNames.forEach((n) => { if (savedEnv[n] === undefined) delete process.env[n]; else process.env[n] = savedEnv[n]; }));
  envNames.forEach((n) => delete process.env[n]);

  const { db, sentEmails, req } = startTestServer(t, {
    checkPinecone: async () => ({ ok: false, message: 'Không truy cập được index "secret-prod-idx": 401 Invalid key sk-secret' }),
    assertIngestReady: () => {},
    ingestChunks: async () => {},
    generateQuiz: async (topic) => ({
      title: `Quiz ${topic}`,
      questions: sampleQuestions(),
      ragUsed: false,
      sources: [],
      warnings: [],
    }),
    answerChat: async () => ({ text: 'Cơ nhị đầu gấp cẳng tay.', sources: [], next: [], topic: 'Giải phẫu' }),
    searchUnsplashPhotos: async () => [{ id: 'p1', url: 'https://images.unsplash.com/photo-1' }],
  });

  // 1) GET /api/health ẩn tên index và thông điệp lỗi thô của Pinecone
  const health = await req('/api/health');
  assert.equal(health.status, 200);
  const healthBody = await health.json();
  assert.equal(healthBody.pinecone.ok, false);
  assert.equal(healthBody.pinecone.message, 'Chưa kết nối được Pinecone');
  assert.ok(!JSON.stringify(healthBody).includes('secret-prod-idx'));
  assert.ok(!JSON.stringify(healthBody).includes('sk-secret'));

  // 2) Tài khoản chưa xác minh email (AI_LIMITS_ENABLED=false mặc định)
  const regUnverified = await req('/api/admin/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'unverified_u', displayName: 'Chưa xác minh', password: 'Password123!' }),
  });
  assert.equal(regUnverified.status, 201);
  const unverifiedCookie = extractCookie(regUnverified, 'qlv_admin_session');

  // Chat: tối đa 5 lượt AI/ngày; câu "cảm ơn" (prepared) vẫn trả limit=5 và không tốn lượt
  const prepChat = await req('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: unverifiedCookie },
    body: JSON.stringify({ messages: [{ role: 'user', text: 'Cảm ơn bác sĩ mèo' }] }),
  });
  assert.equal(prepChat.status, 200);
  const prepBody = await prepChat.json();
  assert.equal(prepBody.limit, 5);
  assert.equal('remaining' in prepBody, false);

  for (let i = 0; i < 5; i += 1) {
    const res = await req('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: unverifiedCookie },
      body: JSON.stringify({ messages: [{ role: 'user', text: `Cơ nhị đầu câu ${i}` }] }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.limit, 5);
    assert.equal(body.remaining, 4 - i);
  }
  const chat6 = await req('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: unverifiedCookie },
    body: JSON.stringify({ messages: [{ role: 'user', text: 'Hỏi thêm câu 6' }] }),
  });
  assert.equal(chat6.status, 429);

  // Nạp tài liệu dài (> 100 chunk) để tạo doc ready=false, rồi gọi /continue
  const longText = Array.from({ length: 120 }, (_, i) => `Đoạn kiến thức giải phẫu số ${i + 1}: ${'Cơ nhị đầu cánh tay gồm đầu dài và đầu ngắn bám ở xương vai. '.repeat(12)}`).join('\n\n');
  const ingest1 = await req('/api/knowledge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: unverifiedCookie },
    body: JSON.stringify({ title: 'Giáo trình dài', text: longText }),
  });
  assert.equal(ingest1.status, 201);
  const { document: doc1 } = await ingest1.json();
  assert.equal(doc1.ready, false);

  // Nạp tiếp bằng /continue -> ghi ai_usage kind='ingest_continue', không chặn quiz AI 1 lượt/ngày
  const contRes = await req(`/api/knowledge/${doc1.id}/continue`, {
    method: 'POST',
    headers: { Cookie: unverifiedCookie },
  });
  assert.equal(contRes.status, 200);
  const { document: docAfterCont } = await contRes.json();
  assert.equal(docAfterCont.ready, true);
  assert.ok(db.getAiUsageRows().some((r) => r.kind === 'ingest_continue' && r.status === 'ok'));

  // Tài liệu thứ 2 trong ngày bị chặn ở 429 với tài khoản chưa xác minh
  const ingest2 = await req('/api/knowledge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: unverifiedCookie },
    body: JSON.stringify({ title: 'Tài liệu thứ 2', text: 'Nội dung giải phẫu chi trên đủ dài để vượt quá năm mươi ký tự kiểm tra.' }),
  });
  assert.equal(ingest2.status, 429);

  // Quiz AI: lượt 1 vẫn tạo được (201) vì /continue không ăn quota quiz/ingest; lượt 2 trả 429
  const gen1 = await req('/api/quizzes/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: unverifiedCookie },
    body: JSON.stringify({ topic: 'Cơ nhị đầu cánh tay' }),
  });
  assert.equal(gen1.status, 201);
  const gen2 = await req('/api/quizzes/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: unverifiedCookie },
    body: JSON.stringify({ topic: 'Cơ tam đầu cánh tay' }),
  });
  assert.equal(gen2.status, 429);

  // Upload part index < 0 bị từ chối rõ ràng với 400
  const upInit = await req('/api/knowledge/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: unverifiedCookie },
    body: JSON.stringify({ name: 'tai-lieu.pdf', size: 1024 }),
  });
  assert.equal(upInit.status, 201);
  const { uploadId } = await upInit.json();
  const negPart = await req(`/api/knowledge/uploads/${uploadId}/parts/-1`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: unverifiedCookie },
    body: JSON.stringify({ dataBase64: Buffer.from('abc').toString('base64') }),
  });
  assert.equal(negPart.status, 400);

  // 3) AI_DAILY_BUDGET_VND chặn /continue với 429 khi ngân sách ngày đã cạn
  const prevBudget = process.env.AI_DAILY_BUDGET_VND;
  process.env.AI_DAILY_BUDGET_VND = '100';
  db.getAiUsageRows()[0].cost_vnd = 150;
  const contBudget = await req(`/api/knowledge/${doc1.id}/continue`, {
    method: 'POST',
    headers: { Cookie: unverifiedCookie },
  });
  assert.equal(contBudget.status, 429);
  if (prevBudget === undefined) delete process.env.AI_DAILY_BUDGET_VND;
  else process.env.AI_DAILY_BUDGET_VND = prevBudget;

  // 4) AI_REQUIRE_EMAIL_VERIFIED=true chặn 403 ngay từ đầu trên cả 5 route với tài khoản chưa xác minh
  process.env.AI_REQUIRE_EMAIL_VERIFIED = 'true';
  assert.equal((await req('/api/knowledge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: unverifiedCookie },
    body: JSON.stringify({ title: 'Sẽ bị chặn', url: 'http://127.0.0.1/ssrf-should-not-run' }),
  })).status, 403);
  assert.equal((await req('/api/knowledge/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: unverifiedCookie },
    body: JSON.stringify({ name: 'a.pdf', size: 100 }),
  })).status, 403);
  assert.equal((await req(`/api/knowledge/uploads/${uploadId}/parts/0`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: unverifiedCookie },
    body: JSON.stringify({ dataBase64: Buffer.from('abc').toString('base64') }),
  })).status, 403);
  assert.equal((await req(`/api/knowledge/${doc1.id}/continue`, {
    method: 'POST',
    headers: { Cookie: unverifiedCookie },
  })).status, 403);
  assert.equal((await req('/api/unsplash/search?q=heart', {
    headers: { Cookie: unverifiedCookie },
  })).status, 403);

  // 5) Tài khoản đã xác minh email nhận hạn mức đầy đủ (chat limit=20) và vượt qua AI_REQUIRE_EMAIL_VERIFIED
  await req('/api/auth/email-otp/request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'verified@medfai.edu.vn' }),
  });
  const verifiedLogin = await req('/api/auth/email-otp/verify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'verified@medfai.edu.vn', code: sentEmails.at(-1).code }),
  });
  assert.equal(verifiedLogin.status, 201);
  const verifiedCookie = extractCookie(verifiedLogin, 'qlv_admin_session');

  const vChat = await req('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: verifiedCookie },
    body: JSON.stringify({ messages: [{ role: 'user', text: 'Giải phẫu tim gồm mấy buồng?' }] }),
  });
  assert.equal(vChat.status, 200);
  const vChatBody = await vChat.json();
  assert.equal(vChatBody.limit, 20);
  assert.equal(vChatBody.remaining, 19);

  assert.equal((await req('/api/unsplash/search?q=heart', {
    headers: { Cookie: verifiedCookie },
  })).status, 200);
});
