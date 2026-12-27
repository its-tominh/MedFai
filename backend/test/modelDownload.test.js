import test from 'node:test';
import assert from 'node:assert/strict';
import { download, evict, isDownloaded } from '../../frontend/js/modelDownload.js';

const HANG = new Promise(() => {});

// Máy chủ giả: mỗi lần gọi fetch lấy một kịch bản. Kịch bản là các đoạn dữ liệu, 'treo', 'lỗi' hoặc mã HTTP.
function fakeServer(t, ...plans) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, { signal }) => {
    const plan = plans[calls.length];
    calls.push(url);
    const aborted = new Promise((_, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); });
    aborted.catch(() => {});
    if (plan === 'lỗi') throw new TypeError('Failed to fetch');
    if (plan === 'treo') return aborted;
    if (typeof plan === 'number') return { ok: false, status: plan };
    const steps = [...plan];
    return {
      ok: true, status: 200, headers: new Headers({ 'Content-Length': '4' }),
      body: { getReader: () => ({ read: async () => {
        const step = steps.shift();
        if (step === 'treo') return Promise.race([HANG, aborted]);
        return step ? { value: Uint8Array.from(step), done: false } : { done: true };
      } }) },
    };
  });
  return calls;
}

// Cho đồng hồ giả chạy tới khi lượt tải xong.
async function finish(t, promise) {
  let done = false;
  const settled = promise.then((value) => ({ value }), (error) => ({ error })).finally(() => { done = true; });
  let seconds = 0;
  while (!done && seconds < 300) {
    t.mock.timers.tick(1000);
    seconds += 1;
    for (let i = 0; i < 20; i += 1) await new Promise((resolve) => { setImmediate(resolve); });
  }
  return { ...(await Promise.race([settled, Promise.resolve({ stuck: true })])), seconds };
}

const bytes = (buffer) => [...new Uint8Array(buffer)];

test('tệp mô hình treo lúc chờ hoặc giữa chừng thì tự tải lại', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = fakeServer(t, 'treo', [[1, 2], 'treo'], [[1, 2], [3, 4]]);
  const heard = [];
  const { value, seconds } = await finish(t, download('a.glb', (...step) => heard.push(step)));
  assert.deepEqual(bytes(value), [1, 2, 3, 4]);
  assert.equal(calls.length, 3);
  assert.deepEqual(heard.at(-1), [4, 4]);
  assert.ok(seconds <= 30, `mất ${seconds} giây`);
});

test('mạng treo mãi thì báo lỗi chứ không chờ vô hạn', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = fakeServer(t, 'treo', 'lỗi', 'treo', [[9]]);
  const { error, seconds } = await finish(t, download('b.glb'));
  assert.ok(error);
  assert.equal(calls.length, 3);
  assert.ok(seconds <= 45, `mất ${seconds} giây`);
  assert.equal(isDownloaded('b.glb'), false);
  assert.deepEqual(bytes((await finish(t, download('b.glb'))).value), [9], 'bấm "Thử lại" thì tải lại từ đầu');
});

test('mạng chậm nhưng vẫn có dữ liệu thì không bị ngắt', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url);
    let left = 6;
    return { ok: true, status: 200, headers: new Headers(), body: { getReader: () => ({ read: () => new Promise((resolve) => {
      left -= 1;
      setTimeout(() => resolve(left < 0 ? { done: true } : { value: Uint8Array.of(left), done: false }), 8000);
    }) }) } };
  });
  const { value, seconds } = await finish(t, download('c.glb'));
  assert.deepEqual(bytes(value), [5, 4, 3, 2, 1, 0]);
  assert.equal(calls.length, 1);
  assert.ok(seconds >= 50);
});

test('thiếu tệp thì báo ngay, hai nơi cùng xin thì tải một lần, tải xong thì giữ lại', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = fakeServer(t, 404, [[7]]);
  assert.ok((await finish(t, download('d.glb'))).error);
  assert.equal(calls.length, 1);
  const [first, second] = [download('e.glb'), download('e.glb')];
  assert.equal((await finish(t, first)).value, (await finish(t, second)).value);
  assert.ok(isDownloaded('e.glb'));
  await finish(t, download('e.glb'));
  assert.equal(calls.length, 2);
  assert.equal(evict('e.glb'), true);
  assert.equal(isDownloaded('e.glb'), false);
  assert.equal(evict('e.glb'), false);
});
