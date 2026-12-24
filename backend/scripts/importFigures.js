// Nạp hình đã tách từ sách vào bảng book_figures (chạy lại thì cập nhật, không tạo bản trùng).
// Chạy: npm run figures:import -- "<file .jsonl>"
// Mỗi dòng: { book, page, position, number, caption, context, labels: [{ name, boxes }], image: PNG xám 2 bit dạng base64 }
import 'dotenv/config';
import fs from 'node:fs';
import pg from 'pg';
import { readFigurePng } from '../figureQuiz.js';

const file = process.argv[2];
if (!file || !process.env.DATABASE_URL) {
  console.error(file ? 'Thiếu DATABASE_URL trong file .env.' : 'Thiếu đường dẫn file .jsonl.');
  process.exit(1);
}
const figures = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line));
const images = figures.map((figure) => Buffer.from(figure.image, 'base64'));
images.forEach(readFigurePng);   // báo lỗi trước khi ghi nếu có hình hỏng

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
});
await client.connect();
try {
  await client.query('BEGIN');
  for (const [i, f] of figures.entries()) {
    await client.query(
      `INSERT INTO book_figures (book, page, position, number, caption, context, labels, image)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
       ON CONFLICT (book, page, position) DO UPDATE
          SET number = EXCLUDED.number, caption = EXCLUDED.caption, context = EXCLUDED.context, labels = EXCLUDED.labels, image = EXCLUDED.image`,
      [f.book, f.page, f.position, f.number, f.caption, f.context, JSON.stringify(f.labels), images[i]],
    );
    if ((i + 1) % 100 === 0) console.log(`${i + 1}/${figures.length}`);
  }
  await client.query('COMMIT');
  console.log(`Đã nạp ${figures.length} hình.`);
} catch (err) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('Không nạp được hình:', err.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
