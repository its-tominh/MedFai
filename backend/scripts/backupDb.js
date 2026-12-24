// Sao lưu toàn bộ dữ liệu ra một file .json.gz trên máy. Chỉ đọc CSDL. Chạy: npm run db:backup
import 'dotenv/config';
import { appendFile, mkdir, readdir, rename, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import pg from 'pg';

const DEFAULT_KEEP = 30;
// Phiên đăng nhập (khôi phục xong chỉ cần đăng nhập lại), mã OTP tạm và file tài liệu đang tải lên dở.
const SKIPPED = ['admin_sessions', 'auth_challenges', 'knowledge_uploads', 'knowledge_upload_parts', 'book_figures'];   // book_figures nạp lại được bằng figures:import

export const backupDir = () => process.env.BACKUP_DIR || path.join(os.homedir(), 'MedFai-backups');

// Tên máy chủ Neon nằm trong tên file, nên bản sao của hai CSDL khác nhau không lẫn và không xoá nhau.
export const sourceName = (connectionString) => new URL(connectionString).hostname.split('.')[0].replace(/-pooler$/, '');

export function backupsToPrune(files, source, keep) {
  const pattern = new RegExp(`^medfai_${source}_\\d{4}-\\d{2}-\\d{2}T\\d{6}Z\\.json\\.gz$`);
  return files.filter((name) => pattern.test(name)).sort().reverse().slice(keep);
}

// Bảng được tham chiếu đứng trước, để khôi phục theo đúng thứ tự trong file là không vướng khoá ngoại.
export function sortByDependency(tables, links) {
  const sorted = [];
  const visit = (table, trail = []) => {
    if (sorted.includes(table)) return;
    if (trail.includes(table)) throw new Error(`Các bảng tham chiếu vòng: ${[...trail, table].join(' -> ')}`);
    links.filter((l) => l.child === table && l.parent !== table && tables.includes(l.parent))
      .forEach((l) => visit(l.parent, [...trail, table]));
    sorted.push(table);
  };
  tables.forEach((table) => visit(table));
  return sorted;
}

export function createClient() {
  if (!process.env.DATABASE_URL) throw new Error('Thiếu DATABASE_URL trong backend/.env');
  return new pg.Client({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
    connectionTimeoutMillis: 30_000,
  });
}

async function readTables(client) {
  const { rows: tables } = await client.query(
    `SELECT table_name AS name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> ALL($1) ORDER BY 1`,
    [SKIPPED],
  );
  const { rows: links } = await client.query(
    `SELECT c.relname AS child, p.relname AS parent FROM pg_constraint k
     JOIN pg_class c ON c.oid = k.conrelid JOIN pg_class p ON p.oid = k.confrelid
     WHERE k.contype = 'f' AND k.connamespace = 'public'::regnamespace`,
  );
  const result = [];
  for (const name of sortByDependency(tables.map((t) => t.name), links)) {
    // row_to_json giữ nguyên độ chính xác của số và thời gian; để dạng chữ nên JavaScript không làm tròn.
    const { rows } = await client.query(`SELECT row_to_json(t)::text AS row FROM public.${pg.escapeIdentifier(name)} t`);
    result.push({ name, rows: rows.map((r) => r.row) });
  }
  return result;
}

async function backup() {
  const keep = Number(process.env.BACKUP_KEEP || DEFAULT_KEEP);
  if (!Number.isInteger(keep) || keep < 1) throw new Error('BACKUP_KEEP phải là số nguyên từ 1 trở lên.');
  const client = createClient();
  const source = sourceName(process.env.DATABASE_URL);
  let tables;
  try {
    await client.connect();
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    tables = await readTables(client);
    await client.query('COMMIT');
  } finally {
    await client.end();
  }
  if (!tables.length) throw new Error('CSDL chưa có bảng nào để sao lưu.');

  const dir = backupDir();
  await mkdir(dir, { recursive: true });
  const createdAt = new Date().toISOString();
  const file = path.join(dir, `medfai_${source}_${createdAt.slice(0, 19).replaceAll(':', '')}Z.json.gz`);
  const content = await promisify(gzip)(JSON.stringify({ version: 1, source, createdAt, tables }));
  // Ghi xong mới đổi tên: mất điện giữa chừng không để lại một bản sao hỏng trông như bản tốt.
  await writeFile(`${file}.tmp`, content, { mode: 0o600 });
  await rename(`${file}.tmp`, file);
  for (const old of backupsToPrune(await readdir(dir), source, keep)) await unlink(path.join(dir, old));

  const total = tables.reduce((sum, t) => sum + t.rows.length, 0);
  return `Đã sao lưu ${tables.length} bảng, ${total} dòng vào ${file}`;
}

async function log(line) {
  await mkdir(backupDir(), { recursive: true });
  await appendFile(path.join(backupDir(), 'backup.log'), `${new Date().toISOString()} ${line}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const message = await backup();
    console.log(`✔ ${message}`);
    await log(`OK ${message}`);
  } catch (err) {
    console.error('✖ Sao lưu thất bại:', err.message);
    process.exitCode = 1;
    await log(`LOI ${err.message}`).catch(() => {});
  }
}
