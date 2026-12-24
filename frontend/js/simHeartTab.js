// Phần "Nhịp tim" của tab Mô phỏng: cách xem, giọt máu trên canvas, biểu đồ áp lực và thể tích, tiếng tim.
// Hình 3D ở simHeart.js, số liệu theo thời gian ở simHeartCycle.js; đồng hồ và khung chung vẫn do simTab.js giữ.
import { $, escapeHtml } from './app.js';
import { createHeart } from './simHeart.js';
import { CYCLE_SECONDS, ESV, EDV, PHASES, heartAt, phaseAt, phaseStart } from './simHeartCycle.js';

const DROPS = { full: 46, light: 26 };
const MARGIN = { cut: 1.12, whole: 1.12, top: 1.05 };
const NEAREST_M = 0.15;         // được lại gần hơn mức chung của khung hình, vì tim nhỏ
const CHART = { w: 320, h: 262, left: 30, right: 8, top: 20, split: 150, gap: 26, bottom: 18 };
const PRESSURE_TOP = 130;
const VOLUME = { low: 30, high: 130 };
const OPEN_FROM = 0.02;         // độ mở nhỏ hơn mức này coi là đóng
const SAMPLES = 172;
const LINES = [['lv', 'Thất trái', 'is-muscle'], ['aorta', 'ĐM chủ', 'is-load'], ['la', 'Nhĩ trái', 'is-joint']];

let content = null;
let heart = null;
let points = null;
let colors = null;
let drops = [];
let seconds = 0;
let viewId = 'cut';
let shownPhase = -1;
let shownValves = '';
let audio = null;
let soundOn = false;

const number = (v, digits = 0) => v.toLocaleString('vi-VN', { maximumFractionDigits: digits });
const isOpen = (state, kind) => state[kind] > OPEN_FROM;
const wrap = (t) => ((t % CYCLE_SECONDS) + CYCLE_SECONDS) % CYCLE_SECONDS;

export const progress = () => seconds / CYCLE_SECONDS;
export const views = () => content.views;
export const currentView = () => viewId;
export const hasSound = () => soundOn;
export const phaseName = () => content.phases[Math.max(0, phaseAt(seconds))].name;

export function useContent(next) {
  content = next;
}

// ---------- Vòng đời ----------

export function startHeart({ viewer, paths, palette, light }) {
  colors = palette;
  heart = createHeart({ rig: viewer.rig, points: paths.heart, colors: { cut: palette.heartCut } });
  points = heart.points;
  drops = makeDrops(light ? DROPS.light : DROPS.full);
  viewer.mark({});
  viewer.show({});
  heart.setView(viewId);
  setSeconds(seconds);
}

export function stopHeart() {
  heart?.dispose();
  heart = null;
  audio?.suspend().catch(() => {});
}

export function setView(id) {
  viewId = id;
  heart?.setView(id);
  $('#sim-view-hint')?.replaceChildren(content.views.find((v) => v.id === id).hint);
}

// Hướng nhìn vào quả tim theo cách xem đang chọn; các nút Trước, Sau, Trái, Phải vẫn dùng được ở "Nguyên khối".
export function frameHeart(viewer, view = 'reset', immediate = false) {
  const dir = viewId === 'cut' ? heart.front.toArray()
    : viewId === 'top' ? heart.valves.mitral_valve.axis.clone().negate().add(heart.valves.aortic_valve.axis).toArray()
      : [0.15, 0.1, 1];
  viewer.rig.frame(heart.box(), view === 'reset' ? dir : view, immediate, MARGIN[viewId], NEAREST_M);
}

export function step(dt) {
  const next = seconds + dt;
  if (soundOn) {
    for (const [i, phase] of content.phases.entries()) {
      const from = phaseStart(i);
      if (phase.sound && ((seconds < from && next >= from) || (seconds < from + CYCLE_SECONDS && next >= from + CYCLE_SECONDS))) beat(phase.sound);
    }
  }
  setSeconds(wrap(next));
}

export function seekTo(value) {
  setSeconds(Math.min(0.9999, value) * CYCLE_SECONDS);
}

function setSeconds(t) {
  seconds = t;
  heart?.setTime(t);
  refresh();
}

// ---------- Giọt máu ----------

// Thời điểm (giây, tính từ lúc nhĩ thu) mà phần u của nhát đổ đầy, hoặc nhát tống máu, đã qua van.
function crossing(from, to) {
  const n = 160;
  const at = Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
  const v = at.map((t) => heartAt(wrap(t)).volume);
  return (u) => {
    const want = v[0] + (v[n] - v[0]) * u;
    const rising = v[n] > v[0];
    const i = v.findIndex((x) => (rising ? x >= want : x <= want));
    return at[Math.max(0, i)];
  };
}
const passInlet = crossing(phaseStart(4) - CYCLE_SECONDS, phaseStart(1));
const passOutlet = crossing(phaseStart(2), phaseStart(3));

// Mỗi giọt vào nhĩ, chờ van nhĩ thất mở, nằm trong thất rồi ra động mạch ở nhát bóp kế tiếp. Vị trí chỉ phụ thuộc thời điểm
// nên kéo thanh tới lui vẫn đúng.
function makeDrops(count) {
  const size = points.mv.distanceTo(points.apex);
  const list = [];
  for (const side of ['left', 'right']) {
    const [atrium, inlet, ventricle, outlet, valveIn, valveOut] = side === 'left'
      ? ['la', 'mv', 'lv', 'av', 'mitral_valve', 'aortic_valve'] : ['ra', 'tv', 'rv', 'pv', 'tricuspid_valve', 'pulmonary_valve'];
    const out = heart.valves[valveOut];
    const mouth = heart.valves[valveIn];
    for (let i = 0; i < count; i += 1) {
      const spin = i * 2.399963;            // góc vàng: rải đều, không cần số ngẫu nhiên
      const wide = Math.sqrt((i + 0.5) / count);
      const off = points.la.clone().set(Math.cos(spin) * wide, ((i * 0.618) % 1) * 2 - 1, Math.sin(spin) * wide * 0.5);
      const enter = passInlet((i + 0.5) / count);
      const leave = passOutlet(((i * 0.618) % 1) * 0.98 + 0.01);
      const spot = (base, spread) => base.clone().addScaledVector(off, spread * size);
      const past = (valve, far, spread) => spot(valve.center.clone().addScaledVector(valve.axis, far * size), spread);
      list.push({
        side,
        keys: [
          [enter - 0.62, spot(points[atrium].clone().lerp(mouth.center, -0.7), 0.16)],
          [enter - 0.3, spot(points[atrium], 0.2)],
          [enter, spot(points[inlet], 0.1)],
          [enter + 0.12, spot(points[inlet].clone().lerp(points[ventricle], 0.8), 0.14)],
          [Math.min(leave - 0.1, enter + 0.34), spot(points[ventricle].clone().lerp(points.apex, 0.25), 0.15)],
          [leave - 0.06, spot(points[ventricle].clone().lerp(points[outlet], 0.55), 0.12)],
          [leave, spot(out.center, 0.07)],
          [leave + 0.12, past(out, 0.45, 0.08)],
          [leave + 0.26, past(out, 0.72, 0.08)],
        ],
      });
    }
  }
  return list;
}

function dropAt(keys, t, out) {
  if (t <= keys[0][0] || t >= keys.at(-1)[0]) return 0;
  let i = 1;
  while (t > keys[i][0]) i += 1;
  const [from, a] = keys[i - 1];
  const [to, b] = keys[i];
  out.lerpVectors(a, b, (t - from) / (to - from));
  return Math.min(1, (t - keys[0][0]) / 0.12, (keys.at(-1)[0] - t) / 0.1);
}

export function drawHeart(ctx, w, h, camera, placeLabels) {
  camera.updateMatrixWorld();
  const spot = points.la.clone();
  const toScreen = (p) => {
    spot.copy(p).project(camera);
    return { x: ((spot.x + 1) / 2) * w, y: ((1 - spot.y) / 2) * h };
  };
  const labels = [];
  const state = heart.now;
  if (viewId === 'cut') {
    const p = points.la.clone();
    ctx.lineWidth = 1.2;
    for (const { side, keys } of drops) {
      const name = side === 'left' ? 'oxy' : 'deoxy';
      ctx.fillStyle = colors[`${name}Core`];
      ctx.strokeStyle = colors[name];
      for (const turn of [0, 1, -1]) {
        const seen = dropAt(keys, seconds + turn * CYCLE_SECONDS, p);
        if (seen <= 0) continue;
        const { x, y } = toScreen(p);
        ctx.globalAlpha = seen;
        ctx.beginPath();
        ctx.arc(x, y, w < 480 ? 3.2 : 3.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    // Nhãn nằm ở mép ngoài buồng tim để không che van và dòng máu.
    const [top, tip] = [toScreen(points.mv), toScreen(points.apex)];
    const out = Math.hypot(top.x - tip.x, top.y - tip.y) * 0.3;
    for (const { at, name, blood } of content.chambers) {
      const away = blood === 'oxy' ? 1 : -1;
      const { x, y } = toScreen(points[at]);
      labels.push({ text: name, spot: { x: x + away * out, y }, away, color: colors[blood] });
    }
  } else if (viewId === 'top') {
    const centers = content.valves.map(({ key }) => heart.valves[key].center);
    const middle = toScreen(centers.reduce((sum, c) => sum.add(c), points.la.clone().set(0, 0, 0)).divideScalar(centers.length));
    for (const { key, name, short, kind } of content.valves) {
      const open = isOpen(state, kind);
      const valve = heart.valves[key];
      const { x, y } = toScreen(valve.center);
      const away = x < middle.x ? -1 : 1;
      const rim = toScreen(points.la.clone().copy(valve.center).add(points.la.clone().set(valve.radius, 0, 0)));
      labels.push({ text: `${short || name}: ${open ? 'mở' : 'đóng'}`, spot: { x: x + away * Math.abs(rim.x - x), y }, away, color: open ? colors.good : colors.guess });
    }
  }
  placeLabels(ctx, w, h, labels, []);
}

// ---------- Tiếng tim ----------

export function toggleSound() {
  soundOn = !soundOn;
  if (!soundOn) return;
  const Context = window.AudioContext || window.webkitAudioContext;
  if (!Context) {
    soundOn = false;
    return;
  }
  audio ??= new Context();
  audio.resume().catch(() => {});
}

// T1 trầm và dài, T2 cao và gọn hơn. Có thêm bồi âm vì loa điện thoại không phát được âm quá trầm.
function beat(kind) {
  if (!audio || audio.state !== 'running') return;
  const first = kind === 'T1';
  const now = audio.currentTime;
  const long = first ? 0.14 : 0.09;
  for (const [pitch, level] of first ? [[52, 0.5], [104, 0.3], [178, 0.1]] : [[72, 0.36], [146, 0.28], [246, 0.12]]) {
    const wave = audio.createOscillator();
    const gain = audio.createGain();
    wave.frequency.setValueAtTime(pitch * 1.15, now);
    wave.frequency.exponentialRampToValueAtTime(pitch * 0.85, now + long);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(level, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + long);
    wave.connect(gain).connect(audio.destination);
    wave.start(now);
    wave.stop(now + long + 0.02);
  }
}

// ---------- Cột bên ----------

const chartX = (t) => CHART.left + (t / CYCLE_SECONDS) * (CHART.w - CHART.left - CHART.right);
const pressureY = (v) => CHART.split - (v / PRESSURE_TOP) * (CHART.split - CHART.top);
const volumeY = (v) => CHART.h - CHART.bottom - ((v - VOLUME.low) / (VOLUME.high - VOLUME.low)) * (CHART.h - CHART.bottom - CHART.split - CHART.gap);

// Vị trí trên biểu đồ (0..1 bề ngang) -> phần của chu kỳ.
export const chartProgress = (ratio) => Math.min(1, Math.max(0, (ratio * CHART.w - CHART.left) / (CHART.w - CHART.left - CHART.right)));

function chartHtml() {
  const list = Array.from({ length: SAMPLES + 1 }, (_, i) => {
    const t = Math.min((i / SAMPLES) * CYCLE_SECONDS, CYCLE_SECONDS - 1e-6);
    return [t, heartAt(t)];
  });
  const line = (read) => list.map(([t, state], i) => `${i ? 'L' : 'M'}${chartX(t).toFixed(1)} ${read(state).toFixed(1)}`).join('');
  const right = CHART.w - CHART.right;
  const floor = CHART.h - CHART.bottom;
  const ruler = (value, y) => `<line class="sim-grid" x1="${CHART.left}" x2="${right}" y1="${y}" y2="${y}"/><text class="sim-tick" x="${CHART.left - 5}" y="${y + 4}" text-anchor="end">${value}</text>`;
  const borders = PHASES.slice(0, -1).map(({ to }) => `<line class="sim-border" x1="${chartX(to).toFixed(1)}" x2="${chartX(to).toFixed(1)}" y1="${CHART.top}" y2="${floor}"/>`).join('');
  const sounds = content.phases.map((phase, i) => (phase.sound ? `<text class="sim-tick" x="${chartX(phaseStart(i)).toFixed(1)}" y="12" text-anchor="middle">${phase.sound}</text>` : '')).join('');
  return `
    <figcaption id="sim-chart-title">Bên trái của tim trong một nhịp</figcaption>
    <svg viewBox="0 0 ${CHART.w} ${CHART.h}" role="img" aria-label="Áp lực thất trái, động mạch chủ, nhĩ trái (mmHg) và thể tích thất trái (ml) trong một nhịp tim. Kéo để xem từng thời điểm.">
      <rect id="sim-phase-band" class="sim-band" y="${CHART.top}" height="${floor - CHART.top}"/>
      ${[0, 40, 80, 120].map((v) => ruler(v, pressureY(v))).join('')}${[ESV, EDV].map((v) => ruler(v, volumeY(v))).join('')}
      ${borders}${sounds}
      ${LINES.map(([key, , look]) => `<path class="sim-curve ${look}" d="${line((state) => pressureY(state[key]))}"/>`).join('')}
      <path class="sim-curve is-volume" d="${line((state) => volumeY(state.volume))}"/>
      <text class="sim-tick" x="${right}" y="${CHART.top + 9}" text-anchor="end">Áp lực, mmHg</text>
      <text class="sim-tick" x="${right}" y="${CHART.split + CHART.gap - 6}" text-anchor="end">Thể tích thất trái, ml</text>
      <g id="sim-playhead"><line class="sim-now" x1="0" x2="0" y1="${CHART.top - 4}" y2="${floor}"/>
        ${LINES.map(([key, , look]) => `<circle class="${look}" data-line="${key}" r="4.5"/>`).join('')}<circle class="is-volume" data-line="volume" r="4.5"/></g>
      <text class="sim-tick" x="${CHART.left}" y="${CHART.h - 4}">0</text>
      <text class="sim-tick" x="${right}" y="${CHART.h - 4}" text-anchor="end">${number(CYCLE_SECONDS, 2)} giây</text>
    </svg>`;
}

export function renderHeartSide(sourcesOf) {
  shownPhase = -1;
  shownValves = '';
  $('#sim-side').innerHTML = `
    <div class="panel anatomy-card stack">
      <div id="sim-phase" class="sim-phase stack"></div>
      <ul class="sim-valves" id="sim-valves"></ul>
      <p class="hint" id="sim-view-hint">${escapeHtml(content.views.find((v) => v.id === viewId).hint)}</p>
    </div>
    <div class="panel anatomy-card stack">
      <h2 class="panel-title">Áp lực và thể tích</h2>
      <figure class="sim-chart" id="sim-chart">${chartHtml()}</figure>
      <ul class="sim-reads" id="sim-reads">${LINES.map(([key, name, look]) => `<li><i class="sim-dot ${look}"></i>${name}<b data-read="${key}"></b></li>`).join('')}
        <li><i class="sim-dot is-volume"></i>Thể tích<b data-read="volume"></b></li></ul>
    </div>
    <div class="panel anatomy-card stack">
      <h2 class="panel-title">Sáu pha của một nhịp</h2>
      <ol class="sim-stations" id="sim-phases">${content.phases.map((phase, i) => `<li><button type="button" data-phase="${i}">${escapeHtml(phase.name)}${phase.sound ? `<em>${phase.sound}</em>` : ''}</button></li>`).join('')}</ol>
      <p class="hint">Số liệu là của người lớn khoẻ mạnh lúc nghỉ, tim đập 70 nhịp/phút, đường cong vẽ theo giá trị điển hình. Tim phải đập cùng nhịp nhưng áp lực thấp hơn khoảng 5 lần (thất phải khoảng 25/5 mmHg).</p>
      <p class="hint">Hình tim lấy từ mô hình 3D rồi cho chuyển động theo số liệu này, không phải ảnh quay tim thật. Cơ nhú không được dựng riêng.</p>
      ${sourcesOf(content.sources)}
    </div>`;
  refresh();
}

export function goPhase(index) {
  // Đứng ở giữa pha để thấy đúng trạng thái đặc trưng, không phải lúc giao pha.
  return (phaseStart(index) + PHASES[index].to) / 2 / CYCLE_SECONDS;
}

function refresh() {
  const box = $('#sim-phase');
  if (!box || !content) return;
  const state = heartAt(seconds);
  if (state.phase !== shownPhase) {
    shownPhase = state.phase;
    const phase = content.phases[shownPhase];
    const from = phaseStart(shownPhase);
    const { to } = PHASES[shownPhase];
    box.innerHTML = `<span class="card-kicker">Pha ${shownPhase + 1}/${PHASES.length}, dài ${number(to - from, 2)} giây</span>
      <h2 class="panel-title">${escapeHtml(phase.name)}</h2><p class="sim-text">${escapeHtml(phase.text)}</p>`;
    const band = $('#sim-phase-band');
    band.setAttribute('x', chartX(from).toFixed(1));
    band.setAttribute('width', (chartX(to) - chartX(from)).toFixed(1));
    [...$('#sim-phases').children].forEach((li, i) => {
      li.firstElementChild.classList.toggle('is-current', i === shownPhase);
      if (i === shownPhase) li.firstElementChild.setAttribute('aria-current', 'step');
      else li.firstElementChild.removeAttribute('aria-current');
    });
  }
  const valves = content.valves.map(({ name, kind }) => {
    const open = isOpen(state, kind);
    return `<li class="${open ? 'is-open' : ''}"><span>${escapeHtml(name)}</span><b>${open ? 'Mở' : 'Đóng'}</b></li>`;
  }).join('');
  if (valves !== shownValves) {
    shownValves = valves;
    $('#sim-valves').innerHTML = valves;
  }
  const head = $('#sim-playhead');
  head.setAttribute('transform', `translate(${chartX(seconds).toFixed(1)} 0)`);
  for (const dot of head.querySelectorAll('circle')) {
    const key = dot.dataset.line;
    dot.setAttribute('cy', (key === 'volume' ? volumeY(state.volume) : pressureY(state[key])).toFixed(1));
  }
  for (const cell of $('#sim-reads').querySelectorAll('b')) {
    const text = cell.dataset.read === 'volume' ? `${number(state.volume)} ml` : `${number(state[cell.dataset.read])} mmHg`;
    if (cell.textContent !== text) cell.textContent = text;
  }
}
