// Gửi các tệp của frontend/ kèm chỉ dẫn lưu đệm cho trình duyệt và CDN.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { stat as statAsync } from 'node:fs/promises';
import path from 'node:path';
import express from 'express';

const YEAR_SECONDS = 31_536_000;
const CDN_SECONDS = 86_400;
const VENDOR_FILE = /[\\/]vendor[\\/][^\\/]+-\d+\.\d+\.\d+[\\/]/;
// Không băm đồng bộ file lớn (> 512 KB, ví dụ .glb không gắn ?v=) để tránh chặn event loop của Node.js.
const MAX_HASH_BYTES = 512 * 1024;

// ETag mặc định của Express chỉ gồm kích thước và giờ sửa. Trên Vercel mọi tệp có chung một giờ sửa, nên sửa mà
// không đổi kích thước thì trình duyệt vẫn dùng bản cũ. Tính theo nội dung cho tệp nhỏ, nhớ lại tới khi tệp đổi.
const tags = new Map();
function weakTag(stat, extra = '') {
  return `W/"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}${extra}"`;
}

function tagOf(filePath, stat) {
  if (stat.size > MAX_HASH_BYTES) return weakTag(stat);
  const stamp = `${stat.size}-${stat.mtimeMs}`;
  const known = tags.get(filePath);
  if (known?.stamp === stamp) return known.tag;
  const tag = `"${createHash('sha1').update(readFileSync(filePath)).digest('base64url')}"`;
  tags.set(filePath, { stamp, tag });
  return tag;
}

function setHeaders(res, filePath, stat) {
  // Mô hình 3D (frontend/js/modelFiles.js) và phông chữ (đầu style.css) có ?v= đổi theo nội dung,
  // thư viện ở vendor/ có số phiên bản trong tên thư mục, nên không bao giờ phải hỏi lại.
  if ((/\.(?:glb|woff2|webp)$/.test(filePath) && res.req.query.v) || VENDOR_FILE.test(filePath)) {
    res.set('Cache-Control', `public, max-age=${YEAR_SECONDS}, s-maxage=${YEAR_SECONDS}, immutable`);
    return;
  }
  // Trình duyệt luôn hỏi lại; CDN giữ giúp một ngày và tự bỏ khi có bản triển khai mới.
  res.set('Cache-Control', `public, max-age=0, s-maxage=${CDN_SECONDS}, must-revalidate`);
  res.set('ETag', tagOf(filePath, stat));
}

// ?part=0&of=2: một đoạn của tệp mô hình. CDN không giữ phản hồi trên 10 MB, nên tệp lớn phải đi từng đoạn.
const MAX_PIECES = 8;
const modelPiece = (dir) => async (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const name = /^\/models\/([\w-]+\.glb)$/.exec(req.path)?.[1];
  const of = Number(req.query.of);
  const part = Number(req.query.part);
  if (!name || !Number.isInteger(of) || !Number.isInteger(part) || of < 1 || of > MAX_PIECES || part < 0 || part >= of) return next();
  const file = path.join(dir, 'models', name);
  let stat;
  try {
    stat = await statAsync(file);
  } catch {
    return next();
  }
  if (!stat.isFile() || stat.size <= 0) return next();
  const step = Math.ceil(stat.size / of);
  const start = part * step;
  const end = Math.min(stat.size, (part + 1) * step) - 1;
  if (start > end) return next();
  // Luôn gắn ETag riêng theo mảnh (part-of) để res.sendFile không tự sinh ETag toàn tệp giống nhau giữa các mảnh.
  res.set('ETag', weakTag(stat, `-${part}-${of}`));
  if (req.query.v) {
    res.set('Cache-Control', `public, max-age=${YEAR_SECONDS}, s-maxage=${YEAR_SECONDS}, immutable`);
  } else {
    res.set('Cache-Control', `public, max-age=0, s-maxage=${CDN_SECONDS}, must-revalidate`);
  }
  return res.sendFile(name, {
    root: path.join(dir, 'models'), cacheControl: false, start, end,
  }, (err) => { if (err && !res.headersSent) next(err); });
};

export const staticFiles = (dir) => express.Router().use(modelPiece(dir), express.static(dir, { extensions: ['html'], setHeaders }));
