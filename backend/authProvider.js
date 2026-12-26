// Xử lý đăng nhập Google OAuth 2.0 (PKCE), gửi mã OTP 6 số qua Resend và các hàm thuần cho xác thực.
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { AppError } from './errors.js';

const scryptAsync = promisify(scrypt);

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 256;
export const OTP_LENGTH = 6;
export const OTP_TTL_MS = 10 * 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const USERNAME_RE = /^[a-z0-9_]{3,50}$/;

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const RESEND_API_URL = 'https://api.resend.com/emails';
const VALID_GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

export function normalizeEmail(raw) {
  const email = String(raw || '').trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) return null;
  return email;
}

export function deriveUsernameFromEmail(email, suffix = '') {
  const local = String(email || '').split('@')[0].toLowerCase();
  let base = local
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!base) base = 'user';
  if (base.length < 3) base = `user_${base}`.slice(0, 50);
  const cleanSuffix = String(suffix || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
  if (!cleanSuffix) return base.slice(0, 50);
  const maxBase = Math.max(3, 50 - cleanSuffix.length - 1);
  return `${base.slice(0, maxBase)}_${cleanSuffix}`;
}

export function deriveDisplayNameFromEmail(email) {
  const local = String(email || '').split('@')[0];
  const cleaned = local
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < 2) return 'Học viên MedFai';
  return cleaned
    .split(' ')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : ''))
    .join(' ')
    .slice(0, 100);
}

export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  return scryptAsync(password, salt, 64).then((key) => `scrypt:${salt}:${key.toString('hex')}`);
}

export async function verifyPassword(password, storedHash) {
  const parts = String(storedHash || '').split(':');
  if (parts.length !== 3) return false;
  const [scheme, salt, encoded] = parts;
  if (scheme !== 'scrypt' || !salt || !encoded || !/^[0-9a-f]{128}$/i.test(encoded)) return false;
  const storedKey = Buffer.from(encoded, 'hex');
  const candidateKey = await scryptAsync(password, salt, 64);
  return storedKey.length === candidateKey.length && timingSafeEqual(storedKey, candidateKey);
}

// So sánh mã bí mật trong header Authorization: Bearer <secret> theo thời gian hằng (chống timing attack).
export function verifyBearerSecret(authHeader, expectedSecret) {
  const secret = String(expectedSecret || '').trim();
  if (!secret) return false;
  const match = /^Bearer\s+(.+)$/i.exec(String(authHeader || '').trim());
  if (!match) return false;
  const candidate = match[1].trim();
  if (!candidate) return false;
  const a = createHash('sha256').update(candidate).digest();
  const b = createHash('sha256').update(secret).digest();
  return timingSafeEqual(a, b);
}

export function generateOtpCode() {
  return String(randomInt(0, 10 ** OTP_LENGTH)).padStart(OTP_LENGTH, '0');
}

export function hashOtpCode(challengeId, code, pepper = process.env.AUTH_OTP_PEPPER || '') {
  return createHash('sha256')
    .update(`${challengeId}:${String(code || '').trim()}:${pepper}`)
    .digest('hex');
}

export function verifyOtpCode(challengeId, code, storedHash, pepper = process.env.AUTH_OTP_PEPPER || '') {
  const cleaned = String(code || '').trim();
  if (!/^\d{6}$/.test(cleaned) || !storedHash) return false;
  const expected = Buffer.from(String(storedHash), 'hex');
  const candidate = Buffer.from(hashOtpCode(challengeId, cleaned, pepper), 'hex');
  return expected.length === candidate.length && timingSafeEqual(expected, candidate);
}

// Chỉ tự liên kết tài khoản cũ theo email khi cả Google lẫn tài khoản MedFai đều đã xác minh email đó,
// tránh kẻ xấu đăng ký trước bằng email của người khác rồi chờ họ bấm Google để chiếm tài khoản.
export function canAutoLinkByEmail(account, providerEmailVerified) {
  return Boolean(providerEmailVerified && account?.email && account?.email_verified_at);
}

export function sanitizeReturnTo(raw) {
  const value = String(raw || '').trim();
  if (!value.startsWith('/') || value.startsWith('//') || /[\r\n]/.test(value)) return '/#study';
  return value.slice(0, 300);
}

export function createPkcePair() {
  const codeVerifier = randomBytes(32).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
  return { codeVerifier, codeChallenge };
}

export function isGoogleAuthConfigured() {
  return Boolean(process.env.GOOGLE_CLIENT_ID?.trim() && process.env.GOOGLE_CLIENT_SECRET?.trim());
}

export function isResendConfigured() {
  return Boolean(process.env.RESEND_API_KEY?.trim() && process.env.EMAIL_FROM?.trim());
}

export function resolveAppBaseUrl(req) {
  const configured = String(process.env.APP_BASE_URL || '').trim().replace(/\/+$/, '');
  if (configured) {
    let parsed;
    try {
      parsed = new URL(configured);
    } catch {
      throw new AppError(503, 'Cấu hình APP_BASE_URL không hợp lệ (phải là URL http hoặc https).');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new AppError(503, 'Cấu hình APP_BASE_URL không hợp lệ (chỉ hỗ trợ http hoặc https).');
    }
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
      throw new AppError(503, 'Cấu hình APP_BASE_URL không hợp lệ (không được chứa thông tin đăng nhập, query hoặc #).');
    }
    return configured;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new AppError(503, 'Máy chủ chưa cấu hình APP_BASE_URL (thiếu APP_BASE_URL trong file .env).');
  }
  const rawProto = String(req.get?.('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase()
    || String(req.protocol || 'http').trim().toLowerCase();
  const proto = rawProto === 'https' ? 'https' : 'http';
  const host = (String(req.get?.('x-forwarded-host') || '').split(',')[0].trim()
    || String(req.get?.('host') || '').trim()
    || 'localhost:3000');
  if (/[\s/@\\?#]/.test(host)) {
    throw new AppError(400, 'Header Host không hợp lệ.');
  }
  let parsed;
  try {
    parsed = new URL(`${proto}://${host}`);
  } catch {
    throw new AppError(400, 'Header Host không hợp lệ.');
  }
  if (!parsed.hostname || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new AppError(400, 'Header Host không hợp lệ.');
  }
  return `${parsed.protocol}//${parsed.host}`;
}

export function buildGoogleAuthUrl({
  redirectUri,
  state,
  codeChallenge,
  nonce,
  clientId = process.env.GOOGLE_CLIENT_ID?.trim(),
}) {
  if (!clientId) {
    throw new AppError(503, 'Máy chủ chưa cấu hình đăng nhập Google (thiếu GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET trong file .env).');
  }
  const url = new URL(GOOGLE_AUTH_URL);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', state);
  url.searchParams.set('nonce', nonce);
  url.searchParams.set('code_challenge', codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('prompt', 'select_account');
  return url.toString();
}

export function parseGoogleIdToken(idToken, { expectedAudience, expectedNonce, nowSec = Math.floor(Date.now() / 1000) }) {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) {
    throw new AppError(502, 'Phản hồi xác thực từ Google không hợp lệ.');
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    throw new AppError(502, 'Không đọc được thông tin tài khoản từ Google.');
  }
  if (!VALID_GOOGLE_ISSUERS.has(payload.iss) || payload.aud !== expectedAudience) {
    throw new AppError(401, 'Phiên xác thực Google không khớp ứng dụng.');
  }
  if (typeof payload.exp !== 'number' || payload.exp < nowSec - 60) {
    throw new AppError(401, 'Phiên xác thực Google đã hết hạn. Vui lòng thử lại.');
  }
  if (expectedNonce && payload.nonce !== expectedNonce) {
    throw new AppError(401, 'Mã xác thực Google không khớp. Vui lòng thử lại.');
  }
  const sub = String(payload.sub || '').trim();
  if (!sub) {
    throw new AppError(502, 'Google không trả về mã định danh tài khoản.');
  }
  const picture = typeof payload.picture === 'string' && payload.picture.startsWith('https://')
    ? payload.picture.slice(0, 500)
    : null;
  return {
    sub,
    email: normalizeEmail(payload.email),
    emailVerified: payload.email_verified === true,
    name: String(payload.name || '').trim().slice(0, 100),
    picture,
  };
}

export async function exchangeGoogleCode({ code, codeVerifier, redirectUri, expectedNonce }) {
  if (!isGoogleAuthConfigured()) {
    throw new AppError(503, 'Máy chủ chưa cấu hình đăng nhập Google (thiếu GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET trong file .env).');
  }
  const clientId = process.env.GOOGLE_CLIENT_ID.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET.trim();
  let res;
  try {
    res = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
        code_verifier: codeVerifier,
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    console.error('[auth/google] Lỗi kết nối token endpoint:', err.message);
    throw new AppError(502, 'Không kết nối được tới máy chủ Google. Vui lòng thử lại.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.id_token) {
    console.error('[auth/google] Đổi mã thất bại:', res.status, data.error || 'unknown');
    throw new AppError(502, 'Đăng nhập Google chưa hoàn tất. Vui lòng thử lại.');
  }
  return parseGoogleIdToken(data.id_token, { expectedAudience: clientId, expectedNonce });
}

export function buildAuthEmailContent({ code, purpose }) {
  const labels = {
    email_login: {
      subject: `[MedFai] Mã đăng nhập của bạn: ${code}`,
      heading: 'Mã đăng nhập MedFai',
      intro: 'Nhập mã 6 chữ số bên dưới để đăng nhập vào tài khoản MedFai:',
    },
    password_reset: {
      subject: `[MedFai] Mã đặt lại mật khẩu: ${code}`,
      heading: 'Đặt lại mật khẩu MedFai',
      intro: 'Nhập mã 6 chữ số bên dưới để đặt mật khẩu mới cho tài khoản MedFai:',
    },
    email_verify: {
      subject: `[MedFai] Mã xác minh email: ${code}`,
      heading: 'Xác minh email tài khoản MedFai',
      intro: 'Nhập mã 6 chữ số bên dưới để xác minh và liên kết email này với tài khoản MedFai:',
    },
  };
  const copy = labels[purpose] || labels.email_login;
  const text = `${copy.heading}\n\n${copy.intro}\n\n${code}\n\nMã có hiệu lực trong 10 phút. Nếu bạn không yêu cầu mã này, hãy bỏ qua email.`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; color: #0f3b66;">
      <h2 style="margin: 0 0 12px; font-size: 20px;">${copy.heading}</h2>
      <p style="margin: 0 0 20px; line-height: 1.5; color: #3f6285;">${copy.intro}</p>
      <div style="font-size: 32px; font-weight: 700; letter-spacing: 6px; padding: 16px 20px; text-align: center; background: #fff4ec; border: 1px solid #fee2e2; border-radius: 14px; color: #c81e3a;">${code}</div>
      <p style="margin: 20px 0 0; font-size: 13px; color: #3f6285;">Mã có hiệu lực trong 10 phút và chỉ dùng được một lần. Nếu bạn không yêu cầu mã này, hãy bỏ qua email.</p>
    </div>
  `.trim();
  return { subject: copy.subject, text, html };
}

export async function sendAuthCodeEmail({ to, code, purpose }) {
  if (!isResendConfigured()) {
    throw new AppError(503, 'Máy chủ chưa cấu hình gửi email (thiếu RESEND_API_KEY hoặc EMAIL_FROM trong file .env).');
  }
  const { subject, text, html } = buildAuthEmailContent({ code, purpose });
  let res;
  try {
    res = await fetch(RESEND_API_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY.trim()}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM.trim(),
        to: [to],
        subject,
        html,
        text,
      }),
      signal: AbortSignal.timeout(12_000),
    });
  } catch (err) {
    console.error('[auth/resend] Lỗi kết nối Resend:', err.message);
    throw new AppError(502, 'Không gửi được email xác nhận lúc này. Vui lòng thử lại sau ít phút.');
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.error('[auth/resend] Gửi email thất bại:', res.status, errText.slice(0, 200));
    if (res.status === 429) {
      throw new AppError(429, 'Hệ thống gửi email đang chạm giới hạn. Vui lòng thử lại sau ít phút.');
    }
    throw new AppError(502, 'Không gửi được email xác nhận lúc này. Vui lòng thử lại sau ít phút.');
  }
}
