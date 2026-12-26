// Máy chủ riêng cho test trình duyệt: PostgreSQL dựng tạm trên máy này + backend thật của MedFai.
// Không đọc backend/.env và chỉ nối tới 127.0.0.1, nên test không bao giờ ghi vào database thật.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

const PORT = Number(process.env.E2E_PORT || 4310);
const DB_NAME = 'medfai_e2e';
const DB_PASSWORD = 'chi-dung-cho-test';

const freePort = () => new Promise((resolve, reject) => {
  const probe = createTcpServer();
  probe.once('error', reject);
  probe.listen(0, '127.0.0.1', () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

// postgres.stop() tự xoá thư mục này.
const dataDir = path.join(tmpdir(), `medfai-e2e-${randomBytes(6).toString('hex')}`);
const dbPort = await freePort();
const postgres = new EmbeddedPostgres({
  databaseDir: dataDir,
  user: 'postgres',
  password: DB_PASSWORD,
  port: dbPort,
  persistent: false,
  createPostgresUser: process.getuid?.() === 0,   // PostgreSQL không chạy được bằng tài khoản root
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
  postgresFlags: ['-c', 'listen_addresses=127.0.0.1', '-c', 'fsync=off'],
  onLog: () => {},
});
await postgres.initialise();
await postgres.start();
await postgres.createDatabase(DB_NAME);
const client = postgres.getPgClient(DB_NAME, '127.0.0.1');
await client.connect();
await client.query(await readFile(new URL('../../backend/sql/schema.sql', import.meta.url), 'utf8'));
await client.end();

// Mọi khoá dịch vụ ngoài đều bỏ trống; hai biến gửi email chỉ để bật giao diện, thư được giữ lại ở `mails`.
for (const name of Object.keys(process.env)) {
  if (/^(DATABASE|GEMINI|MOTAPIS|PINECONE|UNSPLASH|GOOGLE|RESEND|AI|DAILY|CRON|CORS|APP|AUTH|EMAIL|SHARED|KNOWLEDGE|RAG)_/.test(name)) delete process.env[name];
}
Object.assign(process.env, {
  DOTENV_CONFIG_PATH: path.join(dataDir, 'khong-co.env'),
  DOTENV_CONFIG_QUIET: 'true',
  DATABASE_URL: `postgresql://postgres:${DB_PASSWORD}@127.0.0.1:${dbPort}/${DB_NAME}`,
  DATABASE_SSL: 'false',
  DAILY_QUIZ_ENABLED: 'false',
  RESEND_API_KEY: 'khong-gui-that',
  EMAIL_FROM: 'MedFai <test@medfai.invalid>',
  NODE_ENV: 'test',
  TRUST_PROXY: '1',   // mỗi test tự khai một địa chỉ IP nên không dùng chung giới hạn tần suất
});
const { createApp } = await import('../../backend/server.js');
if (new URL(process.env.DATABASE_URL).hostname !== '127.0.0.1' || process.env.GEMINI_API_KEY || process.env.MOTAPIS_API_KEY) {
  throw new Error('Cấu hình thật lọt vào máy chủ test, dừng lại để không đụng dữ liệu thật.');
}

const mails = new Map();   // địa chỉ email -> mã gần nhất
const app = createApp({
  sendAuthCodeEmail: async ({ to, code }) => { mails.set(to, code); },
});
const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname !== '/__e2e/mail') return app(req, res);
  res.setHeader('Content-Type', 'application/json');
  return res.end(JSON.stringify({ code: mails.get(url.searchParams.get('to')) ?? null }));
});
server.listen(PORT, '127.0.0.1', () => console.log(`MedFai (bản test) đang chạy tại http://127.0.0.1:${PORT}`));

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  server.close();
  server.closeAllConnections();
  await postgres.stop().catch(() => {});
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
