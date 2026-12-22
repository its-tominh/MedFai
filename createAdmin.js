import 'dotenv/config';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import * as db from '../db.js';

const scryptAsync = promisify(scrypt);

export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  return scryptAsync(password, salt, 64).then((key) => `scrypt:${salt}:${key.toString('hex')}`);
}

export async function verifyPassword(password, storedHash) {
  const [scheme, salt, encoded] = String(storedHash || '').split(':');
  if (scheme !== 'scrypt' || !salt || !encoded) return false;
  const storedKey = Buffer.from(encoded, 'hex');
  const candidateKey = await scryptAsync(password, salt, 64);
  return storedKey.length === candidateKey.length && timingSafeEqual(storedKey, candidateKey);
}

async function main() {
  const rl = readline.createInterface({ input, output, terminal: true });
  try {
    const username = (await rl.question('Tên đăng nhập: ')).trim().toLowerCase();
    const displayName = (await rl.question('Tên hiển thị: ')).trim();
    const password = await rl.question('Mật khẩu: ', { signal: AbortSignal.timeout(120_000) });
    const confirmed = await rl.question('Nhập lại mật khẩu: ');

    if (!/^[a-z0-9_]{3,50}$/.test(username)) throw new Error('Tên đăng nhập chỉ gồm chữ thường, số và _, dài 3-50 ký tự.');
    if (displayName.length < 2 || displayName.length > 100) throw new Error('Tên hiển thị phải dài 2-100 ký tự.');
    if (password.length < 12) throw new Error('Mật khẩu phải dài ít nhất 12 ký tự.');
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
