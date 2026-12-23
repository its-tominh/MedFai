// Màn tổng kết sau lượt chơi kiểu Duolingo với mèo tam thể SVG.
// Độ chính xác >= 60%: mèo nảy vào rồi nhún nhảy, hào quang vàng, pháo hoa + kim tuyến (fx.js), xu bay vào bộ đếm điểm,
// nhạc chiến thắng. Dưới 60%: mèo gật đầu vẫy tay động viên, không pháo hoa, không nhạc chiến thắng.
// Là hộp thoại phủ trên màn kết quả: điểm và form lưu số vẫn nằm ngay phía sau, nút "Tiếp tục" dẫn thẳng tới form.
import * as fx from './fx.js';
import { storage } from './app.js';

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const PASS_PERCENT = 60;
const EXCELLENT_PERCENT = 80;
const SOUND_KEY = 'qlv_sound';
const AUTO_FOCUS_DELAY_MS = 60;
const CAT_ENTER_MS = 650;      // mèo nảy vào xong thì xu mới bắt đầu bay
const COIN_FLIGHT_MS = 720;
const COIN_GAP_MS = 110;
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

// Mèo tam thể: dáng bầu bĩnh tự nhiên, tai bo mềm gom cả vành trong hồng để giật tai liền khối,
// tay có đệm thịt hồng và khớp vai nằm trong thân, đuôi chữ S có clip-path, bóng đổ dưới chân co giãn theo nhịp nhảy.
// Màu lấy từ token qua class CSS (.cat-*), không có mã màu trong SVG.
const CAT_SVG = `
<svg class="calico" viewBox="0 0 220 220" role="img" aria-label="Mèo tam thể mặc áo blouse trắng" focusable="false">
  <defs>
    <clipPath id="calico-head-clip">
      <path d="M110 44C144 44 166 65 166 95C166 121 144 138 110 138C76 138 54 121 54 95C54 65 76 44 110 44Z"/>
    </clipPath>
    <clipPath id="calico-body-clip">
      <path d="M110 124C137 124 152 145 152 172C152 193 136 202 110 202C84 202 68 193 68 172C68 145 83 124 110 124Z"/>
    </clipPath>
    <clipPath id="calico-tail-clip">
      <path d="M142 178C168 180 184 162 184 138C184 126 196 124 198 136C201 164 180 194 142 190Z"/>
    </clipPath>
    <clipPath id="calico-arm-l-clip">
      <path d="M84 154C68 146 54 124 58 104C60 94 73 94 76 104C79 116 84 130 92 140Z"/>
    </clipPath>
    <clipPath id="calico-arm-r-clip">
      <path d="M136 154C152 146 166 124 162 104C160 94 147 94 144 104C141 116 136 130 128 140Z"/>
    </clipPath>
  </defs>
  <ellipse class="calico-shadow" cx="110" cy="206" rx="46" ry="7"/>
  <g class="calico-sparkles">
    <path class="cat-heart sp-1" d="M38 70c-6-8-18-2-12 8l12 12 12-12c6-10-6-16-12-8z"/>
    <path class="cat-heart sp-2" d="M186 58c-5-7-15-2-10 7l10 10 10-10c5-9-5-14-10-7z"/>
    <path class="cat-star sp-3" d="M178 118l4 9 10 1-8 6 3 10-9-5-9 5 3-10-8-6 10-1z"/>
    <path class="cat-star sp-4" d="M30 124l3 7 8 1-6 5 2 8-7-4-7 4 2-8-6-5 8-1z"/>
    <path class="cat-star sp-5" d="M110 8l3 7 8 1-6 5 2 8-7-4-7 4 2-8-6-5 8-1z"/>
  </g>
  <g class="calico-body-group">
    <g class="calico-tail">
      <path class="cat-orange" d="M142 178C168 180 184 162 184 138C184 126 196 124 198 136C201 164 180 194 142 190Z"/>
      <g clip-path="url(#calico-tail-clip)">
        <circle class="cat-black" cx="191" cy="134" r="14"/>
      </g>
      <path class="cat-outline" d="M142 178C168 180 184 162 184 138C184 126 196 124 198 136C201 164 180 194 142 190Z"/>
    </g>
    <g class="calico-body">
      <path class="cat-white" d="M110 124C137 124 152 145 152 172C152 193 136 202 110 202C84 202 68 193 68 172C68 145 83 124 110 124Z"/>
      <g clip-path="url(#calico-body-clip)">
        <path class="cat-scrub" d="M88 124L110 176L132 124Z"/>
        <path class="cat-white" d="M99 130L110 150L121 130Z"/>
      </g>
      <path class="cat-outline" d="M110 124C137 124 152 145 152 172C152 193 136 202 110 202C84 202 68 193 68 172C68 145 83 124 110 124Z"/>
      <path class="cat-outline" d="M110 176V201M89 132L82 150L92 154L88 160L110 178L132 160L128 154L138 150L131 132"/>
      <circle class="cat-ink" cx="115" cy="185" r="2"/>
      <circle class="cat-ink" cx="115" cy="192" r="2"/>
      <path class="cat-tube" d="M95 136C94 152 98 156 98 164M125 136C127 148 124 154 124 160"/>
      <circle class="cat-metal" cx="98" cy="168" r="5.5"/>
      <path class="cat-metal" d="M126 178h15v9q0 3-3 3h-9q-3 0-3-3z"/>
      <path class="cat-pen" d="M131 172v8M136 173v7"/>
      <ellipse class="cat-white cat-line" cx="90" cy="200" rx="14" ry="7.5"/>
      <ellipse class="cat-white cat-line" cx="130" cy="200" rx="14" ry="7.5"/>
      <path class="cat-ink-line cat-whisker" d="M87 198v4M93 198v4M127 198v4M133 198v4"/>
    </g>
    <g class="calico-arm arm-left">
      <path class="cat-white" d="M84 154C68 146 54 124 58 104C60 94 73 94 76 104C79 116 84 130 92 140Z"/>
      <g clip-path="url(#calico-arm-l-clip)">
        <circle class="cat-orange" cx="65" cy="103" r="12"/>
        <path class="cat-white cat-line" d="M50 119L82 113L104 164L46 164Z"/>
      </g>
      <path class="cat-outline" d="M84 154C68 146 54 124 58 104C60 94 73 94 76 104C79 116 84 130 92 140Z"/>
      <circle class="cat-pink" cx="67" cy="105" r="3.6"/>
    </g>
    <g class="calico-arm arm-right">
      <path class="cat-white" d="M136 154C152 146 166 124 162 104C160 94 147 94 144 104C141 116 136 130 128 140Z"/>
      <g clip-path="url(#calico-arm-r-clip)">
        <circle class="cat-black" cx="155" cy="103" r="12"/>
        <path class="cat-white cat-line" d="M170 119L138 113L116 164L174 164Z"/>
      </g>
      <path class="cat-outline" d="M136 154C152 146 166 124 162 104C160 94 147 94 144 104C141 116 136 130 128 140Z"/>
      <circle class="cat-pink" cx="153" cy="105" r="3.6"/>
    </g>
    <g class="calico-head">
      <g class="calico-ear ear-l">
        <path class="cat-orange cat-line" d="M62 74C56 54 57 34 62 28C67 24 85 38 98 54Z"/>
        <path class="cat-pink" d="M67 64C64 51 64 39 67 36C71 34 81 43 89 53Z"/>
      </g>
      <g class="calico-ear ear-r">
        <path class="cat-black cat-line" d="M158 74C164 54 163 34 158 28C153 24 135 38 122 54Z"/>
        <path class="cat-pink" d="M153 64C156 51 156 39 153 36C149 34 139 43 131 53Z"/>
      </g>
      <path class="cat-white" d="M110 44C144 44 166 65 166 95C166 121 144 138 110 138C76 138 54 121 54 95C54 65 76 44 110 44Z"/>
      <g clip-path="url(#calico-head-clip)">
        <ellipse class="cat-orange" cx="68" cy="60" rx="36" ry="29"/>
        <ellipse class="cat-black" cx="152" cy="58" rx="32" ry="27"/>
      </g>
      <path class="cat-outline" d="M110 44C144 44 166 65 166 95C166 121 144 138 110 138C76 138 54 121 54 95C54 65 76 44 110 44Z"/>
      <g class="calico-eye eye-l">
        <ellipse class="cat-ink" cx="87" cy="93" rx="7.2" ry="8.8"/>
        <circle class="cat-white" cx="89.5" cy="89.5" r="2.6"/>
        <circle class="cat-white" cx="84.5" cy="96" r="1.2"/>
      </g>
      <g class="calico-eye eye-r">
        <ellipse class="cat-ink" cx="133" cy="93" rx="7.2" ry="8.8"/>
        <circle class="cat-white" cx="135.5" cy="89.5" r="2.6"/>
        <circle class="cat-white" cx="130.5" cy="96" r="1.2"/>
      </g>
      <path class="calico-wink cat-ink-line" d="M124 94c4-7 14-7 18 0"/>
      <ellipse class="cat-blush" cx="73" cy="106" rx="9.5" ry="5.2"/>
      <ellipse class="cat-blush" cx="147" cy="106" rx="9.5" ry="5.2"/>
      <path class="cat-pink" d="M105.5 101c2.5-1.6 6.5-1.6 9 0c1 1.6-1.2 4.8-4.5 5.8c-3.3-1-5.5-4.2-4.5-5.8z"/>
      <path class="cat-pink cat-mouth-happy" d="M105 111c1.5 6 8.5 6 10 0z"/>
      <path class="cat-ink-line" d="M110 107c-2.5 5.5-8.5 6-11.5 2.5M110 107c2.5 5.5 8.5 6 11.5 2.5"/>
      <path class="cat-ink-line cat-whisker" d="M60 99c-6-1.5-12-2-17-1.5M61 106c-6 0.5-12 2-17 3.5M160 99c6-1.5 12-2 17-1.5M159 106c6 0.5 12 2 17 3.5"/>
    </g>
  </g>
</svg>`;

// Biểu tượng tĩnh cho thẻ thống kê và nút âm thanh (không chứa dữ liệu người dùng).
const ICONS = {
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
      masterGain = audioCtx.createGain();
      masterGain.connect(audioCtx.destination);
    }
    masterGain.gain.setValueAtTime(1, audioCtx.currentTime);
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  } catch {
    return null;   // trình duyệt chặn âm thanh: bỏ qua, hình ảnh vẫn chạy
  }
}

function playNotes(notes) {
  const ctx = audio();
  if (!ctx) return;
  const now = ctx.currentTime;
  notes.forEach(({ f, t, d, type = 'sine', g }) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f, now + t);
    gain.gain.setValueAtTime(0.0001, now + t);
    gain.gain.exponentialRampToValueAtTime(g, now + t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + t + d);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(now + t);
    osc.stop(now + t + d + 0.03);
  });
}

// Hai tiếng "ting" cao, rồi hợp âm Đô trưởng đi lên và ngân.
function playVictory() {
  playNotes([
    { f: 1567.98, t: 0, d: 0.16, g: 0.16 },
    { f: 2093.0, t: 0.13, d: 0.22, g: 0.14 },
    { f: 523.25, t: 0.34, d: 0.16, type: 'triangle', g: 0.16 },
    { f: 659.25, t: 0.46, d: 0.16, type: 'triangle', g: 0.16 },
    { f: 783.99, t: 0.58, d: 0.16, type: 'triangle', g: 0.16 },
    { f: 1046.5, t: 0.7, d: 0.7, type: 'triangle', g: 0.18 },
    { f: 1318.51, t: 0.7, d: 0.7, g: 0.08 },
    { f: 2637.02, t: 0.92, d: 0.3, g: 0.05 },
  ]);
}

// Tiếng "tinh" nhặt xu, mỗi đồng cao hơn đồng trước một cung.
function playCoin(i) {
  const f = 1318.51 * 2 ** ((i * 2) / 12);
  playNotes([
    { f, t: 0, d: 0.11, g: 0.09 },
    { f: f * 1.5, t: 0.045, d: 0.14, g: 0.06 },
  ]);
}

// Ba nốt trầm, chậm và nhỏ: động viên, không phải nhạc chiến thắng.
function playEncourage() {
  playNotes([
    { f: 392.0, t: 0, d: 0.32, type: 'triangle', g: 0.07 },
    { f: 523.25, t: 0.22, d: 0.32, type: 'triangle', g: 0.07 },
    { f: 659.25, t: 0.44, d: 0.6, type: 'triangle', g: 0.06 },
  ]);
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

function buildOverlay(data, tier) {
  const root = el('div', `celebrate-overlay ${tier.passed ? 'is-pass' : 'is-encourage'}`);
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'celebrate-title');

  const card = el('div', 'celebrate-card');
  const bubbles = el('div', 'celebrate-bubbles');
  bubbles.setAttribute('aria-hidden', 'true');
  for (let i = 1; i <= 4; i += 1) bubbles.append(el('span', `celebrate-bubble b-${i}`));

  const soundBtn = button('celebrate-sound', undefined, 'sound');
  renderSoundButton(soundBtn);

  const stage = el('div', 'celebrate-stage');
  if (tier.passed) stage.append(el('div', 'celebrate-glow'));
  const cat = el('div', 'celebrate-cat');
  cat.innerHTML = CAT_SVG;   // SVG tĩnh viết trong code, không chứa dữ liệu người dùng
  stage.append(cat);

  const main = el('div', 'celebrate-main');
  const title = el('h2', 'celebrate-title', tier.title);
  title.id = 'celebrate-title';
  main.append(el('p', 'celebrate-kicker', 'Hoàn thành bài tập!'), title);
  if (tier.message) main.append(el('p', 'celebrate-message', tier.message));

  const xp = stat({ kind: 'coin', num: tier.passed ? '0' : Number(data.score).toLocaleString('vi-VN'), label: 'Điểm thưởng XP' });
  const acc = stat({ kind: 'target', icon: ICONS.target, num: `${tier.accuracy}%`, label: 'Độ chính xác', sub: `${data.correctCount}/${data.total} câu đúng`, highlight: true });
  const time = stat({ kind: 'clock', icon: ICONS.clock, num: Number(data.completionTime || 0).toLocaleString('vi-VN', { maximumFractionDigits: 1 }), unit: 'giây', label: 'Thời gian làm bài' });
  const stats = el('ul', 'celebrate-stats');
  stats.append(xp.li, acc.li, time.li);

  const badge = el('div', `celebrate-badge${tier.passed ? '' : ' is-soft'}`);
  badge.append(el('span', 'celebrate-medal'), el('span', 'celebrate-badge-label', tier.ratingLabel), el('b', 'celebrate-badge-name', tier.ratingName));

  const actions = el('div', 'celebrate-actions');
  const secondary = el('div', 'celebrate-actions-row');
  secondary.append(button('btn btn-ghost', 'Làm lại', 'replay'));
  if (canReview(data.questions, data.answers)) secondary.append(button('btn btn-ghost', 'Xem đáp án', 'review'));
  actions.append(button('btn btn-primary btn-xl celebrate-cta', 'Tiếp tục', 'continue'), secondary);
  main.append(stats, badge, actions);

  const review = el('div', 'celebrate-review');
  review.hidden = true;

  card.append(bubbles, soundBtn, stage, main, review);
  root.append(card);
  return { root, card, main, review, cat, xpNum: xp.numNode, xpIcon: xp.iconNode, xpCard: xp.li, soundBtn };
}

// ---------- Dòng thời gian hiệu ứng ----------

function center(node) {
  const r = node.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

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

// Xu bay theo đường cong từ mèo vào biểu tượng điểm thưởng; mỗi đồng chạm đích kêu "tinh" và nảy bộ đếm.
function flyCoins(view, score) {
  const count = window.innerWidth < 640 ? 6 : 8;
  const lastArrival = (count - 1) * COIN_GAP_MS + COIN_FLIGHT_MS;
  later(() => countUp(view.xpNum, score, lastArrival - COIN_FLIGHT_MS * 0.6), COIN_FLIGHT_MS * 0.6);
  for (let i = 0; i < count; i += 1) {
    later(() => {
      if (!overlay) return;
      const from = center(view.cat);
      const to = center(view.xpIcon);
      const startX = from.x + (Math.random() - 0.5) * 60;
      const startY = from.y + (Math.random() - 0.5) * 30;
      const dx = to.x - startX;
      const dy = to.y - startY;
      const coin = el('span', 'celebrate-coin');
      coin.style.left = `${startX}px`;
      coin.style.top = `${startY}px`;
      document.body.append(coin);   // ngoài hộp thoại: backdrop-filter của hộp thoại làm lệch toạ độ fixed
      const side = (i % 2 ? 1 : -1) * (30 + Math.random() * 30);
      const anim = coin.animate([
        { transform: 'translate3d(-50%, -50%, 0) scale(0.3)', opacity: 0 },
        { transform: `translate3d(calc(-50% + ${dx * 0.3 + side}px), calc(-50% + ${dy * 0.3 - 70}px), 0) scale(1.15)`, opacity: 1, offset: 0.35 },
        { transform: `translate3d(calc(-50% + ${dx}px), calc(-50% + ${dy}px), 0) scale(0.55)`, opacity: 0.9 },
      ], { duration: COIN_FLIGHT_MS, easing: 'cubic-bezier(0.45, 0, 0.6, 1)', fill: 'forwards' });
      anim.onfinish = () => {
        coin.remove();
        if (!overlay) return;
        playCoin(i);
        view.xpCard.classList.remove('is-hit');
        void view.xpCard.offsetWidth;   // chạy lại hiệu ứng nảy cho mỗi đồng
        view.xpCard.classList.add('is-hit');
      };
    }, i * COIN_GAP_MS);
  }
}

function runTimeline(view, tier, score) {
  if (!tier.passed) {
    playEncourage();
    return;
  }
  playVictory();
  if (reduceMotion.matches) {
    view.xpNum.textContent = Number(score).toLocaleString('vi-VN');
    return;
  }
  fx.fireworks({ bursts: tier.accuracy >= EXCELLENT_PERCENT ? 4 : 2 });
  fx.confettiRain({ durationMs: 2600 });
  later(() => flyCoins(view, score), CAT_ENTER_MS);
  // Nhịp hai: thêm một đợt kim tuyến khi mèo nhảy lần nữa.
  if (tier.accuracy >= EXCELLENT_PERCENT) later(() => { if (overlay) fx.confettiRain({ durationMs: 1600 }); }, 2400);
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

// Mở màn tổng kết một lần cho mỗi lượt chơi (attemptId). `onContinue` gọi khi bấm "Tiếp tục", `onReplay` khi bấm "Làm lại".
export function openCelebration({
  attemptId, correctCount, total, score, completionTime, questions, answers, onContinue, onReplay,
}) {
  if (attemptId && celebratedAttempts.has(attemptId)) return false;
  if (attemptId) celebratedAttempts.add(attemptId);
  closeCelebration(true);

  const tier = celebrationTier(correctCount, total);
  const data = { correctCount, total, score, completionTime, questions, answers };
  reviewData = { questions, answers };
  lastFocus = document.activeElement;
  const view = buildOverlay(data, tier);
  overlay = view.root;
  overlay.addEventListener('click', (e) => {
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
  document.querySelectorAll('.celebrate-coin').forEach((coin) => coin.remove());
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
