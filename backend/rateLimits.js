// Giới hạn tần suất. Cả lớp dùng chung một Wi-Fi thì chung một địa chỉ IP, nên mỗi loại thao tác có hai lớp:
//  - theo từng người (tài khoản, lượt chơi, email đang đăng nhập): mức chặt;
//  - theo mạng (IP): mức rộng đủ cho cả giảng đường, chặn máy tự động đổi mã người liên tục.
// Lớp theo người đứng trước để một người bấm quá nhanh không làm hết phần của cả lớp.
import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BUSY_NETWORK = 'Mạng bạn đang dùng có quá nhiều thao tác cùng lúc. Vui lòng đợi một phút rồi thử lại, hoặc chuyển sang 4G.';

// Vercel luôn đứng trước ứng dụng: thiếu TRUST_PROXY ở đó thì mọi người bị tính chung một IP.
export function trustProxyHops(env = process.env) {
  return Number(env.TRUST_PROXY || (env.VERCEL ? 1 : 0));
}

const sameSecret = (a, b) => timingSafeEqual(...[a, b].map((value) => createHash('sha256').update(value).digest()));

// Khách vào qua Cloudflare thì Vercel chỉ thấy địa chỉ của Cloudflare, nên cloudflare/worker.js gửi kèm địa chỉ thật.
// Chỉ tin khi có đúng PROXY_SECRET; thiếu biến này thì khách vào qua Cloudflare bị tính chung một mạng.
export function realClientIp(req, _res, next) {
  const secret = String(process.env.PROXY_SECRET || '').trim();
  const ip = req.get('x-medfai-client-ip');
  if (secret && ip && isIP(ip) && sameSecret(req.get('x-medfai-proxy') || '', secret)) Object.defineProperty(req, 'ip', { value: ip });
  next();
}

const networkKey = (req) => ipKeyGenerator(req.ip || '');
// Băm để không giữ email, tên đăng nhập trong bộ nhớ và khoá luôn ngắn.
const digest = (value) => createHash('sha256').update(value).digest('base64url');

const accountOf = (req) => (req.admin?.id ? `account:${req.admin.id}` : '');

export function playerOf(req) {
  const account = accountOf(req);
  if (account) return account;
  const id = [req.body?.attemptId, req.params?.attemptId, req.query?.player].find((value) => typeof value === 'string' && UUID_RE.test(value));
  return id ? `player:${id.toLowerCase()}` : '';
}

// Kèm IP để người ở mạng khác không khoá được việc đăng nhập của chủ tài khoản.
export function identityOf(req) {
  const account = accountOf(req);
  if (account) return account;
  const name = String(req.body?.identifier || req.body?.username || req.body?.email || '').trim().toLowerCase();
  return name ? `login:${networkKey(req)}:${digest(name)}` : '';
}

function limiter({ windowMs, limit, message, key, onlyFailures = false }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: message },
    keyGenerator: key,
    skip: (req) => !key(req),
    skipSuccessfulRequests: onlyFailures,
  });
}

function layered({ windowMs = MINUTE, person, perPerson, perNetwork, message, networkMessage = BUSY_NETWORK, onlyFailures }) {
  return [
    ...(person ? [limiter({ windowMs, limit: perPerson, message, key: person })] : []),
    limiter({ windowMs, limit: perNetwork, message: networkMessage, key: networkKey, onlyFailures }),
  ];
}

// Mỗi lần gọi tạo bộ đếm mới, để mỗi ứng dụng (và mỗi test) đếm riêng.
export function createRateLimits() {
  return {
    ai: layered({ person: accountOf, perPerson: 6, perNetwork: 60, message: 'Bạn gọi AI quá nhanh. Vui lòng đợi 1 phút rồi thử lại.' }),
    chat: layered({ person: accountOf, perPerson: 10, perNetwork: 200, message: 'Bạn hỏi nhanh quá, đợi mình một phút nhé.' }),
    ingest: layered({ person: accountOf, perPerson: 60, perNetwork: 300, message: 'Đang nạp tài liệu quá nhanh. Vui lòng đợi ít phút rồi thử lại.' }),
    lead: layered({ person: playerOf, perPerson: 10, perNetwork: 600, message: 'Bạn gửi thông tin quá nhiều lần. Vui lòng thử lại sau.' }),
    play: layered({ person: playerOf, perPerson: 120, perNetwork: 3000, message: 'Thao tác quá nhanh. Vui lòng thử lại sau.' }),
    sync: layered({ person: accountOf, perPerson: 60, perNetwork: 3000, message: 'Đồng bộ tiến độ quá nhanh. Vui lòng thử lại sau.' }),
    // Lớp theo mạng chỉ đếm lần sai: cả lớp cùng đăng nhập đúng thì không ai bị chặn.
    login: layered({ person: identityOf, perPerson: 10, perNetwork: 100, onlyFailures: true, message: 'Thao tác đăng nhập quá nhiều lần. Vui lòng thử lại sau ít phút.' }),
    register: layered({
      windowMs: 10 * MINUTE, perNetwork: 100,
      networkMessage: 'Mạng bạn đang dùng vừa tạo quá nhiều tài khoản. Vui lòng đợi 10 phút rồi thử lại, hoặc chuyển sang 4G.',
    }),
    // Resend miễn phí chỉ gửi 100 email mỗi ngày: một mạng không được dùng hết phần của cả web trong một giờ.
    otp: layered({
      windowMs: HOUR, person: identityOf, perPerson: 10, perNetwork: 60, message: 'Bạn yêu cầu mã xác nhận quá nhiều lần. Vui lòng thử lại sau.',
      networkMessage: 'Mạng bạn đang dùng đã xin quá nhiều mã xác nhận. Vui lòng thử lại sau một giờ, hoặc chuyển sang 4G.',
    }),
    cron: layered({ perNetwork: 10, networkMessage: 'Gọi tác vụ Daily Quiz quá nhanh. Vui lòng thử lại sau.' }),
  };
}
