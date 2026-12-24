// Nạp một bản sao lưu vào CSDL TRỐNG đã có bảng (chạy npm run db:init trước).
// Chạy: npm run db:restore -- "<đường dẫn file .json.gz>" [--account <tên đăng nhập>]
// --account: chỉ nạp tài khoản đó và quiz của họ, không nạp người chơi, SĐT, lượt chơi hay tài khoản khác.
import { readFile } from 'node:fs/promises';
import { parseArgs, promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import pg from 'pg';
import { createClient, sourceName } from './backupDb.js';

const BATCH = 500;
const quote = pg.escapeIdentifier;

async function restoreTable(client, { name, rows }) {
  const { rows: columns } = await client.query(
    `SELECT column_name AS name, pg_get_serial_sequence(quote_ident(table_name), column_name) AS sequence, is_generated = 'ALWAYS' AS generated
     FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
    [name],
  );
  if (!columns.length) {
    if (rows.length) throw new Error(`CSDL đích chưa có bảng "${name}".`);
    return;
  }
  const table = `public.${quote(name)}`;
  const { rows: existing } = await client.query(`SELECT 1 FROM ${table} LIMIT 1`);
  if (existing.length) throw new Error(`Bảng "${name}" ở CSDL đích đã có dữ liệu. Chỉ khôi phục vào CSDL trống.`);
  if (!rows.length) return;

  // Chỉ nạp các cột có trong bản sao, để cột mới thêm sau này nhận giá trị mặc định.
  const saved = Object.keys(JSON.parse(rows[0]));
  const missing = saved.filter((key) => !columns.some((c) => c.name === key));
  if (missing.length) throw new Error(`Bảng "${name}" ở CSDL đích thiếu cột: ${missing.join(', ')}.`);
  const list = saved.filter((key) => !columns.find((c) => c.name === key).generated).map(quote).join(', ');   // cột tự sinh thì CSDL tự tính lại
  for (let i = 0; i < rows.length; i += BATCH) {
    await client.query(
      `INSERT INTO ${table} (${list}) SELECT ${list} FROM json_populate_recordset(NULL::${table}, $1::json)`,
      [`[${rows.slice(i, i + BATCH).join(',')}]`],
    );
  }
  for (const { name: column, sequence } of columns.filter((c) => c.sequence)) {
    await client.query(`SELECT setval($1::regclass, (SELECT MAX(${quote(column)}) FROM ${table}))`, [sequence]);
  }
}

function onlyAccount(tables, username) {
  const parsed = (name) => (tables.find((t) => t.name === name)?.rows || []).map((text) => ({ text, row: JSON.parse(text) }));
  const accounts = parsed('admin_accounts').filter(({ row }) => row.username === username);
  if (!accounts.length) throw new Error(`Bản sao không có tài khoản "${username}".`);
  const quizzes = parsed('quizzes').filter(({ row }) => row.owner_id === accounts[0].row.id);
  return [{ name: 'admin_accounts', rows: accounts.map((a) => a.text) }, { name: 'quizzes', rows: quizzes.map((q) => q.text) }];
}

let client;
try {
  const { values, positionals } = parseArgs({ options: { account: { type: 'string' } }, allowPositionals: true });
  const [file] = positionals;
  if (!file) throw new Error('Thiếu đường dẫn file sao lưu.');
  const { version, source, createdAt, tables: saved } = JSON.parse(await promisify(gunzip)(await readFile(file)));
  if (version !== 1) throw new Error('File sao lưu không đúng định dạng.');
  const tables = values.account ? onlyAccount(saved, values.account) : saved;
  client = createClient();
  console.log(`Nạp bản sao của ${source} (${createdAt}) vào ${sourceName(process.env.DATABASE_URL)}...`);
  await client.connect();
  // Một giao dịch duy nhất: lỗi ở bất kỳ bảng nào thì CSDL đích vẫn trống như cũ.
  await client.query('BEGIN');
  for (const table of tables) await restoreTable(client, table);
  await client.query('COMMIT');
  console.log(`✔ Đã khôi phục: ${tables.filter((t) => t.rows.length).map((t) => `${t.name} ${t.rows.length}`).join(', ') || '0 dòng'}.`);
} catch (err) {
  console.error('✖ Khôi phục thất bại:', err.message);
  process.exitCode = 1;
} finally {
  await client?.end();
}
