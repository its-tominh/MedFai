import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import worker from '../../cloudflare/worker.js';
import { realClientIp } from '../rateLimits.js';
import { createApp } from '../server.js';
import { staticFiles } from '../staticFiles.js';

const file = (name) => fileURLToPath(new URL(`../../${name}`, import.meta.url));
const listen = (t, app) => new Promise((resolve) => {
  const server = app.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`));
  t.after(() => server.close());
});

// frontend/_headers: { '/vendor/*': { 'cache-control': '...' } }
function headerRules() {
  const rules = {};
  let rule;
  for (const line of readFileSync(file('frontend/_headers'), 'utf8').split('\n').filter((l) => l.trim() && !l.startsWith('#'))) {
    if (!line.startsWith(' ')) rule = rules[line.trim()] = {};
    else if (!line.trim().startsWith('!')) rule[line.slice(0, line.indexOf(':')).trim().toLowerCase()] = line.slice(line.indexOf(':') + 1).trim();
  }
  return rules;
}

test('header của bản trên Cloudflare giống bản trên Vercel', async (t) => {
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  t.after(() => { if (before === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = before; });
  const rules = headerRules();
  const { headers } = await fetch(`${await listen(t, createApp({ db: {} }))}/index.html`);
  for (const [name, value] of Object.entries(rules['/*'])) assert.equal(headers.get(name), value, name);

  const origin = await listen(t, express().use(staticFiles(file('frontend'))));
  for (const [rule, path] of [['/vendor/*', 'vendor/open-anatomy-3d-0.1.0/index.js'], ['/fonts/*', 'fonts/jakarta-vi.woff2?v=1'], ['/models/*', 'models/poster-male.webp?v=1']]) {
    const age = /max-age=(\d+)/;
    const vercel = (await fetch(`${origin}/${path}`)).headers.get('cache-control');
    assert.equal(age.exec(rules[rule]['cache-control'])[1], age.exec(vercel)[1], rule);
    assert.match(rules[rule]['cache-control'], /immutable/);
  }
});

test('worker chuyển API về máy chủ gốc, giữ cookie, mã lỗi và nội dung; tệp khác lấy ở Cloudflare', async (t) => {
  const app = express();
  app.use(express.json());
  app.all('/{*all}', (req, res) => res.status(req.body?.bad ? 409 : 201).cookie('a', '1').json({
    method: req.method, url: req.url, cookie: req.get('cookie'), body: req.body ?? null, ip: req.get('x-medfai-client-ip') ?? null, key: req.get('x-medfai-proxy') ?? null,
  }));
  const env = { ORIGIN: await listen(t, app), ASSETS: { fetch: async (request) => new Response(`tệp ${new URL(request.url).pathname}`) } };
  const call = (path, init, more) => worker.fetch(new Request(`https://medfai.example${path}`, init), { ...env, ...more });

  const forged = { cookie: 'qlv=1', 'x-medfai-client-ip': '6.6.6.6', 'x-medfai-proxy': 'doan-mo', 'cf-connecting-ip': '1.2.3.4' };
  const got = await call('/api/x?y=1', { headers: forged });
  assert.equal(got.status, 201);
  assert.match(got.headers.get('set-cookie'), /a=1/);
  assert.deepEqual(await got.json(), { method: 'GET', url: '/api/x?y=1', cookie: 'qlv=1', body: null, ip: null, key: null });

  const post = { method: 'POST', headers: { ...forged, 'content-type': 'application/json' }, body: '{"bad":true}', duplex: 'half' };
  const sent = await call('/api/x', post, { PROXY_SECRET: 's' });
  assert.equal(sent.status, 409);
  const body = await sent.json();
  assert.deepEqual([body.body, body.ip, body.key], [{ bad: true }, '1.2.3.4', 's']);

  assert.equal(await (await call('/js/app.js')).text(), 'tệp /js/app.js');
  assert.equal(await (await call('/models/poster-male.webp?v=1')).text(), 'tệp /models/poster-male.webp');
  const piece = '/models/body-male.glb?v=1&part=0&of=2';
  assert.equal((await (await call(piece)).json()).url, piece);

  t.mock.method(console, 'error', () => {});
  const down = await call('/api/x', {}, { ORIGIN: 'http://127.0.0.1:1' });
  assert.equal(down.status, 502);
  assert.match((await down.json()).error, /Không kết nối được/);
});

test('địa chỉ thật chỉ được tin khi có đúng PROXY_SECRET', async (t) => {
  const before = process.env.PROXY_SECRET;
  t.after(() => { if (before === undefined) delete process.env.PROXY_SECRET; else process.env.PROXY_SECRET = before; });
  const origin = await listen(t, express().use(realClientIp).get('/', (req, res) => res.json(req.ip)));
  const ipFor = async (headers) => (await fetch(origin, { headers })).json();
  const named = { 'x-medfai-client-ip': '1.2.3.4', 'x-medfai-proxy': 'dung' };
  delete process.env.PROXY_SECRET;
  assert.match(await ipFor(named), /127\.0\.0\.1/);
  assert.match(await ipFor({ 'x-medfai-client-ip': '1.2.3.4', 'x-medfai-proxy': '' }), /127\.0\.0\.1/);
  process.env.PROXY_SECRET = 'dung';
  assert.equal(await ipFor(named), '1.2.3.4');
  assert.match(await ipFor({ ...named, 'x-medfai-proxy': 'sai' }), /127\.0\.0\.1/);
  assert.match(await ipFor({ ...named, 'x-medfai-client-ip': 'abc' }), /127\.0\.0\.1/);
});
