// Kiểm tra phép cắt mô hình (bodySlice.js) trên các khối hộp biết trước kích thước: diện tích, chiều trái phải, thứ tự đè, phần rỗng.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../../frontend/js/bodySlice.js', import.meta.url), 'utf8');
const { createSlicer, LOOKS, PLANES } = await import(`data:text/javascript,${encodeURIComponent(source)}`);

const MM = 0.001;
const CLUSTER = 64 * 3;
// Sáu mặt của hộp, mỗi mặt hai tam giác quay ra ngoài.
const FACES = [
  [0, 4, 6, 0, 6, 2], [1, 3, 7, 1, 7, 5], [0, 1, 5, 0, 5, 4], [2, 6, 7, 2, 7, 3], [0, 2, 3, 0, 3, 1], [4, 5, 7, 4, 7, 6],
];

// boxes: [{ from: [x, y, z], to: [x, y, z] (mm), hollow }], hollow = mặt quay vào trong, tức là khoang rỗng.
function solid(key, system, boxes, group = key) {
  const points = [];
  const index = [];
  for (const { from, to, hollow } of boxes) {
    const base = points.length / 3;
    for (let i = 0; i < 8; i += 1) points.push(i & 1 ? to[0] : from[0], i & 2 ? to[1] : from[1], i & 4 ? to[2] : from[2]);
    for (const face of FACES) for (let i = 0; i < 6; i += 3) index.push(...(hollow ? [face[i], face[i + 2], face[i + 1]] : face.slice(i, i + 3)).map((n) => n + base));
  }
  const array = Int16Array.from(points);
  const bounds = [];
  for (let start = 0; start < index.length; start += CLUSTER) {
    const used = index.slice(start, start + CLUSTER);
    for (const pick of [Math.min, Math.max]) for (let axis = 0; axis < 3; axis += 1) bounds.push(pick(...used.map((n) => array[n * 3 + axis])));
  }
  return {
    key, group, system,
    meshes: [{ array, stride: 3, offset: 0, index: Uint16Array.from(index), count: index.length, boxes: Float32Array.from(bounds), unit: 1, scale: MM, move: [0, 0, 0] }],
  };
}

// Thân người bằng hộp: +x bên trái cơ thể, +y phía đầu, +z phía trước.
const slicer = createSlicer([
  solid('skin', 'skin', [{ from: [-200, -400, -100], to: [200, 400, 100] }]),
  solid('liver', 'organs', [{ from: [-120, -40, -30], to: [-20, 40, 50] }]),
  solid('hepatic_vein', 'vessels', [{ from: [-80, -100, 0], to: [-60, 100, 20] }], 'hepatic_vein'),
  solid('spleen', 'organs', [{ from: [60, -30, -60], to: [120, 30, -20] }]),
  solid('vertebra_l1', 'skeleton', [{ from: [-25, -15, -90], to: [25, 15, -40] }, { from: [-10, -15, -80], to: [10, 15, -60], hollow: true }], 'spine_lumbar'),
  solid('ventricle_wall', 'organs', [{ from: [0, 100, 0], to: [90, 200, 80] }, { from: [12, 112, 12], to: [78, 188, 68], hollow: true }], 'heart'),
  solid('triceps_brachii_l', 'muscles', [{ from: [130, 100, -40], to: [180, 200, 0] }], 'upper_arm_muscles_l'),
]);
const SIZE = 500;
const view = { u: 0, v: 0, mpp: MM };
const cut = (plane, at, center = view) => slicer.cut(plane, at * MM, center, SIZE, SIZE);
// Điểm (mm) trên cơ thể -> điểm ảnh, tính lại từ quy ước của PLANES.
function spot(sheet, point) {
  const { u, uSign, v, vSign } = PLANES[sheet.plane];
  return [point[u] * uSign - sheet.view.u / MM + SIZE / 2 + 0.5, point[v] * vSign - sheet.view.v / MM + SIZE / 2 + 0.5];
}
const keyAt = (sheet, point) => slicer.keyAt(sheet, ...spot(sheet, point));
const tissueAt = (sheet, point) => slicer.tissueAt(sheet, ...spot(sheet, point));

test('diện tích mặt cắt đúng với kích thước khối', () => {
  const areas = (sheet) => Object.fromEntries(slicer.regions(sheet).map(({ unit, area }) => [unit.key, area]));
  const axial = areas(cut('axial', 0));
  assert.equal(axial.liver, 100 * 80 - 20 * 20);        // trừ chỗ tĩnh mạch đè lên
  assert.equal(axial.hepatic_vein, 20 * 20);
  assert.equal(axial.spleen, 60 * 40);
  assert.equal(axial.vertebra_l1, 50 * 50 - 20 * 20);
  assert.equal(areas(cut('coronal', 10)).liver, 100 * 80 - 20 * 80);
  assert.equal(areas(cut('sagittal', -100)).liver, 80 * 80);
});

test('chiều ảnh theo quy ước đọc phim', () => {
  const place = (plane, at, key) => slicer.regions(cut(plane, at)).find(({ unit }) => unit.key === key);
  // Cắt ngang và đứng ngang: gan (bên phải người bệnh) nằm bên trái ảnh, lách nằm bên phải ảnh.
  assert.ok(place('axial', 0, 'liver').x < SIZE / 2 && place('axial', 0, 'spleen').x > SIZE / 2);
  assert.ok(place('coronal', -25, 'liver').x < SIZE / 2 && place('coronal', -25, 'spleen').x > SIZE / 2);
  // Cắt ngang: phía trước ở trên. Đứng dọc: mặt quay về bên trái ảnh. Cắt dọc: đầu ở trên.
  assert.ok(place('axial', 0, 'vertebra_l1').y > SIZE / 2);
  assert.ok(place('sagittal', 18, 'vertebra_l1').x > SIZE / 2);
  assert.ok(place('coronal', 5, 'ventricle_wall').y < SIZE / 2 && place('sagittal', 5, 'ventricle_wall').y < SIZE / 2);
});

test('bấm vào ảnh ra đúng bộ phận, mỡ không có khóa, ngoài cơ thể là null', () => {
  const sheet = cut('axial', 0);
  assert.equal(keyAt(sheet, [-100, 0, 30]), 'liver');
  assert.equal(keyAt(sheet, [-70, 0, 10]), 'hepatic_vein');
  assert.equal(keyAt(sheet, [150, 0, 50]), '');
  assert.equal(tissueAt(sheet, [150, 0, 50]), 'fat');
  assert.equal(tissueAt(sheet, [199, 0, 50]), 'skin');
  assert.equal(keyAt(sheet, [230, 0, 0]), null);
  assert.equal(tissueAt(sheet, [230, 0, 0]), null);
  assert.equal(keyAt(sheet, [900, 0, 0]), null);
});

test('phần rỗng: ống sống là dịch, buồng tim là máu, mỡ bên ngoài giữ nguyên', () => {
  assert.equal(tissueAt(cut('axial', 0), [0, 0, -70]), 'csf');
  for (const [plane, at] of [['axial', 150], ['coronal', 40], ['sagittal', 45]]) {
    assert.equal(tissueAt(cut(plane, at), [45, 150, 40]), 'blood', plane);
  }
  assert.equal(keyAt(cut('axial', 150), [6, 150, 40]), 'ventricle_wall');
  assert.equal(tissueAt(cut('axial', 150), [-60, 150, 40]), 'fat');
  // Phóng to tới mức cả quả tim ra ngoài khung thì buồng tim vẫn là máu.
  const close = slicer.cut('axial', 150 * MM, { u: 45 * MM, v: -40 * MM, mpp: MM / 10 }, 300, 300);
  assert.equal(slicer.tissueAt(close, 150, 150), 'blood');
});

test('dời khung nhìn không làm đổi kết quả', () => {
  const sheet = cut('axial', 0, { u: 90 * MM, v: 40 * MM, mpp: MM });
  assert.equal(keyAt(sheet, [90, 0, -40]), 'spleen');
  assert.equal(slicer.regions(sheet).find(({ unit }) => unit.key === 'spleen').area, 60 * 40);
});

test('ba kiểu ảnh: ngoài cơ thể trong suốt, xương sáng nhất trên CT, mỡ sáng trên MRI T1', () => {
  const sheet = cut('axial', 0);
  const pixels = {};
  for (const look of LOOKS) {
    const out = new Uint8ClampedArray(SIZE * SIZE * 4);
    slicer.paint(sheet, look, out);
    const at = (point) => {
      const [x, y] = spot(sheet, point).map(Math.floor);
      return [...out.subarray((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 4)];
    };
    assert.equal(at([230, 0, 0])[3], 0);
    assert.equal(at([0, 0, 30])[3], 255);
    pixels[look] = { bone: at([24, 0, -65])[0], fat: at([150, 0, 50])[0], liver: at([-100, 0, 30])[0], fluid: at([0, 0, -70])[0] };
  }
  const { ct, mri } = pixels;
  assert.ok(ct.bone > ct.liver && ct.liver > ct.fluid && ct.fluid > ct.fat, JSON.stringify(ct));
  assert.ok(mri.fat > mri.liver && mri.liver > mri.fluid && mri.fluid > mri.bone, JSON.stringify(mri));
});

test('đánh dấu và hộp bao nhận cả khóa bộ phận lẫn khóa nhóm', () => {
  const marked = (key) => slicer.flagsOf(key).reduce((sum, n) => sum + n, 0);
  assert.equal(marked('upper_arm_muscles_l'), 1);
  assert.equal(marked('liver'), 1);
  assert.equal(marked('khong_co'), 0);
  assert.equal(slicer.flagsOf(null), null);
  const { min, max } = slicer.boundsOf('spine_lumbar');
  assert.deepEqual([...min, ...max].map((n) => Math.round(n / MM)), [-25, -15, -90, 25, 15, -40]);
  assert.equal(slicer.boundsOf(/^khong_co$/), null);
});

test('chọn bộ phận gồm nhiều mảnh rời thì lát cắt vẫn đi trúng một mảnh', () => {
  const pieces = createSlicer([
    solid('skin', 'skin', [{ from: [-200, -400, -100], to: [200, 400, 100] }]),
    solid('interspinales_l', 'muscles', [{ from: [5, -100, -60], to: [15, -40, -40] }, { from: [5, 60, -60], to: [15, 100, -40] }], 'back_muscles_l'),
    solid('femur_l', 'skeleton', [{ from: [40, -300, -20], to: [80, -100, 20] }]),
  ]);
  const crosses = (key, plane) => {
    const at = pieces.levelThrough(key, PLANES[plane].axis);
    return pieces.regions(pieces.cut(plane, at, view, SIZE, SIZE)).some(({ unit }) => unit.key === key);
  };
  for (const plane of ['axial', 'coronal', 'sagittal']) assert.ok(crosses('interspinales_l', plane), plane);
  assert.equal(Math.round(pieces.levelThrough('femur_l', 1) / MM), -200);      // khối liền thì vẫn là chính giữa
  assert.equal(pieces.levelThrough('khong_co', 1), null);
});
