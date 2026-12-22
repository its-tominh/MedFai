// Hiệu ứng toàn màn hình cho màn chơi: lớp phủ cố định (không chặn thao tác), rung màn hình,
// sương băng (Đóng băng giờ), hào quang khiên (Giữ chuỗi), nhát chém (50:50), pháo hoa chuỗi và điểm bay lên.
// Chỉ animate transform/opacity để giữ 60fps; bật "giảm chuyển động" thì bỏ hạt và rung, chỉ còn mờ dần.
// Module độc lập, không import app.js; playQuiz.js gọi clearFx() trong leave() để huỷ mọi hẹn giờ.

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const SHAKE_TARGET_ID = 'gesture-workspace';

let layer = null;
let frostEl = null;
const timers = new Set();

function later(fn, ms) {
  const id = setTimeout(() => {
    timers.delete(id);
    fn();
  }, ms);
  timers.add(id);
  return id;
}

function ensureLayer() {
  if (layer && layer.isConnected) return layer;
  layer = document.createElement('div');
  layer.id = 'fx-layer';
  layer.className = 'fx-layer';
  layer.setAttribute('aria-hidden', 'true');
  document.body.append(layer);
  return layer;
}

// Thêm một phần tử hiệu ứng vào lớp phủ (hoặc DocumentFragment) rồi tự gỡ sau `lifeMs`.
function spawn(className, { x, y, vars = {}, text, lifeMs = 1200, container = null } = {}) {
  const el = document.createElement('span');
  el.className = className;
  if (x !== undefined) el.style.left = `${x}px`;
  if (y !== undefined) el.style.top = `${y}px`;
  Object.entries(vars).forEach(([k, v]) => el.style.setProperty(`--${k}`, v));
  if (text) el.textContent = text;
  (container || ensureLayer()).append(el);
  later(() => el.remove(), lifeMs);
  return el;
}

function centerOf(el) {
  if (!el) return { x: window.innerWidth / 2, y: window.innerHeight * 0.42 };
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

// Máy yếu / màn nhỏ thì bớt hạt để không rớt khung hình.
function particleBudget(base) {
  const small = window.innerWidth < 640;
  // Cùng tiêu chí "máy yếu" với script đầu index.html (lớp .is-low-power cũng tắt backdrop-filter trong style.css).
  const weak = document.documentElement.classList.contains('is-low-power');
  return Math.round(base * (small ? 0.65 : 1) * (weak ? 0.75 : 1));
}

// Bắn `count` hạt từ (x, y) theo mọi hướng; gom vào DocumentFragment để chỉ chèn DOM 1 lần.
function burst({ x, y, count, minDist, maxDist, kinds, lifeMs = 1100, delay = 0, fall = 0 }) {
  const frag = document.createDocumentFragment();
  for (let i = 0; i < count; i += 1) {
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
    const dist = minDist + Math.random() * (maxDist - minDist);
    const tx = Math.cos(angle) * dist;
    const ty = Math.sin(angle) * dist + fall;
    spawn(`fx-particle ${kinds[i % kinds.length]}`, {
      x,
      y,
      lifeMs: lifeMs + delay,
      container: frag,
      vars: {
        tx: `${tx.toFixed(1)}px`,
        ty: `${ty.toFixed(1)}px`,
        rot: `${Math.round((Math.random() - 0.5) * 540)}deg`,
        angle: `${Math.round((angle * 180) / Math.PI) + 90}deg`,
        dur: `${lifeMs}ms`,
        delay: `${delay}ms`,
      },
    });
  }
  ensureLayer().append(frag);
}

// ---------- Rung màn hình ----------

export function shake(level = 'soft') {
  if (reduceMotion.matches) return;
  const target = document.getElementById(SHAKE_TARGET_ID);
  if (!target) return;
  const cls = level === 'strong' ? 'fx-shake-strong' : 'fx-shake-soft';
  target.classList.remove('fx-shake-soft', 'fx-shake-strong');
  void target.offsetWidth;   // khởi động lại keyframe nếu đang rung dở
  target.classList.add(cls);
  later(() => target.classList.remove(cls), level === 'strong' ? 460 : 320);
}

// ---------- Boost 1: Đóng băng giờ ----------

// Sương băng phủ viền màn hình, giữ nguyên tới khi frostOff(); hoa tuyết toả ra từ thanh thời gian.
export function frostOn(originEl) {
  frostOff(true);
  frostEl = spawn('fx-frost', { lifeMs: 60_000 });
  const { x, y } = centerOf(originEl);
  if (reduceMotion.matches) return;
  spawn('fx-frost-flash', { lifeMs: 700 });
  burst({ x, y, count: particleBudget(18), minDist: 60, maxDist: 220, kinds: ['fx-flake', 'fx-flake fx-flake-sm'], lifeMs: 1300, fall: 40 });
  spawn('fx-ring fx-ring-ice', { x, y, lifeMs: 900 });
}

export function frostOff(immediate = false) {
  if (!frostEl) return;
  const el = frostEl;
  frostEl = null;
  if (immediate || reduceMotion.matches) {
    el.remove();
    return;
  }
  el.classList.add('is-leaving');
  later(() => el.remove(), 420);
}

// ---------- Boost 2: Giữ chuỗi ----------

// `saved`: khiên vừa cứu chuỗi khi trả lời sai — hào quang mạnh hơn kèm chữ báo.
export function shieldBurst(originEl, { saved = false } = {}) {
  const { x, y } = centerOf(originEl);
  spawn(saved ? 'fx-shield-aura is-saved' : 'fx-shield-aura', { lifeMs: 1000 });
  floatText(saved ? 'Chuỗi được giữ!' : 'Khiên giữ chuỗi', originEl, 'shield');
  if (reduceMotion.matches) return;
  spawn('fx-ring fx-ring-shield', { x, y, lifeMs: 900 });
  spawn('fx-ring fx-ring-shield is-late', { x, y, lifeMs: 1100 });
  burst({ x, y, count: particleBudget(saved ? 16 : 10), minDist: 40, maxDist: 140, kinds: ['fx-glint'], lifeMs: 900 });
  if (saved) shake('soft');
}

// ---------- Boost 3: Chém 50:50 ----------

// Nhát chém chéo cả màn hình + chớp nhiễu; mỗi đáp án bị loại tan thành khói và mảnh vỡ.
export function slashStrike(optionEls = []) {
  if (reduceMotion.matches) {
    optionEls.forEach((el) => el.classList.add('option-vanished'));
    return;
  }
  spawn('fx-slash', { lifeMs: 650 });
  spawn('fx-glitch', { lifeMs: 360 });
  shake('strong');
  optionEls.forEach((el, order) => {
    const delay = 140 + order * 110;
    later(() => {
      const { x, y } = centerOf(el);
      burst({ x, y, count: particleBudget(10), minDist: 18, maxDist: 70, kinds: ['fx-smoke'], lifeMs: 900, fall: -40 });
      burst({ x, y, count: particleBudget(8), minDist: 30, maxDist: 110, kinds: ['fx-shard', 'fx-shard fx-shard-alt'], lifeMs: 750, fall: 30 });
      el.classList.add('option-vanished');
    }, delay);
  });
}

// ---------- Chuỗi ----------

// Chữ bay lên từ một phần tử (điểm chuỗi, thông báo khiên).
export function floatText(text, originEl, variant = 'combo') {
  const { x, y } = centerOf(originEl);
  spawn(`fx-float fx-float-${variant}`, { x, y, text, lifeMs: 1300 });
}

// Mốc chuỗi (3, 5): pháo hoa toàn màn hình + banner giữa màn hình (mờ sau 1,5 s) + rung nhẹ.
export function comboBurst(streak, bonus = 0) {
  const big = streak >= 5;
  const banner = spawn(big ? 'fx-banner is-big' : 'fx-banner', { lifeMs: 1600 });
  const kicker = document.createElement('span');
  kicker.className = 'fx-banner-kicker';
  kicker.textContent = big ? 'Chuỗi hoàn hảo' : 'Chuỗi';
  const count = document.createElement('span');
  count.className = 'fx-banner-count';
  count.textContent = `${streak}!`;
  const sub = document.createElement('span');
  sub.className = 'fx-banner-sub';
  sub.textContent = bonus > 0 ? `Đang bùng cháy · +${bonus} điểm` : 'Đang bùng cháy';
  banner.append(kicker, count, sub);

  if (reduceMotion.matches) return;
  shake('soft');
  const w = window.innerWidth;
  const h = window.innerHeight;
  const kinds = ['fx-spark', 'fx-confetti fx-c1', 'fx-confetti fx-c2', 'fx-spark fx-spark-alt', 'fx-confetti fx-c3'];
  burst({ x: w / 2, y: h * 0.42, count: particleBudget(big ? 44 : 32), minDist: 90, maxDist: Math.min(w, h) * 0.55, kinds, lifeMs: 1200, fall: 60 });
  const side = Math.min(w * 0.28, 320);
  [[w / 2 - side, h * 0.28, 120], [w / 2 + side, h * 0.3, 240]].concat(big ? [[w / 2, h * 0.2, 360]] : [])
    .forEach(([bx, by, delay]) => {
      burst({ x: bx, y: by, count: particleBudget(16), minDist: 40, maxDist: 150, kinds, lifeMs: 1000, delay, fall: 50 });
    });
}

// ---------- Ăn mừng điểm tuyệt đối ----------

// Kim tuyến / ruy băng rơi phủ màn hình trong `durationMs`, mỗi dải lắc ngang và xoay khi rơi.
export function confettiRain({ durationMs = 2800 } = {}) {
  if (reduceMotion.matches) return;
  const count = particleBudget(70);
  const kinds = ['fx-ribbon fx-c1', 'fx-ribbon fx-c2', 'fx-ribbon fx-c3', 'fx-ribbon fx-c4', 'fx-ribbon fx-ribbon-wide fx-c1'];
  const frag = document.createDocumentFragment();
  for (let i = 0; i < count; i += 1) {
    const delay = Math.round((i / count) * durationMs * 0.7 + Math.random() * 200);
    const fallMs = 2200 + Math.round(Math.random() * 1400);
    spawn(kinds[i % kinds.length], {
      x: Math.round(Math.random() * window.innerWidth),
      y: -24,
      lifeMs: delay + fallMs + 50,
      container: frag,
      vars: {
        sway: `${Math.round((Math.random() - 0.5) * 160)}px`,
        rot: `${Math.round(360 + Math.random() * 720) * (Math.random() < 0.5 ? -1 : 1)}deg`,
        dur: `${fallMs}ms`,
        delay: `${delay}ms`,
      },
    });
  }
  ensureLayer().append(frag);
}

// Vài chùm pháo hoa nhẹ nổ lần lượt ở nửa trên màn hình.
export function fireworks({ bursts = 4 } = {}) {
  if (reduceMotion.matches) return;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const kinds = ['fx-spark', 'fx-spark fx-spark-alt', 'fx-confetti fx-c1', 'fx-confetti fx-c2', 'fx-confetti fx-c3'];
  for (let i = 0; i < bursts; i += 1) {
    burst({
      x: w * (0.18 + 0.64 * ((i + 0.5) / bursts)) + (Math.random() - 0.5) * 60,
      y: h * (0.16 + Math.random() * 0.22),
      count: particleBudget(18),
      minDist: 50,
      maxDist: Math.min(170, w * 0.3),
      kinds,
      lifeMs: 1100,
      delay: 160 + i * 320,
      fall: 40,
    });
  }
}

// Gỡ mọi hiệu ứng và huỷ hẹn giờ (rời màn chơi).
export function clearFx() {
  timers.forEach((id) => clearTimeout(id));
  timers.clear();
  frostEl = null;
  if (layer) layer.replaceChildren();
  const target = document.getElementById(SHAKE_TARGET_ID);
  target?.classList.remove('fx-shake-soft', 'fx-shake-strong');
}
