// Đo và giới hạn việc gọi AI: ghi lượt trước khi gọi, cộng token trong lúc gọi, ghi kết quả khi xong.
import { AsyncLocalStorage } from 'node:async_hooks';
import { AppError } from './errors.js';
import * as db from './db.js';

const current = new AsyncLocalStorage();
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const BUDGET_WARNING = 0.8;
const DEFAULT_CHAT_LIMIT = 20;
const DEFAULT_UNVERIFIED_DAILY_LIMIT = 1;
const DEFAULT_UNVERIFIED_CHAT_LIMIT = 5;

const isOn = (value, fallback) => (value === undefined || value === '' ? fallback : String(value).trim().toLowerCase() === 'true');

// Số không âm; để trống = không đặt. Ghi sai thì báo lỗi, vì hiểu nhầm thành "không giới hạn" sẽ tốn tiền thật.
function amount(name) {
  const raw = String(process.env[name] ?? '').trim();
  if (!raw) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) throw new AppError(503, `Máy chủ cấu hình sai: ${name} phải là số không âm.`);
  return value;
}

export function readAiPolicy() {
  return {
    blockParallel: isOn(process.env.AI_BLOCK_PARALLEL, true),
    limitsEnabled: isOn(process.env.AI_LIMITS_ENABLED, false),
    dailyLimit: amount('AI_DAILY_LIMIT'),
    monthlyLimit: amount('AI_MONTHLY_LIMIT'),
    chatDailyLimit: amount('AI_CHAT_DAILY_LIMIT') ?? DEFAULT_CHAT_LIMIT,
    unverifiedDailyLimit: amount('AI_UNVERIFIED_DAILY_LIMIT') ?? DEFAULT_UNVERIFIED_DAILY_LIMIT,
    unverifiedChatDailyLimit: amount('AI_UNVERIFIED_CHAT_DAILY_LIMIT') ?? DEFAULT_UNVERIFIED_CHAT_LIMIT,
    requireEmailVerified: isOn(process.env.AI_REQUIRE_EMAIL_VERIFIED, false),
    dailyBudgetVnd: amount('AI_DAILY_BUDGET_VND'),
    inputPrice: amount('AI_PRICE_INPUT_VND'),
    outputPrice: amount('AI_PRICE_OUTPUT_VND'),
  };
}

// Mốc đầu ngày và đầu tháng theo giờ Việt Nam.
export function vnPeriodStarts(now = new Date()) {
  const vn = new Date(now.getTime() + VN_OFFSET_MS);
  const [y, m, d] = [vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate()];
  return { day: new Date(Date.UTC(y, m, d) - VN_OFFSET_MS), month: new Date(Date.UTC(y, m, 1) - VN_OFFSET_MS) };
}

// Giá tính theo 1 triệu token. Thiếu giá hoặc thiếu số token thì trả null, không đoán.
export function estimateCost({ inputTokens, outputTokens }, { inputPrice, outputPrice }) {
  if (inputTokens === null || outputTokens === null || inputPrice === null || outputPrice === null) return null;
  return Math.round((inputTokens * inputPrice + outputTokens * outputPrice) / 10_000) / 100;
}

// Gọi sau mỗi phản hồi của nhà cung cấp, kể cả phản hồi bị loại rồi soạn lại: lần đó vẫn tính tiền.
export function recordTokens(model, input, output) {
  const usage = current.getStore();
  if (!usage) return;
  usage.model = model;
  if (Number.isFinite(input)) usage.inputTokens = (usage.inputTokens ?? 0) + input;
  if (Number.isFinite(output)) usage.outputTokens = (usage.outputTokens ?? 0) + output;
}

function warnBudget(spent, budget) {
  if (budget && spent >= budget * BUDGET_WARNING) {
    console.warn(`[aiUsage] Chi phí AI ước tính hôm nay đã tới ${Math.round((spent / budget) * 100)}% ngân sách ngày.`);
  }
}

// run nhận { usedToday, limit }: số lượt cùng loại hôm nay của tài khoản (chưa tính lượt này) và hạn mức hiệu lực.
export async function withAiUsage({ accountId = null, kind, db: dbClient = db }, run) {
  const policy = readAiPolicy();
  // Trò chuyện và chính sách theo trạng thái xác minh email luôn cần đếm lượt, nên không đếm được thì không cho gọi.
  const enforced = kind === 'chat'
    || policy.limitsEnabled
    || policy.dailyBudgetVnd !== null
    || policy.requireEmailVerified
    || policy.unverifiedDailyLimit !== null
    || policy.unverifiedChatDailyLimit !== null;
  let id = null;
  let usedToday = 0;
  let limit = null;
  try {
    const started = await dbClient.startAiUsage({ accountId, kind, policy, since: vnPeriodStarts() });
    id = started.id;
    usedToday = started.usedToday;
    limit = started.limit ?? null;
    warnBudget(started.spentToday, policy.dailyBudgetVnd);
  } catch (err) {
    // Chưa chạy db:init mà cũng chưa bật giới hạn nào: vẫn soạn quiz như trước, chỉ không đo được.
    if (enforced || !err.missingSchema) throw err;
    console.warn('[aiUsage] Chưa ghi được lượt gọi AI: hãy chạy "npm run db:init".');
  }

  const usage = { model: null, inputTokens: null, outputTokens: null };
  let status = 'failed';
  try {
    const result = await current.run(usage, run, { usedToday, limit });
    status = 'ok';
    return result;
  } finally {
    if (id !== null) {
      await dbClient.finishAiUsage({ id, status, ...usage, costVnd: estimateCost(usage, policy) })
        .catch((err) => console.error('[aiUsage] Không ghi được kết quả gọi AI:', err.message));
    }
  }
}
