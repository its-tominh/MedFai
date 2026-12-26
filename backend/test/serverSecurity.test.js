import test from 'node:test';
import assert from 'node:assert/strict';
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
  let forceEmailConflictOnce = false;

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
    isDbConfigured: () => true,
    async checkDb() { return { ok: true }; },
    async deleteExpiredAdminSessions() {},
    async deleteExpiredAuthChallenges() {},
    async listAccountIdentities() { return []; },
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
      for (const acc of accounts.values()) {
        if (acc.username.toLowerCase() === username.toLowerCase() || (email && acc.email?.toLowerCase() === email.toLowerCase())) {
          throw Object.assign(new AppError(500, 'Lỗi cơ sở dữ liệu.'), { code: '23505' });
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
      };
      attempts.set(attemptId, row);
      return row;
    },
    async getQuizAttempt(attemptId, quizId) {
      const row = attempts.get(attemptId);
      return row && row.quiz_id === quizId ? row : null;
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
    assert.match(csp, /script-src[^;]*https:\/\/cdn\.jsdelivr\.net/);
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
