// Khung xem lát cắt của Khám phá: ảnh cắt 2D (bodySlice.js) đặt cạnh cơ thể 3D đã bị cắt ở đúng mặt phẳng đó.
// guessing.js nạp file này bằng import() ở lần đầu bấm "Lát cắt".
import { $, escapeHtml } from './app.js';
import { createSlicer, PLANES } from './bodySlice.js';

const STEP = 0.002;                 // mỗi nấc của thanh kéo là 2 mm
const FULL_PIXELS = 900000;         // ảnh khi đứng yên; đang kéo thì vẽ thưa hơn cho kịp tay
const DRAG_PIXELS = 190000;
const CAP_PIXELS = 240000;
const CAP_DRAG_PIXELS = 90000;
const REST_MS = 140;
const LABEL_SIDE = 0.2;             // phần bề rộng ảnh chừa cho mỗi cột nhãn
const LABEL_ROW_PX = 58;
const LABEL_MIN_WIDTH = 420;        // khung hẹp hơn thì mặc định tắt nhãn
const LABEL_MIN_MM2 = 45;
const TOOLBAR_PX = 62;              // hàng nút đè lên mép ảnh: không đặt tên cho chỗ bị che, không để bộ phận đang chọn nằm dưới nó
const NARROW_BAR_PX = 52;
const narrow = window.matchMedia('(max-width: 640px)');
const TRUNK_HEIGHT = 0.98;          // cắt dọc thì mở vừa đầu và thân, chân kéo xuống xem sau
const FOOT_ROOM = 0.16;             // cắt dọc ở chân: chừa chỗ trống dưới bàn chân cho dòng chữ hoặc hàng nút ở đáy ảnh
const HEAD_FIELD = 0.24;            // bề rộng (mét) lấy vừa khung khi cắt ngang đầu và cổ, rồi rộng dần xuống thân
const TRUNK_FIELD = 0.46;
const MIN_ZOOM = 0.6;
const MAX_ZOOM = 8;
const TAP_ZOOM = 2.5;               // bấm đúp, và khi chọn một bộ phận nhỏ hơn TINY_PX trên ảnh
const TINY_PX = 18;
const TAP_PX = 6;
const VIEW_3D = { axial: [0.35, 1, 1], coronal: [0.42, 0.14, 1], sagittal: [1, 0.14, 0.42] };
const SIDES = {
  axial: ['Trước', 'Trái', 'Sau', 'Phải'],
  coronal: ['Trên', 'Trái', 'Dưới', 'Phải'],
  sagittal: ['Trên', 'Sau', 'Dưới', 'Trước'],
};
const LOOK_NAMES = { atlas: 'Hình vẽ', ct: 'CT mô phỏng', mri: 'MRI T1 mô phỏng' };
const LOOK_NOTES = {
  atlas: 'Màu gần giống mô thật: cơ đỏ, mỡ vàng, xương trắng ngà với tủy bên trong, động mạch đỏ, tĩnh mạch xanh.',
  ct: 'Xương trắng nhất, mạch máu có thuốc cản quang sáng, cơ và tạng đặc màu xám, mỡ xám sẫm, dịch xám hơn cơ một chút, khí đen.',
  mri: 'Mỡ và tủy xương sáng, chất trắng của não sáng hơn chất xám, cơ xám, còn dịch, khí, vỏ xương và máu đang chảy đều tối.',
};
const PLANE_NOTES = {
  axial: 'Ảnh cắt ngang được nhìn từ phía chân lên, nên bên phải của người bệnh nằm ở bên trái ảnh.',
  coronal: 'Ảnh đứng ngang được nhìn từ phía trước, nên bên phải của người bệnh nằm ở bên trái ảnh.',
  sagittal: 'Ảnh đứng dọc được nhìn từ bên trái của người bệnh, mặt quay về bên trái ảnh.',
};
// Chỗ không thuộc bộ phận nào của mô hình nhưng vẫn cần biết tên khi đọc phim.
const TISSUE_NAMES = {
  fat: ['Mỡ và mô liên kết', 'Fat and connective tissue'], skin: ['Da', 'Skin'], csf: ['Dịch não tủy', 'Cerebrospinal fluid'],
  air: ['Khí', 'Air'], blood: ['Máu trong buồng tim', 'Blood in a heart chamber'],
};
// Mốc để gọi tên một mức cắt ngang: [mẫu khóa, tên]. Đốt sống được thêm bằng code.
const LANDMARKS = [
  [/^cerebral_white_matter_[lr]$/, 'não và não thất bên'], [/^sclera_[lr]$/, 'ổ mắt'], [/^inferior_nasal_concha_[lr]$/, 'hốc mũi'],
  [/^tooth_upper/, 'răng hàm trên'], [/^sacrum$/, 'xương cùng'], [/^prostate$|^vagina$/, 'đáy chậu và khớp háng'], [/^patella_[lr]$/, 'khớp gối'],
  [/^talus_[lr]$/, 'cổ chân'], [/^calcaneus_[lr]$/, 'gót chân'],
];
const SPINE = { c: ['cổ', 'C'], t: ['ngực', 'T'], l: ['thắt lưng', 'L'] };

const between = (value, low, high) => Math.min(high, Math.max(low, value));
const baseOf = (key) => key.replace(/_[lr]$/, '');

// hooks: onHover(info | null, x, y), onPick(key | null, x, y, pointerType)
export function createSliceView(hooks) {
  const box = $('#slice-view');
  const canvas = $('#slice-canvas');
  const names = $('#slice-names');
  const range = $('#slice-at');
  const context = canvas.getContext('2d');
  const cap = document.createElement('canvas');
  const capContext = cap.getContext('2d', { willReadFrequently: true });
  const sheet = {};
  const capSheet = {};
  const accent = rgbOf('--accent');
  let viewer = null;
  let slicer = null;
  let body = null;                  // { min, max } của da, theo trục x, y, z
  let landmarks = [];
  let neck = { high: 0.62, low: 0.5 };
  let plane = 'axial';
  let look = 'atlas';
  let at = {};
  let frames = {};                  // khung nhìn của từng hướng cắt: { u, v, zoom }
  let picked = null;
  let hovered = null;
  let mouse = null;                 // sự kiện chuột gần nhất trên ảnh
  let labelsOn = true;
  let labelRows = [];
  let frame = 0;
  let restTimer = 0;
  let open = false;
  const pointers = new Map();
  let drag = null;
  let framedLevel = 0;
  let turning = false;              // lượt vẽ tới phải đưa camera 3D về góc nhìn của hướng cắt
  let drawnSize = '';               // cỡ khung của lần vẽ gần nhất

  // ---------- Khung nhìn ----------

  const axis = () => PLANES[plane].axis;
  const steps = () => Math.round((body.max[axis()] - body.min[axis()]) / STEP);
  // Đầu thanh kéo: đỉnh đầu, mặt trước, bên phải cơ thể.
  const fromStep = (step) => (axis() === 0 ? body.min[0] + step * STEP : body.max[axis()] - step * STEP);
  const toStep = (value) => Math.round((axis() === 0 ? value - body.min[0] : body.max[axis()] - value) / STEP);

  function extent() {
    const { u, uSign, v, vSign } = PLANES[plane];
    const edge = (axisIndex, sign) => [body.min[axisIndex] * sign, body.max[axisIndex] * sign].sort((a, b) => a - b);
    const [u1, u2] = edge(u, uSign);
    const [v1, v2] = edge(v, vSign);
    return { u1, u2, v1, v2 };
  }

  function homeFrame() {
    const { u1, u2, v1, v2 } = extent();
    const tall = plane !== 'axial';
    return { u: (u1 + u2) / 2, v: tall ? v1 + TRUNK_HEIGHT / 2 : (v1 + v2) / 2, zoom: 1 };
  }

  // Số mét của một điểm ảnh CSS khi zoom = 1: vừa lát cắt, chừa hai cột nhãn. Hai tay ở mức thân được phép ra ngoài khung.
  // Màn hẹp (style.css mục 18): tiêu đề ở trên và hàng nút ở dưới chiếm chỗ của ảnh, nên cắt dọc phải vừa phần còn lại.
  const trunkRoom = () => (narrow.matches ? box.clientHeight - 2 * NARROW_BAR_PX : box.clientHeight * 0.84);

  function baseScale() {
    const usable = labelsOn ? 1 - 2 * LABEL_SIDE : 0.96;
    if (plane !== 'axial') return Math.max(TRUNK_FIELD / (box.clientWidth * usable), TRUNK_HEIGHT / trunkRoom());
    const t = between((neck.high - at.axial) / (neck.high - neck.low), 0, 1);
    const wide = HEAD_FIELD + (TRUNK_FIELD - HEAD_FIELD) * t * t * (3 - 2 * t);
    return Math.max(wide / (box.clientWidth * usable), (wide * 0.72) / (box.clientHeight - 130));
  }

  const scale = () => baseScale() / frames[plane].zoom;

  function placeOf(x, y) {
    const mpp = scale();
    return { u: frames[plane].u + (x - box.clientWidth / 2) * mpp, v: frames[plane].v + (y - box.clientHeight / 2) * mpp };
  }

  // Bộ phận nằm ở đâu trên ảnh: { u: [đầu, cuối], v: [đầu, cuối] }, cùng đơn vị với frames.
  function spanOf(bounds) {
    const { u, uSign, v, vSign } = PLANES[plane];
    const span = (index, sign) => [bounds.min[index] * sign, bounds.max[index] * sign].sort((a, b) => a - b);
    return { u: span(u, uSign), v: span(v, vSign) };
  }

  // Phần ảnh không bị nhãn tên và các nút che: [đầu, cuối] theo mỗi chiều, tính bằng mét từ tâm ảnh.
  function clearArea() {
    const mpp = scale();
    const side = (box.clientWidth / 2) * mpp * (labelsOn ? 1 - 2 * LABEL_SIDE : 0.9);
    const tall = (box.clientHeight / 2 - TOOLBAR_PX) * mpp;
    return { u: [-side, side], v: [-tall, tall] };
  }

  const isTiny = ({ u, v }) => Math.max(u[1] - u[0], v[1] - v[0]) / baseScale() < TINY_PX;

  // Dời lát cắt tới bộ phận. Nó nằm ngoài khung của đầu và thân (cẳng chân, bàn tay) thì dời cả khung ảnh tới nó, nó quá nhỏ thì phóng to sẵn.
  function aimAt(key) {
    const level = slicer.levelThrough(key, axis());
    if (level === null) return;
    moveTo(level);
    const view = frames[plane] = homeFrame();
    const span = spanOf(slicer.boundsOf(key));
    if (isTiny(span)) {
      Object.assign(view, { u: (span.u[0] + span.u[1]) / 2, v: (span.v[0] + span.v[1]) / 2, zoom: TAP_ZOOM, aimed: key });
      return;
    }
    const clear = clearArea();
    for (const side of ['u', 'v']) {
      const [low, high] = span[side];
      if (low < view[side] + clear[side][0] || high > view[side] + clear[side][1]) view[side] = (low + high) / 2;
    }
    if (plane !== 'axial') view.v = Math.min(view.v, extent().v2 - TRUNK_HEIGHT / 2 + FOOT_ROOM);
  }

  // Đổi hướng cắt hoặc mở lát cắt khi đang chọn một bộ phận: lát cắt không đi qua nó hay khung ảnh không thấy nó thì dời tới nó.
  function meetPicked() {
    const bounds = picked && slicer.boundsOf(picked);
    if (!bounds) return;
    const span = spanOf(bounds);
    const clear = clearArea();
    const view = frames[plane];
    // Người dùng đã tự phóng to thì chỉ cần thấy phần giữa của nó.
    const inView = ['u', 'v'].every((side) => {
      const [low, high] = span[side].map((n) => n - view[side]);
      const [first, last] = clear[side];
      return view.zoom === 1 ? low >= first && high <= last : (low + high) / 2 > first && (low + high) / 2 < last;
    });
    const stale = view.aimed && view.aimed !== picked;      // đang phóng to sẵn vào một bộ phận khác
    if (!inView || stale || (view.zoom === 1 && isTiny(span)) || at[plane] <= bounds.min[axis()] || at[plane] >= bounds.max[axis()]) aimAt(picked);
  }

  // Camera của khung 3D ôm phần cơ thể quanh mặt cắt, chỉ dời khi mặt cắt đi khỏi phần đang thấy.
  function frameBody(force = false) {
    const { min, max } = viewer.bodyBox;
    const level = plane === 'axial' ? at.axial : Math.min(max.y - 0.3, TRUNK_HEIGHT / 2 - 0.3 - frames[plane].v);
    if (!force && Math.abs(level - framedLevel) < 0.22) return;
    framedLevel = level;
    const part = viewer.bodyBox.clone();
    part.max.y = Math.min(max.y, level + 0.3);
    part.min.y = Math.max(min.y, part.max.y - (plane === 'axial' ? 0.95 : 1.15));
    viewer.rig.frame(part, force ? VIEW_3D[plane] : null, false, plane === 'axial' ? 1 : 1.04);
  }

  // ---------- Vẽ ----------

  function requestDraw(resting = false) {
    clearTimeout(restTimer);
    if (!resting) restTimer = setTimeout(() => requestDraw(true), REST_MS);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => draw(resting));
  }

  const sizeOf = () => `${box.clientWidth}x${box.clientHeight}`;

  function draw(resting) {
    if (!open || !slicer || !box.clientWidth || !box.clientHeight) return;
    drawnSize = sizeOf();
    const limit = resting ? FULL_PIXELS : DRAG_PIXELS;
    const ratio = Math.min(resting ? Math.max(1.5, window.devicePixelRatio) : 1, Math.sqrt(limit / (box.clientWidth * box.clientHeight)));
    const width = Math.max(1, Math.round(box.clientWidth * ratio));
    const height = Math.max(1, Math.round(box.clientHeight * ratio));
    const view = { u: frames[plane].u, v: frames[plane].v, mpp: (scale() * box.clientWidth) / width };
    slicer.cut(plane, at[plane], view, width, height, sheet);
    // Đứng yên thì chia việc ra nhiều khung hình: điện thoại yếu tính cả hai ảnh một lượt sẽ đứng hình.
    if (resting) next(() => { drawSheet(); layNames(); next(() => { const image = cutCap(CAP_PIXELS); next(() => { pasteCap(image); turnBody(); }); }); });
    else {
      drawSheet();
      names.replaceChildren();
      pasteCap(cutCap(CAP_DRAG_PIXELS));
    }
  }

  // Bước kế tiếp của lượt vẽ, bị bỏ khi có lượt vẽ mới.
  const next = (step) => { frame = requestAnimationFrame(step); };

  function turnBody() {
    frameBody(turning);
    turning = false;
  }

  function drawSheet() {
    // Chuột đứng yên mà lát cắt đổi thì tên đang hiện cũng phải đổi theo.
    if (mouse && !pointers.size) {
      hovered = keyUnder(mouse);
      report();
    }
    paint();
    renderText();
  }

  function paint() {
    if (!sheet.labels) return;
    if (canvas.width !== sheet.width || canvas.height !== sheet.height) {
      canvas.width = sheet.width;
      canvas.height = sheet.height;
    }
    const image = context.createImageData(sheet.width, sheet.height);
    slicer.paint(sheet, look, image.data, slicer.flagsOf(hovered || picked), accent);
    context.putImageData(image, 0, 0);
  }

  // Ảnh dán lên mặt cắt của mô hình 3D: luôn gồm cả lát cắt, không phụ thuộc mức phóng của ảnh 2D.
  function cutCap(pixels) {
    const { u1, u2, v1, v2 } = extent();
    const wide = u2 - u1 + 0.01;
    const high = v2 - v1 + 0.01;
    const mpp = Math.sqrt((wide * high) / pixels);
    const width = Math.round(wide / mpp);
    const height = Math.round(high / mpp);
    const view = { u: (u1 + u2) / 2, v: (v1 + v2) / 2, mpp };
    slicer.cut(plane, at[plane], view, width, height, capSheet);
    return { view, width, height, mpp };
  }

  function pasteCap({ view, width, height, mpp }) {
    if (cap.width !== width || cap.height !== height) {
      cap.width = width;
      cap.height = height;
    }
    const image = capContext.createImageData(width, height);
    slicer.paint(capSheet, look, image.data, slicer.flagsOf(picked), accent);
    capContext.putImageData(image, 0, 0);
    const { axis: axisIndex, u, uSign, v, vSign } = PLANES[plane];
    viewer.setSlice({
      axis: axisIndex, at: at[plane], image: cap, u: view.u, v: view.v, width: width * mpp, height: height * mpp,
      keyAt: (point) => {
        const spot = [point.x, point.y, point.z];
        return slicer.keyAt(capSheet, (spot[u] * uSign - view.u) / mpp + width / 2, (spot[v] * vSign - view.v) / mpp + height / 2);
      },
    });
  }

  // ---------- Chữ ----------

  function levelName(value) {
    if (plane === 'axial') {
      const near = landmarks.reduce((best, mark) => (Math.abs(mark.y - value) < Math.abs(best.y - value) ? mark : best), landmarks[0]);
      return near ? [`Ngang mức ${near.name}`, near.short] : ['Ngang', ''];
    }
    const cm = Math.abs(value * 100).toFixed(1).replace('.', ',');
    if (plane === 'sagittal') {
      if (Math.abs(value) < 0.003) return ['Đứng dọc giữa', 'Giữa'];
      return [`Đứng dọc, lệch ${value > 0 ? 'trái' : 'phải'} ${cm} cm`, `${value > 0 ? 'Trái' : 'Phải'} ${cm} cm`];
    }
    const depth = ((body.max[2] - value) * 100).toFixed(1).replace('.', ',');
    return [`Đứng ngang, cách mặt trước ${depth} cm`, `${depth} cm`];
  }

  function renderText() {
    const [long, short] = levelName(at[plane]);
    $('#slice-title').textContent = `${LOOK_NAMES[look]} · ${long}`;
    $('#slice-value').textContent = short;
    range.setAttribute('aria-valuetext', long);
    const cm = [20, 10, 5, 2, 1].find((size) => size / 100 / scale() < box.clientWidth * 0.24) || 1;
    const ruler = $('#slice-ruler');
    ruler.style.width = `${Math.round(cm / 100 / scale())}px`;
    ruler.textContent = `${cm} cm`;
  }

  function renderControls() {
    range.max = String(steps());
    range.value = String(toStep(at[plane]));
    for (const input of document.querySelectorAll('#slice-planes input')) input.checked = input.value === plane;
    for (const btn of document.querySelectorAll('#slice-looks button')) btn.setAttribute('aria-pressed', String(btn.dataset.look === look));
    $('#slice-names-btn').setAttribute('aria-pressed', String(labelsOn));
    box.classList.toggle('is-film', look !== 'atlas');
    box.parentElement.classList.toggle('is-upright', plane !== 'axial');
    SIDES[plane].forEach((text, i) => { box.querySelector(`[data-side="${i}"]`).textContent = text; });
    $('#slice-note').innerHTML = `<b>${escapeHtml(LOOK_NAMES[look])}.</b> ${escapeHtml(LOOK_NOTES[look])}`;
    $('#slice-plane-note').textContent = PLANE_NOTES[plane];
  }

  // ---------- Nhãn tên ----------

  // Mỗi cặp trái phải chỉ ghi một lần. Tạng, xương và mạch lớn được ưu tiên vì là mốc đọc phim.
  function chooseNames() {
    const ratio = sheet.width / box.clientWidth;
    const mm2 = (sheet.view.mpp * 1000) ** 2;
    const weight = { organs: 4, vessels: 7, skeleton: 2.4, nerves: 5, muscles: 1 };
    const best = new Map();
    for (const region of slicer.regions(sheet)) {
      const { unit, area, depth } = region;
      const mine = unit.key === picked;
      if (!mine && (area * mm2 < LABEL_MIN_MM2 || depth / ratio < 1.6 || region.y / ratio < TOOLBAR_PX || unit.key.endsWith('_other'))) continue;
      // Tên gộp nhiều nhánh nhỏ ("Các tĩnh mạch...") nhường chỗ cho từng cấu trúc rõ ràng.
      const vague = /^(Các|Cây) /.test(viewer.info(unit.key).viName) ? 0.3 : 1;
      const score = mine ? Infinity : Math.sqrt(area * mm2) * (weight[unit.system] || 1) * vague;
      const name = baseOf(unit.key);
      if (score > (best.get(name)?.score || 0)) best.set(name, { ...region, score, x: region.x / ratio, y: region.y / ratio });
    }
    return [...best.values()].sort((a, b) => b.score - a.score);
  }

  function layNames() {
    names.replaceChildren();
    labelRows = [];
    if (!labelsOn) return;
    const { clientWidth: width, clientHeight: height } = box;
    const top = 80;
    const low = height - 34;
    const room = Math.max(2, Math.floor((low - top) / LABEL_ROW_PX));
    const columns = { left: [], right: [] };
    for (const item of chooseNames()) {
      const side = item.x < width / 2 ? 'left' : 'right';
      const other = side === 'left' ? 'right' : 'left';
      if (columns[side].length < room) columns[side].push(item);
      // Cột bên kia còn chỗ thì chỉ nhận điểm nằm gần giữa, để đường chỉ không vắt ngang cả ảnh.
      else if (columns[other].length < room && Math.abs(item.x - width / 2) < width * 0.08) columns[other].push(item);
    }
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const spans = [];
    let lines = '';
    for (const side of ['left', 'right']) {
      const list = columns[side].sort((a, b) => a.y - b.y);
      const elements = list.map((item) => {
        const el = document.createElement('span');
        el.className = `study-label is-${side}${item.unit.key === picked ? ' is-picked' : ''}`;
        el.textContent = viewer.info(item.unit.key).viName.replace(/ \((trái|phải)\)$/, '');
        names.append(el);
        spans.push(el);
        return el;
      });
      const heights = elements.map((el) => el.offsetHeight + 4);
      const edges = elements.map((el) => (side === 'left' ? 8 + el.offsetWidth : width - 8 - el.offsetWidth));
      const row = list.map((_, i) => i);
      const ys = [];               // theo chỉ số của list
      const settle = () => {
        let y = top;
        row.forEach((index, i) => {
          ys[index] = Math.max(y, list.map((item) => item.y).sort((a, b) => a - b)[i] - heights[index] / 2);
          y = ys[index] + heights[index];
        });
        y = low;
        for (const index of [...row].reverse()) {
          ys[index] = Math.max(top, Math.min(ys[index], y - heights[index]));
          y = ys[index];
        }
      };
      settle();
      // Hai đường chỉ cắt nhau thì đổi chỗ hai nhãn.
      const portOf = (index) => [edges[index], ys[index] + heights[index] / 2];
      for (let pass = 0, again = true; again && pass < 30; pass += 1) {
        again = false;
        for (let i = 0; i + 1 < row.length; i += 1) {
          const [a, b] = [row[i], row[i + 1]];
          if (!crossing(portOf(a), [list[a].x, list[a].y], portOf(b), [list[b].x, list[b].y])) continue;
          row[i] = b;
          row[i + 1] = a;
          settle();
          again = true;
        }
      }
      row.forEach((index) => {
        const item = list[index];
        const el = elements[index];
        el.style.transform = `translateY(${Math.round(ys[index])}px)`;
        const edge = edges[index];
        const y = Math.round(ys[index] + (heights[index] - 4) / 2);
        const knee = edge + (side === 'left' ? 10 : -10);
        lines += `<path class="halo" d="M${edge} ${y}H${knee}L${item.x} ${item.y}"/><path d="M${edge} ${y}H${knee}L${item.x} ${item.y}"/><circle cx="${item.x}" cy="${item.y}" r="3"/>`;
        labelRows.push(item);
      });
    }
    svg.innerHTML = lines;
    names.prepend(svg);
  }

  // ---------- Thao tác ----------

  function moveTo(value) {
    at[plane] = between(value, body.min[axis()] + STEP, body.max[axis()] - STEP);
    range.value = String(toStep(at[plane]));
    requestDraw();
  }

  const stepBy = (count) => moveTo(at[plane] + (axis() === 0 ? 1 : -1) * count * STEP);

  function zoomAt(x, y, factor) {
    const view = frames[plane];
    const anchor = placeOf(x, y);
    view.zoom = between(view.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    if (Math.abs(view.zoom - 1) < 0.04) frames[plane] = homeFrame();
    else {
      const now = placeOf(x, y);
      view.u += anchor.u - now.u;
      view.v += anchor.v - now.v;
    }
    requestDraw();
  }

  const local = (e) => {
    const rect = box.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  };
  const pixelOf = (e) => {
    const [x, y] = local(e);
    return [(x * sheet.width) / box.clientWidth, (y * sheet.height) / box.clientHeight];
  };
  const keyUnder = (e) => (sheet.labels && slicer.keyAt(sheet, ...pixelOf(e))) || null;

  function report() {
    canvas.classList.toggle('is-hovering', Boolean(hovered));
    const [viName, enName] = (mouse && !hovered && TISSUE_NAMES[slicer.tissueAt(sheet, ...pixelOf(mouse))]) || [];
    const info = hovered ? viewer.info(hovered) : viName ? { key: null, viName, enName, systemVi: 'Mô trên ảnh cắt' } : null;
    hooks.onHover(info, mouse?.clientX, mouse?.clientY);
  }

  function setHover(e) {
    mouse = e;
    const key = e ? keyUnder(e) : null;
    if (key !== hovered) {
      hovered = key;
      paint();
    }
    report();
  }

  function setPlane(next) {
    if (next === plane) return;
    plane = next;
    meetPicked();
    renderControls();
    frameBody(true);
    requestDraw(true);
  }

  range.addEventListener('input', () => {
    at[plane] = fromStep(Number(range.value));
    requestDraw();
  });
  $('#slice-planes').addEventListener('change', (e) => setPlane(e.target.value));
  $('#slice-looks').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-look]');
    if (!btn) return;
    look = btn.dataset.look;
    renderControls();
    requestDraw(true);
  });
  $('#slice-names-btn').addEventListener('click', () => {
    labelsOn = !labelsOn;
    renderControls();
    requestDraw(true);
  });
  canvas.addEventListener('wheel', (e) => {
    if (!slicer) return;
    e.preventDefault();
    if (e.ctrlKey) zoomAt(...local(e), Math.exp(-e.deltaY * 0.01));
    else stepBy(Math.sign(e.deltaY) * (Math.abs(e.deltaY) > 60 ? 2 : 1));
  }, { passive: false });
  canvas.addEventListener('dblclick', (e) => {
    if (!slicer) return;
    zoomAt(...local(e), frames[plane].zoom === 1 ? TAP_ZOOM : 1 / frames[plane].zoom);
  });
  canvas.addEventListener('keydown', (e) => {
    const count = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1, PageDown: 10, PageUp: -10 }[e.key];
    if (!count || !slicer) return;
    e.preventDefault();
    stepBy(count);
  });
  canvas.addEventListener('pointerdown', (e) => {
    if (!slicer) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, local(e));
    drag = { x: e.clientX, y: e.clientY, moved: false, from: at[plane], u: frames[plane].u, v: frames[plane].v, spread: spreadOf() };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!slicer) return;
    if (!pointers.has(e.pointerId)) {
      if (e.pointerType !== 'touch' && sheet.labels) setHover(e);
      return;
    }
    pointers.set(e.pointerId, local(e));
    if (pointers.size === 2) {
      const spread = spreadOf();
      const [a, b] = [...pointers.values()];
      if (drag.spread) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, spread / drag.spread);
      drag.spread = spread;
      drag.moved = true;
      return;
    }
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < TAP_PX) return;
    drag.moved = true;
    hooks.onHover(null);
    // Đang phóng to thì kéo để dời ảnh, không thì kéo lên xuống để lật từng lát như trên máy đọc phim.
    if (frames[plane].zoom !== 1) {
      frames[plane].u = drag.u - dx * scale();
      frames[plane].v = drag.v - dy * scale();
      requestDraw();
    } else {
      moveTo(drag.from + (axis() === 0 ? 1 : -1) * Math.round(dy / 3) * STEP);
    }
  });
  const release = (e) => {
    if (!pointers.delete(e.pointerId) || !drag) return;
    if (!drag.moved && e.type === 'pointerup') hooks.onPick(keyUnder(e), e.clientX, e.clientY, e.pointerType);
    if (!pointers.size) drag = null;
    else drag.spread = 0;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('pointerleave', () => { if (slicer) setHover(null); });

  function spreadOf() {
    if (pointers.size < 2) return 0;
    const [a, b] = [...pointers.values()];
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  }

  // Vừa mở khung thì trình duyệt cũng báo đổi cỡ: cỡ đó đã vẽ rồi thì không tính lại lần nữa.
  new ResizeObserver(() => { if (open && slicer && sizeOf() !== drawnSize) requestDraw(true); }).observe(box);

  // ---------- Mở, đóng ----------

  function findLandmarks() {
    landmarks = [];
    const add = (pattern, name, short) => {
      const found = slicer.boundsOf(pattern);
      if (found) landmarks.push({ y: (found.min[1] + found.max[1]) / 2, name, short });
    };
    for (const [pattern, name] of LANDMARKS) add(pattern, name, name[0].toUpperCase() + name.slice(1));
    for (const [letter, [region, short]] of Object.entries(SPINE)) {
      for (let i = 1; i <= 12; i += 1) add(new RegExp(`^vertebra_${letter}${i}$`), `đốt sống ${region} ${i} (${short}${i})`, `${short}${i}`);
    }
    for (const [pattern, name] of [[/^femur_[lr]$/, 'giữa đùi'], [/^tibia_[lr]$/, 'giữa cẳng chân']]) add(pattern, name, name[0].toUpperCase() + name.slice(1));
  }

  return {
    get isOpen() { return open; },
    // Gọi khi bấm "Lát cắt" và mỗi khi một cơ thể khác vừa nạp xong.
    attach(nextViewer) {
      viewer = nextViewer;
      slicer = createSlicer(viewer.sliceUnits());
      body = slicer.boundsOf(/^skin$/);
      findLandmarks();
      const [c5, t2] = ['vertebra_c5', 'vertebra_t2'].map((key) => slicer.boundsOf(key));
      if (c5 && t2) neck = { high: c5.min[1], low: t2.min[1] };
      const first = !open && !Object.keys(at).length;
      const heart = slicer.boundsOf(/^ventricle_wall$/);
      // Đúng giữa thân là khe giữa hai bán cầu não: lệch 4 mm thì thấy cả não, tủy sống và thân đốt sống.
      const middle = heart ? [0.004, (heart.min[1] + heart.max[1]) / 2, (heart.min[2] + heart.max[2]) / 2] : [0.004, 0, 0];
      for (const name of Object.keys(PLANES)) {
        const index = PLANES[name].axis;
        at[name] = between(at[name] ?? middle[index], body.min[index] + STEP, body.max[index] - STEP);
      }
      open = true;
      box.hidden = false;
      $('#slice-bar').hidden = false;
      if (first) labelsOn = box.clientWidth >= LABEL_MIN_WIDTH;
      const before = plane;
      for (const name of Object.keys(PLANES)) {
        plane = name;
        frames[name] = homeFrame();
      }
      plane = before;
      hovered = null;
      mouse = null;
      meetPicked();
      renderControls();
      turning = true;           // xoay cơ thể sau khi ảnh cắt đã hiện, để hai việc nặng không trùng nhau
      requestDraw(true);
    },
    close() {
      if (!open) return;
      open = false;
      clearTimeout(restTimer);
      cancelAnimationFrame(frame);
      pointers.clear();
      drag = null;
      box.hidden = true;
      $('#slice-bar').hidden = true;
      names.replaceChildren();
      viewer?.setSlice(null);
      viewer = null;
      slicer = null;            // giữ tham chiếu tới lưới của mô hình cũ thì bộ nhớ không được trả
    },
    // Bộ phận đang chọn sáng lên trên ảnh. goTo: dời lát cắt tới chỗ đi qua bộ phận đó.
    select(key, { goTo = false } = {}) {
      picked = key;
      if (!open || !slicer) return;
      if (goTo && key) aimAt(key);
      requestDraw(true);
    },
  };
}

// Hai đoạn thẳng ab và cd có cắt nhau không.
function crossing(a, b, c, d) {
  const side = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
}

function rgbOf(token) {
  const hex = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
