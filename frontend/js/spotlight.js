// Lớp tối phủ toàn màn hình của phần hướng dẫn, chỉ chừa một lỗ sáng đúng phần đang được chỉ.
// Script nội tuyến trong index.html nạp file này bằng import(); file này không phụ thuộc app.js.

const PAD = 8;            // khoảng thở giữa phần được chỉ và mép lỗ
const EDGE = 4;           // lỗ không chạm mép màn hình để viền luôn thấy đủ
const MIN_RADIUS = 16;
const MOVE_MS = 460;

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const easeOut = (p) => 1 - Math.pow(1 - p, 4);

function isVisible(el) {
  if (!el || !el.isConnected) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

// Bo góc của lỗ đi theo bo góc của phần được chỉ (nút tròn ra lỗ tròn, khung lớn ra khung lớn).
function radiusOf(el) {
  const value = getComputedStyle(el).borderTopLeftRadius;
  return value.endsWith('%') ? 999 : Math.max(MIN_RADIUS, parseFloat(value) + PAD);
}

function holePath(vw, vh, h) {
  const screen = `M0 0H${vw}V${vh}H0Z`;
  if (h.w <= 0 || h.h <= 0) return screen;
  const r = Math.min(h.r, h.w / 2, h.h / 2);
  const n = (v) => v.toFixed(1);
  const arc = (x, y) => `A${n(r)} ${n(r)} 0 0 1 ${n(x)} ${n(y)}`;
  return `${screen}M${n(h.x + r)} ${n(h.y)}H${n(h.x + h.w - r)}${arc(h.x + h.w, h.y + r)}`
    + `V${n(h.y + h.h - r)}${arc(h.x + h.w - r, h.y + h.h)}H${n(h.x + r)}${arc(h.x, h.y + h.h - r)}`
    + `V${n(h.y + r)}${arc(h.x + r, h.y)}Z`;
}

/**
 * onFrame() chạy mỗi khi vị trí phần được chỉ thay đổi (cuộn trang, đổi cỡ, nội dung nạp thêm) để bảng hướng dẫn đi theo.
 * limits(el) trả về { top, bottom }: khoảng màn hình mà lỗ được phép chiếm.
 */
export function createSpotlight({ onFrame, limits }) {
  const veil = document.createElement('div');
  veil.className = 'spotlight-veil';
  veil.setAttribute('aria-hidden', 'true');
  const ring = document.createElement('div');
  ring.className = 'spotlight-ring';
  ring.setAttribute('aria-hidden', 'true');
  veil.hidden = true;
  ring.hidden = true;
  document.body.append(veil, ring);

  let getTargets = () => [];
  let from = null;
  let drawn = null;
  let startedAt = 0;
  let raf = 0;
  let lastGoal = '';
  let lastDrawn = '';

  // Hình bao của các phần đang chỉ (ví dụ nút Đăng nhập cùng bảng đăng nhập vừa mở), cắt theo phần màn hình nhìn thấy.
  function measure() {
    const shown = getTargets().filter(isVisible);
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    if (!shown.length) return { x: vw / 2, y: vh / 2, w: 0, h: 0, r: MIN_RADIUS };
    const rects = shown.map((el) => el.getBoundingClientRect());
    const limit = limits(shown[0]);
    const top = Math.max(EDGE, limit.top);
    const x1 = Math.max(EDGE, Math.min(...rects.map((r) => r.left)) - PAD);
    const y1 = Math.max(top, Math.min(...rects.map((r) => r.top)) - PAD);
    const x2 = Math.min(vw - EDGE, Math.max(...rects.map((r) => r.right)) + PAD);
    const y2 = Math.min(vh - EDGE, limit.bottom, Math.max(...rects.map((r) => r.bottom)) + PAD);
    return {
      x: x1, y: y1, w: Math.max(0, x2 - x1), h: Math.max(0, y2 - y1),
      r: shown.length > 1 ? MIN_RADIUS + PAD : radiusOf(shown[0]),
    };
  }

  function draw(hole) {
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const path = holePath(vw, vh, hole);
    drawn = hole;
    if (path === lastDrawn) return;
    lastDrawn = path;
    // clip-path cắt cả phần nhận chuột: bấm vào lỗ là bấm thẳng vào phần được chỉ, ngoài lỗ thì bị lớp tối chặn.
    veil.style.clipPath = `path(evenodd, "${path}")`;
    const empty = hole.w <= 0 || hole.h <= 0;
    ring.style.visibility = empty ? 'hidden' : 'visible';
    if (empty) return;
    ring.style.transform = `translate(${hole.x}px, ${hole.y}px)`;
    ring.style.width = `${hole.w}px`;
    ring.style.height = `${hole.h}px`;
    ring.style.borderRadius = `${Math.min(hole.r, hole.w / 2, hole.h / 2)}px`;
  }

  function tick(now) {
    raf = requestAnimationFrame(tick);
    const goal = measure();
    const p = reduceMotion.matches ? 1 : Math.min(1, Math.max(0, (now - startedAt) / MOVE_MS));
    if (p < 1 && from) {
      const k = easeOut(p);
      const mix = (key) => from[key] + (goal[key] - from[key]) * k;
      draw({ x: mix('x'), y: mix('y'), w: mix('w'), h: mix('h'), r: mix('r') });
    } else {
      draw(goal);
    }
    const key = `${goal.x},${goal.y},${goal.w},${goal.h},${window.innerWidth},${window.innerHeight}`;
    if (key !== lastGoal) {
      lastGoal = key;
      onFrame();
    }
  }

  return {
    /** getElements() trả về các phần tử cần chiếu sáng, được gọi lại ở mỗi khung hình; phần tử đang ẩn thì bỏ qua. */
    show(getElements) {
      getTargets = getElements;
      const first = veil.hidden;
      veil.hidden = false;
      ring.hidden = false;
      // Lần đầu: lỗ co lại từ cả màn hình về phần được chỉ. Các bước sau: trượt từ chỗ đang đứng.
      from = first
        ? { x: 0, y: 0, w: document.documentElement.clientWidth, h: window.innerHeight, r: MIN_RADIUS }
        : drawn;
      startedAt = performance.now();
      lastGoal = '';
      if (!raf) raf = requestAnimationFrame(tick);
    },
    hide() {
      cancelAnimationFrame(raf);
      raf = 0;
      getTargets = () => [];
      drawn = null;
      lastDrawn = '';
      veil.hidden = true;
      ring.hidden = true;
    },
  };
}
