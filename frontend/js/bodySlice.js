// Lát cắt của mô hình 3D: cắt từng lưới kín bằng một mặt phẳng song song trục cơ thể, tô các bộ phận vào một ảnh nhãn,
// rồi phối màu theo hình vẽ giải phẫu, CT hoặc MRI T1. Mọi thứ tính từ mô hình trong trình duyệt, không phải ảnh chụp thật.
// Không dùng DOM hay Three.js nên kiểm tra được bằng node (backend/test/bodySlice.test.js).

// Trục mô hình: +x bên trái cơ thể, +y phía đầu, +z phía trước. u, v: trục và chiều ứng với ngang, dọc của ảnh.
// Quy ước như phim chụp: cắt ngang nhìn từ phía chân lên, cắt đứng ngang nhìn từ trước, cắt đứng dọc nhìn từ bên trái cơ thể.
export const PLANES = {
  axial: { axis: 1, u: 0, uSign: 1, v: 2, vSign: -1 },
  coronal: { axis: 2, u: 0, uSign: 1, v: 1, vSign: -1 },
  sagittal: { axis: 0, u: 2, uSign: -1, v: 1, vSign: -1 },
};
export const LOOKS = ['atlas', 'ct', 'mri'];

const CLUSTER = 64 * 3;                       // khớp với fastRaycast.js: hộp bao của từng cụm 64 tam giác
const LEVELS = 60;                            // số mức dò từ giữa bộ phận ra mỗi đầu khi tìm chỗ cắt trúng nó
const RANK = { skin: 0, muscles: 1, organs: 2, skeleton: 3, vessels: 4, nerves: 5 };
const SKIN_MM = 1.7;
const CSF_MM = 3.2;
const SKULL_GAP_MM = 16;                      // khe giữa não và xương sọ rộng tới mức này vẫn là dịch não tủy
const VALVE_GAP_MM = 1.3;                     // khe hẹp hơn hai lần mức này giữa các vách tim coi như đóng kín
const LOBE_GAP_MM = 3.5;                      // hai thùy phổi cách nhau dưới hai lần mức này thì không vẽ mỡ ở giữa
const SCALP_MM = 7;

// Mô của từng bộ phận: [màu hình vẽ, độ sáng CT 0..1, độ sáng MRI T1 0..1]. rim: lớp ngoài dày bao nhiêu mm, còn lại là core.
// CT: cửa sổ mô mềm, có thuốc cản quang nên mạch và thận sáng. MRI T1: mỡ và tủy xương sáng; nước, khí, vỏ xương, máu chảy tối.
const TISSUES = {
  fat: { core: [[238, 206, 132], 0.17, 0.92], noise: [13, 0.03, 0.05] },
  skin: { core: [[222, 170, 146], 0.5, 0.42], noise: [5, 0.03, 0.03] },
  muscle: { core: [[170, 62, 53], 0.5, 0.36], noise: [13, 0.035, 0.04], line: true },
  tendon: { core: [[224, 212, 190], 0.56, 0.1], noise: [6, 0.03, 0.03] },
  bone: { rim: [[246, 236, 212], 1, 0.04], core: [[208, 148, 116], 0.8, 0.76], rimMm: 2, noise: [20, 0.07, 0.07] },
  tooth: { core: [[250, 247, 236], 1, 0.02], noise: [4, 0, 0.02] },
  cartilage: { core: [[190, 210, 218], 0.62, 0.46], noise: [5, 0.03, 0.03] },
  disc: { rim: [[222, 214, 200], 0.62, 0.3], core: [[196, 208, 212], 0.57, 0.38], rimMm: 6, noise: [6, 0.03, 0.03] },
  grey: { core: [[196, 148, 136], 0.47, 0.43], noise: [6, 0.025, 0.025] },
  white: { core: [[245, 234, 217], 0.42, 0.62], noise: [5, 0.025, 0.025] },
  csf: { core: [[176, 206, 222], 0.3, 0.1], noise: [4, 0.025, 0.02] },
  artery: { rim: [[204, 52, 52], 0.84, 0.16], core: [[146, 22, 28], 0.88, 0.05], rimMm: 0.9, noise: [4, 0.02, 0.02] },
  vein: { rim: [[84, 108, 178], 0.72, 0.18], core: [[50, 68, 134], 0.74, 0.08], rimMm: 0.7, noise: [4, 0.02, 0.02] },
  nerve: { core: [[242, 206, 96], 0.45, 0.5], noise: [4, 0.02, 0.02] },
  lung: { core: [[224, 160, 158], 0.05, 0.04], noise: [26, 0.045, 0.03] },
  air: { core: [[62, 50, 52], 0, 0], noise: [3, 0.01, 0.01] },
  airway: { rim: [[196, 204, 208], 0.55, 0.4], core: [[62, 50, 52], 0, 0], rimMm: 1.6, noise: [3, 0.01, 0.01] },
  blood: { core: [[128, 26, 30], 0.82, 0.07], noise: [5, 0.02, 0.02] },
  heart: { core: [[158, 70, 60], 0.62, 0.41], noise: [9, 0.03, 0.03] },
  liver: { core: [[134, 62, 50], 0.64, 0.52], noise: [7, 0.035, 0.035] },
  spleen: { core: [[122, 58, 68], 0.68, 0.37], noise: [7, 0.03, 0.03] },
  kidney: { rim: [[150, 64, 54], 0.86, 0.47], core: [[184, 98, 84], 0.7, 0.33], rimMm: 8, noise: [7, 0.03, 0.03] },
  gland: { core: [[196, 154, 112], 0.55, 0.55], noise: [9, 0.035, 0.035] },
  gut: { rim: [[192, 128, 110], 0.56, 0.4], core: [[214, 182, 140], 0.36, 0.2], rimMm: 3, noise: [9, 0.04, 0.04] },
  bladder: { rim: [[190, 134, 108], 0.54, 0.38], core: [[236, 214, 142], 0.33, 0.1], rimMm: 3.5, noise: [3, 0.025, 0.02] },
  bile: { rim: [[150, 150, 96], 0.5, 0.35], core: [[126, 142, 58], 0.34, 0.16], rimMm: 1.6, noise: [3, 0.025, 0.02] },
  tissue: { core: [[178, 116, 104], 0.54, 0.4], noise: [8, 0.03, 0.03] },
  breast: { core: [[222, 176, 146], 0.36, 0.55], noise: [12, 0.05, 0.05] },
  eye: { rim: [[232, 226, 220], 0.55, 0.3], core: [[178, 200, 210], 0.31, 0.1], rimMm: 1.1, noise: [2, 0.02, 0.02] },
  lens: { core: [[206, 214, 214], 0.72, 0.4], noise: [2, 0.02, 0.02] },
};

const BY_KEY = [
  [/^(cerebral_white_matter|corpus_callosum|cerebral_peduncle|internal_capsule|optic_tract|fornix)/, 'white'],
  [/ventricle(?!_wall)|aqueduct/, 'csf'],
  [/^(medulla|pons|midbrain|spinal_cord)/, 'white'],
  [/^lens_/, 'lens'],
  [/^(sclera|choroid)_/, 'eye'],
  [/^(pulmonary|mitral|tricuspid|aortic)_valve/, 'tendon'],
  [/_(rectus|oblique|palpebrae)_[lr]$|arytenoid(eus)?_[lr]|cricoarytenoid|cricothyroid|aryepiglotticus|constrictor|pharyngeus|veli_palatini|uvular|glossus|geniohyoid|tongue_body/, 'muscle'],
  [/ligament|conus_elasticus|raphe|tendinous_ring|tarsal_plates|interosseous_membrane|mesocolon|taeniae/, 'tendon'],
  [/^(cystic_duct|gallbladder)/, 'bile'],
  [/^(trachea|main_bronchus)/, 'airway'],
  [/^bronchial_tree/, 'airway'],
  [/^(epiglottis|nasal_cartilages|costal_cartilage|.*_cartilage)/, 'cartilage'],
  [/^disc_/, 'disc'],
  [/^tooth_/, 'tooth'],
  [/^gingiva/, 'tissue'],
  [/^(rectus_sheath|epicranial_aponeurosis|linea_alba|iliotibial|fascia)/, 'tendon'],
];
const BY_GROUP = {
  brain: 'grey', cerebellum: 'grey', brainstem: 'white', heart: 'heart', liver: 'liver', spleen: 'spleen', kidney: 'kidney', lung: 'lung',
  colon: 'gut', small_intestine: 'gut', stomach: 'gut', esophagus: 'gut', appendix: 'gut', bladder: 'bladder', gallbladder: 'bile',
  salivary_glands: 'gland', pancreas: 'gland', adrenal: 'gland', thymus: 'gland', pituitary: 'gland', eye: 'gland', breast: 'breast',
};

function tissueOf({ key, group, system }) {
  for (const [pattern, tissue] of BY_KEY) if (pattern.test(key)) return tissue;
  const base = (group || key).replace(/_[lr]$/, '');
  if (system === 'skin') return 'fat';
  if (system === 'muscles') return 'muscle';
  if (system === 'skeleton') return 'bone';
  if (system === 'nerves') return 'nerve';
  if (system === 'vessels') return /vein|cava|azygos/.test(`${key} ${base}`) ? 'vein' : 'artery';
  return BY_GROUP[base] || 'tissue';
}

// Phần rỗng nằm trọn trong mặt cắt của một bộ phận: xoang và đường thở chứa khí, ống sống chứa dịch não tủy.
const HOLES = [
  [/^(maxilla|sphenoid|ethmoid|pharynx|trachea|main_bronchus|cricoid|thyroid_cartilage)/, 'air', 12],
  [/^(vertebra_|sacrum)/, 'csf', 90],
];

// Bốn điểm kề của điểm p; ở mép ảnh thì trả lại chính p.
const near = [0, 0, 0, 0];
function around(p, width, height) {
  const x = p % width;
  near[0] = x > 0 ? p - 1 : p;
  near[1] = x < width - 1 ? p + 1 : p;
  near[2] = p >= width ? p - width : p;
  near[3] = p + width < width * height ? p + width : p;
  return near;
}

const hash = (text) => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);

// units: [{ key, group, system, meshes: [{ array, stride, offset, index, count, boxes, unit, scale, move }] }]
//   array: tọa độ đỉnh; unit: hệ số đổi số nguyên trong array về tọa độ của lưới; boxes: hộp bao từng cụm (fastRaycast.js);
//   scale, move: đưa lưới về vị trí trong cơ thể (mét).
export function createSlicer(units) {
  const extra = ['skin', 'csf', 'air', 'blood'];         // mô không phải một bộ phận riêng, đứng sau units trong bảng nhãn
  const tissues = [...units.map(tissueOf), ...extra];
  const extraLabel = (tissue) => units.length + 1 + extra.indexOf(tissue);
  const skinLabel = units.findIndex((unit) => unit.system === 'skin') + 1;
  const isBrain = units.map((unit) => ['brain', 'cerebellum', 'brainstem', 'spinal_cord'].includes(unit.group || unit.key));
  const isCerebrum = units.map((unit) => (unit.group || unit.key) === 'brain' || unit.key === 'cerebellum');
  const isThroat = units.map((unit) => /^(pharynx|thyroid_cartilage|cricoid_cartilage|epiglottis)$/.test(unit.key));
  // Hộp bao (mét) của các bộ phận có khóa khớp pattern, hoặc của bộ phận hay nhóm có đúng khóa đó.
  const matches = (unit, wanted) => (typeof wanted === 'string' ? unit.key === wanted || unit.group === wanted : wanted.test(unit.key));
  const boundsOf = (wanted) => {
    const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
    for (const unit of units) {
      if (!matches(unit, wanted)) continue;
      for (const { boxes, scale, move } of unit.meshes) {
        for (let i = 0; i < boxes.length; i += 6) {
          for (let axis = 0; axis < 3; axis += 1) {
            box.min[axis] = Math.min(box.min[axis], boxes[i + axis] * scale + move[axis]);
            box.max[axis] = Math.max(box.max[axis], boxes[i + 3 + axis] * scale + move[axis]);
          }
        }
      }
    }
    return box.min[0] < box.max[0] ? box : null;
  };
  // Tọa độ trên trục axis để lát cắt đi qua bộ phận: giữa hộp bao, hoặc mức gần giữa nhất có cắt trúng khi bộ phận gồm nhiều mảnh rời.
  const levelThrough = (wanted, axis) => {
    const box = boundsOf(wanted);
    if (!box) return null;
    const low = box.min[axis];
    const step = (box.max[axis] - low) / (LEVELS * 2);
    const crossed = new Int32Array(LEVELS * 2 + 1);     // số tam giác đi qua từng mức
    for (const unit of units) {
      if (!matches(unit, wanted)) continue;
      for (const { array, stride, offset, index, count, unit: size, scale, move } of unit.meshes) {
        const place = (i) => (array[index[i] * stride + offset + axis] * size * scale + move[axis] - low) / step;
        for (let i = 0; i < count; i += 3) {
          const [a, b, c] = [place(i), place(i + 1), place(i + 2)];
          const last = Math.min(LEVELS * 2, Math.max(a, b, c));
          for (let at = Math.max(0, Math.ceil(Math.min(a, b, c))); at <= last; at += 1) crossed[at] += 1;
        }
      }
    }
    if (crossed[LEVELS]) return low + LEVELS * step;
    const enough = Math.max(1, Math.max(...crossed) * 0.3);     // bỏ qua đầu mút nhọn của một mảnh
    for (let away = 1; away <= LEVELS; away += 1) {
      for (const side of [-1, 1]) {
        const at = LEVELS + side * away;
        // Vào sâu thêm hai mức cho khỏi nằm đúng mép.
        if (crossed[at] >= enough) return low + (crossed[at + side * 2] ? at + side * 2 : at) * step;
      }
    }
    return low + LEVELS * step;
  };
  const throat = boundsOf(/^(pharynx|cricoid_cartilage)$/);
  const isHeart = units.map((unit) => unit.group === 'heart' || unit.system === 'vessels');
  const isLung = units.map((unit) => unit.key.startsWith('lung_'));
  const heart = boundsOf(/^(ventricle_wall|(left|right)_atrium)$/);
  const lungs = boundsOf(/^lung_/);
  const cordLabel = units.findIndex((unit) => unit.key === 'spinal_cord') + 1;
  const cordTop = boundsOf('spinal_cord');
  const waist = boundsOf('vertebra_l1');
  // Tủy vẽ phỏng chừng chỉ dùng khi thiếu tệp more-*, tệp đó đã có tủy từ cổ đến thắt lưng.
  const hasCord = units.some((unit) => unit.key === 'spinal_cord_lower');
  const cordEnds = cordTop && waist && !hasCord ? { high: cordTop.min[1] + 0.004, low: waist.min[1] - 0.004 } : null;
  const nose = boundsOf(/^inferior_nasal_concha_[lr]$/);
  const ethmoid = boundsOf(/^ethmoid$/);
  if (nose && ethmoid) {
    nose.min = [nose.min[0] - 0.001, nose.min[1] - 0.004, nose.min[2] - 0.008];
    nose.max = [nose.max[0] + 0.001, ethmoid.max[1] - 0.014, nose.max[2] + 0.006];
  }
  // Vùng có tóc: trên chân mày, và phía sau tai tới đáy xương chẩm.
  const [brow, ears, nape] = [boundsOf(/^frontal_bone$/), boundsOf(/^temporal_bone_[lr]$/), boundsOf(/^occipital_bone$/)];
  const hair = brow && ears && nape ? { front: brow.min[1] + 0.03, back: ears.min[2] + 0.015, low: nape.min[1] } : null;
  const holeOf = units.map((unit) => HOLES.find(([pattern]) => pattern.test(unit.key)) || null);
  const tone = units.map((unit) => 1 + (((hash(unit.group || unit.key) >>> 3) % 9) - 4) * 0.012 + (((hash(unit.key.replace(/_[lr]$/, '')) >>> 5) % 9) - 4) * 0.016);

  let segs = new Float32Array(1 << 16);
  let used = 0;
  let labels = new Uint16Array(0);
  let dist = new Float32Array(0);
  let rows = new Int32Array(0);
  let hitX = new Float32Array(1 << 12);
  let hitDir = new Int8Array(1 << 12);

  function push(x1, y1, x2, y2) {
    if (used + 4 > segs.length) {
      const bigger = new Float32Array(segs.length * 2);
      bigger.set(segs);
      segs = bigger;
    }
    segs[used] = x1;
    segs[used + 1] = y1;
    segs[used + 2] = x2;
    segs[used + 3] = y2;
    used += 4;
  }

  // Giao tuyến của một lưới với mặt phẳng, đã đổi ra điểm ảnh. Mỗi đoạn đi theo cùng một chiều quanh khối.
  function trace(mesh, { axis, u, uSign, v, vSign }, at, view, width, height) {
    const { array, stride, offset, index, count, boxes, unit, scale, move } = mesh;
    const size = scale * unit;
    // Nửa bước số nguyên: không đỉnh nào nằm đúng trên mặt phẳng nên không có trường hợp suy biến.
    const level = Math.floor((at - move[axis]) / size) + 0.5;
    const levelInMesh = level * unit;
    const kx = (uSign * size) / view.mpp;
    const ky = (vSign * size) / view.mpp;
    const x0 = (uSign * move[u] - view.u) / view.mpp + width / 2;
    const y0 = (vSign * move[v] - view.v) / view.mpp + height / 2;
    for (let box = 0, start = 0; box < boxes.length; box += 6, start += CLUSTER) {
      if (boxes[box + axis] > levelInMesh || boxes[box + 3 + axis] < levelInMesh) continue;
      const end = Math.min(start + CLUSTER, count);
      for (let i = start; i < end; i += 3) {
        const a = index[i] * stride + offset;
        const b = index[i + 1] * stride + offset;
        const c = index[i + 2] * stride + offset;
        const upA = array[a + axis] > level;
        const upB = array[b + axis] > level;
        const upC = array[c + axis] > level;
        if (upA === upB && upB === upC) continue;
        // p là đỉnh đứng một mình ở một phía của mặt phẳng.
        let p = c;
        let q = a;
        let r = b;
        let up = upC;
        if (upB === upC) { p = a; q = b; r = c; up = upA; }
        else if (upA === upC) { p = b; q = c; r = a; up = upB; }
        const t = (level - array[p + axis]) / (array[q + axis] - array[p + axis]);
        const s = (level - array[p + axis]) / (array[r + axis] - array[p + axis]);
        const qx = (array[p + u] + (array[q + u] - array[p + u]) * t) * kx + x0;
        const qy = (array[p + v] + (array[q + v] - array[p + v]) * t) * ky + y0;
        const rx = (array[p + u] + (array[r + u] - array[p + u]) * s) * kx + x0;
        const ry = (array[p + v] + (array[r + v] - array[p + v]) * s) * ky + y0;
        if (up) push(rx, ry, qx, qy);
        else push(qx, qy, rx, ry);
      }
    }
  }

  // Tô phần bên trong các đường kín segs[from..to] theo số vòng quấn, nên hai nhánh mạch chồng nhau không tạo lỗ.
  function fill(from, to, label, width, height, onlyOver = -1) {
    if (rows.length < height + 1) rows = new Int32Array(height + 1);
    rows.fill(0, 0, height + 1);
    let total = 0;
    for (let i = from; i < to; i += 4) {
      const top = Math.max(0, Math.ceil(Math.min(segs[i + 1], segs[i + 3]) - 0.5));
      const low = Math.min(height, Math.ceil(Math.max(segs[i + 1], segs[i + 3]) - 0.5));
      for (let y = top; y < low; y += 1) rows[y + 1] += 1;
      if (low > top) total += low - top;
    }
    if (!total) return;
    for (let y = 0; y < height; y += 1) rows[y + 1] += rows[y];
    if (hitX.length < total) {
      hitX = new Float32Array(total * 2);
      hitDir = new Int8Array(total * 2);
    }
    const next = rows.slice(0, height + 1);
    for (let i = from; i < to; i += 4) {
      const y1 = segs[i + 1];
      const y2 = segs[i + 3];
      const top = Math.max(0, Math.ceil(Math.min(y1, y2) - 0.5));
      const low = Math.min(height, Math.ceil(Math.max(y1, y2) - 0.5));
      const slope = (segs[i + 2] - segs[i]) / (y2 - y1);
      for (let y = top; y < low; y += 1) {
        // Chèn đúng thứ tự: mỗi hàng chỉ có vài giao điểm.
        const x = segs[i] + (y + 0.5 - y1) * slope;
        let at = next[y];
        while (at > rows[y] && hitX[at - 1] > x) {
          hitX[at] = hitX[at - 1];
          hitDir[at] = hitDir[at - 1];
          at -= 1;
        }
        hitX[at] = x;
        hitDir[at] = y2 > y1 ? 1 : -1;
        next[y] += 1;
      }
    }
    for (let y = 0; y < height; y += 1) {
      let turns = 0;
      for (let i = rows[y]; i < rows[y + 1]; i += 1) {
        const before = turns;
        turns += hitDir[i];
        if (before === 0 || i === rows[y]) continue;
        const x1 = Math.max(0, Math.ceil(hitX[i - 1] - 0.5));
        const x2 = Math.min(width, Math.ceil(hitX[i] - 0.5));
        const line = y * width;
        for (let x = x1; x < x2; x += 1) if (onlyOver < 0 || labels[line + x] === onlyOver) labels[line + x] = label;
      }
    }
  }

  // Các đường kín của một bộ phận có chiều ngược với đường bao ngoài là phần rỗng bên trong nó.
  function fillHoles(from, to, sign, [, tissue, minMm2], width, height, mpp) {
    const mark = used;
    for (const { area, parts } of loopsOf(from, to)) {
      if (area * sign >= 0 || Math.abs(area) * mpp * mpp * 1e6 < minMm2) continue;
      for (const s of parts) push(segs[s], segs[s + 1], segs[s + 2], segs[s + 3]);
    }
    if (used > mark) fill(mark, used, extraLabel(tissue), width, height, skinLabel);
    used = mark;
  }

  // Nối các đoạn segs[from..to] thành từng đường kín: { parts, area (có dấu theo chiều đi), x, y: tâm }.
  function loopsOf(from, to) {
    const start = new Map();
    const name = (x, y) => Math.round(x * 64) * 4194304 + Math.round(y * 64);
    for (let i = from; i < to; i += 4) start.set(name(segs[i], segs[i + 1]), i);
    const seen = new Set();
    const loops = [];
    for (let i = from; i < to; i += 4) {
      if (seen.has(i)) continue;
      const loop = { parts: [], area: 0, x: 0, y: 0 };
      let at = i;
      while (at !== undefined && !seen.has(at)) {
        seen.add(at);
        loop.parts.push(at);
        const cross = segs[at] * segs[at + 3] - segs[at + 2] * segs[at + 1];
        loop.area += cross / 2;
        loop.x += ((segs[at] + segs[at + 2]) * cross) / 6;
        loop.y += ((segs[at + 1] + segs[at + 3]) * cross) / 6;
        at = start.get(name(segs[at + 2], segs[at + 3]));
      }
      loop.x /= loop.area || 1;
      loop.y /= loop.area || 1;
      loops.push(loop);
    }
    return loops;
  }

  // Dải rộng radius điểm ảnh dọc theo đường bao, chỉ đè lên mỡ: dùng cho da và dịch quanh não.
  function stamp(from, to, label, radius, width, height) {
    const reach = Math.ceil(radius);
    for (let i = from; i < to; i += 4) {
      const steps = Math.max(1, Math.ceil(Math.hypot(segs[i + 2] - segs[i], segs[i + 3] - segs[i + 1])));
      for (let k = 0; k < steps; k += 1) {
        const cx = segs[i] + ((segs[i + 2] - segs[i]) * k) / steps;
        const cy = segs[i + 1] + ((segs[i + 3] - segs[i + 1]) * k) / steps;
        if (cx < -reach || cy < -reach || cx > width + reach || cy > height + reach) continue;
        for (let y = Math.max(0, Math.floor(cy) - reach); y <= Math.min(height - 1, Math.floor(cy) + reach); y += 1) {
          for (let x = Math.max(0, Math.floor(cx) - reach); x <= Math.min(width - 1, Math.floor(cx) + reach); x += 1) {
            const p = y * width + x;
            if (labels[p] === skinLabel && (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= radius * radius) labels[p] = label;
          }
        }
      }
    }
  }

  // Loang nhãn from sang mỡ kề nó (hoặc sang các bộ phận trong over). Xương sọ chặn lại nên khoang quanh não chứa dịch, không chứa mỡ.
  function spread(from, steps, width, height, over = null) {
    let edge = [];
    for (let p = 0; p < width * height; p += 1) if (labels[p] === from) edge.push(p);
    for (let step = 0; step < steps && edge.length; step += 1) {
      const next = [];
      for (const p of edge) {
        for (const n of around(p, width, height)) {
          if (over ? !over[labels[n] - 1] : labels[n] !== skinLabel) continue;
          labels[n] = from;
          next.push(n);
        }
      }
      edge = next;
    }
  }

  // Buồng tim: vùng trống được vách tim và mạch lớn bao kín. Các lỗ van mở sang nhau nên phải xét cả quả tim một lúc.
  function chambers(planeName, at, view, width, height) {
    const { axis, u, uSign, v, vSign } = PLANES[planeName];
    if (!heart || at < heart.min[axis] || at > heart.max[axis]) return;
    const edge = (value, sign, center, size) => (sign * value - center) / view.mpp + size / 2;
    const xs = [edge(heart.min[u], uSign, view.u, width), edge(heart.max[u], uSign, view.u, width)].sort((a, b) => a - b);
    const ys = [edge(heart.min[v], vSign, view.v, height), edge(heart.max[v], vSign, view.v, height)].sort((a, b) => a - b);
    const [x1, x2] = [Math.max(0, Math.floor(xs[0]) - 3), Math.min(width - 1, Math.ceil(xs[1]) + 3)];
    const [y1, y2] = [Math.max(0, Math.floor(ys[0]) - 3), Math.min(height - 1, Math.ceil(ys[1]) + 3)];
    if (x2 - x1 < 4 || y2 - y1 < 4) return;
    const gap = VALVE_GAP_MM / 1000 / view.mpp;
    const seen = new Set();
    const blood = extraLabel('blood');
    let found = false;
    for (let y = y1; y <= y2; y += 1) {
      for (let x = x1; x <= x2; x += 1) {
        const first = y * width + x;
        if (labels[first] !== skinLabel || dist[first] <= gap || seen.has(first)) continue;
        const region = [first];
        seen.add(first);
        let closed = true;
        for (let i = 0; i < region.length; i += 1) {
          const p = region[i];
          const px = p % width;
          const py = (p - px) / width;
          // Chạm mép hộp bao quả tim thì là mỡ bên ngoài; chạm mép ảnh thì chỉ là ảnh đang phóng to.
          if ((px <= x1 && x1 > 0) || (px >= x2 && x2 < width - 1) || (py <= y1 && y1 > 0) || (py >= y2 && y2 < height - 1)) {
            closed = false;
            continue;
          }
          for (const n of around(p, width, height)) {
            if (labels[n] !== skinLabel || dist[n] <= gap || seen.has(n)) continue;
            seen.add(n);
            region.push(n);
          }
        }
        if (!closed) continue;
        // Trả lại phần sát vách đã bỏ ở trên, rồi đếm xem vùng này giáp tim hay giáp phổi, mỡ trung thất.
        let rim = region;
        for (const p of region) labels[p] = blood;
        const steps = Math.ceil(gap) + 1;
        for (let step = 0; step < steps; step += 1) {
          const next = [];
          for (const p of rim) for (const n of around(p, width, height)) {
            if (labels[n] !== skinLabel) continue;
            labels[n] = blood;
            next.push(n);
          }
          region.push(...next);
          rim = next.length ? next : rim;
        }
        let walls = 0;
        let others = 0;
        for (const p of region) for (const n of around(p, width, height)) {
          if (labels[n] === blood) continue;
          if (isHeart[labels[n] - 1]) walls += 1;
          else others += 1;
        }
        if (walls < others * 1.5) for (const p of region) labels[p] = skinLabel;
        else found = true;
      }
    }
    if (found) spread(blood, 14 / 1000 / view.mpp, width, height, isLung);
  }

  // Khe giữa các thùy phổi chỉ dày vài mm: mặt cắt đi gần song song với khe thì vẫn phải thấy phổi, không phải một dải mỡ.
  function fissures(planeName, at, view, width, height) {
    const plane = PLANES[planeName];
    if (!lungs || at < lungs.min[plane.axis] - 0.004 || at > lungs.max[plane.axis] + 0.004) return;
    const kept = labels;
    const sides = [-1, 1].map((side) => {
      labels = new Uint16Array(width * height);
      units.forEach((unit, i) => {
        if (!isLung[i]) return;
        for (const mesh of unit.meshes) {
          const from = used;
          trace(mesh, plane, at + (side * LOBE_GAP_MM) / 1000, view, width, height);
          if (used > from) fill(from, used, i + 1, width, height);
          used = from;
        }
      });
      return labels;
    });
    labels = kept;
    for (let p = 0; p < width * height; p += 1) if (labels[p] === skinLabel && sides[0][p] && sides[1][p]) labels[p] = sides[0][p];
  }

  // Mô hình chỉ có đoạn tủy sống ở hai đốt cổ đầu. Ống sống thì đủ, nên lấy tâm lỗ của từng đốt sống làm đường đi của tủy.
  let canal = null;                 // [{ x, y, z, r }] từ trên xuống
  function findCanal() {
    canal = [];
    const small = { u: 0, v: 0, mpp: 0.0005 };
    for (const unit of units) {
      if (!/^(vertebra_|sacrum$)/.test(unit.key)) continue;
      const box = boundsOf(unit.key);
      small.u = (box.min[0] + box.max[0]) / 2;
      small.v = -(box.min[2] + box.max[2]) / 2;
      let best = null;
      for (const part of unit.key === 'sacrum' ? [0.97, 0.93, 0.89] : [0.3, 0.4, 0.5, 0.6, 0.7, 0.8]) {
        const y = box.min[1] + (box.max[1] - box.min[1]) * part;
        used = 0;
        for (const mesh of unit.meshes) trace(mesh, PLANES.axial, y, small, 0, 0);
        const whole = loopsOf(0, used).map((loop) => ({ ...loop, size: Math.abs(loop.area) }));
        const outer = whole.reduce((a, b) => (b.size > (a?.size || 0) ? b : a), null);
        for (const hole of whole) {
          if (hole.area * outer.area >= 0 || hole.size < (best?.size || 300)) continue;
          best = { size: hole.size, x: small.u + hole.x * small.mpp, y, z: -(small.v + hole.y * small.mpp), r: Math.sqrt(hole.size / Math.PI) * small.mpp };
        }
      }
      if (best) canal.push(best);
    }
    canal.sort((a, b) => b.y - a.y);
    used = 0;
  }

  function canalAt(y) {
    const next = canal.findIndex((point) => point.y < y);
    if (next < 1) return null;
    const a = canal[next - 1];
    const b = canal[next];
    const t = (a.y - y) / (a.y - b.y);
    const mix = (name) => a[name] + (b[name] - a[name]) * t;
    return { x: mix('x'), z: mix('z'), r: Math.min(mix('r'), 0.0105) };
  }

  // Bán kính ngang và dày của tủy: phình ở cổ và thắt lưng, thuôn hết ở ngang đốt L1 đến L2.
  function cordAt(y) {
    if (!cordEnds || y < cordEnds.low || y > cordEnds.high) return null;
    const down = (cordEnds.high - y) / (cordEnds.high - cordEnds.low);
    const tip = Math.min(1, (y - cordEnds.low) / 0.045);
    return [(down < 0.3 ? 0.0062 : down > 0.8 ? 0.0052 : 0.0045) * tip, (down < 0.3 ? 0.0041 : 0.004) * tip];
  }

  function spine(planeName, at, view, width, height) {
    if (!canal) findCanal();
    if (canal.length < 2) return;
    const csf = extraLabel('csf');
    const { u, uSign } = PLANES[planeName];
    const set = (p, label) => { if (labels[p] === skinLabel || labels[p] === csf) labels[p] = label; };
    const toX = (value) => (uSign * value - view.u) / view.mpp + width / 2 - 0.5;
    if (planeName === 'axial') {
      const tube = canalAt(at);
      if (!tube) return;
      const cord = cordAt(at);
      const cx = toX(tube.x);
      const cy = (-tube.z - view.v) / view.mpp + height / 2 - 0.5;
      const reach = tube.r / view.mpp;
      for (let y = Math.max(0, Math.floor(cy - reach)); y <= Math.min(height - 1, cy + reach); y += 1) {
        for (let x = Math.max(0, Math.floor(cx - reach)); x <= Math.min(width - 1, cx + reach); x += 1) {
          const dx = (x - cx) * view.mpp;
          const dy = (y - cy) * view.mpp;
          if (dx * dx + dy * dy > tube.r * tube.r) continue;
          set(y * width + x, cord && (dx / cord[0]) ** 2 + (dy / cord[1]) ** 2 < 1 ? cordLabel : csf);
        }
      }
      return;
    }
    for (let y = 0; y < height; y += 1) {
      const level = -(view.v + (y + 0.5 - height / 2) * view.mpp);
      const tube = canalAt(level);
      if (!tube) continue;
      const along = u === 0 ? 'x' : 'z';
      const off = at - tube[u === 0 ? 'z' : 'x'];
      const cord = cordAt(level);
      const cx = toX(tube[along]);
      const span = (half, label) => {
        for (let x = Math.max(0, Math.ceil(cx - half)); x <= Math.min(width - 1, cx + half); x += 1) set(y * width + x, label);
      };
      if (Math.abs(off) < tube.r) span(Math.sqrt(tube.r ** 2 - off ** 2) / view.mpp, csf);
      if (!cord) continue;
      const [flat, deep] = u === 0 ? cord : [cord[1], cord[0]];
      if (Math.abs(off) < deep) span((flat * Math.sqrt(1 - (off / deep) ** 2)) / view.mpp, cordLabel);
    }
  }

  // Khoang mũi và lòng họng, thanh quản không phải bộ phận trong mô hình: suy từ xương cuốn, vách họng và sụn quanh nó.
  function airways(planeName, at, view, width, height) {
    const { axis, u, uSign, v, vSign } = PLANES[planeName];
    const air = extraLabel('air');
    const toX = (value) => (uSign * value - view.u) / view.mpp + width / 2;
    const toY = (value) => (vSign * value - view.v) / view.mpp + height / 2;
    const span = (a, b, limit) => [Math.max(0, Math.round(Math.min(a, b))), Math.min(limit, Math.round(Math.max(a, b)))];
    if (nose && at > nose.min[axis] && at < nose.max[axis]) {
      const [x1, x2] = span(toX(nose.min[u]), toX(nose.max[u]), width);
      const [y1, y2] = span(toY(nose.min[v]), toY(nose.max[v]), height);
      const depth = ((2 * at - nose.min[axis] - nose.max[axis]) / (nose.max[axis] - nose.min[axis])) ** 4;
      for (let y = y1; y < y2; y += 1) {
        for (let x = x1; x < x2; x += 1) {
          // Khối hộp bo tròn các góc.
          const round = depth + ((2 * x - x1 - x2) / (x2 - x1)) ** 4 + ((2 * y - y1 - y2) / (y2 - y1)) ** 4;
          if (round < 1.15 && labels[y * width + x] === skinLabel) labels[y * width + x] = air;
        }
      }
    }
    if (throat && at > throat.min[axis] && at < throat.max[axis]) {
      const [x1, x2] = span(toX(throat.min[u]), toX(throat.max[u]), width);
      const [y1, y2] = span(toY(throat.min[v]), toY(throat.max[v]), height);
      for (let y = y1; y < y2; y += 1) {
        let first = -1;
        let last = -1;
        for (let x = x1; x < x2; x += 1) {
          if (!isThroat[labels[y * width + x] - 1]) continue;
          if (first < 0) first = x;
          last = x;
        }
        for (let x = first + 1; x < last; x += 1) if (labels[y * width + x] === skinLabel) labels[y * width + x] = air;
      }
    }
  }

  // Tóc nằm chung lưới với da nhưng gần như không hiện trên phim: quanh hộp sọ chỉ giữ lớp da đầu dày SCALP_MM.
  function shave(planeName, at, view, width, height) {
    const { axis } = PLANES[planeName];
    if (!hair || (axis === 1 && at < hair.low)) return;
    const levelOf = (row) => (axis === 1 ? at : -(view.v + (row + 0.5 - height / 2) * view.mpp));
    let count = 0;
    while (count < height && levelOf(count) > hair.low) count += 1;
    const solid = (p) => labels[p] !== 0 && labels[p] !== skinLabel;
    for (let p = 0; p < width * count; p += 1) {
      const x = p % width;
      let d = solid(p) ? 0 : 1e6;
      if (x > 0) d = Math.min(d, dist[p - 1] + 1);
      if (p >= width) d = Math.min(d, dist[p - width] + 1, x > 0 ? dist[p - width - 1] + 1.414 : 1e6, dist[p - width + 1] + 1.414);
      dist[p] = d;
    }
    const rim = Math.max(1, SKIN_MM / 1000 / view.mpp);
    for (let p = width * count - 1; p >= 0; p -= 1) {
      const x = p % width;
      const y = (p - x) / width;
      if (x < width - 1) dist[p] = Math.min(dist[p], dist[p + 1] + 1);
      if (y < count - 1) dist[p] = Math.min(dist[p], dist[p + width] + 1, dist[p + width - 1] + 1.414, x < width - 1 ? dist[p + width + 1] + 1.414 : 1e6);
      if (labels[p] !== skinLabel) continue;
      // Xuống tới gáy thì nới dần cho liền với mỡ của cổ.
      const thick = (SCALP_MM / 1000 + Math.max(0, 0.03 - levelOf(y) + hair.low)) / view.mpp;
      if (dist[p] <= thick - rim) continue;
      const z = axis === 2 ? at : axis === 1 ? -(view.v + (y + 0.5 - height / 2) * view.mpp) : -(view.u + (x + 0.5 - width / 2) * view.mpp);
      if (levelOf(y) > hair.front || z < hair.back) labels[p] = dist[p] > thick ? 0 : extraLabel('skin');
    }
  }

  // Khoảng cách (điểm ảnh) từ mỗi điểm tới ranh giới của chính vùng chứa nó.
  function measure(width, height) {
    const sweep = (first, last, step, dx, dy) => {
      for (let p = first; p !== last; p += step) {
        const label = labels[p];
        if (!label) {
          dist[p] = 0;
          continue;
        }
        let d = step > 0 ? 1e6 : dist[p];
        const x = p % width;
        const inX = dx < 0 ? x > 0 : x < width - 1;
        const inY = dy < 0 ? p >= width : p < width * (height - 1);
        const back = dx < 0 ? x < width - 1 : x > 0;
        if (inX) d = Math.min(d, labels[p + dx] === label ? dist[p + dx] + 1 : 0.5);
        if (inY) {
          const line = p + dy * width;
          d = Math.min(d, labels[line] === label ? dist[line] + 1 : 0.5);
          if (inX && labels[line + dx] === label) d = Math.min(d, dist[line + dx] + 1.414);
          if (back && labels[line - dx] === label) d = Math.min(d, dist[line - dx] + 1.414);
        }
        dist[p] = d;
      }
    };
    sweep(0, width * height, 1, -1, -1);
    sweep(width * height - 1, -1, -1, 1, 1);
  }

  // view: { u, v: tọa độ (mét, theo chiều của ảnh) ở tâm ảnh, mpp: số mét của một điểm ảnh }.
  // sheet: nơi giữ kết quả, gọi lại với cùng sheet thì dùng lại bộ nhớ của lần trước.
  function cut(planeName, at, view, width, height, sheet = {}) {
    const plane = PLANES[planeName];
    if (sheet.labels?.length !== width * height) {
      sheet.labels = new Uint16Array(width * height);
      sheet.dist = new Float32Array(width * height);
    }
    ({ labels, dist } = sheet);
    labels.fill(0);
    used = 0;
    const jobs = [];
    units.forEach((unit, i) => {
      for (const mesh of unit.meshes) {
        const from = used;
        trace(mesh, plane, at, view, width, height);
        if (used === from) continue;
        let area = 0;
        for (let k = from; k < used; k += 4) area += segs[k] * segs[k + 3] - segs[k + 2] * segs[k + 1];
        jobs.push({ i, from, to: used, area, rank: RANK[unit.system] ?? 2 });
      }
    });
    jobs.sort((a, b) => a.rank - b.rank || Math.abs(b.area) - Math.abs(a.area));
    for (const { i, from, to, area } of jobs) {
      fill(from, to, i + 1, width, height);
      // Mạch và thần kinh mảnh hơn một điểm ảnh vẫn phải thấy được.
      if (Math.abs(area) < 6) {
        for (let k = from; k < to; k += 4) {
          const x = Math.floor((segs[k] + segs[k + 2]) / 2);
          const y = Math.floor((segs[k + 1] + segs[k + 3]) / 2);
          if (x >= 0 && y >= 0 && x < width && y < height) labels[y * width + x] = i + 1;
        }
      }
    }
    shave(planeName, at, view, width, height);
    for (const job of jobs) if (holeOf[job.i]) fillHoles(job.from, job.to, Math.sign(job.area), holeOf[job.i], width, height, view.mpp);
    for (const job of jobs) {
      if (isBrain[job.i]) stamp(job.from, job.to, extraLabel('csf'), CSF_MM / 1000 / view.mpp, width, height);
      else if (job.i + 1 === skinLabel) stamp(job.from, job.to, extraLabel('skin'), Math.max(0.8, SKIN_MM / 1000 / view.mpp), width, height);
    }
    if (jobs.some((job) => isCerebrum[job.i])) spread(extraLabel('csf'), SKULL_GAP_MM / 1000 / view.mpp, width, height);
    airways(planeName, at, view, width, height);
    spine(planeName, at, view, width, height);
    fissures(planeName, at, view, width, height);
    measure(width, height);
    if (jobs.some((job) => isHeart[job.i])) {
      chambers(planeName, at, view, width, height);
      measure(width, height);
    }
    return Object.assign(sheet, { width, height, view, plane: planeName, at });
  }

  const palettes = new Map();
  function paletteOf(look) {
    if (palettes.has(look)) return palettes.get(look);
    const which = LOOKS.indexOf(look);
    const rgb = (color) => (which === 0 ? color[0] : [color[which] * 255, color[which] * 255, color[which] * 255]);
    const line = rgb([[238, 212, 192], 0.24, 0.72]);
    const table = new Float32Array((tissues.length + 1) * 9);
    tissues.forEach((name, i) => {
      const tissue = TISSUES[name];
      const shade = i < units.length && which === 0 && tissue.line ? tone[i] : 1;
      const at = (i + 1) * 9;
      table.set((tissue.rim ? rgb(tissue.rim) : rgb(tissue.core)).map((c) => c * shade), at);
      table.set(rgb(tissue.core).map((c) => c * shade), at + 3);
      table[at + 6] = tissue.rimMm || 0;
      table[at + 7] = tissue.noise[which] * (which ? 255 : 1);
      table[at + 8] = tissue.line ? 1 : 0;
    });
    palettes.set(look, { table, line });
    return palettes.get(look);
  }

  // out: mảng RGBA của ImageData. Chỗ ngoài cơ thể để trong suốt.
  // focus: kết quả của flagsOf(), các nhãn được tô viền và phủ nhẹ màu accent [r, g, b].
  function paint({ labels: map, dist: far, width, height, view, at }, look, out, focus = null, accent = [0, 0, 0]) {
    const { table, line } = paletteOf(look);
    const mm = view.mpp * 1000;
    // Vân bám theo tọa độ cơ thể nên không trôi khi kéo ảnh.
    const u0 = (view.u / view.mpp - width / 2) * mm + 4096;
    const v0 = (view.v / view.mpp - height / 2) * mm + 4096;
    const seed = Math.round(at * 1000) * 37;
    const soft = Math.max(0.5, mm * 0.6);
    for (let y = 0, p = 0; y < height; y += 1) {
      const nv = (v0 + y * mm) * 1.6;
      const rowA = ((nv | 0) + seed & 255) << 8;
      const rowB = (((nv * 0.31) | 0) + seed & 255) << 8;
      for (let x = 0; x < width; x += 1, p += 1) {
        const label = map[p];
        const o = p * 4;
        if (!label) {
          out[o + 3] = 0;
          continue;
        }
        const t = label * 9;
        const depth = far[p] * mm;
        const rim = table[t + 6];
        let k = rim ? (depth - rim) / soft + 0.5 : 1;
        k = k < 0 ? 0 : k > 1 ? 1 : k;
        const nu = (u0 + x * mm) * 1.6;
        const grain = ((NOISE[rowA | ((nu | 0) & 255)] + NOISE[rowB | (((nu * 0.31) | 0) & 255)]) / 255 - 1) * table[t + 7];
        let r = table[t] + (table[t + 3] - table[t]) * k + grain;
        let g = table[t + 1] + (table[t + 4] - table[t + 1]) * k + grain;
        let b = table[t + 2] + (table[t + 5] - table[t + 2]) * k + grain;
        if (table[t + 8]) {
          // Mạc và mỡ mỏng ngăn giữa hai cơ.
          let edge = 1.2 - (depth - 0.2) / 0.55;
          edge = edge < 0 ? 0 : edge > 0.8 ? 0.8 : edge;
          r += (line[0] - r) * edge;
          g += (line[1] - g) * edge;
          b += (line[2] - b) * edge;
        }
        if (focus?.[label]) {
          const mix = far[p] <= 1.6 ? 1 : 0.34;
          r += (accent[0] - r) * mix;
          g += (accent[1] - g) * mix;
          b += (accent[2] - b) * mix;
        }
        out[o] = r;
        out[o + 1] = g;
        out[o + 2] = b;
        out[o + 3] = 255;
      }
    }
  }

  // Diện tích và điểm nằm sâu nhất của từng bộ phận trên ảnh, để đặt nhãn tên.
  function regions({ labels: map, dist: far, width, height }) {
    const found = new Map();
    for (let p = 0; p < width * height; p += 1) {
      const label = map[p];
      if (!label || label > units.length || label === skinLabel) continue;
      let region = found.get(label);
      if (!region) found.set(label, region = { unit: units[label - 1], area: 0, depth: -1, at: 0 });
      region.area += 1;
      if (far[p] > region.depth) {
        region.depth = far[p];
        region.at = p;
      }
    }
    return [...found.values()].map(({ unit, area, depth, at }) => ({ unit, area, depth, x: at % width, y: Math.floor(at / width) }));
  }

  // Bộ phận tại một điểm của ảnh: key, '' khi là mỡ, da hoặc khoang không có tên, null khi ngoài cơ thể.
  function keyAt({ labels: map, width, height }, x, y) {
    if (x < 0 || y < 0 || x >= width || y >= height) return null;
    const label = map[Math.floor(y) * width + Math.floor(x)];
    if (!label) return null;
    return label > units.length || label === skinLabel ? '' : units[label - 1].key;
  }

  // Tên mô ở chỗ không thuộc bộ phận nào: fat, skin, csf, air, blood.
  function tissueAt({ labels: map, width, height }, x, y) {
    if (x < 0 || y < 0 || x >= width || y >= height) return null;
    const label = map[Math.floor(y) * width + Math.floor(x)];
    if (label === skinLabel) return label ? 'fat' : null;
    return extra[label - units.length - 1] || null;
  }

  // Bảng đánh dấu theo nhãn cho một bộ phận hoặc cả nhóm.
  const flagsOf = (key) => (key ? Uint8Array.from([0, ...units.map((unit) => Number(matches(unit, key))), ...extra.map(() => 0)]) : null);

  return { cut, paint, regions, keyAt, tissueAt, boundsOf, levelThrough, flagsOf };
}

// Vân ngẫu nhiên cố định 256 x 256, làm mượt một lần cho đỡ gắt.
const NOISE = (() => {
  let state = 1234567;
  const random = () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
  const raw = Float32Array.from({ length: 65536 }, random);
  const out = new Uint8Array(65536);
  for (let i = 0; i < 65536; i += 1) {
    const x = i & 255;
    const y = i & 0xff00;
    const mean = (raw[i] * 2 + raw[y | ((x + 1) & 255)] + raw[y | ((x + 255) & 255)] + raw[((y + 256) & 0xff00) | x] + raw[((y + 65280) & 0xff00) | x]) / 6;
    out[i] = Math.max(0, Math.min(255, 127.5 + (mean - 0.5) * 420));
  }
  return out;
})();
