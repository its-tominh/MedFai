// Tạo các bảng quiz từ sql/schema.sql. Chạy: npm run db:init
import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import pg from 'pg';

if (!process.env.DATABASE_URL) {
  console.error('Thiếu DATABASE_URL trong backend/.env');
  process.exit(1);
}

const sql = await readFile(new URL('../sql/schema.sql', import.meta.url), 'utf8');
const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
});

try {
  await client.connect();
  await client.query(sql);
  const { rows } = await client.query(
    "SELECT table_name FROM information_schema.tables WHERE table_name IN ('quizzes', 'leads_scores', 'quiz_plays', 'quiz_attempts') ORDER BY 1"
  );
  console.log('✔ Đã khởi tạo CSDL. Các bảng hiện có:', rows.map((r) => r.table_name).join(', '));
} catch (err) {
  console.error('✖ Khởi tạo CSDL thất bại:', err.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
