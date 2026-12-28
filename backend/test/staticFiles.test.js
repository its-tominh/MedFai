import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { dailyQuizWindow } from '../quizRules.js';
import { staticFiles } from '../staticFiles.js';

const ROOT = fileURLToPath(new URL('../../frontend/', import.meta.url));
const MODELS = fileURLToPath(new URL('../../frontend/models/', import.meta.url));
const MODEL_FILES = fileURLToPath(new URL('../../frontend/js/modelFiles.js', import.meta.url));

test('MODEL_VERSION đổi theo nội dung các tệp mô hình 3D', () => {
  const isMini = (name) => /-mini\.glb$|\.webp$/.test(name);
  const isLite = (name) => name.endsWith('-lite.glb');
  for (const [constant, wants] of [['MODEL_VERSION', (name) => !isMini(name) && !isLite(name)], ['LITE_VERSION', isLite], ['MINI_VERSION', isMini]]) {
    const hash = createHash('sha1');
    for (const name of readdirSync(MODELS).filter((n) => /\.(?:glb|webp)$/.test(n) && wants(n)).sort()) {
      hash.update(name).update(createHash('sha1').update(readFileSync(path.join(MODELS, name))).digest());
    }
    const version = readFileSync(MODEL_FILES, 'utf8').match(new RegExp(`${constant} = '([^']*)'`))?.[1];
    const wanted = hash.digest('hex').slice(0, 10);
    assert.ok(version === wanted, `Tệp mô hình đã đổi: sửa ${constant} trong frontend/js/modelFiles.js thành '${wanted}'`);
  }
});

test('mọi bộ phận của bản nhẹ có mức lưới thưa cho máy yếu', () => {
  for (const name of ['body-male', 'more-male', 'body-female', 'more-female']) {
    const bytes = readFileSync(path.join(MODELS, `${name}-lite.glb`));
    const { meshes, accessors } = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)));
    for (const { name: part, primitives: [{ indices, extras }] } of meshes) {
      assert.ok(extras?.far > 0 && extras.far < accessors[indices].count, `${name}: ${part}. Chạy node scripts/makeMiniModels.js`);
    }
  }
});

test('ảnh chờ trong index.html dùng đúng số phiên bản', async () => {
  const { posterUrl } = await import('../../frontend/js/modelFiles.js');
  const html = readFileSync(path.join(MODELS, '..', 'index.html'), 'utf8');
  const urls = html.match(/models\/poster-[^"]+/g);
  assert.equal(urls.length, 3);
  for (const url of urls) assert.equal(url, posterUrl('male'));
});

test('ba bản của một mô hình có cùng tên bộ phận', () => {
  const namesOf = (file) => {
    const bytes = readFileSync(path.join(MODELS, file));
    return JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12))).nodes.map((node) => node.name).sort();
  };
  for (const name of ['body-male', 'more-male', 'body-female', 'more-female']) {
    assert.deepEqual(namesOf(`${name}-mini.glb`), namesOf(`${name}-lite.glb`), `Chạy lại node scripts/makeMiniModels.js cho ${name}`);
  }
});

test('Tệp có phiên bản được giữ lâu, tệp khác luôn được hỏi lại theo nội dung', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'medfai-static-'));
  const script = path.join(dir, 'a.js');
  writeFileSync(script, 'let a = 1;');
  writeFileSync(path.join(dir, 'body.glb'), 'glTF');
  writeFileSync(path.join(dir, 'chu.woff2'), 'wOF2');
  const server = express().use(staticFiles(dir)).listen(0);
  t.after(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });
  const get = (url, headers) => fetch(`http://127.0.0.1:${server.address().port}/${url}`, { headers });

  assert.match((await get('body.glb?v=1')).headers.get('cache-control'), /max-age=31536000.*immutable/);
  assert.match((await get('chu.woff2?v=1')).headers.get('cache-control'), /max-age=31536000.*immutable/);
  assert.match((await get('body.glb')).headers.get('cache-control'), /max-age=0/);

  const first = await get('a.js');
  assert.match(first.headers.get('cache-control'), /max-age=0.*must-revalidate/);
  // fetch() của Node tự thêm "no-cache" khi có If-None-Match; trình duyệt mở lại trang thì không.
  const again = { 'If-None-Match': first.headers.get('etag'), 'Cache-Control': 'max-age=0' };
  assert.equal((await get('a.js', again)).status, 304);

  // Cùng kích thước, khác nội dung.
  const { atime, mtimeMs } = statSync(script);
  writeFileSync(script, 'let a = 2;');
  utimesSync(script, atime, new Date(mtimeMs + 2000));
  const next = await get('a.js', again);
  assert.equal(next.status, 200);
  assert.equal(await next.text(), 'let a = 2;');

  // Tệp lớn (> 512 KB) dùng weak ETag thay vì băm đồng bộ toàn tệp và vẫn hỗ trợ 304.
  writeFileSync(path.join(dir, 'big.glb'), Buffer.alloc(600 * 1024, 0x41));
  const big = await get('big.glb');
  assert.equal(big.status, 200);
  assert.match(big.headers.get('etag') || '', /^W\/"/);
  assert.equal((await get('big.glb', { 'If-None-Match': big.headers.get('etag'), 'Cache-Control': 'max-age=0' })).status, 304);

  // Mảnh cắt vượt quá kích thước tệp nhỏ hoặc tệp rỗng không làm hỏng Content-Length.
  mkdirSync(path.join(dir, 'models'));
  writeFileSync(path.join(dir, 'models', 'tiny.glb'), Buffer.from('12345'));
  writeFileSync(path.join(dir, 'models', 'empty.glb'), Buffer.alloc(0));
  const tinyFallback = await get('models/tiny.glb?part=3&of=4');
  assert.equal(tinyFallback.status, 200);
  assert.equal(await tinyFallback.text(), '12345');
  const emptyFallback = await get('models/empty.glb?part=0&of=2');
  assert.equal(emptyFallback.status, 200);
  assert.equal((await emptyFallback.arrayBuffer()).byteLength, 0);
  const postPiece = await fetch(`http://127.0.0.1:${server.address().port}/models/tiny.glb?part=0&of=2`, { method: 'POST' });
  assert.equal(postPiece.status, 404);
});

test('mã của trang giữ được lâu theo mã bản web, bản cũ không bao giờ lẫn vào bản mới', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'medfai-release-'));
  for (const name of ['js', 'data']) mkdirSync(path.join(dir, name));
  writeFileSync(path.join(dir, 'index.html'), '<link rel="stylesheet" href="style.css"><script src="js/a.js"></script>');
  writeFileSync(path.join(dir, 'style.css'), 'a{}');
  writeFileSync(path.join(dir, 'js', 'a.js'), 'let a = 1;');
  writeFileSync(path.join(dir, 'data', 'b.json'), '{}');
  const server = express().use(staticFiles(dir)).listen(0);
  t.after(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });
  const get = (url) => fetch(`http://127.0.0.1:${server.address().port}${url}`);
  const cacheOf = async (url) => (await get(url)).headers.get('cache-control');
  const page = async () => {
    const res = await get('/');
    assert.match(res.headers.get('cache-control'), /max-age=0.*must-revalidate/);
    const html = await res.text();
    return { js: html.match(/src="([^"]+)"/)[1], css: `/${html.match(/href="([^"]+)"/)[1]}` };
  };

  const old = await page();
  assert.match(old.js, /^\/r-[0-9a-f]{10}\/js\/a\.js$/);
  for (const url of [old.js, old.css, old.js.replace('js/a.js', 'data/b.json')]) assert.match(await cacheOf(url), /max-age=31536000.*immutable/, url);

  writeFileSync(path.join(dir, 'js', 'a.js'), 'let a = 22;');
  const now = await page();
  assert.notEqual(now.js, old.js);
  assert.notEqual(now.css, old.css);
  assert.equal(await (await get(now.js)).text(), 'let a = 22;');
  assert.match(await cacheOf(now.js), /immutable/);
  for (const url of [old.js, old.css]) {
    assert.equal((await get(url)).status, 200);
    assert.equal(await cacheOf(url), 'no-store');
  }
  const missing = await get(now.js.replace('a.js', 'khong-co.js'));
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('cache-control'), 'no-store');
});

test('index.html gửi đi trỏ mọi tệp js, data và style.css tới bản web hiện tại', async (t) => {
  const server = express().use(staticFiles(ROOT)).listen(0);
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const html = await (await fetch(base)).text();
  assert.doesNotMatch(html, /["'](?:\.?\/)?(?:js|data)\/|["']style\.css["']/);
  const urls = [...new Set(html.match(/\/r-[0-9a-f]{10}\/js\/[\w-]+\.js/g))];
  assert.ok(urls.length >= 12);
  for (const url of urls) assert.match((await fetch(base + url)).headers.get('cache-control'), /immutable/, url);
});

test('tệp mô hình gửi từng đoạn ghép lại đúng bằng tệp gốc, mỗi đoạn đủ nhỏ để CDN giữ', async (t) => {
  const server = express().use(staticFiles(path.join(MODELS, '..'))).listen(0);
  t.after(() => server.close());
  const { bodyPieces, bodyUrl } = await import('../../frontend/js/modelFiles.js');
  const get = (url) => fetch(`http://127.0.0.1:${server.address().port}/${url}`);
  for (const sex of ['male', 'female']) {
    const pieces = await Promise.all(bodyPieces(sex, 'full').map(async (url, idx, list) => {
      const res = await get(url);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('cache-control'), /immutable/);
      assert.match(res.headers.get('etag') || '', new RegExp(`^W/".+-${idx}-${list.length}"$`));
      return Buffer.from(await res.arrayBuffer());
    }));
    for (const piece of pieces) assert.ok(piece.length < 10_000_000);
    assert.ok(Buffer.concat(pieces).equals(readFileSync(path.join(MODELS, `body-${sex}.glb`))));
    assert.equal((await get(`${bodyUrl(sex, 'full')}&part=2&of=2`)).headers.get('content-length'), String(statSync(path.join(MODELS, `body-${sex}.glb`)).size));
  }
  const unversioned0 = await get('models/body-male.glb?part=0&of=2');
  const unversioned1 = await get('models/body-male.glb?part=1&of=2');
  assert.match(unversioned0.headers.get('etag') || '', /^W\/".+-0-2"$/);
  assert.match(unversioned1.headers.get('etag') || '', /^W\/".+-1-2"$/);
  assert.notEqual(unversioned0.headers.get('etag'), unversioned1.headers.get('etag'));
  const piece304 = await fetch(`http://127.0.0.1:${server.address().port}/models/body-male.glb?part=0&of=2`, {
    headers: { 'If-None-Match': unversioned0.headers.get('etag'), 'Cache-Control': 'max-age=0' },
  });
  assert.equal(piece304.status, 304);
  const pieceMismatch = await fetch(`http://127.0.0.1:${server.address().port}/models/body-male.glb?part=1&of=2`, {
    headers: { 'If-None-Match': unversioned0.headers.get('etag'), 'Cache-Control': 'max-age=0' },
  });
  assert.equal(pieceMismatch.status, 200);
  assert.equal((await get('models/khong-co.glb?v=1&part=0&of=2')).status, 404);
});

// iPhone chạy iOS 16.3 trở xuống (iPhone 7, 6s...) không đọc được "(?<!" và "(?<=": một chỗ như vậy là cả trang không mở được.
test('thư viện 3D nằm trong frontend/vendor, trang không lấy mã từ máy chủ khác', async (t) => {
  const root = path.join(MODELS, '..');
  const html = readFileSync(path.join(root, 'index.html'), 'utf8');
  const { imports } = JSON.parse(/<script type="importmap">([\s\S]*?)<\/script>/.exec(html)[1]);
  for (const target of Object.values(imports)) {
    assert.match(target, /^\.\/vendor\/[\w-]+-\d+\.\d+\.\d+\//, 'tên thư mục phải có số phiên bản vì trình duyệt giữ tệp một năm');
    assert.ok(statSync(path.join(root, target)));
    assert.ok(statSync(path.join(root, target.split('/').slice(0, 3).join('/'), 'LICENSE')));
  }
  assert.doesNotMatch(html, /<(?:script|link)[^>]+(?:src|href)="(?:https?:)?\/\//);

  const fileOf = (name, from) => {
    if (name.startsWith('.')) return path.join(path.dirname(from), name);
    const key = Object.keys(imports).find((k) => (k.endsWith('/') ? name.startsWith(k) : name === k));
    assert.ok(key, `${path.basename(from)} cần ${name} nhưng importmap không có`);
    return path.join(root, imports[key], key.endsWith('/') ? name.slice(key.length) : '');
  };
  const seen = new Set();
  const follow = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, name] of readFileSync(file, 'utf8').matchAll(/^(?:import\b[^;'"]*?|\} )(?:from )?['"]([^'"]+)['"];/gm)) follow(fileOf(name, file));
  };
  follow(path.join(root, 'js', 'bodyViewer3d.js'));
  assert.ok([...seen].filter((file) => file.includes('vendor')).length >= 7);

  const server = express().use(staticFiles(root)).listen(0);
  t.after(() => server.close());
  const res = await fetch(`http://127.0.0.1:${server.address().port}/${imports.three}`);
  assert.match(res.headers.get('cache-control'), /max-age=31536000.*immutable/);
});

test('mã của trang không dùng cú pháp mà iPhone cũ không đọc được', () => {
  const root = fileURLToPath(new URL('../../frontend/', import.meta.url));
  const files = ['index.html', ...readdirSync(path.join(root, 'js')).map((name) => path.join('js', name))];
  assert.deepEqual(files.filter((name) => /\(\?<[!=]/.test(readFileSync(path.join(root, name), 'utf8'))), []);
});

test('ảnh chia sẻ, biểu tượng và lịch Daily Quiz trên Vercel trỏ tới thứ có thật', async () => {
  const read = (file) => readFile(new URL(`../../${file}`, import.meta.url));
  const html = String(await read('frontend/index.html'));
  const icons = JSON.parse(await read('frontend/manifest.webmanifest')).icons.map(({ src }) => src);
  const [, share] = html.match(/og:image" content="https:\/\/[^/]+\/([^"?]+)/);
  for (const file of [share, html.match(/apple-touch-icon" href="([^"]+)/)[1], ...icons]) assert.ok((await read(`frontend/${file}`)).length > 1000, file);

  const { crons } = JSON.parse(await read('backend/vercel.json'));
  assert.ok(crons.length);
  for (const { path, schedule } of crons) {
    assert.match(String(await read('backend/server.js')), new RegExp(`app\\.get\\('${path}'`));
    const [minute, hour, ...rest] = schedule.split(' ');
    assert.deepEqual([minute, ...rest], ['0', '*', '*', '*']);   // gói Hobby chỉ cho mỗi lịch chạy một lần một ngày
    // Lịch chạy lúc nào trong giờ đó cũng phải là sau 6 giờ sáng Việt Nam, nếu không sẽ tạo đề của hôm trước.
    const at = dailyQuizWindow(new Date(Date.UTC(2026, 11, 28, Number(hour), 0)));
    assert.equal(at.dailyDate, new Date(Date.UTC(2026, 11, 28, Number(hour) + 7)).toISOString().slice(0, 10));
  }
});
