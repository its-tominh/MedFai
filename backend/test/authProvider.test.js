import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  normalizeEmail,
  deriveUsernameFromEmail,
  deriveDisplayNameFromEmail,
  hashPassword,
  verifyPassword,
  verifyBearerSecret,
  generateOtpCode,
  hashOtpCode,
  verifyOtpCode,
  canAutoLinkByEmail,
  sanitizeReturnTo,
  createPkcePair,
  resolveAppBaseUrl,
  buildGoogleAuthUrl,
  parseGoogleIdToken,
  buildAuthEmailContent,
} from '../authProvider.js';

function makeFakeJwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.sig`;
}

test('normalizeEmail chuẩn hoá chữ thường và từ chối email sai định dạng', () => {
  assert.equal(normalizeEmail('  Minh.Anh@UMP.EDU.VN  '), 'minh.anh@ump.edu.vn');
  assert.equal(normalizeEmail('khong-co-a-cong'), null);
  assert.equal(normalizeEmail('a@b'), null);
  assert.equal(normalizeEmail(''), null);
});

test('deriveUsernameFromEmail tạo tên đăng nhập hợp lệ [a-z0-9_]{3,50}', () => {
  assert.equal(deriveUsernameFromEmail('nguyen.van-a+y3@gmail.com'), 'nguyen_van_a_y3');
  assert.equal(deriveUsernameFromEmail('a@gmail.com'), 'user_a');
  const withSuffix = deriveUsernameFromEmail(`${'a'.repeat(60)}@gmail.com`, '1f2a');
  assert.match(withSuffix, /^[a-z0-9_]{3,50}$/);
  assert.ok(withSuffix.endsWith('_1f2a'));
});

test('deriveDisplayNameFromEmail tạo tên hiển thị đọc được từ email', () => {
  assert.equal(deriveDisplayNameFromEmail('minh.anh_y3@gmail.com'), 'Minh Anh Y3');
  assert.equal(deriveDisplayNameFromEmail('x@gmail.com'), 'Học viên MedFai');
});

test('OTP 6 số: sinh đúng 6 chữ số, băm và kiểm tra bằng timingSafeEqual', () => {
  for (let i = 0; i < 20; i += 1) {
    assert.match(generateOtpCode(), /^\d{6}$/);
  }
  const id = '11111111-1111-1111-1111-111111111111';
  const hashed = hashOtpCode(id, '042918', 'secret-pepper');
  assert.equal(verifyOtpCode(id, '042918', hashed, 'secret-pepper'), true);
  assert.equal(verifyOtpCode(id, '042919', hashed, 'secret-pepper'), false);
  assert.equal(verifyOtpCode('other-id', '042918', hashed, 'secret-pepper'), false);
  assert.equal(verifyOtpCode(id, '042918', hashed, 'wrong-pepper'), false);
  assert.equal(verifyOtpCode(id, '12345', hashed, 'secret-pepper'), false);
});

test('canAutoLinkByEmail chỉ cho liên kết khi cả Google lẫn tài khoản cũ đều đã xác minh email', () => {
  assert.equal(canAutoLinkByEmail({ email: 'a@gmail.com', email_verified_at: new Date().toISOString() }, true), true);
  assert.equal(canAutoLinkByEmail({ email: 'a@gmail.com', email_verified_at: null }, true), false);
  assert.equal(canAutoLinkByEmail({ email: 'a@gmail.com', email_verified_at: new Date().toISOString() }, false), false);
  assert.equal(canAutoLinkByEmail(null, true), false);
});

test('sanitizeReturnTo chỉ chấp nhận đường dẫn nội bộ an toàn', () => {
  assert.equal(sanitizeReturnTo('/#study'), '/#study');
  assert.equal(sanitizeReturnTo('/?quiz=abc#tao-quiz'), '/?quiz=abc#tao-quiz');
  assert.equal(sanitizeReturnTo('https://evil.example/phish'), '/#study');
  assert.equal(sanitizeReturnTo('//evil.example/phish'), '/#study');
  assert.equal(sanitizeReturnTo('/#study\r\nSet-Cookie: bad=1'), '/#study');
});

test('createPkcePair và buildGoogleAuthUrl tạo đúng tham số OAuth 2.0 PKCE S256', () => {
  const { codeVerifier, codeChallenge } = createPkcePair();
  const expected = createHash('sha256').update(codeVerifier).digest('base64url');
  assert.equal(codeChallenge, expected);

  assert.throws(
    () => buildGoogleAuthUrl({ redirectUri: 'http://localhost:3000/api/auth/google/callback', state: 's', codeChallenge, nonce: 'n', clientId: '' }),
    (err) => err.status === 503
  );

  const authUrl = new URL(buildGoogleAuthUrl({
    redirectUri: 'http://localhost:3000/api/auth/google/callback',
    state: 'st123',
    codeChallenge,
    nonce: 'nc456',
    clientId: 'test-client-id',
  }));
  assert.equal(authUrl.origin, 'https://accounts.google.com');
  assert.equal(authUrl.searchParams.get('client_id'), 'test-client-id');
  assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(authUrl.searchParams.get('code_challenge'), codeChallenge);
  assert.equal(authUrl.searchParams.get('state'), 'st123');
  assert.equal(authUrl.searchParams.get('nonce'), 'nc456');
});

test('parseGoogleIdToken xác thực issuer, audience, hạn dùng và nonce', () => {
  const nowSec = 1_800_000_000;
  const good = makeFakeJwt({
    iss: 'https://accounts.google.com',
    aud: 'cid-1',
    sub: 'google-sub-1',
    email: 'Student@gmail.com',
    email_verified: true,
    name: 'Nguyễn Minh Anh',
    picture: 'https://lh3.googleusercontent.com/avatar.jpg',
    nonce: 'nonce-1',
    exp: nowSec + 3600,
  });
  const parsed = parseGoogleIdToken(good, { expectedAudience: 'cid-1', expectedNonce: 'nonce-1', nowSec });
  assert.deepEqual(parsed, {
    sub: 'google-sub-1',
    email: 'student@gmail.com',
    emailVerified: true,
    name: 'Nguyễn Minh Anh',
    picture: 'https://lh3.googleusercontent.com/avatar.jpg',
  });

  assert.throws(
    () => parseGoogleIdToken(good, { expectedAudience: 'other-cid', expectedNonce: 'nonce-1', nowSec }),
    (err) => err.status === 401
  );
  assert.throws(
    () => parseGoogleIdToken(good, { expectedAudience: 'cid-1', expectedNonce: 'wrong-nonce', nowSec }),
    (err) => err.status === 401
  );
  assert.throws(
    () => parseGoogleIdToken(good, { expectedAudience: 'cid-1', expectedNonce: 'nonce-1', nowSec: nowSec + 4000 }),
    (err) => err.status === 401
  );
});

test('buildAuthEmailContent chèn mã 6 số vào tiêu đề và nội dung cho cả 3 mục đích', () => {
  for (const purpose of ['email_login', 'password_reset', 'email_verify']) {
    const content = buildAuthEmailContent({ code: '654321', purpose });
    assert.ok(content.subject.includes('654321'));
    assert.ok(content.text.includes('654321'));
    assert.ok(content.html.includes('654321'));
  }
});

test('resolveAppBaseUrl tôn trọng x-forwarded-proto trên proxy/Vercel khi chưa đặt APP_BASE_URL', () => {
  const prevUrl = process.env.APP_BASE_URL;
  const prevEnv = process.env.NODE_ENV;
  delete process.env.APP_BASE_URL;
  process.env.NODE_ENV = 'development';
  try {
    const reqVercel = {
      protocol: 'http',
      get: (h) => ({ 'x-forwarded-proto': 'https', host: 'med-fai.vercel.app' })[h.toLowerCase()] || '',
    };
    assert.equal(resolveAppBaseUrl(reqVercel), 'https://med-fai.vercel.app');

    const reqLocal = {
      protocol: 'http',
      get: (h) => ({ host: 'localhost:3000' })[h.toLowerCase()] || '',
    };
    assert.equal(resolveAppBaseUrl(reqLocal), 'http://localhost:3000');

    for (const badHost of ['evil.example/path', 'evil.example?q=1', 'evil.example#frag', 'user:pass@evil.example']) {
      const reqSpoofed = {
        protocol: 'http',
        get: (h) => ({ host: badHost })[h.toLowerCase()] || '',
      };
      assert.throws(() => resolveAppBaseUrl(reqSpoofed), (err) => err.status === 400);
    }

    process.env.NODE_ENV = 'production';
    assert.throws(() => resolveAppBaseUrl(reqVercel), (err) => err.status === 503);

    process.env.APP_BASE_URL = 'https://med-fai.vercel.app/';
    assert.equal(resolveAppBaseUrl(reqVercel), 'https://med-fai.vercel.app');

    for (const badBase of ['javascript:alert(1)', 'https://med-fai.vercel.app?x=1', 'https://med-fai.vercel.app#frag', 'https://u:p@med-fai.vercel.app']) {
      process.env.APP_BASE_URL = badBase;
      assert.throws(() => resolveAppBaseUrl(reqVercel), (err) => err.status === 503);
    }
  } finally {
    if (prevUrl !== undefined) process.env.APP_BASE_URL = prevUrl;
    else delete process.env.APP_BASE_URL;
    if (prevEnv !== undefined) process.env.NODE_ENV = prevEnv;
    else delete process.env.NODE_ENV;
  }
});

test('hashPassword và verifyPassword băm scrypt và kiểm tra đúng sai', async () => {
  const hashed = await hashPassword('MatKhauAnToan123!');
  assert.match(hashed, /^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/);
  assert.equal(await verifyPassword('MatKhauAnToan123!', hashed), true);
  assert.equal(await verifyPassword('SaiMatKhau', hashed), false);
  assert.equal(await verifyPassword('MatKhauAnToan123!', `${hashed}:extra`), false);
  assert.equal(await verifyPassword('MatKhauAnToan123!', 'scrypt:abc:short'), false);
  assert.equal(await verifyPassword('MatKhauAnToan123!', ''), false);
});

test('verifyBearerSecret chỉ chấp nhận Authorization: Bearer khớp chính xác', () => {
  assert.equal(verifyBearerSecret('Bearer my-cron-secret', 'my-cron-secret'), true);
  assert.equal(verifyBearerSecret('bearer my-cron-secret', 'my-cron-secret'), true);
  assert.equal(verifyBearerSecret('Bearer wrong-secret', 'my-cron-secret'), false);
  assert.equal(verifyBearerSecret('Basic my-cron-secret', 'my-cron-secret'), false);
  assert.equal(verifyBearerSecret('my-cron-secret', 'my-cron-secret'), false);
  assert.equal(verifyBearerSecret('Bearer my-cron-secret', ''), false);
  assert.equal(verifyBearerSecret('', 'my-cron-secret'), false);
});
