// Gửi các tệp của frontend/ kèm chỉ dẫn lưu đệm cho trình duyệt và CDN.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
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

// Mã bản web: băm nội dung của js/, data/ và style.css. index.html trỏ mọi tệp đó tới /r-<mã bản>/, nên trình duyệt giữ được
// lâu mà không kẹt bản cũ: web đổi thì địa chỉ đổi, và các tệp của một trang luôn cùng một bản.
const releases = new Map();
function releaseOf(dir) {
  // Trên Vercel tệp không đổi khi máy chủ đang chạy; ở máy lập trình thì tính lại để sửa xong tải lại là thấy.
  if (process.env.NODE_ENV === 'production' && releases.has(dir)) return releases.get(dir);
  const files = ['style.css', ...['js', 'data'].flatMap((folder) => readdirSync(path.join(dir, folder)).sort().map((name) => `${folder}/${name}`))];
  const hash = createHash('sha1');
  for (const name of files) {
    const file = path.join(dir, name);
    const stat = statSync(file);
    // Nhãn của tệp lớn chỉ theo kích thước và giờ sửa, mà trên Vercel giờ sửa không đổi, nên phải băm nội dung.
    hash.update(name).update(stat.size > MAX_HASH_BYTES ? readFileSync(file) : tagOf(file, stat));
  }
  const release = hash.digest('hex').slice(0, 10);
  releases.set(dir, release);
  return release;
}

export const indexPage = (dir) => (_req, res) => {
  const release = releaseOf(dir);
  const html = readFileSync(path.join(dir, 'index.html'), 'utf8')
    .replace(/(["'])(?:\.?\/)?(js|data)\//g, `$1/r-${release}/$2/`)
    .replace('href="style.css"', `href="style.css?v=${release}"`);
  res.set('Cache-Control', `public, max-age=0, s-maxage=${CDN_SECONDS}, must-revalidate`);
  res.set('ETag', `"${createHash('sha1').update(html).digest('base64url')}"`);
  res.type('html').send(html);
};

// /r-<mã bản>/js/app.js là tệp js/app.js. Mã của bản khác (trang mở từ trước khi web cập nhật) thì vẫn gửi tệp hiện có,
// nhưng không cho ai giữ lại, để địa chỉ của bản kia không bao giờ chứa nhầm nội dung.
const releaseFiles = (dir) => {
  const router = express.Router();
  router.use('/r-:release', (req, res, next) => {
    if (!/^\/(?:js|data)\//.test(req.url)) return next('router');
    res.locals.isCurrentRelease = req.params.release === releaseOf(dir);
    next();
  }, express.static(dir, { setHeaders }), (_req, res) => res.set('Cache-Control', 'no-store').sendStatus(404));
  return router;
};

function setHeaders(res, filePath, stat) {
  const isCurrent = res.locals.isCurrentRelease
    ?? (filePath.endsWith('style.css') && res.req.query.v ? res.req.query.v === releaseOf(path.dirname(filePath)) : undefined);
  if (isCurrent === false) {
    res.set('Cache-Control', 'no-store');
    return;
  }
  // Mô hình 3D (frontend/js/modelFiles.js) và phông chữ (đầu style.css) có ?v= đổi theo nội dung,
  // thư viện ở vendor/ có số phiên bản trong tên thư mục, nên không bao giờ phải hỏi lại.
  if (isCurrent || (/\.(?:glb|woff2|webp)$/.test(filePath) && res.req.query.v) || VENDOR_FILE.test(filePath)) {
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

export const staticFiles = (dir) => express.Router()
  .get(['/', '/index', '/index.html'], indexPage(dir))
  .use(releaseFiles(dir), modelPiece(dir), express.static(dir, { extensions: ['html'], setHeaders }));
