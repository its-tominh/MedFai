import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateCost, readAiPolicy, vnPeriodStarts, withAiUsage, recordTokens } from '../aiUsage.js';

test('ngày và tháng tính theo giờ Việt Nam', () => {
  const { day, month } = vnPeriodStarts(new Date('2026-12-31T17:30:00Z'));   // 00:30 ngày 1/1 ở Việt Nam
  assert.equal(day.toISOString(), '2026-12-31T17:00:00.000Z');
  assert.equal(month.toISOString(), '2026-12-31T17:00:00.000Z');
  assert.equal(vnPeriodStarts(new Date('2026-12-24T16:59:00Z')).day.toISOString(), '2026-12-23T17:00:00.000Z');
});

test('chi phí tính theo 1 triệu token, thiếu giá hoặc token thì không đoán', () => {
  const price = { inputPrice: 75_000, outputPrice: 375_000 };
  assert.equal(estimateCost({ inputTokens: 1000, outputTokens: 2000 }, price), 825);
  assert.equal(estimateCost({ inputTokens: null, outputTokens: 2000 }, price), null);
  assert.equal(estimateCost({ inputTokens: 1000, outputTokens: 2000 }, { inputPrice: null, outputPrice: 1 }), null);
});

test('mặc định chặn chạy trùng và áp trần tài khoản chưa xác minh email; số ghi sai thì báo lỗi', (t) => {
  const names = [
    'AI_BLOCK_PARALLEL', 'AI_LIMITS_ENABLED', 'AI_DAILY_LIMIT', 'AI_MONTHLY_LIMIT', 'AI_CHAT_DAILY_LIMIT',
    'AI_UNVERIFIED_DAILY_LIMIT', 'AI_UNVERIFIED_CHAT_DAILY_LIMIT', 'AI_REQUIRE_EMAIL_VERIFIED',
    'AI_DAILY_BUDGET_VND', 'AI_PRICE_INPUT_VND', 'AI_PRICE_OUTPUT_VND',
  ];
  const before = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  t.after(() => names.forEach((name) => { if (before[name] === undefined) delete process.env[name]; else process.env[name] = before[name]; }));
  names.forEach((name) => delete process.env[name]);
  assert.deepEqual(readAiPolicy(), {
    blockParallel: true,
    limitsEnabled: false,
    dailyLimit: null,
    monthlyLimit: null,
    chatDailyLimit: 20,
    unverifiedDailyLimit: 1,
    unverifiedChatDailyLimit: 5,
    requireEmailVerified: false,
    dailyBudgetVnd: null,
    inputPrice: null,
    outputPrice: null,
  });
  process.env.AI_UNVERIFIED_DAILY_LIMIT = '3';
  process.env.AI_UNVERIFIED_CHAT_DAILY_LIMIT = '7';
  process.env.AI_REQUIRE_EMAIL_VERIFIED = 'true';
  assert.equal(readAiPolicy().unverifiedDailyLimit, 3);
  assert.equal(readAiPolicy().unverifiedChatDailyLimit, 7);
  assert.equal(readAiPolicy().requireEmailVerified, true);

  process.env.AI_DAILY_LIMIT = '3 lượt';
  assert.throws(readAiPolicy, /AI_DAILY_LIMIT/);
  delete process.env.AI_DAILY_LIMIT;
  process.env.AI_UNVERIFIED_DAILY_LIMIT = '-1';
  assert.throws(readAiPolicy, /AI_UNVERIFIED_DAILY_LIMIT/);
});

test('withAiUsage truyền usedToday + limit vào callback, ghi token và bắt buộc db khi có chính sách xác minh', async () => {
  const finished = [];
  const fakeDb = {
    async startAiUsage({ kind }) {
      assert.equal(kind, 'ingest_continue');
      return { id: 42, spentToday: 0, usedToday: 2, limit: 5 };
    },
    async finishAiUsage(payload) {
      finished.push(payload);
    },
  };
  const out = await withAiUsage({ accountId: 'acc-1', kind: 'ingest_continue', db: fakeDb }, async ({ usedToday, limit }) => {
    assert.equal(usedToday, 2);
    assert.equal(limit, 5);
    recordTokens('gemini-3.6-flash', 120, 30);
    return { ok: true };
  });
  assert.deepEqual(out, { ok: true });
  assert.equal(finished.length, 1);
  assert.equal(finished[0].id, 42);
  assert.equal(finished[0].status, 'ok');
  assert.equal(finished[0].inputTokens, 120);
  assert.equal(finished[0].outputTokens, 30);

  const missingSchemaDb = {
    async startAiUsage() {
      throw Object.assign(new Error('missing schema'), { missingSchema: true });
    },
    async finishAiUsage() {},
  };
  await assert.rejects(
    () => withAiUsage({ accountId: 'acc-1', kind: 'generate_quiz', db: missingSchemaDb }, async () => 'nope'),
    /missing schema/,
  );
});
