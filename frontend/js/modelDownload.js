// Tải tệp mô hình 3D, không bao giờ chờ mãi: mạng di động có lúc đứt mà trình duyệt không báo lỗi. Chỉ bodyViewer3d.js dùng.
const STALL_MS = 12_000;                 // chừng này không nhận thêm được gì thì bỏ lượt đang chờ và xin lại
const RETRY_AFTER_MS = [500, 2000];

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const kept = new Map();                  // url -> ArrayBuffer, để mở lại hay đổi bản không phải tải lần nữa
const running = new Map();               // url -> { promise, listeners }: hai nơi cùng xin một tệp thì tải một lần
export const isDownloaded = (url) => kept.has(url);
// Giải phóng bản rất nhẹ (-mini) khỏi bộ nhớ sau khi bản nhẹ hơn đã lắp xong.
export const evict = (url) => kept.delete(url);

async function attempt(url, tell) {
  const abort = new AbortController();
  let timer = 0;
  const alive = () => {
    clearTimeout(timer);
    timer = setTimeout(() => abort.abort(), STALL_MS);
  };
  alive();
  try {
    const res = await fetch(url, { signal: abort.signal });
    if (!res.ok) throw Object.assign(new Error(`${url}: ${res.status}`), { final: res.status < 500 && res.status !== 429 });
    alive();
    if (!res.body?.getReader) return await res.arrayBuffer();
    const total = Number(res.headers.get('Content-Length')) || 0;
    const reader = res.body.getReader();
    const pieces = [];
    let loaded = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      alive();
      pieces.push(value);
      loaded += value.byteLength;
      tell(loaded, total);
    }
    return await new Blob(pieces).arrayBuffer();
  } finally {
    clearTimeout(timer);
  }
}

async function run(url, tell) {
  for (let i = 0; ; i += 1) {
    try {
      const data = await attempt(url, tell);
      kept.set(url, data);
      return data;
    } catch (err) {
      if (err.final || i === RETRY_AFTER_MS.length) throw err;
      await wait(RETRY_AFTER_MS[i]);
    }
  }
}

// onBytes(đã nhận, tổng): tổng là 0 khi máy chủ không cho biết.
export function download(url, onBytes) {
  if (kept.has(url)) return Promise.resolve(kept.get(url));
  let job = running.get(url);
  if (!job) {
    const listeners = new Set();
    job = { listeners, promise: run(url, (...bytes) => listeners.forEach((fn) => fn(...bytes))).finally(() => running.delete(url)) };
    running.set(url, job);
  }
  if (onBytes) job.listeners.add(onBytes);
  return job.promise;
}
