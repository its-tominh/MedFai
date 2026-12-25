// Tab "Mô phỏng" của Guessing: dòng máu đi quanh cơ thể, nhịp tim và phân tích lực khi vận động.
// File này giữ giao diện, đồng hồ chạy và canvas đè lên mô hình; phần tính nằm ở simFlow.js, simForce.js, simPhysics.js; Nhịp tim ở simHeartTab.js.
import { $, escapeHtml, toast } from './app.js';
import { isLiteModel } from './modelQuality.js';

const FILES = { blood: '/data/sim-blood.json', paths: '/data/sim-paths.json', forces: '/data/sim-forces.json', heart: '/data/sim-heart.json' };
const SPEEDS = [1, 0.5, 0.25];
const HEART_SPEEDS = [0.25, 0.1, 1, 0.5];   // nhịp thật quá nhanh để kịp nhìn van, nên mở ra ở tốc độ chậm
const MASS = { min: 40, max: 110, value: 65 };
const CROWD = { full: 620, light: 300 };
const MAX_STEP_S = 0.05;
const FLOW_MARGIN = 1.2;
const CAPTION_ROOM = 0.1;     // chừa chỗ cho dòng chú thích ở đầu khung
const CAPTION_ROOM_NARROW = 0.3;
const HURT_OPACITY = 0.75;
const G = 9.81;
const MUSCLE_MARGIN = 1.25;    // chừa quanh cơ khi xem gần một cơ
const TAG = { gap: 8, edge: 8, leader: 12, max: 3, maxNarrow: 2 };   // tên cơ ghi ở lề khung hình
// Cơ đang làm gì: [câu trong danh sách, câu ngắn cạnh mô hình]
const MOVES = {
  shorter: ['Đang co ngắn lại (co hướng tâm)', 'co ngắn lại'],
  longer: ['Vẫn kéo trong lúc dài ra (co ly tâm)', 'vừa kéo vừa dài ra'],
  same: ['Gồng giữ, không đổi chiều dài (co đẳng trường)', 'gồng giữ'],
  idle: ['Gần như nghỉ', 'gần như nghỉ'],
  tendon: ['Căng ra để truyền lực kéo của cơ', 'truyền lực kéo'],
  looseShorter: ['Thả lỏng, đang ngắn lại', 'thả lỏng, ngắn lại'],
  looseLonger: ['Thả lỏng, đang bị kéo dài', 'thả lỏng, giãn ra'],
  looseSame: ['Thả lỏng', 'thả lỏng'],
};
const CHART = { w: 320, h: 150, left: 8, right: 8, top: 20, bottom: 22 };
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const narrow = window.matchMedia('(max-width: 920px)');

let stage = null;
let data = null;            // { blood, paths, forces, heart }
let libs = null;            // { flow, force, heart } nạp cùng lúc với mô hình
let loading = null;
let mode = 'blood';
let routeId = 'all';
let stateId = 'rest';
let motionId = 'lift';
let variantId = '';
let mass = MASS.value;
const loads = {};           // khối lượng vật đang chọn của từng động tác
let playing = true;
let speed = 1;
let heartSpeed = HEART_SPEEDS[0];
let time = 0;               // 0..1 trong một chu kỳ động tác
let flow = null;
let force = null;
let heart = null;           // simHeartTab.js khi quả tim đang trên màn hình
let rafId = 0;
let lastTick = 0;
let shownStation = -1;
let shownCap = '';
let shownRisk = -1;
let shownMuscle = -1;       // nhóm cơ đang xem riêng
let arrowsOn = false;       // mũi tên lực tắt sẵn để không che cơ
let tagSide = '';
let endShown = false;
let labelSides = {};
let faint = new Map();
let showBlood = () => {};
let area = null;            // hộp đang đóng khung, để các nút góc nhìn giữ đúng vùng đang xem
let curves = [];
let palette = null;

const route = () => data.blood.routes.find((r) => r.id === routeId);
const motion = () => data.forces.motions.find((m) => m.id === motionId);
const variantOf = (m) => m.variants.find((v) => v.id === variantId) || m.variants[0];
const number = (v, digits = 0) => v.toLocaleString('vi-VN', { maximumFractionDigits: digits });
// 'shorter' | 'longer' | 'same' | 'idle' | 'loose...': tên trong MOVES.
const moveOf = (state) => (state.tendon ? 'tendon' : state.passive ? `loose${state.change[0].toUpperCase()}${state.change.slice(1)}` : state.idle ? 'idle' : state.change);
const newton = (v) => `${number(v >= 100 ? Math.round(v / 10) * 10 : Math.round(v))} N`;
const loadOf = (m) => (m.load ? loads[m.id] ?? m.load.value : undefined);
const running = () => Boolean(stage?.viewer && (flow || force || heart) && stage.isActive('sim'));

export function init(shared) {
  stage = shared;
  $('#sim-bar').addEventListener('change', (e) => {
    if (e.target.name === 'sim-mode') setMode(e.target.value);
    if (e.target.name === 'sim-sex') stage.setSex(e.target.value, teardown);
  });
  $('#sim-bar').addEventListener('click', (e) => {
    if (e.target.closest('#sim-sound')) {
      libs.heart.toggleSound();
      renderBar();
      return;
    }
    const btn = e.target.closest('button[data-choice]');
    if (!btn) return;
    if (mode === 'heart') setHeartView(btn.dataset.choice);
    else if (mode === 'blood') setRoute(btn.dataset.choice);
    else setMotion(btn.dataset.choice);
  });
  $('#sim-play').addEventListener('click', () => setPlaying(!playing));
  $('#sim-speed').addEventListener('click', () => {
    if (mode === 'heart') heartSpeed = HEART_SPEEDS[(HEART_SPEEDS.indexOf(heartSpeed) + 1) % HEART_SPEEDS.length];
    else speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    renderPlayer();
  });
  $('#sim-time').addEventListener('input', (e) => seek(Number(e.target.value) / 1000));
  const side = $('#sim-side');
  side.addEventListener('click', onSideClick);
  side.addEventListener('input', onSideInput);
  side.addEventListener('change', (e) => {
    if (e.target.name !== 'sim-state') return;
    stateId = e.target.value;
    flow?.setState(bloodState());
    renderOrgans();
    renderPlayer();
    redraw();
  });
  side.addEventListener('pointerdown', onChartPointer);
  side.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'mouse') onChartPointer(e); });
}

export function enter() {
  playing = !reduceMotion.matches;
  renderBar();
  render();
  loadAll();
}

export function leave() {
  teardown();
}

// Trả mô hình về trạng thái thường. Gọi cả trước khi đổi mô hình nam nữ.
function teardown() {
  cancelAnimationFrame(rafId);
  rafId = 0;
  force?.dispose();
  heart?.stopHeart();
  if (flow) stage.viewer?.tint(null);
  force = null;
  flow = null;
  heart = null;
  area = null;
  const canvas = $('#sim-canvas');
  canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
}

function loadAll() {
  if (data && libs) return Promise.resolve();
  const json = (url) => fetch(url).then((res) => { if (!res.ok) throw new Error(url); return res.json(); });
  loading ??= Promise.all([json(FILES.blood), json(FILES.paths), json(FILES.forces), json(FILES.heart), import('./simFlow.js'), import('./simForce.js'), import('./simHeartTab.js')])
    .then(([blood, paths, forces, beat, flowLib, forceLib, heartLib]) => {
      data = { blood, paths, forces, heart: beat };
      libs = { flow: flowLib, force: forceLib, heart: heartLib };
      heartLib.useContent(beat);
      if (!stage.isActive('sim')) return;
      renderBar();
      render();
      start();
    })
    .catch(() => {
      if (stage.isActive('sim')) toast('Không tải được dữ liệu mô phỏng. Kiểm tra mạng rồi mở lại mục này.');
    })
    .finally(() => { loading = null; });
  return loading;
}

export function onModelReady() {
  start();
}

function readPalette() {
  const style = getComputedStyle(document.documentElement);
  const read = (name) => style.getPropertyValue(name).trim();
  palette = {
    oxy: read('--sim-oxy'), oxyCore: read('--sim-oxy-core'), deoxy: read('--sim-deoxy'), deoxyCore: read('--sim-deoxy-core'),
    portal: read('--sim-portal'), portalCore: read('--sim-portal-core'), clot: read('--sim-clot'), oxyVessel: read('--sim-oxy-vessel'), deoxyVessel: read('--sim-deoxy-vessel'), portalVessel: read('--sim-portal-vessel'), guess: read('--muted'),
    muscle: read('--sim-muscle'), load: read('--sim-load'), joint: read('--sim-joint'),
    heartCut: read('--sim-heart-cut'), good: read('--good'),
    slack: read('--sim-slack'), heatLow: read('--sim-heat-low'), heatHigh: read('--sim-heat-high'),
    risk: read('--bad'), riskSoft: read('--butter-bg'), paper: read('--surface-solid'), ink: read('--text'), font: read('--font-body'),
  };
}

// Dựng lại phần 3D của chế độ đang chọn.
function start() {
  if (!stage.viewer || !data || !libs || !stage.isActive('sim')) return;
  teardown();
  readPalette();
  if (mode === 'blood') startBlood();
  else if (mode === 'heart') startHeart();
  else startForce();
  setPlaying(playing);
}

// ---------- Đồng hồ ----------

function setPlaying(on) {
  playing = on;
  if (on && flow?.ended) restartClot();
  renderPlayer();
  if (force || heart) stage.viewer.rig.setLive(on);
  cancelAnimationFrame(rafId);
  rafId = 0;
  lastTick = 0;
  if (on && running()) rafId = requestAnimationFrame(tick);
  else redraw();
}

function tick(now) {
  rafId = 0;
  if (!running() || !playing) return;
  const dt = lastTick ? Math.min(MAX_STEP_S, (now - lastTick) / 1000) * (heart ? heartSpeed : speed) : 0;
  lastTick = now;
  if (flow) {
    const going = flow.step(dt);
    draw();
    followStation();
    $('#sim-time').value = String(Math.round(flow.progress * 1000));
    if (!going) {
      setPlaying(false);
      return;
    }
  } else if (heart) {
    heart.step(dt);
    followHeart();
  } else {
    time = (time + dt / motion().seconds) % 1;
    pose();
  }
  rafId = requestAnimationFrame(tick);
}

function seek(value) {
  if (playing) setPlaying(false);
  if (flow) {
    flow.progress = value;
    clearHurt();
    followStation();
    draw();
  } else if (heart) {
    heart.seekTo(value);
    followHeart();
  } else if (force) {
    time = Math.min(0.9999, value);
    pose();
  }
}

// Vẽ lại lớp canvas khi mô hình vừa được vẽ (xoay, phóng to, đổi cỡ khung).
export function onFrame() {
  if (running() && (force || heart || !playing)) draw();
}

const redraw = () => { if (running()) draw(); };

function draw() {
  const canvas = $('#sim-canvas');
  const { clientWidth: w, clientHeight: h } = canvas;
  if (!w || !h) return;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (flow) {
    const spot = flow.draw(ctx, w, h);
    if (spot) {
      const text = flow.ended ? route().end.name : stationInfo(flow.stations.find((s) => s.index === flow.stationIndex)?.key).name;
      placeLabels(ctx, w, h, [{ text, spot, away: 1, color: palette.ink }], [{ ...spot, r: 12 }]);
    }
  } else if (heart) {
    labelSides = {};             // nhãn tim gần như đứng yên, chọn lại chỗ mỗi lần thì tốt hơn giữ chỗ cũ
    heart.drawHeart(ctx, w, h, stage.viewer.rig.camera, placeLabels);
  } else if (force) {
    const { labels, blocks } = force.draw(ctx, w, h, {
      arrows: arrowsOn, risk: shownRisk, pulse: playing ? (performance.now() / 1400) % 1 : 0, format: newton,
    });
    if (labels.length) placeLabels(ctx, w, h, labels, blocks);
    else drawTags(ctx, w, h);
  }
}

// Tên cơ và việc cơ đang làm, ghi ở lề khung và nối tới bụng cơ bằng một nét mảnh, nên không đè lên cơ.
function drawTags(ctx, w, h) {
  const small = w < 480;
  const states = force.muscleStates();
  const list = motion().muscles.map((muscle, i) => ({ muscle, i, state: states[i], spot: force.muscleSpot(i) })).filter(({ spot }) => spot);
  const movers = list.filter(({ state }) => !state.passive).sort((a, b) => b.muscle.level - a.muscle.level);
  const loose = list.find(({ state }) => state.passive);
  const count = small ? TAG.maxNarrow : TAG.max;
  const picked = shownMuscle >= 0 ? list.filter(({ i }) => i === shownMuscle) : [...movers.slice(0, loose ? count - 1 : count), ...(loose ? [loose] : [])];
  if (!picked.length) return;
  const canvas = canvasBox();
  const bar = barBox(canvas);
  const player = $('.sim-player').getBoundingClientRect();
  const upright = bar.h > bar.w;                       // hàng nút góc nhìn dựng dọc bên phải (màn rộng)
  const rightEdge = w - TAG.edge - (upright ? w - bar.x : 0);
  const top = Math.max($('#sim-caption').offsetHeight + 18, 58);
  const bottom = Math.min(player.top - canvas.top, upright ? h : bar.y) - TAG.gap;
  const middle = picked.reduce((sum, { spot }) => sum + spot.x, 0) / picked.length;
  const size = small ? 11.5 : 13;
  const high = size * 2 + 13;
  const fonts = [`700 ${size}px ${palette.font}`, `500 ${size}px ${palette.font}`];
  const widest = Math.max(...picked.map(({ muscle, state }) => [muscle.name, MOVES[moveOf(state)][1]]
    .reduce((most, text, k) => { ctx.font = fonts[k]; return Math.max(most, ctx.measureText(text).width); }, 0))) + 20;
  const busy = force.limbSpots();
  const lean = middle - force.midline();
  // Xếp thử tên cơ ở một bên. Ngang với bụng cơ là tốt nhất; vướng tay chân, vật cầm hoặc tên khác thì dời dần lên xuống.
  const layout = (side) => {
    const placed = [];
    let cost = (side === 'left' ? middle - TAG.edge : rightEdge - middle) < widest + TAG.leader ? 400 : 0;
    if ((side === 'left') === lean > 0) cost += Math.min(80, Math.abs(lean));     // nét nối phải băng qua thân
    for (const item of [...picked].sort((a, b) => a.spot.y - b.spot.y)) {
      const lines = [item.muscle.name, MOVES[moveOf(item.state)][1]];
      const wide = Math.max(...lines.map((text, k) => { ctx.font = fonts[k]; return ctx.measureText(text).width; })) + 20;
      const x = side === 'left' ? TAG.edge : rightEdge - wide;
      const free = (y) => y >= top && y + high <= bottom
        && !busy.some((spot) => spot.x > x - spot.r && spot.x < x + wide + spot.r && spot.y > y - spot.r && spot.y < y + high + spot.r)
        && !placed.some((tag) => y < tag.y + high + TAG.gap && y + high + TAG.gap > tag.y);
      const best = Math.min(bottom - high, Math.max(top, item.spot.y - high / 2));
      const shift = Array.from({ length: 80 }, (_, i) => (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 8).find((dy) => free(best + dy));
      cost += shift === undefined ? 400 : Math.abs(shift);
      placed.push({ ...item, lines, wide, x, y: best + (shift ?? 0) });
    }
    return { side, placed, cost };
  };
  // Giữ bên đang ghi cho tới khi bên kia tốt hơn hẳn, để tên không nhảy qua lại lúc cơ cử động.
  const [one, two] = [layout('left'), layout('right')].sort((a, b) => a.cost - b.cost);
  const { side: chosen, placed: tags } = playing && tagSide === two.side && two.cost - one.cost < 60 ? two : one;
  tagSide = chosen;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  for (const { lines, wide, x, y: box, spot, state } of tags) {
    const from = { x: tagSide === 'left' ? x + wide : x, y: box + high / 2 };
    const color = state.passive || state.idle ? palette.guess : palette.muscle;
    const reaches = tagSide === 'left' ? spot.x > from.x + TAG.leader : spot.x < from.x - TAG.leader;
    if (reaches) {
      for (const [stroke, width] of [[palette.paper, 3], [color, 1.25]]) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(from.x, from.y);
        ctx.lineTo(spot.x, spot.y);
        ctx.stroke();
      }
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(spot.x, spot.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = palette.paper;
    ctx.beginPath();
    ctx.roundRect(x, box, wide, high, 12);
    ctx.fill();
    ctx.globalAlpha = 1;
    lines.forEach((text, k) => {
      ctx.font = fonts[k];
      ctx.fillStyle = k ? color : palette.ink;
      ctx.fillText(text, x + 10, box + 6 + (size + 1) * (k + 0.5));
    });
  }
}

const canvasBox = () => $('#sim-canvas').getBoundingClientRect();
function barBox(canvas) {
  const bar = $('#anatomy-stage .anatomy-camera-bar').getBoundingClientRect();
  return { x: bar.left - canvas.left - 6, y: bar.top - canvas.top - 6, w: bar.width + 12, h: bar.height + 12 };
}

// Nhãn chữ cạnh mũi tên: thử bốn phía, giữ phía của lần trước để nhãn không nhảy qua lại.
function placeLabels(ctx, w, h, labels, blocks) {
  const size = w < 480 ? 12 : 13;
  const high = size + 11;
  const taken = blocks.map((b) => ({ x: b.x - b.r, y: b.y - b.r, w: b.r * 2, h: b.r * 2 }));
  if (heart) taken.push(barBox(canvasBox()));
  // Chỗ của chú thích ở góc trên bên trái và nút phóng to ở góc trên bên phải.
  const caption = $('#sim-caption');
  taken.push({ x: 0, y: 0, w: caption.offsetWidth + 14, h: caption.offsetHeight + 14 }, { x: w - 120, y: 0, w: 120, h: 58 });
  const hits = (a) => taken.some((b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y);
  ctx.font = `700 ${size}px ${palette.font}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  labels.forEach(({ text, spot, away, color }, i) => {
    const wide = ctx.measureText(text).width + 26;
    const sides = {
      right: { x: spot.x + 14, y: spot.y - high / 2 }, left: { x: spot.x - 14 - wide, y: spot.y - high / 2 },
      below: { x: spot.x - wide / 2, y: spot.y + 16 }, above: { x: spot.x - wide / 2, y: spot.y - 16 - high },
      lower: { x: spot.x + 14, y: spot.y + high * 0.9 }, upper: { x: spot.x + 14, y: spot.y - high * 1.9 },
      lowerLeft: { x: spot.x - 14 - wide, y: spot.y + high * 0.9 }, upperLeft: { x: spot.x - 14 - wide, y: spot.y - high * 1.9 },
    };
    const order = [labelSides[i], ...(away < 0 ? ['left', 'right'] : ['right', 'left']), 'below', 'above', 'lower', 'upper', 'lowerLeft', 'upperLeft'].filter(Boolean);
    const fits = (box) => box.x >= 6 && box.x + wide <= w - 6 && box.y >= 6 && box.y + high <= h - 6 && !hits({ ...box, w: wide, h: high });
    const side = order.find((name) => fits(sides[name])) || order[0];
    labelSides[i] = side;
    const x = Math.min(w - 6 - wide, Math.max(6, sides[side].x));
    const y = Math.min(h - 6 - high, Math.max(6, sides[side].y));
    taken.push({ x, y, w: wide, h: high });
    ctx.globalAlpha = 0.94;
    ctx.fillStyle = palette.paper;
    ctx.beginPath();
    ctx.roundRect(x, y, wide, high, high / 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x + 11, y + high / 2, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = palette.ink;
    ctx.fillText(text, x + 19, y + high / 2 + 0.5);
  });
}

// ---------- Góc nhìn, chuột ----------

// Trả về true khi đã tự xử lý nút góc nhìn.
export function look(view) {
  if (!running()) return false;
  if (heart) {
    heart.frameHeart(stage.viewer, view);
    return true;
  }
  if (!area) return false;
  const m = motion();
  if (flow) stage.viewer.rig.frame(area, view === 'reset' ? 'front' : view, false, FLOW_MARGIN);
  else stage.viewer.rig.frame(area, view === 'reset' ? m.view : view, false, shownMuscle < 0 ? m.margin : MUSCLE_MARGIN);
  return true;
}

export const showsNames = () => mode === 'blood';

export function onPick(key, clientX, clientY) {
  if (!running()) return;
  if (flow) {
    const found = flow.stations.find((s) => s.key === key);
    if (found) goStation(found.index);
    return;
  }
  if (!force) return;
  const rect = $('#sim-canvas').getBoundingClientRect();
  const hit = force.muscleAt(clientX - rect.left, clientY - rect.top);
  if (hit >= 0) showMuscle(hit);
}

// ---------- Dòng máu ----------

const bloodState = () => data.blood.states.find((s) => s.id === stateId);

function startBlood() {
  const { viewer } = stage;
  const light = document.documentElement.classList.contains('is-low-power') || isLiteModel() || narrow.matches;
  flow = libs.flow.createFlow({
    rig: viewer.rig, paths: data.paths[viewer.sex], organs: data.blood.organs, colors: palette, crowd: light ? CROWD.light : CROWD.full,
  });
  flow.setState(bloodState());
  // Mô hình tô động mạch đỏ, tĩnh mạch xanh; ở đây tô theo máu bên trong, nên mạch phổi đổi ngược lại và hệ cửa có màu riêng.
  viewer.tint(new Map(viewer.infos().map((info) => [info.key, vesselColor(info.key)]).filter(([, color]) => color)));
  applyRoute(true);
}

function applyRoute(immediate = false) {
  const { viewer } = stage;
  const r = route();
  flow.setRoute(r);
  const shown = r.loop
    ? flow.vesselKeys(r.only === 'lung' ? flow.lungIds : [r.loop, r.lung])
    : flow.vesselKeys(flow.loopIds);
  faint = new Map();
  const wanted = new Set(['heart', ...(r.show || [])]);
  for (const info of viewer.infos()) {
    if (wanted.has(info.groupKey || info.key)) faint.set(info.key, info.groupKey === 'heart' ? 0.42 : 0.3);
  }
  viewer.mark({});
  showBlood = () => viewer.show({ ghost: { skin: 0.09, skeleton: 0.1, vessels: r.loop ? 0.1 : 0.24 }, extra: shown, faint, prefer: shown });
  showBlood();
  area = flow.box();
  viewer.rig.frame(area, 'front', immediate, FLOW_MARGIN);
  shownStation = -1;
  endShown = false;
  labelSides = {};
  followStation();
}

function setRoute(id) {
  routeId = id;
  if (flow) applyRoute();
  renderBar();
  render();
  if (!flow) return;
  setPlaying(!reduceMotion.matches || playing);
}

function clearHurt() {
  stage.viewer.mark({});
  if (!endShown) return;
  endShown = false;
  for (const key of route().hurt) faint.delete(key);
  for (const info of stage.viewer.infos()) if (route().show.includes(info.groupKey)) faint.set(info.key, 0.3);
  showBlood();
}

function restartClot() {
  flow.restart();
  clearHurt();
  look('reset');
  $('#sim-end')?.remove();
}

function vesselColor(key) {
  if (/^(segmental_pulmonary_arteries|pulmonary_artery|pulmonary_trunk)/.test(key)) return palette.deoxyVessel;
  if (/^(segmental_pulmonary_veins|pulmonary_veins)/.test(key)) return palette.oxyVessel;
  return /^(portal_vein|splenic_vein|superior_mesenteric_vein|inferior_mesenteric_vein|gastric_veins)/.test(key) ? palette.portalVessel : null;
}

const baseOf = (key) => key.replace(/_[lr]$/, '');

function stationInfo(key) {
  if (!key) return { name: '' };
  const entry = key.startsWith('bed:') ? data.blood.beds[key.slice(4)] : data.blood.vessels[baseOf(key)];
  const name = entry?.name || stage.viewer?.info(key)?.viName || key;
  return { ...entry, name };
}

function followStation() {
  if (!flow || !route().loop) {
    renderCaption();
    return;
  }
  const index = flow.stationIndex;
  if (flow.ended && !endShown) {
    endShown = true;
    const known = route().hurt.filter((key) => stage.viewer.info(key));
    for (const key of known) faint.set(key, HURT_OPACITY);
    showBlood();
    stage.viewer.mark(Object.fromEntries(known.map((key) => [key, 'bad'])));
    stage.viewer.focus(known, { view: route().endView || 'front', margin: 2.6 });
    renderStation();
  }
  if (index === shownStation) return;
  shownStation = index;
  renderStation();
  renderCaption();
}

function goStation(index) {
  setPlaying(false);
  clearHurt();
  flow.toStation(index);
  $('#sim-time').value = String(Math.round(flow.progress * 1000));
  followStation();
  draw();
}

// ---------- Nhịp tim ----------

function startHeart() {
  const { viewer } = stage;
  const light = document.documentElement.classList.contains('is-low-power') || narrow.matches;
  heart = libs.heart;
  heart.startHeart({ viewer, paths: data.paths[viewer.sex], palette, light });
  labelSides = {};
  heart.frameHeart(viewer, 'reset', true);
  followHeart();
}

function setHeartView(id) {
  libs.heart.setView(id);
  labelSides = {};
  renderBar();
  if (heart) heart.frameHeart(stage.viewer);
}

function followHeart() {
  $('#sim-time').value = String(Math.round(heart.progress() * 1000));
  renderCaption();
}

// ---------- Phân tích lực ----------

function startForce() {
  const { viewer } = stage;
  force = libs.force.createForce({
    viewer, colors: palette, height: data.paths[viewer.sex].height,
    bellies: [...new Set(data.forces.motions.flatMap((m) => m.muscles.flatMap((muscle) => muscle.keys)))],
  });
  applyMotion(true);
}

function applyMotion(immediate = false) {
  const m = motion();
  variantId = variantOf(m).id;
  time = 0;
  shownCap = '';
  shownRisk = -1;
  shownMuscle = -1;
  labelSides = {};
  tagSide = '';
  stage.viewer.mark({});
  force.setMotion(m, variantId, { mass, load: loadOf(m) });
  force.setTime(time);
  area = wholeArea();
  stage.viewer.rig.frame(area, m.view, immediate, m.margin);
  curves = force.curves();
  renderForceSide();
  pose();
}

function wholeArea() {
  const m = motion();
  const box = force.box();
  if (m.reach) box.expandByScalar(m.reach);
  box.max.y += (box.max.y - box.min.y) * ($('#sim-canvas').clientWidth < 480 ? CAPTION_ROOM_NARROW : CAPTION_ROOM);
  return box;
}

function setMotion(id) {
  motionId = id;
  variantId = '';
  renderBar();
  if (!force) {
    render();
    return;
  }
  applyMotion();
  setPlaying(!reduceMotion.matches || playing);
}

function pose() {
  const { cap, forces } = force.setTime(time);
  if (cap !== shownCap) {
    shownCap = cap;
    renderCaption();
  }
  $('#sim-time').value = String(Math.round(time * 1000));
  renderForces(forces);
  renderMoves();
  movePlayhead();
}

function refreshInput() {
  const m = motion();
  force?.setInput({ mass, load: loadOf(m) });
  if (!force) return;
  curves = force.curves();
  renderVariants();
  renderChart();
  pose();
}

// Xem riêng một nhóm cơ: các cơ khác mờ đi và mô hình phóng tới cơ đó. Bấm lần nữa thì trở lại.
function showMuscle(index) {
  shownMuscle = force.focusMuscle(index) ?? -1;
  tagSide = '';
  for (const btn of document.querySelectorAll('#sim-side [data-muscle]')) {
    const on = Number(btn.dataset.muscle) === shownMuscle;
    btn.classList.toggle('is-current', on);
    btn.setAttribute('aria-pressed', String(on));
  }
  area = shownMuscle < 0 ? wholeArea() : force.box(shownMuscle);
  const m = motion();
  stage.viewer.rig.frame(area, null, false, shownMuscle < 0 ? m.margin : MUSCLE_MARGIN);
  pose();
}

function showRisk(index) {
  shownRisk = shownRisk === index ? -1 : index;
  for (const btn of document.querySelectorAll('#sim-side [data-risk]')) {
    const on = Number(btn.dataset.risk) === shownRisk;
    btn.classList.toggle('is-current', on);
    btn.setAttribute('aria-pressed', String(on));
    if (on && !narrow.matches) btn.scrollIntoView({ block: 'nearest', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
  }
  redraw();
}

// ---------- Sự kiện của cột bên ----------

function onSideClick(e) {
  const station = e.target.closest('button[data-station]');
  if (station && flow) {
    goStation(Number(station.dataset.station));
    revealStage();
    return;
  }
  const phase = e.target.closest('button[data-phase]');
  if (phase && heart) {
    seek(heart.goPhase(Number(phase.dataset.phase)));
    revealStage();
    return;
  }
  const jump = e.target.closest('button[data-choice]');
  if (jump) {
    setRoute(jump.dataset.choice);
    revealStage();
    return;
  }
  const way = e.target.closest('button[data-variant]');
  if (way && force) {
    variantId = way.dataset.variant;
    force.setVariant(variantId);
    renderVariants();
    renderChart();
    pose();
    return;
  }
  const muscle = e.target.closest('button[data-muscle]');
  if (muscle && force) {
    showMuscle(Number(muscle.dataset.muscle));
    revealStage();
    return;
  }
  const risk = e.target.closest('button[data-risk]');
  if (risk) {
    showRisk(Number(risk.dataset.risk));
    if (shownRisk >= 0) revealStage();
    return;
  }
  if (e.target.closest('#sim-arrows')) {
    arrowsOn = !arrowsOn;
    $('#sim-arrows').setAttribute('aria-pressed', String(arrowsOn));
    labelSides = {};
    redraw();
    if (arrowsOn) revealStage();
  }
}

function onSideInput(e) {
  if (e.target.id === 'sim-load') loads[motionId] = Number(e.target.value);
  else if (e.target.id === 'sim-mass') mass = Number(e.target.value);
  else return;
  $('#sim-load-val')?.replaceChildren(`${number(loadOf(motion()), 1)} kg`);
  $('#sim-mass-val')?.replaceChildren(`${number(mass)} kg`);
  refreshInput();
}

// Trên điện thoại cột bên nằm dưới mô hình: chọn chặng xong thì đưa mô hình về tầm mắt.
function revealStage() {
  const box = $('#anatomy-stage').getBoundingClientRect();
  if (box.top < 0 || box.top > window.innerHeight * 0.6) {
    $('#anatomy-stage').scrollIntoView({ block: 'center', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
  }
}

function onChartPointer(e) {
  const chart = e.target.closest?.('#sim-chart svg');
  if (!chart || !(force || heart)) return;
  const rect = chart.getBoundingClientRect();
  if (heart) {
    if (e.type === 'pointerdown' || e.buttons) seek(heart.chartProgress((e.clientX - rect.left) / rect.width));
    return;
  }
  const x = ((e.clientX - rect.left) / rect.width) * CHART.w;
  const t = Math.min(1, Math.max(0, (x - CHART.left) / (CHART.w - CHART.left - CHART.right)));
  if (e.type === 'pointerdown' || e.buttons) seek(t);
}

// ---------- Hiển thị ----------

const radio = (name, value, label, checked) => `<label class="kb-mode"><input type="radio" name="${name}" value="${value}"${checked ? ' checked' : ''}> ${label}</label>`;

function setMode(next) {
  if (next === mode) return;
  mode = next;
  renderBar();
  render();
  start();
}

function renderBar() {
  const choice = (item, current) => `<button type="button" class="preset-pill" data-choice="${escapeHtml(item.id)}" aria-pressed="${item.id === current}">${escapeHtml(item.name)}</button>`;
  let choices = '';
  if (data && mode === 'blood') {
    const plain = data.blood.routes.filter((r) => !r.clot);
    const clots = data.blood.routes.filter((r) => r.clot);
    choices = `<div class="sim-choices" role="group" aria-label="Chọn tuyến máu đi"><span class="sim-choices-label">Tuyến</span>${plain.map((r) => choice(r, routeId)).join('')}</div>
      <div class="sim-choices" role="group" aria-label="Kịch bản cục máu đông"><span class="sim-choices-label">Cục máu đông</span>${clots.map((r) => choice(r, routeId)).join('')}</div>`;
  } else if (data && mode === 'heart') {
    const on = libs.heart.hasSound();
    choices = `<div class="sim-choices is-wrap" role="group" aria-label="Cách xem quả tim"><span class="sim-choices-label">Cách xem</span>${data.heart.views.map((v) => choice(v, libs.heart.currentView())).join('')}
      <button type="button" class="preset-pill" id="sim-sound" aria-pressed="${on}">Tiếng tim</button></div>`;
  } else if (data) {
    choices = `<div class="sim-choices" role="group" aria-label="Chọn động tác">${data.forces.motions.map((m) => choice(m, motionId)).join('')}</div>`;
  }
  const focused = document.activeElement?.closest?.('#sim-bar') ? document.activeElement : null;
  const back = focused?.id === 'sim-sound' ? '#sim-sound' : focused?.dataset.choice ? `[data-choice="${focused.dataset.choice}"]` : focused?.name ? `[name="${focused.name}"]:checked` : '';
  $('#sim-bar').innerHTML = `
    <div class="sim-bar-top">
      <div class="kb-modes" role="radiogroup" aria-label="Loại mô phỏng">${radio('sim-mode', 'blood', 'Dòng máu', mode === 'blood')}${radio('sim-mode', 'heart', 'Nhịp tim', mode === 'heart')}${radio('sim-mode', 'force', 'Phân tích lực', mode === 'force')}</div>
      <div class="kb-modes" role="radiogroup" aria-label="Mô hình">${radio('sim-sex', 'male', 'Nam', stage.sex === 'male')}${radio('sim-sex', 'female', 'Nữ', stage.sex === 'female')}</div>
    </div>${choices}`;
  if (back) $('#sim-bar').querySelector(back)?.focus();
}

function render() {
  renderPlayer();
  renderCaption();
  if (!data) {
    $('#sim-side').innerHTML = '<div class="panel anatomy-card"><p class="hint">Đang tải kịch bản mô phỏng...</p></div>';
    return;
  }
  if (mode === 'blood') renderBloodSide();
  else if (mode === 'heart') libs.heart.renderHeartSide(sourcesOf);
  else renderForceSide();
}

function renderPlayer() {
  $('#sim-play').textContent = playing ? 'Dừng' : flow?.ended ? 'Xem lại' : 'Chạy';
  const rate = number(mode === 'heart' ? heartSpeed : speed, 2);
  $('#sim-speed').textContent = `${rate}x`;
  $('#sim-speed').setAttribute('aria-label', `Tốc độ ${rate} lần, bấm để đổi`);
  const whole = mode === 'blood' && routeId === 'all';
  $('#sim-time').hidden = whole;
  $('#sim-note').hidden = !whole;
  $('#sim-note').textContent = data && whole ? `${bloodState().rate} nhịp/phút` : '';
  $('#sim-time').setAttribute('aria-label', { blood: 'Vị trí giọt máu trên tuyến', heart: 'Thời điểm trong nhịp tim', force: 'Thời điểm trong động tác' }[mode]);
}

function renderCaption() {
  const box = $('#sim-caption');
  let html = '';
  if (data && mode === 'force') html = escapeHtml(shownCap);
  else if (heart) html = `<b>${escapeHtml(heart.phaseName())}</b>`;
  else if (data && flow) {
    const list = flow.stations;
    const at = list.findIndex((s) => s.index === flow.stationIndex);
    if (at >= 0) html = `Chặng ${at + 1}/${list.length}: <b>${escapeHtml(stationInfo(list[at].key).name)}</b>`;
  }
  if (box.innerHTML !== html) box.innerHTML = html;
  box.hidden = !html;
}

const sourcesOf = (list) => `<details class="sim-sources"><summary>Nguồn và cách tính</summary><ul>${list.map((s) => `<li><a href="${escapeHtml(s.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(s.name)}</a></li>`).join('')}</ul></details>`;

const LEGEND = [['oxy', 'Giàu oxy'], ['deoxy', 'Nghèo oxy'], ['portal', 'Tĩnh mạch cửa']];

function renderBloodSide() {
  const r = route();
  const legend = `<ul class="sim-legend">${LEGEND.map(([key, name]) => `<li><i class="sim-dot is-${key}"></i>${name}</li>`).join('')}</ul>`;
  const note = '<p class="hint">Tốc độ chạy và số chấm chỉ để minh hoạ, đã nén để nhìn được cả vòng. Một vòng thật lúc nghỉ mất khoảng 1 phút. Áp lực, độ bão hoà và phần trăm là giá trị điển hình của người lớn khoẻ mạnh.</p>';
  if (!r.loop) {
    $('#sim-side').innerHTML = `
      <div class="panel anatomy-card stack">
        <h2 class="panel-title">Hai vòng tuần hoàn</h2>
        <p class="sim-text">${escapeHtml(r.intro)}</p>${legend}
      </div>
      <div class="panel anatomy-card stack">
        <h2 class="panel-title">Máu chia đi đâu?</h2>
        <div class="kb-modes sim-states" role="radiogroup" aria-label="Trạng thái cơ thể">${data.blood.states.map((s) => radio('sim-state', s.id, escapeHtml(s.name), s.id === stateId)).join('')}</div>
        <div id="sim-organs"></div>${note}${sourcesOf(data.blood.sources)}
      </div>`;
    renderOrgans();
    return;
  }
  $('#sim-side').innerHTML = `
    <div class="panel anatomy-card stack" id="sim-station"></div>
    <div class="panel anatomy-card stack">
      <h2 class="panel-title">${r.clot ? 'Đường trôi của cục máu đông' : 'Các chặng'}</h2>
      ${r.startText ? `<p class="sim-text">${escapeHtml(r.startText)}</p>` : ''}
      <ol class="sim-stations" id="sim-stations"></ol>${legend}${note}${sourcesOf(data.blood.sources)}
    </div>`;
  renderStation();
}

function renderOrgans() {
  const box = $('#sim-organs');
  if (!box) return;
  const state = bloodState();
  const other = data.blood.states.find((s) => s.id !== stateId);
  const top = Math.max(...data.blood.organs.flatMap((o) => [o.rest, o.exercise]));
  box.innerHTML = `
    <p class="sim-output"><b>${number(state.output / 1000, 1)}</b> lít/phút <span>tim đập ${state.rate} nhịp/phút</span></p>
    <ul class="sim-organs">${data.blood.organs.map((o) => `
      <li title="${escapeHtml(`${other.name}: ${o[other.id]}%, ${number((other.output * o[other.id]) / 100)} ml/phút`)}">
        <span>${escapeHtml(o.name)}</span><b>${o[stateId]}%</b><small>${number((state.output * o[stateId]) / 100)} ml/phút</small>
        <i><em style="transform: scaleX(${(o[stateId] / top).toFixed(3)})"></em></i>
      </li>`).join('')}</ul>`;
}

function renderStation() {
  const box = $('#sim-station');
  if (!box) return;
  const r = route();
  if (!flow) {
    box.innerHTML = '<p class="hint">Đang tải mô hình 3D...</p>';
    return;
  }
  const list = flow.stations;
  const at = Math.max(0, list.findIndex((s) => s.index === flow.stationIndex));
  const info = stationInfo(list[at].key);
  const rows = [['Oxy', info.o2], ['Áp lực', info.pressure], ['Vận tốc', info.speed]].filter(([, v]) => v);
  box.innerHTML = `
    <span class="card-kicker">Chặng ${at + 1}/${list.length}</span>
    <h2 class="panel-title">${escapeHtml(info.name)}</h2>
    ${rows.length ? `<dl class="sim-facts">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${escapeHtml(v)}</dd></div>`).join('')}</dl>` : ''}
    ${info.text ? `<p class="sim-text">${escapeHtml(info.text)}</p>` : ''}
    ${flow.ended ? `<div class="feedback bad" id="sim-end">${escapeHtml(r.end.name)}<small>${escapeHtml(r.end.text)}</small></div>` : ''}`;
  const steps = $('#sim-stations');
  if (steps.childElementCount !== list.length) {
    steps.innerHTML = list.map((s) => `<li><button type="button" data-station="${s.index}">${escapeHtml(stationInfo(s.key).name)}</button></li>`).join('');
  }
  [...steps.children].forEach((li, i) => {
    li.firstElementChild.classList.toggle('is-current', i === at);
    li.firstElementChild.classList.toggle('is-done', i < at);
    if (i === at) li.firstElementChild.setAttribute('aria-current', 'step');
    else li.firstElementChild.removeAttribute('aria-current');
  });
}

function renderForceSide() {
  const m = motion();
  const { load } = m;
  const slider = (id, label, value, range) => `
    <label class="anatomy-slider-label"><span class="anatomy-slider-head"><span>${escapeHtml(label)}</span><b id="${id}-val">${number(value, 1)} kg</b></span>
      <input type="range" id="${id}" min="${range.min}" max="${range.max}" step="${range.step || 1}" value="${value}"></label>`;
  const sources = m.sources.map((id) => data.forces.sources[id]);
  $('#sim-side').innerHTML = `
    <div class="panel anatomy-card stack">
      <h2 class="panel-title">${escapeHtml(m.name)}</h2>
      <div class="guess-sets" id="sim-variants" role="group" aria-label="Cách thực hiện"></div>
      <p class="sim-heat"><span>Kéo nhẹ</span><i></i><span>Kéo mạnh</span></p>
      <ul class="sim-list" aria-label="Các cơ trong động tác">${m.muscles.map((muscle, i) => `
        <li><button type="button" data-muscle="${i}" aria-pressed="${i === shownMuscle}">
          <i class="sim-belly" aria-hidden="true"><i></i></i>
          <span><b>${escapeHtml(muscle.name)}</b><em>${escapeHtml(muscle.role)}</em><strong class="sim-move"></strong><small>${escapeHtml(muscle.why)}</small></span></button></li>`).join('')}</ul>
      <p class="hint">Chạm vào một cơ trên mô hình hoặc trong danh sách để xem riêng cơ đó. Chiều dài cơ đo trên mô hình 3D, độ phồng của bụng cơ được làm rõ hơn thật. Mức đậm nhạt là xếp hạng vai trò để dễ học, không phải số đo điện cơ.</p>
    </div>
    <div class="panel anatomy-card stack">
      <h2 class="panel-title">Vùng dễ đau, dễ chấn thương</h2>
      <ul class="sim-list">${m.risks.map((risk, i) => `
        <li><button type="button" data-risk="${i}" aria-pressed="${i === shownRisk}">
          <i class="sim-risk"></i><span><b>${escapeHtml(risk.name)}</b><small>${escapeHtml(risk.why)}</small></span></button></li>`).join('')}</ul>
    </div>
    <div class="panel anatomy-card stack">
      <h2 class="panel-title">Lực và tải</h2>
      <button type="button" class="preset-pill" id="sim-arrows" aria-pressed="${arrowsOn}">Mũi tên lực trên mô hình</button>
      ${m.model === 'none' ? '' : `<ul class="sim-forces" id="sim-forces"></ul>
      <figure class="sim-chart" id="sim-chart"></figure>
      ${load ? slider('sim-load', load.label, loadOf(m), load) : ''}${slider('sim-mass', 'Cân nặng người tập', mass, MASS)}`}
    </div>
    <div class="panel anatomy-card stack">
      <h2 class="panel-title">Con số này từ đâu?</h2>
      ${m.formula ? `<p class="sim-text">${escapeHtml(m.formula)}</p>` : ''}
      ${m.note ? `<p class="sim-text">${escapeHtml(m.note)}</p>` : ''}
      <p class="hint">${m.model === 'none'
    ? 'Động tác này chỉ minh hoạ tư thế, không tính lực.'
    : 'Lực được tính bằng cân bằng đòn bẩy ở tư thế đứng yên, bỏ qua gia tốc và cơ đối kháng cùng co, nên thấp hơn thực tế khi làm nhanh. Dùng để so sánh các tư thế, không dùng để chẩn đoán hay kê bài tập.'}</p>
      ${sourcesOf(sources)}
    </div>`;
  renderVariants();
  renderChart();
}

// Cập nhật tại chỗ theo từng khung hình: câu chữ chỉ ghi lại khi đổi, hình bụng cơ chỉ đổi transform.
function renderMoves() {
  if (!force) return;
  const rows = document.querySelectorAll('#sim-side [data-muscle]');
  force.muscleStates().forEach((state, i) => {
    const row = rows[i];
    if (!row) return;
    const [text] = MOVES[moveOf(state)];
    const line = row.querySelector('.sim-move');
    if (line.textContent !== text) line.textContent = text;
    row.classList.toggle('is-loose', state.passive || state.idle);
    const belly = row.querySelector('.sim-belly i');
    belly.style.transform = `scale(${(1 - (1 - state.length) * 1.6).toFixed(3)}, ${(0.7 + (1 - state.length) * 1.6).toFixed(3)})`;
    belly.style.setProperty('--heat', `${Math.round(state.pull * 100)}%`);
  });
}

function renderVariants() {
  const box = $('#sim-variants');
  if (!box) return;
  const m = motion();
  box.innerHTML = m.variants.map((v) => {
    const curve = curves.find((c) => c.id === v.id);
    const top = m.model !== 'none' && curve ? `<span class="guess-row-end">đỉnh ${newton(Math.max(...curve.values))}</span>` : '';
    return `<button type="button" class="guess-row${v.id === variantId ? ' is-current' : ''}" data-variant="${escapeHtml(v.id)}" aria-pressed="${v.id === variantId}"><span class="guess-row-text">${escapeHtml(v.name)}</span>${top}</button>`;
  }).join('');
  box.hidden = m.variants.length < 2;
}

function renderForces(forces) {
  const box = $('#sim-forces');
  if (!box) return;
  const m = motion();
  const html = m.forces.map((f) => {
    const value = forces[f.key] || 0;
    const over = f.limit && value > f.limit;
    const times = f.kind === 'load' ? '' : `${number(value / (mass * G), 1)} lần cân nặng`;
    return `<li${over ? ' class="is-over"' : ''}><i class="sim-dot is-${f.kind}"></i><span>${escapeHtml(f.name)}</span><b>${newton(value)}</b><small>${over ? `Vượt ngưỡng ${newton(f.limit)}` : times}</small></li>`;
  }).join('');
  if (box.dataset.html === html) return;
  box.dataset.html = html;
  box.innerHTML = html;
}

// Đường lực chính trong một chu kỳ; đường nhạt là các cách làm còn lại.
function chartScale() {
  const m = motion();
  const main = m.forces.find((f) => f.key === m.main);
  const top = Math.max(...curves.flatMap((c) => c.values), main?.limit ? main.limit * 1.05 : 0, 1);
  const x = (t) => CHART.left + t * (CHART.w - CHART.left - CHART.right);
  const y = (v) => CHART.h - CHART.bottom - (v / top) * (CHART.h - CHART.top - CHART.bottom);
  return { main, x, y };
}

function renderChart() {
  const box = $('#sim-chart');
  if (!box || !curves.length) return;
  const { main, x, y } = chartScale();
  const line = (values) => values.map((v, i) => `${i ? 'L' : 'M'}${x(i / (values.length - 1)).toFixed(1)} ${y(v).toFixed(1)}`).join('');
  const others = curves.filter((c) => c.id !== variantId);
  const mine = curves.find((c) => c.id === variantId);
  const floor = CHART.h - CHART.bottom;
  box.innerHTML = `
    <figcaption>${escapeHtml(main.name)}</figcaption>
    <svg viewBox="0 0 ${CHART.w} ${CHART.h}" role="img" aria-label="${escapeHtml(`${main.name} trong một chu kỳ, cao nhất ${newton(Math.max(...mine.values))}. Kéo để xem từng thời điểm.`)}">
      <line class="sim-axis" x1="${CHART.left}" x2="${CHART.w - CHART.right}" y1="${floor}" y2="${floor}"/>
      ${main.limit ? `<line class="sim-limit" x1="${CHART.left}" x2="${CHART.w - CHART.right}" y1="${y(main.limit)}" y2="${y(main.limit)}"/><text class="sim-limit-text" x="${CHART.w / 2}" y="${y(main.limit) - 5}" text-anchor="middle">${escapeHtml(main.limitName)}</text>` : ''}
      ${others.map((c) => `<path class="sim-curve is-other" d="${line(c.values)}"/>`).join('')}
      <path class="sim-curve is-${main.kind}" d="${line(mine.values)}"/>
      <g id="sim-playhead"><line class="sim-now" x1="0" x2="0" y1="${CHART.top - 4}" y2="${floor}"/><circle class="is-${main.kind}" r="5"/></g>
      <text id="sim-now-text" class="sim-now-text" y="12"></text>
      <text class="sim-tick" x="${CHART.left}" y="${CHART.h - 6}">Bắt đầu</text>
      <text class="sim-tick" x="${CHART.w - CHART.right}" y="${CHART.h - 6}" text-anchor="end">Hết động tác</text>
    </svg>
    ${others.length ? `<p class="hint">Đường nhạt: ${escapeHtml(others.map((c) => c.name.charAt(0).toLowerCase() + c.name.slice(1)).join('; '))}.</p>` : ''}`;
  movePlayhead();
}

function movePlayhead() {
  const head = $('#sim-playhead');
  const mine = curves.find((c) => c.id === variantId);
  if (!head || !mine) return;
  const { x, y } = chartScale();
  const at = time * (mine.values.length - 1);
  const i = Math.floor(at);
  const value = mine.values[i] + ((mine.values[i + 1] ?? mine.values[i]) - mine.values[i]) * (at - i);
  head.setAttribute('transform', `translate(${x(time).toFixed(1)} 0)`);
  head.querySelector('circle').setAttribute('cy', y(value).toFixed(1));
  const text = $('#sim-now-text');
  text.textContent = newton(value);
  text.setAttribute('x', Math.min(CHART.w - 32, Math.max(32, x(time))).toFixed(1));
}
