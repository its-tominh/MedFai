import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { qrMatrix, qrSvg } from '../../frontend/js/qrCode.js';

const LINK = 'https://med-fai.vercel.app/?quiz=0b9c1a2e-1111-4222-8333-944445555666';

// Dấu vân tay lấy ngày 28/12/2026, khi mã này khớp từng ô với thư viện `qrcode` và quét được bằng `jsqr`.
test('mã QR của link quiz giữ nguyên từng ô', () => {
  const grid = qrMatrix(LINK);
  assert.equal(grid.length, 37);
  assert.equal(createHash('sha1').update(grid.map((row) => row.map(Number).join('')).join('')).digest('hex'), '4671f4a586be3302505a04dfdbb302f62e278327');
});

test('mã QR có đủ ba ô định vị và báo lỗi khi nội dung quá dài', () => {
  for (const n of [1, 60, 120, 213]) {
    const grid = qrMatrix('a'.repeat(n));
    const last = grid.length - 1;
    for (const [y, x] of [[0, 0], [0, last], [last, 0]]) assert.equal(grid[y][x], true);
    assert.equal(grid[last - 7][8], true);
  }
  assert.throws(() => qrMatrix('a'.repeat(214)), RangeError);
  assert.match(qrSvg(LINK), /^<svg viewBox="0 0 45 45"/);
});
