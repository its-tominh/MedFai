// Chế độ phóng to mô hình 3D: khung chứa mô hình nổi lên giữa màn hình, nền phía sau tối đi.
// Không dời phần tử nào trong DOM và không tạo khung 3D mới: chỉ đổi class của khung đang có, nên trò chơi,
// nhãn tên và lớp phủ nằm trong khung vẫn chạy tiếp. Kiểu dáng ở mục 15 của style.css.
import { $ } from './app.js';

const OPEN_MS = 340;
const CLOSE_MS = 200;
const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const wide = window.matchMedia('(min-width: 921px)');
const EXPAND_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg>';
const SHRINK_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10h-6V4M14 10l7-7M4 14h6v6M10 14l-7 7"/></svg>';
const FRAME_ATTRS = ['role', 'aria-modal', 'aria-label', 'aria-labelledby', 'tabindex'];

const views = new Map();       // id -> tùy chọn của registerModelFocus
let opened = null;             // { id, view, frame, path, attrs, spacer, scrim, bar, sideOn, sideTouched, opener, inHistory }
let motion = null;             // hiệu ứng thu nhỏ đang chạy; finish() dọn xong ngay
let goingBack = false;         // đang chờ popstate do chính history.back() của mình
let sideObserver = null;

// Gọi một lần trong init() của màn.
// frame: khung sẽ nổi lên. main: phần chứa mô hình, con trực tiếp của frame. stage: khung 3D, nơi đặt nút "Phóng to".
// sides: các cột nội dung bên cạnh, con trực tiếp của frame (cột nào đang hidden thì bỏ qua).
// title(): dòng chữ đầu khung. sideLabel(): tên nút bật cột bên. sideFirst(): mở ra là thấy luôn cột bên (chỉ màn rộng).
// viewer(): khung 3D hiện tại hoặc null.
export function registerModelFocus(id, { frame, main, stage, sides, title, sideLabel, sideFirst = () => false, viewer }) {
  if (!views.size) {
    // Đăng ký trong init() nên chạy trước onPopState của app.js.
    window.addEventListener('popstate', onPopState);
    document.addEventListener('keydown', onKeydown, true);
  }
  views.set(id, { frame, main, sides, title, sideLabel, sideFirst, viewer });
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'preset-pill focus3d-open';
  btn.setAttribute('aria-label', 'Phóng to mô hình');
  btn.title = 'Phóng to mô hình ra giữa màn hình';
  btn.innerHTML = `${EXPAND_ICON}<span>Phóng to</span>`;
  btn.addEventListener('click', () => openModelFocus(id));
  $(stage).append(btn);
}

export const isModelFocused = (id) => Boolean(opened) && (!id || opened.id === id);

export function openModelFocus(id, { fromHistory = false } = {}) {
  motion?.finish();
  const view = views.get(id);
  const frame = view && $(view.frame);
  if (!frame || opened || goingBack || !frame.offsetParent) return false;
  const from = frame.querySelector(view.main).getBoundingClientRect();
  view.viewer()?.keepView();

  // Khung rời khỏi dòng chảy của trang: một ô trống cùng cỡ giữ chỗ để trang phía sau không xô lệch.
  const style = getComputedStyle(frame);
  const spacer = document.createElement('div');
  spacer.className = 'focus3d-spacer';
  spacer.setAttribute('aria-hidden', 'true');
  Object.assign(spacer.style, { height: `${frame.offsetHeight}px`, order: style.order, flex: 'none' });
  const scrim = document.createElement('div');
  scrim.className = 'focus3d-scrim';
  scrim.addEventListener('click', () => closeModelFocus());
  frame.before(spacer, scrim);

  opened = {
    id, view, frame, spacer, scrim, bar: buildBar(), path: raisePath(frame),
    attrs: FRAME_ATTRS.map((name) => [name, frame.getAttribute(name)]),
    sideOn: wide.matches && view.sideFirst(), sideTouched: false, opener: document.activeElement, inHistory: true,
  };
  frame.removeAttribute('aria-label');
  for (const [name, value] of Object.entries({ role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'focus3d-title', tabindex: '-1' })) frame.setAttribute(name, value);
  frame.prepend(opened.bar);
  frame.querySelector(view.main).classList.add('focus3d-main');
  for (const side of frame.querySelectorAll(view.sides)) side.classList.add('focus3d-side');
  frame.classList.add('is-focus3d');
  // Bù bề rộng thanh cuộn vừa mất để trang phía sau không nhảy ngang.
  document.body.style.paddingRight = `${window.innerWidth - document.documentElement.clientWidth}px`;
  document.body.classList.add('has-focus3d');

  sideObserver = new MutationObserver(() => refreshModelFocus());
  for (const side of frame.querySelectorAll(view.sides)) sideObserver.observe(side, { attributes: true, attributeFilter: ['hidden'] });
  refreshModelFocus();
  if (!fromHistory) history.pushState({ ...history.state, modelFocus: id }, '', location.href);

  if (!reduceMotion.matches) {
    const to = frame.getBoundingClientRect();
    frame.animate([{ opacity: 0.2, transform: shiftOnto(from, to) }, { opacity: 1, transform: 'none' }], { duration: OPEN_MS, easing: EASE });
    scrim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: OPEN_MS, easing: EASE });
  }
  opened.bar.querySelector('[data-focus3d-close]').focus({ preventScroll: true });
  announce(id, true);
  return true;
}

// instant: màn sắp đóng hoặc sắp đổi, không chạy hiệu ứng và không đụng vào nút Back.
export function closeModelFocus({ instant = false } = {}) {
  motion?.finish();
  if (!opened) return;
  const { frame, scrim, view, inHistory } = opened;
  if (inHistory && history.state?.modelFocus) {
    if (instant) {
      history.replaceState({ ...history.state, modelFocus: undefined }, '', location.href);
    } else {
      goingBack = true;
      history.back();
    }
  }
  if (instant || reduceMotion.matches) {
    restore();
    return;
  }
  const to = opened.spacer.getBoundingClientRect();
  const options = { duration: CLOSE_MS, easing: 'ease-in', fill: 'forwards' };
  const fades = [
    frame.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: shiftOnto(to, frame.getBoundingClientRect()) }], options),
    scrim.animate([{ opacity: 1 }, { opacity: 0 }], options),
  ];
  const timer = setTimeout(() => motion?.finish(), CLOSE_MS);
  motion = {
    finish() {
      clearTimeout(timer);
      motion = null;
      restore();
      fades.forEach((fade) => fade.cancel());
      if (!reduceMotion.matches) frame.querySelector(view.main).animate([{ opacity: 0 }, { opacity: 1 }], { duration: CLOSE_MS });
    },
  };
}

// Nội dung cột bên vừa có phản hồi mới. force: hiện cả khi người dùng đã tự ẩn cột.
export function showModelFocusSide({ force = false } = {}) {
  if (!opened || opened.sideOn || (opened.sideTouched && !force)) return;
  opened.sideOn = true;
  refreshModelFocus();
}

// Gọi khi tiêu đề hoặc cột bên của khung đang phóng to đổi.
export function refreshModelFocus() {
  if (!opened) return;
  const { frame, view, bar } = opened;
  const title = bar.querySelector('#focus3d-title');
  const text = view.title();
  if (title.textContent !== text) title.textContent = text;
  const hasSide = [...frame.querySelectorAll(view.sides)].some((side) => !side.hidden);
  const showSide = hasSide && opened.sideOn;
  const toggle = bar.querySelector('[data-focus3d-side]');
  toggle.hidden = !hasSide;
  toggle.textContent = view.sideLabel();
  toggle.setAttribute('aria-pressed', String(showSide));
  if (frame.classList.contains('has-side') === showSide) return;
  view.viewer()?.keepView();
  frame.classList.toggle('has-side', showSide);
}

function buildBar() {
  const bar = document.createElement('div');
  bar.className = 'focus3d-bar';
  bar.innerHTML = `<p class="focus3d-title" id="focus3d-title" aria-live="polite"></p>
    <button type="button" class="preset-pill" data-focus3d-side></button>
    <button type="button" class="preset-pill" data-focus3d-close>${SHRINK_ICON}<span>Thu nhỏ</span></button>`;
  bar.querySelector('[data-focus3d-side]').addEventListener('click', () => {
    opened.sideOn = !opened.sideOn;
    opened.sideTouched = true;
    refreshModelFocus();
  });
  bar.querySelector('[data-focus3d-close]').addEventListener('click', () => closeModelFocus());
  return bar;
}

function restore() {
  const { id, view, frame, spacer, scrim, bar, path, attrs, opener } = opened;
  sideObserver.disconnect();
  view.viewer()?.keepView();
  opened = null;
  const hadFocus = frame.contains(document.activeElement) || document.activeElement === document.body;
  frame.classList.remove('is-focus3d', 'has-side');
  frame.querySelector(view.main).classList.remove('focus3d-main');
  for (const side of frame.querySelectorAll(view.sides)) side.classList.remove('focus3d-side');
  for (const [name, value] of attrs) {
    if (value === null) frame.removeAttribute(name);
    else frame.setAttribute(name, value);
  }
  bar.remove();
  scrim.remove();
  spacer.remove();
  for (const el of path) el.classList.remove('focus3d-path', 'is-static');
  document.body.classList.remove('has-focus3d');
  document.body.style.paddingRight = '';
  if (hadFocus && opener?.isConnected) opener.focus({ preventScroll: true });
  announce(id, false);
}

const announce = (id, open) => document.dispatchEvent(new CustomEvent('qlv:model-focus', { detail: { id, open } }));

// Phép biến hình đưa khung to về đúng chỗ khung cũ, giữ nguyên tỉ lệ để mô hình không bị méo.
function shiftOnto(small, big) {
  const scale = Math.max(0.2, Math.min(1, Math.max(small.width / big.width, small.height / big.height)));
  const x = small.left + small.width / 2 - big.left - big.width / 2;
  const y = small.top + small.height / 2 - big.top - big.height / 2;
  return `translate(${x}px, ${y}px) scale(${scale})`;
}

// Khung nằm sâu trong trang: phần tử bao ngoài có animation, transform hay z-index riêng sẽ giữ nó dưới thanh đầu
// trang và làm lệch position: fixed. Hủy animation đã chạy xong và nâng cả nhánh lên trong lúc phóng to.
function raisePath(frame) {
  const path = [];
  for (const anim of frame.getAnimations()) anim.cancel();
  for (let el = frame.parentElement; el && el !== document.body; el = el.parentElement) {
    for (const anim of el.getAnimations()) anim.cancel();
    el.classList.toggle('is-static', getComputedStyle(el).position === 'static');
    el.classList.add('focus3d-path');
    path.push(el);
  }
  return path;
}

function onPopState(e) {
  if (goingBack) {
    goingBack = false;
    e.stopImmediatePropagation();
    return;
  }
  if (opened) {
    opened.inHistory = false;
    e.stopImmediatePropagation();
    closeModelFocus();
    return;
  }
  // Nút Forward quay lại lúc đang phóng to: vẫn ở đúng màn đó thì mở lại, không dựng lại cả màn.
  if (e.state?.modelFocus && openModelFocus(e.state.modelFocus, { fromHistory: true })) e.stopImmediatePropagation();
}

const focusable = (frame) => [...frame.querySelectorAll('button, input, select, textarea, a[href], summary, [tabindex="0"]')]
  .filter((el) => !el.disabled && el.offsetParent);

function onKeydown(e) {
  if (!opened || motion) return;
  const { frame } = opened;
  // Hộp chúc mừng hoặc hộp thoại khác đang mở phía trên thì để nó tự xử lý phím.
  if ([...document.querySelectorAll('[aria-modal="true"]')].some((el) => el !== frame && el.getClientRects().length)) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    closeModelFocus();
  } else if (e.key === 'Tab') {
    const items = focusable(frame);
    const at = items.indexOf(document.activeElement);
    if (at > 0 && at < items.length - 1) return;
    if (at === 0 && !e.shiftKey && items.length > 1) return;
    if (at === items.length - 1 && at > 0 && e.shiftKey) return;
    e.preventDefault();
    items[e.shiftKey ? items.length - 1 : 0]?.focus();
  }
}
