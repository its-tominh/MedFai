import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

// Nhà cung cấp AI được chọn ngay lúc nạp aiAgent.js, nên đặt biến môi trường trước rồi mới import. Khoá ở đây là khoá giả.
Object.assign(process.env, { AI_PROVIDER: 'motapis', MOTAPIS_API_KEY: 'test', MOTAPIS_BASE_URL: 'https://motapis.test/v1', GEMINI_MODEL: 'gemini-test', GEMINI_FALLBACK_MODEL: '' });
const { answerChat, isProviderNotice } = await import('../aiAgent.js');

const NOTICE = '本站仅限主流 Coding 客户端/CLI 使用（Codex、Claude Code 等），当前客户端不支持。';
const chat = { question: 'Cơ nhị đầu cánh tay làm gì?', history: [], context: null, terms: [] };
const realFetch = globalThis.fetch;
let asked = [];
let motapis = NOTICE;

const json = (body) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = async (url) => {
  const { host } = new URL(url.url || url);
  asked.push(host);
  if (host === 'motapis.test') return json({ choices: [{ message: { content: motapis } }] });
  const parts = ['{"answer":"Gấp ', 'cẳng tay.","next":[]}'].map((text) => ({ candidates: [{ content: { role: 'model', parts: [{ text }] } }] }));
  if (!String(url.url || url).includes('stream')) return json({ candidates: [{ content: { role: 'model', parts: parts.map((p) => p.candidates[0].content.parts[0]) } }] });
  return new Response(parts.map((p) => `data: ${JSON.stringify(p)}\n\n`).join(''), { headers: { 'Content-Type': 'text/event-stream' } });
};
beforeEach(() => { asked = []; motapis = NOTICE; delete process.env.GEMINI_API_KEY; });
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
