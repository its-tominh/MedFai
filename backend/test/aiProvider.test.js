import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

// Nhà cung cấp AI được chọn ngay lúc nạp aiAgent.js, nên đặt biến môi trường trước rồi mới import. Khoá ở đây là khoá giả.
Object.assign(process.env, { AI_PROVIDER: 'motapis', MOTAPIS_API_KEY: 'test', MOTAPIS_BASE_URL: 'https://motapis.test/v1', GEMINI_MODEL: 'gemini-test', GEMINI_FALLBACK_MODEL: '' });
const { answerChat, expandQueries, isProviderNotice, thinkingLevelFor } = await import('../aiAgent.js');
const { EMBEDDING_DIMENSION, EMBEDDING_MODEL, embed, l2Normalize } = await import('../vectorDb.js');
const { withAiUsage } = await import('../aiUsage.js');

const NOTICE = '本站仅限主流 Coding 客户端/CLI 使用（Codex、Claude Code 等），当前客户端不支持。';
const chat = { question: 'Cơ nhị đầu cánh tay làm gì?', history: [], context: null, terms: [] };
const realFetch = globalThis.fetch;
let asked = [];
let geminiCalls = [];
let motapis = NOTICE;

const json = (body) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  const urlStr = String(url?.url || url);
  const { host } = new URL(urlStr);
  asked.push(host);
  if (host === 'motapis.test') return json({ choices: [{ message: { content: motapis } }] });
  let reqBody = null;
  try { reqBody = typeof init.body === 'string' ? JSON.parse(init.body) : null; } catch { reqBody = null; }
  geminiCalls.push({ url: urlStr, body: reqBody });
  if (urlStr.includes('batchEmbedContents') || urlStr.includes('embedContent')) {
    const count = Array.isArray(reqBody?.requests) ? reqBody.requests.length : 1;
    const rawVec = Array.from({ length: EMBEDDING_DIMENSION }, (_, i) => (i === 0 ? 3 : i === 1 ? 4 : 0.1));
    return json({ embeddings: Array.from({ length: count }, () => ({ values: [...rawVec] })) });
  }
  const replyText = urlStr.includes('gemini-3.5-flash-lite') || urlStr.includes('gemini-3.8-flash') || urlStr.includes('gemini-3.6-flash')
    ? '["cấu tạo mạch vành","nhánh động mạch vành"]'
    : null;
  if (replyText && !urlStr.includes('stream')) {
    return json({
      candidates: [{ content: { role: 'model', parts: [{ text: replyText }] } }],
      usageMetadata: { promptTokenCount: 25, candidatesTokenCount: 10 },
    });
  }
  const parts = ['{"answer":"Gấp ', 'cẳng tay.","next":[]}'].map((text) => ({ candidates: [{ content: { role: 'model', parts: [{ text }] } }] }));
  if (!urlStr.includes('stream')) return json({ candidates: [{ content: { role: 'model', parts: parts.map((p) => p.candidates[0].content.parts[0]) } }] });
  return new Response(parts.map((p) => `data: ${JSON.stringify(p)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } });
};
beforeEach(() => { asked = []; geminiCalls = []; motapis = NOTICE; delete process.env.GEMINI_API_KEY; });
after(() => { globalThis.fetch = realFetch; });

test('nhận ra thông báo của nhà cung cấp, không lẫn với câu trả lời thật', () => {
  assert.ok(isProviderNotice(NOTICE));
  assert.ok(isProviderNotice('This client is not supported.'));
  assert.ok(!isProviderNotice('{"answer":"OK"}'));
  assert.ok(!isProviderNotice('Huyệt Hợp cốc (合谷) nằm ở mu bàn tay.'));
  assert.ok(!isProviderNotice('Cơ gấp cẳng tay.'.normalize('NFD')));
});

test('Motapis từ chối: không đưa thông báo đó cho người học và không gọi lại', async () => {
  await assert.rejects(answerChat(chat, []), (err) => err.status === 502 && !/客户端/.test(err.message));
  assert.deepEqual(asked, ['motapis.test']);
});

test('Motapis từ chối mà có khoá Gemini thì Gemini trả lời thay', async () => {
  process.env.GEMINI_API_KEY = 'test';
  assert.equal((await answerChat(chat, [])).text, 'Gấp cẳng tay.');
  assert.deepEqual(asked, ['motapis.test', 'generativelanguage.googleapis.com']);
});

test('Gemini trả lời thay cũng hiện chữ dần', async () => {
  process.env.GEMINI_API_KEY = 'test';
  const seen = [];
  const { text } = await answerChat(chat, [], { onText: (part) => seen.push(part.text) });
  assert.equal(text, 'Gấp cẳng tay.');
  assert.equal(seen[0], 'Gấp');
});

test('Motapis trả lời được thì không gọi tới Gemini', async () => {
  process.env.GEMINI_API_KEY = 'test';
  motapis = '{"answer":"Gấp và ngửa cẳng tay.","next":[]}';
  assert.equal((await answerChat(chat, [])).text, 'Gấp và ngửa cẳng tay.');
  assert.deepEqual(asked, ['motapis.test']);
});

test('l2Normalize chuẩn hoá vector đơn vị và xử lý an toàn vector 0', () => {
  const unit = l2Normalize([3, 4]);
  assert.ok(Math.abs(unit[0] - 0.6) < 1e-9);
  assert.ok(Math.abs(unit[1] - 0.8) < 1e-9);
  assert.ok(Math.abs(Math.hypot(...unit) - 1) < 1e-9);

  const zeroInput = [0, 0, 0];
  const zeroOut = l2Normalize(zeroInput);
  assert.deepEqual(zeroOut, [0, 0, 0]);
  assert.notEqual(zeroOut, zeroInput);

  const safe = l2Normalize([Number.NaN, 3, 4]);
  assert.ok(Math.abs(Math.hypot(...safe) - 1) < 1e-9);
});

test('embed chuẩn hoá vector 768 chiều và ghi nhận token embedding qua recordTokens', async () => {
  process.env.GEMINI_API_KEY = 'test';
  const recorded = [];
  const mockDb = {
    startAiUsage: async () => ({ id: 99, usedToday: 0, spentToday: 0, limit: null }),
    finishAiUsage: async (payload) => { recorded.push(payload); },
  };
  const texts = ['Động mạch vành phải nuôi thất phải.', 'Động mạch vành trái chia hai nhánh lớn.'];
  const expectedTokens = Math.max(1, Math.ceil(texts.join('').length / 3));

  const vectors = await withAiUsage({ accountId: 'acc-1', kind: 'ingest_document', db: mockDb }, () => embed(texts, 'RETRIEVAL_DOCUMENT'));
  assert.equal(vectors.length, 2);
  for (const vec of vectors) {
    assert.equal(vec.length, EMBEDDING_DIMENSION);
    const norm = Math.hypot(...vec);
    assert.ok(Math.abs(norm - 1) < 1e-6, `Expected unit norm, got ${norm}`);
  }
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].model, EMBEDDING_MODEL);
  assert.equal(recorded[0].inputTokens, expectedTokens);
  assert.equal(recorded[0].outputTokens, 0);

  // Ngoài withAiUsage vẫn chạy bình thường (recordTokens là no-op)
  const standalone = await embed(['Kiểm tra ngoài scope'], 'RETRIEVAL_QUERY');
  assert.equal(standalone.length, 1);
  assert.ok(Math.abs(Math.hypot(...standalone[0]) - 1) < 1e-6);
});

test('thinkingLevelFor và expandQueries dùng model nhẹ cùng thinkingConfig MINIMAL/LOW', async () => {
  assert.equal(thinkingLevelFor('gemini-3.5-flash-lite', 'MINIMAL'), 'MINIMAL');
  assert.equal(thinkingLevelFor('gemini-3.6-flash', 'MINIMAL'), 'MINIMAL');
  assert.equal(thinkingLevelFor('gemini-3.8-flash', 'MINIMAL'), 'LOW');
  assert.equal(thinkingLevelFor('gemini-2.5-flash', 'MINIMAL'), 'LOW');
  assert.equal(thinkingLevelFor('gemini-4-flash', 'MINIMAL'), 'LOW');
  assert.equal(thinkingLevelFor('gemini-3.8-flash', 'MEDIUM'), 'MEDIUM');

  process.env.GEMINI_API_KEY = 'test';
  const sub1 = await expandQueries('Động mạch vành', { provider: 'gemini', models: ['gemini-3.6-flash', 'gemini-3.5-flash-lite'] });
  assert.deepEqual(sub1, ['cấu tạo mạch vành', 'nhánh động mạch vành']);
  assert.match(geminiCalls[0].url, /gemini-3\.5-flash-lite/);
  assert.equal(geminiCalls[0].body?.generationConfig?.thinkingConfig?.thinkingLevel, 'MINIMAL');

  const sub2 = await expandQueries('Động mạch vành', { provider: 'gemini', models: ['gemini-3.8-flash', ''] });
  assert.deepEqual(sub2, ['cấu tạo mạch vành', 'nhánh động mạch vành']);
  assert.match(geminiCalls[1].url, /gemini-3\.8-flash/);
  assert.equal(geminiCalls[1].body?.generationConfig?.thinkingConfig?.thinkingLevel, 'LOW');
});

test('GEMINI_MODEL mặc định đã chuyển từ gemini-3.5-flash sang gemini-3.6-flash', async () => {
  const prev = { ...process.env };
  try {
    process.env.AI_PROVIDER = 'gemini';
    delete process.env.GEMINI_MODEL;
    delete process.env.GEMINI_FALLBACK_MODEL;
    process.env.GEMINI_API_KEY = 'test';
    const fresh = await import(`../aiAgent.js?checkDefault=${Date.now()}`);
    const status = fresh.getAiGenerationStatus();
    assert.equal(status.model, 'gemini-3.6-flash');
    assert.equal(status.chatModel, 'gemini-3.5-flash-lite');
  } finally {
    process.env = prev;
  }
});
