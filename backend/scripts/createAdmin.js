import 'dotenv/config';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import * as db from '../db.js';
import { hashPassword, verifyPassword } from '../authProvider.js';

export { hashPassword, verifyPassword };

async function main() {
  const rl = readline.createInterface({ input, output, terminal: true });
  try {
    const username = (await rl.question('Tên đăng nhập: ')).trim().toLowerCase();
    const displayName = (await rl.question('Tên hiển thị: ')).trim();
    const password = await rl.question('Mật khẩu: ', { signal: AbortSignal.timeout(120_000) });
    const confirmed = await rl.question('Nhập lại mật khẩu: ');

    if (!/^[a-z0-9_]{3,50}$/.test(username)) throw new Error('Tên đăng nhập chỉ gồm chữ thường, số và _, dài 3-50 ký tự.');
    if (displayName.length < 2 || displayName.length > 100) throw new Error('Tên hiển thị phải dài 2-100 ký tự.');
    if (password.length < 8) throw new Error('Mật khẩu phải dài ít nhất 8 ký tự.');
    if (password !== confirmed) throw new Error('Hai mật khẩu không khớp.');

    const account = await db.createAdminAccount({ username, displayName, passwordHash: await hashPassword(password) });
    await db.claimLegacyQuizzes(account.id);
    console.log(`Đã tạo tài khoản admin: ${username}`);
  } catch (err) {
    console.error(`Không tạo được tài khoản: ${err.message}`);
    process.exitCode = 1;
  } finally {
    rl.close();
    await db.closeDb();
  }
}

if (process.argv[1]?.endsWith('createAdmin.js')) await main();
