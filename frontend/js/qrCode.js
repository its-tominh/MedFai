// Tạo mã QR thành SVG, không cần thư viện hay mạng: chế độ byte, mức sửa lỗi M, phiên bản 1 đến 10 (tối đa 213 byte).
// Theo chuẩn ISO/IEC 18004. Hàm thuần, kiểm tra trong backend/test/qrCode.test.js.
const EC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const BLOCKS = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const QUIET = 4;   // viền trắng quanh mã, máy quét cần để nhận ra mã

const bitsOf = (value, length) => Array.from({ length }, (_, i) => (value >>> (length - 1 - i)) & 1);

function rawBits(version) {
  let count = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const marks = Math.floor(version / 7) + 2;
    count -= (25 * marks - 10) * marks - 55;
    if (version >= 7) count -= 36;
  }
  return count;
}

const dataBytes = (version) => Math.floor(rawBits(version) / 8) - EC_PER_BLOCK[version] * BLOCKS[version];

function multiply(x, y) {
  let z = 0;
  for (let i = 7; i >= 0; i -= 1) z = ((z << 1) ^ ((z >>> 7) * 0x11d)) ^ (((y >>> i) & 1) * x);
  return z;
}

function divisor(degree) {
  const poly = [...Array(degree - 1).fill(0), 1];
  let root = 1;
  for (let i = 0; i < degree; i += 1) {
    for (let j = 0; j < degree; j += 1) poly[j] = multiply(poly[j], root) ^ (poly[j + 1] || 0);
    root = multiply(root, 2);
  }
  return poly;
}

function remainder(data, poly) {
  const rest = Array(poly.length).fill(0);
  for (const byte of data) {
    const factor = byte ^ rest.shift();
    rest.push(0);
    poly.forEach((c, i) => { rest[i] ^= multiply(c, factor); });
  }
  return rest;
}

function codewords(text) {
  const bytes = [...new TextEncoder().encode(text)];
  const headBits = (version) => 4 + (version < 10 ? 8 : 16);
  const version = BLOCKS.findIndex((_, v) => v > 0 && headBits(v) + bytes.length * 8 <= dataBytes(v) * 8);
  if (version < 0) throw new RangeError('Nội dung quá dài cho mã QR.');
  const bits = [...bitsOf(0b0100, 4), ...bitsOf(bytes.length, headBits(version) - 4), ...bytes.flatMap((b) => bitsOf(b, 8))];
  const room = dataBytes(version);
  bits.push(...Array(Math.min(4, room * 8 - bits.length)).fill(0));
  bits.push(...Array((8 - (bits.length % 8)) % 8).fill(0));
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < room; pad ^= 0xec ^ 0x11) data.push(pad);

  const total = Math.floor(rawBits(version) / 8);
  const count = BLOCKS[version];
  const ec = EC_PER_BLOCK[version];
  const poly = divisor(ec);
  const shortBlocks = count - (total % count);
  const shortData = Math.floor(total / count) - ec;
  let at = 0;
  const blocks = Array.from({ length: count }, (_, i) => {
    const part = data.slice(at, at += shortData + (i < shortBlocks ? 0 : 1));
    return { part, check: remainder(part, poly) };
  });
  const out = [];
  for (let i = 0; i <= shortData; i += 1) for (const { part } of blocks) if (i < part.length) out.push(part[i]);
  for (let i = 0; i < ec; i += 1) for (const { check } of blocks) out.push(check[i]);
  return { version, bytes: out };
}

const MASKS = [
  (x, y) => (x + y) % 2, (x, y) => y % 2, (x) => x % 3, (x, y) => (x + y) % 3,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => ((x * y) % 2) + ((x * y) % 3),
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2,
];

// Trả về mảng hai chiều [hàng][cột] gồm true (ô đen) và false.
export function qrMatrix(text) {
  const { version, bytes } = codewords(text);
  const size = version * 4 + 17;
  const grid = Array.from({ length: size }, () => Array(size).fill(false));
  const fixed = Array.from({ length: size }, () => Array(size).fill(false));
  const set = (x, y, dark) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    grid[y][x] = Boolean(dark);
    fixed[y][x] = true;
  };

  for (let i = 0; i < size; i += 1) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy += 1) for (let dx = -4; dx <= 4; dx += 1) {
      const ring = Math.max(Math.abs(dx), Math.abs(dy));
      set(cx + dx, cy + dy, ring !== 2 && ring !== 4);
    }
  }
  const marks = Math.floor(version / 7) + 2;
  const step = version === 1 ? 0 : Math.floor((version * 8 + marks * 3 + 5) / (marks * 4 - 4)) * 2;
  const spots = version === 1 ? [] : [6, ...Array.from({ length: marks - 1 }, (_, i) => size - 7 - i * step).reverse()];
  const last = spots.length - 1;
  spots.forEach((cy, i) => spots.forEach((cx, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));

  function format(mask) {
    let rest = mask;   // mức sửa lỗi M có mã 00 nên phần dữ liệu chỉ còn số mặt nạ
    for (let i = 0; i < 10; i += 1) rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
    const bits = ((mask << 10) | rest) ^ 0x5412;
    const bit = (i) => (bits >>> i) & 1;
    for (let i = 0; i <= 5; i += 1) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i += 1) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i += 1) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i += 1) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  }
  format(0);
  if (version >= 7) {
    let rest = version;
    for (let i = 0; i < 12; i += 1) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25);
    const bits = (version << 12) | rest;
    for (let i = 0; i < 18; i += 1) {
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, (bits >>> i) & 1);
      set(b, a, (bits >>> i) & 1);
    }
  }

  const bits = bytes.flatMap((b) => bitsOf(b, 8));
  let n = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step2 = 0; step2 < size; step2 += 1) {
      const y = (right + 1) % 4 < 2 ? size - 1 - step2 : step2;
      for (const x of [right, right - 1]) if (!fixed[y][x]) grid[y][x] = Boolean(bits[n++]);
    }
  }

  const flip = (mask) => {
    for (let y = 0; y < size; y += 1) for (let x = 0; x < size; x += 1) if (!fixed[y][x] && MASKS[mask](x, y) === 0) grid[y][x] = !grid[y][x];
  };
  let best = { score: Infinity, mask: 0 };
  for (let mask = 0; mask < 8; mask += 1) {
    flip(mask); format(mask);
    const score = penalty(grid);
    if (score < best.score) best = { score, mask };
    flip(mask);
  }
  flip(best.mask); format(best.mask);
  return grid;
}

// Điểm phạt của chuẩn: mặt nạ có điểm thấp nhất cho mã dễ quét nhất.
function penalty(grid) {
  const size = grid.length;
  let score = 0;
  const lines = [...grid, ...grid.map((_, x) => grid.map((row) => row[x]))].map((line) => line.map(Number).join(''));
  for (const line of lines) {
    for (const [run] of line.matchAll(/0{5,}|1{5,}/g)) score += run.length - 2;
    for (let i = 0; i + 11 <= size; i += 1) if (['10111010000', '00001011101'].includes(line.slice(i, i + 11))) score += 40;
  }
  for (let y = 1; y < size; y += 1) for (let x = 1; x < size; x += 1) {
    if (grid[y][x] === grid[y - 1][x] && grid[y][x] === grid[y][x - 1] && grid[y][x] === grid[y - 1][x - 1]) score += 3;
  }
  const dark = grid.flat().filter(Boolean).length;
  return score + Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10;
}

export function qrSvg(text) {
  const grid = qrMatrix(text);
  const side = grid.length + QUIET * 2;
  const path = grid.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + QUIET} ${y + QUIET}h1v1h-1z` : ''))).join('');
  // Luôn đen trên trắng: máy quét cần tương phản cao, không theo màu giao diện.
  return `<svg viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges" aria-hidden="true"><path fill="#fff" d="M0 0h${side}v${side}H0z"/><path fill="#000" d="${path}"/></svg>`;
}
