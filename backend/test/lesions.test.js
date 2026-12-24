// Kiểm tra tổn thương minh hoạ của Đoán bệnh và Ca trực: sửa case-lesions.json, lesionShape.js hoặc thay mô hình 3D xong thì chạy npm test.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const file = (path) => new URL(`../../frontend/${path}`, import.meta.url);
const readJson = async (path) => JSON.parse(await readFile(file(path), 'utf8'));
const { blob, buildLesion, linear, reshape } = await import(`data:text/javascript,${encodeURIComponent(await readFile(file('js/lesionShape.js'), 'utf8'))}`);
const lesions = await readJson('data/case-lesions.json');
const { cases: shiftCases } = await readJson('data/shift-cases.json');
const { cases: guessCases } = await readJson('data/guess-cases.json');
const MM = 0.001;
const HEX = /^#[\da-f]{6}$/;

const RED = linear('#ff0000');
const GREY = linear('#808080');
// Quả cầu trơn bán kính r mm quanh gốc tọa độ, dùng thay cho một cơ quan.
const ball = (r = 30, detail = 4) => blob({ at: [0, 0, 0], mm: r, bumps: 0, color: GREY, detail });
const pointsOf = (shape) => Array.from({ length: shape.points.length / 3 }, (_, v) => shape.points.slice(v * 3, v * 3 + 3));
const reach = (p) => Math.hypot(...p) / MM;
const used = (shape) => [...new Set(shape.faces)].map((v) => shape.points.slice(v * 3, v * 3 + 3));

// Mặt kín thì các véctơ diện tích cộng lại bằng 0; hở một lỗ thì lệch đúng bằng diện tích lỗ (mm²).
function hole({ points, faces }) {
  const sum = [0, 0, 0];
  for (let f = 0; f < faces.length; f += 3) {
    const [a, b, c] = [0, 1, 2].map((i) => points.slice(faces[f + i] * 3, faces[f + i] * 3 + 3).map((n) => n / MM));
    const [u, w] = [b, c].map((p) => p.map((n, k) => n - a[k]));
    sum[0] += (u[1] * w[2] - u[2] * w[1]) / 2;
    sum[1] += (u[2] * w[0] - u[0] * w[2]) / 2;
    sum[2] += (u[0] * w[1] - u[1] * w[0]) / 2;
  }
  return Math.hypot(...sum);
}

function assertSound(shape, name) {
  const count = shape.points.length / 3;
  assert.ok(shape.faces.length > 0 && shape.faces.length % 3 === 0, `${name}: không còn mặt nào`);
  assert.ok(shape.faces.every((v) => Number.isInteger(v) && v >= 0 && v < count), `${name}: mặt trỏ ra ngoài danh sách đỉnh`);
  for (const field of ['points', 'normals', 'colors']) {
    assert.equal(shape[field].length, count * 3, `${name}: ${field}`);
    assert.ok(shape[field].every(Number.isFinite), `${name}: ${field} có số hỏng`);
  }
}

describe('Dữ liệu tổn thương', () => {
  test('ca nào của Đoán bệnh và Ca trực cũng có một tổn thương, đủ tên và lời giải thích', () => {
    assert.deepEqual(Object.keys(lesions).sort(), shiftCases.map((c) => c.id).sort());
    for (const { id } of guessCases) assert.ok(lesions[id], id);
    for (const [id, lesion] of Object.entries(lesions)) {
      assert.ok(lesion.title?.trim() && lesion.note?.trim(), `${id}: thiếu title hoặc note`);
      assert.ok(lesion.note.endsWith('.') && !/[—→]/.test(lesion.title + lesion.note), `${id}: câu chữ`);
      assert.ok(lesion.show.length > 0, `${id}: show`);
      assert.ok(lesion.camera.mm > 0 && lesion.camera.view.length === 3 && Math.hypot(...lesion.camera.view) > 0, `${id}: camera`);
      assert.ok(lesion.shapes.length + (lesion.masses?.length || 0) > 0, `${id}: không có tổn thương nào`);
    }
  });

  test('trong Đoán bệnh, tổn thương nằm ở lớp có dấu hiệu nên chỉ hiện sau khi tìm ra dấu hiệu đó', () => {
    for (const c of guessCases) {
      const { layers } = lesions[c.id];
      assert.ok(layers?.length > 0, `${c.id}: thiếu layers`);
      for (const layer of layers) assert.ok(c.clues.some((clue) => clue.layer === layer), `${c.id}: lớp "${layer}" không có dấu hiệu`);
    }
    const inGuess = new Set(guessCases.map((c) => c.id));
    for (const [id, lesion] of Object.entries(lesions)) if (!inGuess.has(id)) assert.equal(lesion.layers, undefined, id);
  });

  test('màu viết đúng dạng #rrggbb', () => {
    for (const [id, lesion] of Object.entries(lesions)) {
      for (const item of [...lesion.shapes.flatMap((s) => s.effects), ...(lesion.masses || [])]) {
        for (const [name, value] of Object.entries(item)) if (String(value).startsWith('#')) assert.match(value, HEX, `${id}: ${name}`);
      }
    }
  });

  test('bộ phận bị bệnh có trong cả bản nét và bản nhẹ của mô hình đúng giới', async () => {
    const keysOf = async (name) => {
      const glb = await readFile(file(`models/${name}.glb`));
      return JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12))).nodes.map((node) => node.name);
    };
    for (const sex of ['male', 'female']) {
      for (const quality of ['', '-lite']) {
        const keys = new Set([...await keysOf(`body-${sex}${quality}`), ...await keysOf(`more-${sex}${quality}`)]);
        for (const { id } of shiftCases.filter((c) => c.sex === sex)) {
          const { show, camera, shapes, masses = [] } = lesions[id];
          const places = [camera.of, ...shapes.flatMap((s) => [s.key, ...s.effects.map((e) => e.of)]), ...masses.map((m) => m.of)];
          for (const key of [...show, ...places.filter(Boolean)]) assert.ok(keys.has(key), `${id}: mô hình ${sex}${quality} không có "${key}"`);
        }
      }
    }
  });

  test('mọi tổn thương dựng được, cả khi lưới thưa cho máy yếu', () => {
    for (const [id, lesion] of Object.entries(lesions)) {
      for (const coarse of [1, 1.5]) {
        const organ = ball(30, coarse > 1 ? 2 : 3);
        const { parts, masses, center } = buildLesion(lesion, (key) => new Map([[key, organ]]), { coarse });
        assert.equal(parts.size, new Set(lesion.shapes.map((s) => s.key)).size, id);
        assert.equal(masses.length, lesion.masses?.length || 0, id);
        assert.ok(center.every(Number.isFinite), `${id}: camera`);
        for (const [key, shape] of [...parts, ...masses.map((m, i) => [`khối ${i + 1}`, m])]) assertSound(shape, `${id}, ${key}`);
      }
    }
  });
});

describe('Phép dựng tổn thương', () => {
  test('đổi màu chỉ trong vùng, không làm xê dịch bề mặt', () => {
    const before = ball();
    const shape = reshape(ball(), [{ do: 'stain', at: [0, 30 * MM, 0], mm: 12, soft: 0.5, color: RED }]);
    assertSound(shape, 'stain');
    for (const p of pointsOf(shape)) assert.ok(Math.abs(reach(p) - 30) < 0.6);
    pointsOf(shape).forEach((p, v) => {
      const [r, g] = shape.colors.slice(v * 3, v * 3 + 2);
      const far = Math.hypot(p[0], p[1] - 30 * MM, p[2]) / MM;
      if (far > 12.1) assert.ok(Math.abs(r - before.colors[0]) < 0.02 && Math.abs(g - before.colors[1]) < 0.02, `điểm cách tâm ${far} mm bị đổi màu`);
      if (far < 5) assert.ok(r > g * 5, 'giữa vùng phải đổi hẳn sang đỏ');
    });
  });

  test('sưng 5 mm thì bề mặt nhô đúng 5 mm, mặt vẫn kín', () => {
    const shape = reshape(ball(), [{ do: 'swell', by: 5 }]);
    for (const p of pointsOf(shape)) assert.ok(Math.abs(reach(p) - 35) < 0.7, `bán kính ${reach(p)}`);
    assert.ok(hole(shape) < 1);
  });

  test('đường cắt để lại khe hở đúng bề rộng, hai mảnh đều kín, chỉ một mảnh dời đi', () => {
    const cut = { do: 'cut', at: [0, 0, 0], normal: [0, 1, 0], gap: 10, jag: 0, inside: RED };
    const still = reshape(ball(), [cut]);
    assertSound(still, 'cut');
    assert.ok(used(still).every(([, y]) => Math.abs(y) / MM > 4.3), 'còn lưới nằm trong khe hở');
    assert.ok(hole(still) < 1, `hở ${hole(still)} mm²`);
    const moved = reshape(ball(), [{ ...cut, move: { mm: [0, 20, 0] } }]);
    const heights = used(moved).map(([, y]) => y / MM);
    assert.ok(Math.min(...heights) < -29 && Math.min(...heights) > -31, 'mảnh phía dưới phải đứng yên');
    assert.ok(Math.max(...heights) > 49 && Math.max(...heights) < 51, 'mảnh phía normal phải dời 20 mm');
  });

  test('cơ quan teo thì mọi phần co về điểm at theo cùng tỉ lệ', () => {
    const at = [0, -30 * MM, 0];
    const shape = reshape(ball(), [{ do: 'move', at, scale: 0.9 }]);
    const heights = pointsOf(shape).map(([, y]) => y / MM);
    assert.ok(Math.abs(Math.min(...heights) + 30) < 0.2 && Math.abs(Math.max(...heights) - 24) < 0.2);
    assert.ok(hole(shape) < 1);
  });

  test('ô mở trên thành: nhìn được vào trong, thành có bề dày, chỗ khác còn nguyên', () => {
    const shape = reshape(ball(), [{ do: 'window', at: [0, 0, 30 * MM], mm: 15, soft: 0, wall: 3, lining: RED }]);
    assertSound(shape, 'window');
    const left = used(shape);
    assert.ok(left.every(([x, y, z]) => Math.hypot(x, y, z - 30 * MM) / MM > 13.5), 'giữa ô vẫn còn bị che');
    assert.ok(left.some((p) => Math.abs(reach(p) - 27) < 0.3) && left.some((p) => Math.abs(reach(p) - 30) < 0.3), 'thành phải dày 3 mm');
    assert.ok(left.every((p) => reach(p) > 26 && reach(p) < 30.5));
    assert.ok(hole(shape) < 1, `mép ô còn hở ${hole(shape)} mm²`);
  });

  test('sau khi mở ô, hiệu ứng ở mặt trong không đụng tới mặt ngoài', () => {
    const window = { do: 'window', at: [0, 0, 30 * MM], mm: 15, soft: 0, wall: 3, lining: GREY };
    const shape = reshape(ball(), [window, { do: 'stain', layer: 'inner', color: RED }]);
    pointsOf(shape).forEach((p, v) => {
      const [r, g] = shape.colors.slice(v * 3, v * 3 + 2);
      assert.equal(r > g * 2, shape.inner[v]);
    });
  });

  test('chỗ hút vào bề mặt không phụ thuộc lưới dày hay thưa', () => {
    const at = [0.5, 0.52, 0.9];
    const spots = [1, 4].map((detail) => {
      const organ = ball(30, detail);
      const lesion = { shapes: [], camera: { of: 'organ', at, snap: true, mm: 40, view: [0, 0, 1] } };
      return buildLesion(lesion, () => new Map([['organ', organ]])).center;
    });
    assert.ok(Math.hypot(...spots[0].map((n, k) => n - spots[1][k])) / MM < 5, 'lưới thưa kéo tổn thương lệch chỗ');
  });

  test('khối thêm vào đúng cỡ và kín', () => {
    const stone = blob({ at: [0.1, 0.2, 0.3], mm: [4, 6, 8], bumps: 0.1, color: RED });
    assertSound(stone, 'blob');
    assert.ok(hole(stone) < 0.5);
    for (const [axis, r] of [4, 6, 8].entries()) {
      const values = pointsOf(stone).map((p) => p[axis] / MM);
      const size = (Math.max(...values) - Math.min(...values)) / 2;
      assert.ok(size > r * 0.75 && size < r * 1.25, `trục ${axis}: ${size} mm`);
    }
  });
});
