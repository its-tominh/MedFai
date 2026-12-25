import test from 'node:test';
import assert from 'node:assert/strict';
import { estimateCost, readAiPolicy, vnPeriodStarts } from '../aiUsage.js';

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

test('mặc định chỉ chặn chạy trùng, không có hạn mức hay trần chi tiêu; số ghi sai thì báo lỗi', (t) => {
  const names = ['AI_BLOCK_PARALLEL', 'AI_LIMITS_ENABLED', 'AI_DAILY_LIMIT', 'AI_MONTHLY_LIMIT', 'AI_CHAT_DAILY_LIMIT', 'AI_DAILY_BUDGET_VND', 'AI_PRICE_INPUT_VND', 'AI_PRICE_OUTPUT_VND'];
  const before = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  t.after(() => names.forEach((name) => { if (before[name] === undefined) delete process.env[name]; else process.env[name] = before[name]; }));
  names.forEach((name) => delete process.env[name]);
  assert.deepEqual(readAiPolicy(), {
    blockParallel: true, limitsEnabled: false, dailyLimit: null, monthlyLimit: null, chatDailyLimit: 20, dailyBudgetVnd: null, inputPrice: null, outputPrice: null,
  });
  process.env.AI_DAILY_LIMIT = '3 lượt';
  assert.throws(readAiPolicy, /AI_DAILY_LIMIT/);
});
