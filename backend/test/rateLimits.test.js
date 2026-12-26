import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApp } from '../server.js';
import { identityOf, playerOf, trustProxyHops } from '../rateLimits.js';
import { createShortCache } from '../shortCache.js';

const QUIZ_ID = randomUUID();
const OTHER_QUIZ_ID = randomUUID();

function createFakeDb() {
  const quiz = (id, status = 'published') => ({
    id, status, title: 'Quiz thử', topic: null, source: 'manual', streak_bonus: true, boosts_enabled: true, starts_at: null, ends_at: null,
    questions: Array.from({ length: 5 }, (_, i) => ({
      questionType: 'single', question: `Câu ${i}`, options: ['A', 'B', 'C', 'D'], correctIndex: 0, explanation: 'Vì A.',
    })),
  });
  const attempts = new Map();
  const calls = { getQuiz: 0 };
  return {
    calls,
    quizzes: new Map([[QUIZ_ID, quiz(QUIZ_ID)], [OTHER_QUIZ_ID, quiz(OTHER_QUIZ_ID, 'draft')]]),
    isDbConfigured: () => true,
    async getQuiz(id) { calls.getQuiz += 1; return this.quizzes.get(id) || null; },
    async createQuizAttempt({ attemptId, quizId }) {
      if (!this.quizzes.has(quizId)) throw Object.assign(new Error('fk'), { code: '23503' });
      attempts.set(attemptId, { current_index: 0, answers: [], question_started_at: new Date(), completed_at: null });
    },
    async getQuizAttempt(id) { return attempts.get(id) || null; },
    async recordAttemptAnswer({ attemptId, answer, completed }) {
      const attempt = attempts.get(attemptId);
      attempt.answers.push(answer);
      attempt.current_index += 1;
      if (completed) attempt.completed_at = new Date();
      return attempt;
    },
    async recordPlay() {},
    async getRank() { return { rank: 1, total: 1 }; },
    async submitAttemptLead({ score, correctCount, completionTime }) {
      return { score, correct_count: correctCount, completion_time: completionTime, play_count: 1 };
    },
    async getLeaderboard() { return []; },
    async getAdminAccountByIdentifier() { return null; },
  };
}

async function startApp(t) {
  const db = createFakeDb();
  const server = createApp({ db }).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (path, body) => {
    const res = await fetch(base + path, body ? {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    } : {});
    return { status: res.status, body: await res.json() };
  };
  return { db, call };
}

test('60 người chung một Wi-Fi chơi hết quiz và lưu điểm trong cùng một phút mà không ai bị chặn', async (t) => {
  const { db, call } = await startApp(t);
  const statuses = await Promise.all(Array.from({ length: 60 }, async () => {
    const seen = [(await call(`/api/quizzes/${QUIZ_ID}`)).status];
    const { body: { attemptId } } = await call(`/api/quizzes/${QUIZ_ID}/attempts`, {});
    for (let questionIndex = 0; questionIndex < 5; questionIndex += 1) {
      seen.push((await call(`/api/quizzes/${QUIZ_ID}/check`, { attemptId, questionIndex, choice: 0 })).status);
    }
    seen.push((await call(`/api/quizzes/${QUIZ_ID}/preview-score`, { attemptId })).status);
    seen.push((await call(`/api/quizzes/${QUIZ_ID}/leads`, { attemptId, fullName: 'Nguyễn An', playerId: randomUUID() })).status);
    seen.push((await call(`/api/quizzes/${QUIZ_ID}/leaderboard`)).status);
    return seen;
  }));
  assert.deepEqual([...new Set(statuses.flat())].sort(), [200, 201]);
  assert.ok(db.calls.getQuiz < 10, `đọc quiz từ database ${db.calls.getQuiz} lần`);
});

test('một lượt chơi gọi dồn dập thì chỉ lượt đó bị chặn, người cùng mạng vẫn chơi được', async (t) => {
  const { call } = await startApp(t);
  const spammer = (await call(`/api/quizzes/${QUIZ_ID}/attempts`, {})).body.attemptId;
  const neighbour = (await call(`/api/quizzes/${QUIZ_ID}/attempts`, {})).body.attemptId;
  const spam = await Promise.all(Array.from({ length: 130 }, () => call(`/api/quizzes/${QUIZ_ID}/attempts/${spammer}`)));
  assert.equal(spam.filter((r) => r.status === 429).length, 10);
  assert.equal((await call(`/api/quizzes/${QUIZ_ID}/check`, { attemptId: neighbour, questionIndex: 0, choice: 0 })).status, 200);
});

test('đoán mật khẩu một tài khoản vẫn bị chặn sau 10 lần, cả mạng bị chặn sau 100 lần sai', async (t) => {
  const { call } = await startApp(t);
  const login = (identifier) => call('/api/admin/login', { identifier, password: 'sai-mat-khau' });
  for (let i = 0; i < 10; i += 1) assert.equal((await login('nan_nhan')).status, 401);
  assert.equal((await login('nan_nhan')).status, 429);
  assert.equal((await login('NAN_NHAN ')).status, 429, 'đổi chữ hoa hay thêm dấu cách không được tính là người khác');
  for (let i = 0; i < 90; i += 1) assert.equal((await login(`ban_hoc_${i}`)).status, 401);
  const blocked = await login('nguoi_moi');
  assert.equal(blocked.status, 429);
  assert.match(blocked.body.error, /Mạng bạn đang dùng/);
});

test('mã người chơi không hợp lệ thì chỉ tính theo mạng; tài khoản đăng nhập được ưu tiên', () => {
  const id = randomUUID();
  assert.equal(playerOf({ body: { attemptId: 'abc' } }), '');
  assert.equal(playerOf({ body: { attemptId: { $ne: 1 } }, query: {} }), '');
  assert.equal(playerOf({ body: { attemptId: id.toUpperCase() } }), `player:${id}`);
  assert.equal(playerOf({ admin: { id: 'a1' }, body: { attemptId: id } }), 'account:a1');
  assert.equal(identityOf({ ip: '1.2.3.4', body: {} }), '');
  assert.ok(!identityOf({ ip: '1.2.3.4', body: { email: 'an@example.com' } }).includes('an@'));
  assert.notEqual(identityOf({ ip: '1.2.3.4', body: { email: 'an@example.com' } }), identityOf({ ip: '5.6.7.8', body: { email: 'an@example.com' } }));
});

test('trên Vercel mà thiếu TRUST_PROXY thì vẫn đọc IP thật của người dùng', () => {
  assert.equal(trustProxyHops({}), 0);
  assert.equal(trustProxyHops({ VERCEL: '1' }), 1);
  assert.equal(trustProxyHops({ VERCEL: '1', TRUST_PROXY: '0' }), 0);
  assert.equal(trustProxyHops({ TRUST_PROXY: '2' }), 2);
});

test('bản nháp không bị nhớ tạm; quiz bị xoá khi bản nhớ còn hạn thì báo 404', async (t) => {
  const { db, call } = await startApp(t);
  assert.equal((await call(`/api/quizzes/${OTHER_QUIZ_ID}`)).status, 403);
  db.quizzes.get(OTHER_QUIZ_ID).status = 'published';
  assert.equal((await call(`/api/quizzes/${OTHER_QUIZ_ID}`)).status, 200);
  db.quizzes.delete(OTHER_QUIZ_ID);
  assert.equal((await call(`/api/quizzes/${OTHER_QUIZ_ID}/attempts`, {})).status, 404);
  assert.equal((await call(`/api/quizzes/${OTHER_QUIZ_ID}`)).status, 404);
});

test('shortCache gộp lượt đọc cùng lúc, hết hạn thì đọc lại, lỗi thì không nhớ', async () => {
  let clock = 0;
  let loads = 0;
  const cache = createShortCache({ ttlMs: 100, maxEntries: 2, now: () => clock });
  const load = async () => { loads += 1; return loads; };
  assert.deepEqual(await Promise.all([cache.get('a', load), cache.get('a', load)]), [1, 1]);
  clock = 100;
  assert.equal(await cache.get('a', load), 2);
  cache.delete('a');
  assert.equal(await cache.get('a', load), 3);
  await assert.rejects(cache.get('b', async () => { throw new Error('hỏng'); }));
  assert.equal(await cache.get('b', load), 4);
  await cache.get('c', load);
  assert.equal(await cache.get('a', load), 6, 'quá maxEntries thì bỏ mục cũ nhất');
});
