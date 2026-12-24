// Màn tổng kết sau lượt chơi: mèo đất nặn áo blouse (clayCat.js) nhô lên sau một nhịp điện tim.
// Độ chính xác >= 60%: hai nhịp tim, mèo bật lên giơ hai tay, kim tuyến một đợt, điểm đếm lên theo tiếng gõ nhẹ.
// Dưới 60%: mèo nhô lên chậm, nghiêng đầu vẫy tay động viên, âm thanh nhỏ và ấm, không kim tuyến.
// Là hộp thoại phủ trên màn kết quả: điểm và form lưu số vẫn nằm ngay phía sau, nút "Tiếp tục" dẫn thẳng tới form.
import * as fx from './fx.js';
import { storage } from './app.js';
import { clayCat } from './clayCat.js';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const PASS_PERCENT = 60;
const EXCELLENT_PERCENT = 80;
const SOUND_KEY = 'qlv_sound';
const DOUBLE_CLICK_MS = 400;
const AUTO_FOCUS_DELAY_MS = 60;
const CAT_POP_MS = 1050;       // mèo bật lên (khớp keyframe clay-rise trong style.css)
const COUNT_START_MS = 1250;   // mèo lên tới đỉnh: kim tuyến rơi và điểm bắt đầu đếm
const COUNT_UP_MS = 900;
const COUNT_TICKS = 9;
const LETTERS = ['A', 'B', 'C', 'D'];

let overlay = null;
let lastFocus = null;
let audioCtx = null;
let masterGain = null;
let counterRaf = 0;
let reviewData = null;
const timers = new Set();
const celebratedAttempts = new Set();

function later(fn, ms) {
  const id = setTimeout(() => { timers.delete(id); fn(); }, ms);
  timers.add(id);
}

// ---------- Logic ngưỡng (thuần, không đụng DOM) ----------

export function accuracyOf(correctCount, total) {
  if (!Number.isInteger(total) || total <= 0) return 0;
  const correct = Math.min(Math.max(Number(correctCount) || 0, 0), total);
  return Math.round((correct / total) * 100);
}

// Quyết định toàn bộ nội dung theo độ chính xác: có ăn mừng hay động viên, xếp loại, tiêu đề.
export function celebrationTier(correctCount, total) {
  const accuracy = accuracyOf(correctCount, total);
  const perfect = total > 0 && Number(correctCount) === total;
  const passed = accuracy >= PASS_PERCENT;
  let rating = 'Cố Gắng Lần Sau!';
  if (accuracy >= EXCELLENT_PERCENT) rating = 'Xuất Sắc!';
  else if (passed) rating = 'Tuyệt Vời!';
  return {
    accuracy,
    passed,
    perfect,
    rating,
    ratingLabel: perfect ? 'Danh hiệu' : 'Xếp loại',
    ratingName: perfect ? 'Bậc Thầy Kiến Thức' : rating,
    title: perfect ? 'Xuất sắc! Điểm tuyệt đối!' : passed ? 'Chúc mừng bạn!' : 'Cố gắng lên nào!',
    message: passed ? '' : 'Đừng nản lòng, thử lại để đạt kết quả tốt hơn nhé!',
  };
}

// Một dải điện tim hai nhịp; chỉ là đường trang trí, không phải số đo.
const ECG = '<svg viewBox="0 0 400 100" focusable="false"><path d="M0 60H56l7-9 7 9h10l5 9 9-52 11 68 7-25h12q8-15 17 0h77l7-9 7 9h10l5 9 9-52 11 68 7-25h12q8-15 17 0H400"/></svg>';

// Biểu tượng tĩnh cho thẻ thống kê và nút âm thanh (không chứa dữ liệu người dùng).
const ICONS = {
  star: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 3.8l2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8z"/></svg>',
  medal: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="9.5" r="5.5"/><path d="M8.7 14l-1.7 6.5 5-2.7 5 2.7-1.7-6.5"/></svg>',
  target: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.6"/></svg>',
  clock: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/></svg>',
  soundOn: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>',
  soundOff: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 9.5h3.5L12 6v12l-4.5-3.5H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>',
};

// ---------- Âm thanh (Web Audio, không tải file) ----------

export function isSoundOn() {
  return storage.get(SOUND_KEY, true) !== false;
}

function audio() {
  if (!isSoundOn()) return null;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) {
      audioCtx = new Ctx();
      masterGain = buildOutput(audioCtx);
    }
    masterGain.gain.cancelScheduledValues(audioCtx.currentTime);
    masterGain.gain.setValueAtTime(1, audioCtx.currentTime);
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  } catch {
    return null;   // trình duyệt chặn âm thanh: bỏ qua, hình ảnh vẫn chạy
  }
}

// Đường ra chung: nén nhẹ để không vỡ tiếng ở loa điện thoại, thêm chút vang phòng nhỏ.
function buildOutput(ctx) {
  const master = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.ratio.value = 3;
  const room = ctx.createConvolver();
  const length = Math.round(ctx.sampleRate * 0.9);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch += 1) {
    const samples = impulse.getChannelData(ch);
    for (let i = 0; i < length; i += 1) samples[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3.5;
  }
  room.buffer = impulse;
  const wet = ctx.createGain();
  wet.gain.value = 0.16;
  master.connect(comp);
  master.connect(room);
  room.connect(wet);
  wet.connect(comp);
  comp.connect(ctx.destination);
  return master;
}

// Một dao động có đường bao mềm; `glideTo` để trượt cao độ, `attack` dài thì thành tiếng nền.
function tone(ctx, out, { f, at, d, g, type = 'sine', glideTo, attack = 0.004, pan = 0 }) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f, at);
  if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, at + d * 0.7);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(g, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + d);
  osc.connect(gain);
  if (pan && ctx.createStereoPanner) {
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    gain.connect(panner).connect(out);
  } else {
    gain.connect(out);
  }
  osc.start(at);
  osc.stop(at + d + 0.03);
}

// Tiếng phím gỗ (kiểu marimba): âm gốc ngân, hoạ âm bậc 4 tắt nhanh.
function mallet(ctx, out, f, at, g, pan = 0) {
  tone(ctx, out, { f, at, d: 0.75, g, pan });
  tone(ctx, out, { f: f * 4, at, d: 0.12, g: g * 0.22, pan });
  tone(ctx, out, { f: f * 2, at, d: 0.3, g: g * 0.12, type: 'triangle', pan });
}

// "Thịch-thịch": trượt từ 150 Hz để loa điện thoại vẫn nghe được.
function heartbeat(ctx, out, at, g) {
  tone(ctx, out, { f: 150, glideTo: 62, at, d: 0.17, g });
  tone(ctx, out, { f: 120, glideTo: 52, at: at + 0.15, d: 0.2, g: g * 0.7 });
}

const NOTE = { D3: 146.83, A3: 220, D4: 293.66, FS4: 369.99, A4: 440, D5: 587.33, E5: 659.25, FS5: 739.99, A5: 880, D6: 1174.66 };

// Hai nhịp tim, tiếng "póc" khi mèo bật lên, rồi hợp âm Rê thêm 9 rải trên phím gỗ. `pop` = giây mèo bật lên.
export function scoreVictory(ctx, out, t0, { pop, perfect }) {
  if (pop > 0) {
    heartbeat(ctx, out, t0 + 0.3, 0.5);
    heartbeat(ctx, out, t0 + 0.68, 0.5);
  }
  const p = t0 + pop;
  tone(ctx, out, { f: 260, glideTo: 620, at: p - (pop > 0 ? 0.05 : 0), d: 0.11, g: 0.22 });
  tone(ctx, out, { f: NOTE.D3, at: p + 0.06, d: 1.5, g: 0.16, type: 'triangle', attack: 0.02 });
  tone(ctx, out, { f: NOTE.A3, at: p + 0.06, d: 1.6, g: 0.06, attack: 0.25 });
  tone(ctx, out, { f: NOTE.FS4, at: p + 0.06, d: 1.6, g: 0.045, attack: 0.25 });
  [[NOTE.D4, 0.06, -0.3], [NOTE.A4, 0.15, 0.2], [NOTE.D5, 0.24, -0.1], [NOTE.FS5, 0.33, 0.3], [NOTE.E5, 0.57, -0.2], [NOTE.A5, 0.75, 0.15]]
    .forEach(([f, t, pan]) => mallet(ctx, out, f, p + t, 0.17, pan));
  if (perfect) mallet(ctx, out, NOTE.D6, p + 0.93, 0.13, 0);
}

// Ba nốt ấm, nhỏ và chậm: động viên, không phải nhạc chiến thắng.
export function scoreEncourage(ctx, out, t0) {
  tone(ctx, out, { f: NOTE.D3, at: t0 + 0.4, d: 1.8, g: 0.09, attack: 0.3 });
  mallet(ctx, out, NOTE.FS4, t0 + 0.45, 0.1, -0.15);
  mallet(ctx, out, NOTE.A4, t0 + 0.72, 0.1, 0.1);
  mallet(ctx, out, NOTE.D5, t0 + 1.05, 0.08, 0);
}

function play(score, options) {
  const ctx = audio();
  if (ctx) score(ctx, masterGain, ctx.currentTime + 0.02, options);
}

// Tiếng gõ khẽ khi điểm đang đếm, cao dần rất nhẹ.
function scoreTick(ctx, out, t0, { i }) {
  tone(ctx, out, { f: 900 + i * 45, at: t0, d: 0.035, g: 0.05, type: 'triangle' });
}

function setSound(on) {
  storage.set(SOUND_KEY, on);
  if (audioCtx && masterGain) masterGain.gain.setTargetAtTime(on ? 1 : 0, audioCtx.currentTime, 0.02);
}

// ---------- Dựng hộp thoại ----------

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, text, act) {
  const b = el('button', className, text);
  b.type = 'button';
  if (act) b.dataset.act = act;
  return b;
}

function stat({ kind, icon, num, unit, label, sub, highlight }) {
  const li = el('li', `celebrate-stat${highlight ? ' is-highlight' : ''}`);
  const iconNode = el('span', `celebrate-stat-icon is-${kind}`);
  if (icon) iconNode.innerHTML = icon;   // biểu tượng SVG tĩnh trong ICONS
  const numNode = el('span', 'celebrate-stat-num', num);
  const numWrap = el('span', 'celebrate-stat-value');
  numWrap.append(numNode);
  if (unit) numWrap.append(el('small', 'celebrate-stat-unit', unit));
  li.append(iconNode, numWrap, el('span', 'celebrate-stat-label', label));
  if (sub) li.append(el('span', 'celebrate-stat-sub', sub));
  return { li, numNode, iconNode };
}

function renderSoundButton(btn) {
  const on = isSoundOn();
  btn.innerHTML = on ? ICONS.soundOn : ICONS.soundOff;   // biểu tượng tĩnh
  btn.setAttribute('aria-pressed', String(!on));
  btn.setAttribute('aria-label', on ? 'Tắt âm thanh' : 'Bật âm thanh');
  btn.title = on ? 'Tắt âm thanh' : 'Bật âm thanh';
}

function decodeChoice(choice) {
  if (choice === null || choice === undefined) return [];
  if (Array.isArray(choice)) return choice.map(Number);
  const n = Number(choice);
  if (n >= 100) return [0, 1, 2, 3].filter((i) => (n - 100) & (1 << i));
  return [n];
}

function optionText(question, i) {
  const text = question.options?.[i] ?? '';
  return question.questionType === 'boolean' ? text : `${LETTERS[i]}. ${text}`;
}

// Danh sách đáp án chỉ có khi lượt chơi vừa diễn ra trên trang này (F5 thì máy chủ không trả lại đáp án đúng).
function canReview(questions, answers) {
  return Array.isArray(questions) && Array.isArray(answers) && answers.length === questions.length
    && answers.every((a) => Array.isArray(a?.correctIndices));
}

function buildReview(questions, answers) {
  const list = el('ol', 'celebrate-review-list');
  questions.forEach((q, i) => {
    const a = answers[i];
    const item = el('li', `celebrate-review-item ${a.correct ? 'is-good' : 'is-bad'}`);
    const picked = decodeChoice(a.choice);
    item.append(
      el('span', 'celebrate-review-tag', `Câu ${i + 1} · ${a.correct ? 'Đúng' : 'Chưa đúng'}`),
      el('p', 'celebrate-review-q', q.question),
      el('p', 'celebrate-review-line', `Bạn chọn: ${picked.length ? picked.map((p) => optionText(q, p)).join(', ') : 'Hết giờ, chưa chọn'}`),
      el('p', 'celebrate-review-line is-answer', `Đáp án đúng: ${a.correctIndices.map((c) => optionText(q, c)).join(', ')}`),
    );
    if (a.explanation) item.append(el('p', 'celebrate-review-note', a.explanation));
    list.append(item);
  });
  return list;
}

// `labels` = chữ riêng của trò chơi trong Guessing và của ca trực; bỏ trống thì dùng chữ của quiz.
function buildOverlay(data, tier, labels) {
  const root = el('div', `celebrate-overlay ${tier.passed ? 'is-pass' : 'is-encourage'}`);
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'celebrate-title');

  const card = el('div', 'celebrate-card');
  const soundBtn = button('celebrate-sound', undefined, 'sound');
  renderSoundButton(soundBtn);

  const stage = el('div', 'celebrate-stage');
  const ecg = el('div', 'celebrate-ecg');
  ecg.setAttribute('aria-hidden', 'true');
  ecg.innerHTML = ECG;   // SVG tĩnh viết trong code
  stage.append(ecg, clayCat({ cheer: tier.passed }));

  const main = el('div', 'celebrate-main');
  const title = el('h2', 'celebrate-title', tier.title);
  title.id = 'celebrate-title';
  main.append(el('p', 'celebrate-kicker', labels.kicker || 'Hoàn thành bài tập!'), title);
  if (tier.message) main.append(el('p', 'celebrate-message', tier.message));

  const xp = stat({ kind: 'score', icon: ICONS.star, num: tier.passed ? '0' : Number(data.score).toLocaleString('vi-VN'), label: 'Điểm thưởng XP' });
  const acc = stat({ kind: 'target', icon: ICONS.target, num: `${tier.accuracy}%`, label: 'Độ chính xác', sub: labels.accuracySub || `${data.correctCount}/${data.total} câu đúng`, highlight: true });
  const time = stat({ kind: 'clock', icon: ICONS.clock, num: labels.time?.num || Number(data.completionTime || 0).toLocaleString('vi-VN', { maximumFractionDigits: 1 }), unit: labels.time?.unit || 'giây', label: 'Thời gian làm bài' });
  const stats = el('ul', 'celebrate-stats');
  stats.append(xp.li, acc.li, time.li);

  const badge = el('div', `celebrate-badge${tier.passed ? '' : ' is-soft'}`);
  const medal = el('span', 'celebrate-medal');
  medal.innerHTML = ICONS.medal;   // biểu tượng tĩnh
  badge.append(medal, el('span', 'celebrate-badge-label', labels.badgeLabel || tier.ratingLabel), el('b', 'celebrate-badge-name', labels.badgeName || tier.ratingName));

  const actions = el('div', 'celebrate-actions');
  const secondary = el('div', 'celebrate-actions-row');
  secondary.append(button('btn btn-ghost', labels.replayText || 'Làm lại', 'replay'));
  if (canReview(data.questions, data.answers)) secondary.append(button('btn btn-ghost', 'Xem đáp án', 'review'));
  actions.append(button('btn btn-primary btn-xl celebrate-cta', labels.continueText || 'Tiếp tục', 'continue'), secondary);
  main.append(stats, badge, actions);

  const review = el('div', 'celebrate-review');
  review.hidden = true;

  card.append(soundBtn, stage, main, review);
  root.append(card);
  return { root, xpNum: xp.numNode, xpCard: xp.li, soundBtn };
}

// ---------- Dòng thời gian hiệu ứng ----------

// Đếm điểm từ 0 lên tổng điểm trong `duration` ms (rAF, easeOutCubic).
function countUp(node, target, duration) {
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - (1 - t) ** 3;
    node.textContent = Math.round(target * eased).toLocaleString('vi-VN');
    counterRaf = t < 1 ? requestAnimationFrame(step) : 0;
  };
  cancelAnimationFrame(counterRaf);
  counterRaf = requestAnimationFrame(step);
}

function runTimeline(view, tier, score) {
  if (!tier.passed) {
    play(scoreEncourage);
    return;
  }
  if (reduceMotion.matches) {
    play(scoreVictory, { pop: 0, perfect: tier.perfect });
    view.xpNum.textContent = score.toLocaleString('vi-VN');
    return;
  }
  play(scoreVictory, { pop: CAT_POP_MS / 1000, perfect: tier.perfect });
  later(() => {
    fx.confettiRain({ durationMs: tier.accuracy >= EXCELLENT_PERCENT ? 1800 : 1000 });
    countUp(view.xpNum, score, COUNT_UP_MS);
  }, COUNT_START_MS);
  for (let i = 0; i < COUNT_TICKS; i += 1) {
    later(() => play(scoreTick, { i }), COUNT_START_MS + COUNT_UP_MS * (i / COUNT_TICKS) ** 1.6);
  }
  later(() => view.xpCard.classList.add('is-hit'), COUNT_START_MS + COUNT_UP_MS);
}

// ---------- Bàn phím, mở/đóng ----------

// Giữ Tab trong hộp thoại, Esc để đóng (đang xem đáp án thì Esc quay lại).
function onKeydown(e) {
  if (!overlay) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    const review = overlay.querySelector('.celebrate-review');
    if (review && !review.hidden) showReview(false);
    else closeCelebration();
    return;
  }
  if (e.key !== 'Tab') return;
  const buttons = [...overlay.querySelectorAll('button')].filter((b) => b.offsetParent !== null);
  const first = buttons[0];
  const last = buttons[buttons.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

function showReview(open) {
  if (!overlay) return;
  const main = overlay.querySelector('.celebrate-main');
  const review = overlay.querySelector('.celebrate-review');
  if (open && !review.childElementCount) {
    const head = el('div', 'celebrate-review-head');
    head.append(el('h3', 'celebrate-review-title', 'Xem đáp án'), button('btn btn-ghost btn-small', 'Quay lại', 'back'));
    review.append(head, buildReview(reviewData.questions, reviewData.answers));
  }
  main.hidden = open;
  review.hidden = !open;
  overlay.querySelector('.celebrate-card').classList.toggle('is-reviewing', open);
  (open ? review.querySelector('[data-act="back"]') : main.querySelector('[data-act="review"]'))?.focus({ preventScroll: true });
  if (open) review.scrollIntoView({ block: 'start' });
}

// `passed` ghi đè ngưỡng 60% (Guessing: đoán trúng bệnh ở lần thứ hai vẫn được ăn mừng).
// Mở màn tổng kết một lần cho mỗi lượt chơi (attemptId). `onContinue` gọi khi bấm "Tiếp tục", `onReplay` khi bấm "Làm lại".
export function openCelebration({
  attemptId, correctCount, total, score, completionTime, questions, answers, onContinue, onReplay, passed, labels = {},
}) {
  if (attemptId && celebratedAttempts.has(attemptId)) return false;
  if (attemptId) celebratedAttempts.add(attemptId);
  closeCelebration(true);

  const tier = celebrationTier(correctCount, total);
  if (passed !== undefined) tier.passed = passed;
  tier.title = labels.title ?? tier.title;
  tier.message = labels.message ?? tier.message;
  const data = { correctCount, total, score, completionTime, questions, answers };
  reviewData = { questions, answers };
  lastFocus = document.activeElement;
  const view = buildOverlay(data, tier, labels);
  overlay = view.root;
  const openedAt = performance.now();
  overlay.addEventListener('click', (e) => {
    // Bấm đúp vào nút mở hộp thoại: cú bấm thứ hai rơi vào đây, không được đóng ngay.
    if (e.timeStamp - openedAt < DOUBLE_CLICK_MS) return;
    const act = e.target.closest('button[data-act]')?.dataset.act;
    if (act === 'continue') {
      closeCelebration();
      onContinue?.();
    } else if (act === 'replay') {
      closeCelebration(true);
      onReplay?.();
    } else if (act === 'review') {
      showReview(true);
    } else if (act === 'back') {
      showReview(false);
    } else if (act === 'sound') {
      setSound(!isSoundOn());
      renderSoundButton(view.soundBtn);
    } else if (e.target === overlay) {
      closeCelebration();
    }
  });
  document.addEventListener('keydown', onKeydown);
  document.body.append(overlay);
  later(() => overlay?.querySelector('.celebrate-cta')?.focus({ preventScroll: true }), AUTO_FOCUS_DELAY_MS);
  runTimeline(view, tier, Number(score) || 0);
  return true;
}

export function closeCelebration(immediate = false) {
  timers.forEach((id) => clearTimeout(id));
  timers.clear();
  cancelAnimationFrame(counterRaf);
  counterRaf = 0;
  document.removeEventListener('keydown', onKeydown);
  reviewData = null;
  if (audioCtx && masterGain) masterGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.06);   // đóng hộp thoại thì tiếng tắt êm
  // Rời màn kết quả (kể cả khi hộp thoại đã đóng trước đó): không để kim tuyến rơi tiếp trên màn khác.
  if (immediate) fx.clearFx();
  if (!overlay) return;
  const node = overlay;
  overlay = null;
  if (immediate || reduceMotion.matches) {
    node.remove();
  } else {
    node.classList.add('is-leaving');
    setTimeout(() => node.remove(), 260);
  }
  if (!immediate && lastFocus && lastFocus.isConnected) lastFocus.focus?.({ preventScroll: true });
  lastFocus = null;
}
