<<<<<<< HEAD
// Màn 2: chơi quiz — hỗ trợ 3 dạng câu hỏi (single, boolean, multiple), thưởng chuỗi trả lời đúng (Streak >= 3) và 3 quyền trợ giúp (Boost).
import {
  $, state, api, toast, toastError, escapeHtml, loadQuiz, clearSelectedQuiz, showScreen, parseQuizId, setBusy,
  saveLastPlay, readLastPlay,
} from './app.js';
import { isSoundOn } from './celebrate.js';
import * as fx from './fx.js';

const TIME_LIMIT_MS = 30_000;
const MIN_GRACE_MS = 1_000;
const MAX_GRACE_MS = 4_000;
const CHARS_PER_GRACE_SECOND = 80;
const STREAK_MIN_COUNT = 3;
const STREAK_BONUS_STEP = 30;
const DANGER_MS = 5_000;
// Phải khớp NEXT_QUESTION_DELAY_MS trong backend/quizRules.js: máy chủ chỉ tính giờ câu sau khi hết khoảng này.
const NEXT_DELAY_MS = 1_800;
// Mất mạng khi gửi đáp án: tự gửi lại 2 lần (máy chủ không ghi trùng), sau đó mới hiện nút "Thử lại".
const RETRY_DELAYS_MS = [700, 1_800];
const LETTERS = ['A', 'B', 'C', 'D'];
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

let index = 0;
let active = false;
let answers = [];
let score = 0;
let streak = 0;
let startedAt = 0;
let currentGraceMs = MIN_GRACE_MS;
let rafId = 0;
let locked = false;
let nextTimer = 0;
let playId = null;
let attemptId = null;
let retryTimer = 0;
let audioCtx = null;
let selectedMulti = new Set();
let startLabel = '';
let keyboardPlay = false;   // câu vừa rồi trả lời bằng bàn phím: sang câu mới thì đưa focus vào đáp án đầu
let boostsUsed = { freeze: false, shield: false, fifty: false };
let activeBoosts = { freeze: false, shield: false, fifty: false };
let frozenElapsedMs = 0;

// Tham chiếu DOM bộ đếm giờ được cache theo mỗi câu để vòng rAF 60fps không phải querySelector hay ghi lại text/class dư thừa.
let timerBoxEl = null;
let timerBarEl = null;
let timerTextEl = null;
let lastTimerLabel = '';
let lastGraceState = null;
let lastDangerState = null;

// ---------- Hỗ trợ mã hóa/giải mã câu hỏi nhiều đáp án ----------

export function normalizeQuestionType(rawType) {
  const t = String(rawType || 'single').trim().toLowerCase();
  if (t === 'boolean' || t === 'true_false' || t === 'true-false') return 'boolean';
  if (t === 'multiple' || t === 'multi') return 'multiple';
  return 'single';
}

export function encodeMultiChoice(indices) {
  if (!Array.isArray(indices) || indices.length === 0) return -1;
  const mask = indices.reduce((acc, idx) => acc | (1 << Number(idx)), 0);
  return 100 + mask;
}

export function decodeMultiChoice(encodedOrArray, singleFallback = 0) {
  if (Array.isArray(encodedOrArray)) return encodedOrArray.map(Number);
  const num = Number(encodedOrArray);
  if (Number.isInteger(num) && num >= 100) {
    const mask = num - 100;
    const res = [];
    for (let i = 0; i < 4; i += 1) {
      if (mask & (1 << i)) res.push(i);
    }
    return res;
  }
  return Number.isInteger(num) && num >= 0 ? [num] : [singleFallback];
}

// ---------- Bộ tổng hợp âm thanh 8-bit / Meme & Boost bằng Web Audio API ----------

function getAudioContext() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) audioCtx = new AudioContextClass();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playBoostSound(type) {
  if (!isSoundOn()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (type === 'freeze') {
      [1046.5, 1318.51, 1567.98].forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now + idx * 0.055);
        gain.gain.setValueAtTime(0.14, now + idx * 0.055);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.25);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.055);
        osc.stop(now + idx * 0.055 + 0.26);
      });
    } else if (type === 'shield') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.22);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.29);
    } else if (type === 'fifty') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(920, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.19);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.22);
    }
  } catch {
    // Bỏ qua nếu trình duyệt chặn phát âm thanh
  }
}

function playAnswerSound(isCorrect) {
  if (!isSoundOn()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (isCorrect) {
      const variant = Math.floor(Math.random() * 3);
      if (variant === 0) {
        const notes = [
          { f: 987.77, t: 0, d: 0.08, type: 'square' },
          { f: 1318.51, t: 0.08, d: 0.32, type: 'square' },
          { f: 1975.53, t: 0.22, d: 0.25, type: 'triangle' },
        ];
        notes.forEach(({ f, t, d, type }) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = type;
          osc.frequency.setValueAtTime(f, now + t);
          gain.gain.setValueAtTime(0.14, now + t);
          gain.gain.exponentialRampToValueAtTime(0.001, now + t + d);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + t);
          osc.stop(now + t + d + 0.02);
        });
      } else if (variant === 1) {
        const freqs = [523.25, 659.25, 783.99, 1046.5];
        freqs.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          const start = now + idx * 0.065;
          const dur = idx === freqs.length - 1 ? 0.35 : 0.1;
          osc.frequency.setValueAtTime(f, start);
          gain.gain.setValueAtTime(0.18, start);
          gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(start);
          osc.stop(start + dur + 0.02);
        });
      } else {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(320, now);
        osc.frequency.exponentialRampToValueAtTime(1200, now + 0.18);
        osc.frequency.setValueAtTime(1567.98, now + 0.19);
        gain.gain.setValueAtTime(0.22, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.46);
      }
    } else {
      const variant = Math.floor(Math.random() * 3);
      if (variant === 0) {
        const steps = [
          { fStart: 392.0, fEnd: 370.0, t: 0, d: 0.22 },
          { fStart: 369.99, fEnd: 349.23, t: 0.24, d: 0.22 },
          { fStart: 349.23, fEnd: 329.63, t: 0.48, d: 0.22 },
          { fStart: 329.63, fEnd: 233.08, t: 0.72, d: 0.55 },
        ];
        steps.forEach(({ fStart, fEnd, t, d }) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(fStart, now + t);
          osc.frequency.linearRampToValueAtTime(fEnd, now + t + d);
          gain.gain.setValueAtTime(0.13, now + t);
          gain.gain.exponentialRampToValueAtTime(0.001, now + t + d);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + t);
          osc.stop(now + t + d + 0.02);
        });
      } else if (variant === 1) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(620, now);
        osc.frequency.exponentialRampToValueAtTime(95, now + 0.38);
        gain.gain.setValueAtTime(0.16, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.44);
      } else {
        [0, 0.18].forEach((offset, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'square';
          const freq = idx === 0 ? 165 : 125;
          const dur = idx === 0 ? 0.14 : 0.34;
          osc.frequency.setValueAtTime(freq, now + offset);
          gain.gain.setValueAtTime(0.14, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + offset);
          osc.stop(now + offset + dur + 0.02);
        });
      }
    }
  } catch {
    // Bỏ qua nếu trình duyệt chặn tự động phát âm thanh
  }
}

function triggerCardFeedbackVisual(isCorrect) {
  const card = $('.question-card');
  if (!card) return;

  card.classList.remove('card-correct', 'card-wrong');
  void card.offsetWidth;
  card.classList.add(isCorrect ? 'card-correct' : 'card-wrong');

  if (reduceMotion.matches) return;

  card.querySelectorAll('.quiz-fx-layer').forEach((el) => el.remove());

  const layer = document.createElement('div');
  layer.className = 'quiz-fx-layer';
  layer.setAttribute('aria-hidden', 'true');
  const frag = document.createDocumentFragment();

  if (isCorrect) {
    const toneClasses = ['confetti-c1', 'confetti-c2', 'confetti-c3', 'confetti-c4'];
    const total = window.innerWidth < 640 ? 14 : 18;
    for (let i = 0; i < total; i += 1) {
      const p = document.createElement('span');
      p.className = `confetti-bit ${toneClasses[i % toneClasses.length]}`;
      const angle = (Math.PI * 2 * i) / total + (Math.random() - 0.5) * 0.35;
      const dist = 60 + Math.random() * 105;
      const tx = Math.cos(angle) * dist;
      const ty = Math.sin(angle) * dist - 30;
      const rot = (Math.random() - 0.5) * 420;
      p.style.setProperty('--tx', `${tx.toFixed(1)}px`);
      p.style.setProperty('--ty', `${ty.toFixed(1)}px`);
      p.style.setProperty('--rot', `${rot.toFixed(0)}deg`);
      frag.appendChild(p);
    }
  } else {
    for (let idx = 0; idx < 6; idx += 1) {
      const p = document.createElement('span');
      p.className = 'wrong-spark';
      const angle = (Math.PI * 2 * idx) / 6 + (Math.random() - 0.5) * 0.3;
      const dist = 42 + Math.random() * 48;
      const tx = Math.cos(angle) * dist;
      const ty = Math.sin(angle) * dist - 18;
      p.style.setProperty('--tx', `${tx.toFixed(1)}px`);
      p.style.setProperty('--ty', `${ty.toFixed(1)}px`);
      p.style.setProperty('--rot', `${Math.round((Math.random() - 0.5) * 260)}deg`);
      frag.appendChild(p);
    }
  }

  layer.appendChild(frag);
  card.appendChild(layer);
  setTimeout(() => layer.remove(), 1000);
}

// Tải trước ảnh của câu kế tiếp vào bộ nhớ đệm trình duyệt để sang câu mới hiện ngay không bị giật khung.
function preloadQuestionImage(url) {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) return;
  const img = new Image();
  img.decoding = 'async';
  img.src = cleanUrl;
}

// Phải khớp công thức trên máy chủ (backend/quizRules.js → gracePeriodMs, pointsFor, streakBonusFor).
export function gracePeriodMs(question) {
  if (!question) return MIN_GRACE_MS;
  const qText = typeof question === 'string' ? question : String(question?.question || '');
  const optLen = Array.isArray(question?.options)
    ? question.options.reduce((sum, o) => sum + String(o || '').length, 0)
    : 0;
  const totalChars = qText.length + optLen;
  const seconds = Math.ceil(totalChars / CHARS_PER_GRACE_SECOND);
  return Math.min(MAX_GRACE_MS, Math.max(MIN_GRACE_MS, seconds * 1_000));
}

export function pointsFor(isCorrect, elapsedMs, question) {
  if (!isCorrect) return 0;
  const clampedMs = Math.min(TIME_LIMIT_MS, Math.max(0, Number(elapsedMs) || 0));
  const graceMs = gracePeriodMs(question);
  const effectiveMs = clampedMs <= graceMs
    ? 1_000
    : 1_000 + ((clampedMs - graceMs) / (TIME_LIMIT_MS - graceMs)) * (TIME_LIMIT_MS - 1_000);
  const remainingSeconds = Math.floor(Math.max(0, TIME_LIMIT_MS - effectiveMs) / 1000);
  return 100 + remainingSeconds * 10;
}

export function streakBonusFor(currentStreak, enabled = true) {
  if (!enabled) return 0;
  const count = Number(currentStreak) || 0;
  if (count < STREAK_MIN_COUNT) return 0;
  return (count - STREAK_MIN_COUNT + 1) * STREAK_BONUS_STEP;
}

function isStreakBonusEnabled() {
  return state.quiz?.streakBonus !== false;
}

function isBoostsEnabled() {
  return state.quiz?.boostsEnabled !== false;
}

function updateStreakHud(options = {}) {
  const pill = $('#streak-pill');
  const countEl = $('#q-streak');
  const bonusEl = $('#q-streak-bonus');
  if (!pill || !countEl) return;

  const enabled = isStreakBonusEnabled();
  pill.hidden = !enabled;
  countEl.textContent = String(streak);

  const bonus = streakBonusFor(streak, enabled);
  if (bonusEl) {
    bonusEl.hidden = bonus <= 0;
    if (bonus > 0) bonusEl.textContent = `+${bonus}`;
  }

  pill.classList.toggle('is-hot', streak >= STREAK_MIN_COUNT);
  pill.classList.toggle('is-shielded', activeBoosts.shield);

  if (options.shieldSaved) {
    pill.classList.remove('shield-pop-save');
    void pill.offsetWidth;
    pill.classList.add('shield-pop-save');
    setTimeout(() => pill.classList.remove('shield-pop-save'), 800);
  }
}

function updateBoostToolbar() {
  const bar = $('#boost-bar');
  const enabled = isBoostsEnabled();
  if (bar) bar.hidden = !enabled;
  if (!enabled) return;

  const q = state.quiz?.questions?.[index];
  const qType = normalizeQuestionType(q?.questionType);
  const freezeBtn = $('#boost-freeze');
  const shieldBtn = $('#boost-shield');
  const fiftyBtn = $('#boost-fifty');

  if (freezeBtn) {
    freezeBtn.disabled = locked || boostsUsed.freeze || activeBoosts.freeze;
    freezeBtn.classList.toggle('is-active', activeBoosts.freeze);
    freezeBtn.classList.toggle('is-used', boostsUsed.freeze && !activeBoosts.freeze);
  }
  if (shieldBtn) {
    const streakOff = !isStreakBonusEnabled();
    shieldBtn.disabled = locked || boostsUsed.shield || activeBoosts.shield || streakOff;
    shieldBtn.classList.toggle('is-active', activeBoosts.shield);
    shieldBtn.classList.toggle('is-used', boostsUsed.shield && !activeBoosts.shield);
    shieldBtn.title = streakOff
      ? 'Quiz này đã tắt chế độ thưởng chuỗi'
      : 'Bọc bong bóng bảo vệ chuỗi đúng của bạn khỏi 1 lần trả lời sai';
  }
  if (fiftyBtn) {
    const unsupportedType = qType !== 'single';
    fiftyBtn.disabled = locked || boostsUsed.fifty || activeBoosts.fifty || unsupportedType;
    fiftyBtn.classList.toggle('is-active', activeBoosts.fifty);
    fiftyBtn.classList.toggle('is-used', boostsUsed.fifty && !activeBoosts.fifty);
    fiftyBtn.classList.toggle('is-inapplicable', unsupportedType);
    fiftyBtn.title = unsupportedType
      ? 'Chỉ áp dụng cho câu hỏi trắc nghiệm 4 đáp án (không áp dụng cho Đúng/Sai và Chọn nhiều)'
      : 'Chém bay 2 đáp án sai bất kỳ';
  }
}

async function onBoostClick(e) {
  if (!isBoostsEnabled()) return;
  const btn = e.target.closest('.boost-btn[data-boost]');
  if (!btn || btn.disabled || locked) return;
  const boostType = btn.dataset.boost;

  if (boostType === 'freeze') {
    if (boostsUsed.freeze) return;
    boostsUsed.freeze = true;
    activeBoosts.freeze = true;
    frozenElapsedMs = Math.min(TIME_LIMIT_MS, Math.max(0, performance.now() - startedAt));
    stopTimer();
    playBoostSound('freeze');
    const timerBox = timerBoxEl || $('.timer');
    if (timerBox) {
      timerBox.classList.remove('danger');
      timerBox.classList.add('is-frozen');
    }
    fx.frostOn(timerBox);
    const remSec = Math.ceil(Math.max(0, TIME_LIMIT_MS - frozenElapsedMs) / 1000);
    const frozenText = `Đã đóng băng (${remSec}s) · Đúng = trọn 390 điểm`;
    if (timerTextEl) timerTextEl.textContent = frozenText;
    lastTimerLabel = frozenText;
    updateBoostToolbar();
    toast('Đã đóng băng thời gian! Trả lời đúng câu này sẽ nhận trọn 390 điểm.', 'info');
    return;
  }

  if (boostType === 'shield') {
    if (boostsUsed.shield) return;
    boostsUsed.shield = true;
    activeBoosts.shield = true;
    playBoostSound('shield');
    updateStreakHud();
    updateBoostToolbar();
    fx.shieldBurst($('#streak-pill'));
    toast('Khiên giữ chuỗi đã bật! Nếu câu này sai bạn không bị mất chuỗi.', 'info');
    return;
  }

  if (boostType === 'fifty') {
    const q = state.quiz?.questions?.[index];
    if (boostsUsed.fifty || normalizeQuestionType(q?.questionType) !== 'single') return;
    btn.disabled = true;
    const askedIndex = index;
    const askedAttempt = attemptId;
    const isStale = () => !active || locked || index !== askedIndex || attemptId !== askedAttempt;
    try {
      const { removeIndices } = await api(`/api/quizzes/${state.quiz.id}/boost-fifty`, {
        method: 'POST',
        body: { attemptId, questionIndex: index },
      });
      // Đã trả lời hoặc sang câu khác trong lúc chờ: không gạch nhầm đáp án, quyền trợ giúp vẫn còn.
      if (isStale()) return;
      boostsUsed.fifty = true;
      activeBoosts.fifty = true;
      playBoostSound('fifty');
      const optButtons = [...document.querySelectorAll('#q-options .option')];
      const slashed = [];
      (removeIndices || []).forEach((rmIdx, slashOrder) => {
        const targetBtn = optButtons[rmIdx];
        if (!targetBtn) return;
        targetBtn.disabled = true;
        targetBtn.style.setProperty('--slash-delay', `${slashOrder * 110}ms`);
        targetBtn.classList.add('option-slashed');
        slashed.push(targetBtn);
      });
      fx.slashStrike(slashed);
      updateBoostToolbar();
      toast('Đã loại 2 đáp án sai!', 'info');
    } catch (err) {
      if (isStale()) return;
      updateBoostToolbar();
      toast(err.message, 'error');
    }
  }
}

// Hiệu ứng toàn màn hình sau mỗi câu: khiên vừa cứu chuỗi, điểm chuỗi bay lên, pháo hoa ở mốc chuỗi 3 và 5.
const COMBO_MILESTONES = new Set([3, 5]);
function playStreakFx({ correct, streakPts, shieldSaved }) {
  const pill = $('#streak-pill');
  if (shieldSaved) fx.shieldBurst(pill, { saved: true });
  if (!correct || !isStreakBonusEnabled()) return;
  if (streakPts > 0) fx.floatText(`+${streakPts} điểm chuỗi!`, pill);
  if (COMBO_MILESTONES.has(streak)) fx.comboBurst(streak, streakPts);
}

// Bấm đúp vào "Bắt đầu" thì cú thứ hai rơi trúng đáp án vừa hiện: bỏ qua, trừ thao tác bằng bàn phím.
const STRAY_CLICK_MS = 400;
let shownAt = 0;

export function init() {
  startLabel = $('#start-btn').textContent;
  $('#start-btn').addEventListener('click', start);
  $('#change-quiz-intro-btn').addEventListener('click', chooseAnotherQuiz);
  $('#change-quiz-stage-btn').addEventListener('click', chooseAnotherQuiz);
  $('#boost-bar')?.addEventListener('click', onBoostClick);

  $('#open-quiz-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = parseQuizId($('#open-quiz-input').value);
    if (!id) return toast('Đường dẫn hoặc mã quiz không hợp lệ.', 'error');
    const btn = e.submitter;
    setBusy(btn, true, 'Đang mở...');
    try {
      await loadQuiz(id);
      showScreen('play');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(btn, false);
    }
  });

  $('#q-options').addEventListener('click', (e) => {
    if (locked || (e.detail > 0 && performance.now() - shownAt < STRAY_CLICK_MS)) return;
    keyboardPlay = e.detail === 0;
    const submitMultiBtn = e.target.closest('#submit-multi-btn');
    if (submitMultiBtn) {
      if (selectedMulti.size === 0) {
        toast('Hãy chọn ít nhất 1 đáp án trước khi xác nhận!', 'info');
        return;
      }
      const encoded = encodeMultiChoice([...selectedMulti]);
      answer(encoded);
      return;
    }

    const btn = e.target.closest('.option');
    if (!btn || btn.disabled) return;
    const choiceIdx = Number(btn.dataset.choice);
    const q = state.quiz?.questions?.[index];
    const qType = normalizeQuestionType(q?.questionType);

    if (qType === 'multiple') {
      if (selectedMulti.has(choiceIdx)) {
        selectedMulti.delete(choiceIdx);
        btn.classList.remove('picked');
        btn.setAttribute('aria-pressed', 'false');
      } else {
        selectedMulti.add(choiceIdx);
        btn.classList.add('picked');
        btn.setAttribute('aria-pressed', 'true');
      }
      const confirmBtn = $('#submit-multi-btn');
      if (confirmBtn) {
        confirmBtn.disabled = selectedMulti.size === 0;
        confirmBtn.textContent = selectedMulti.size > 0
          ? `Xác nhận đáp án (${selectedMulti.size} lựa chọn) →`
          : 'Chọn tất cả đáp án đúng';
      }
    } else {
      answer(choiceIdx);
    }
  });
}

function chooseAnotherQuiz() {
  clearSelectedQuiz();
  showScreen('play');
  $('#open-quiz-input').focus();
}

export function mount(host) {
  const ws = $('#play-workspace');
  if (ws && host && ws.parentElement !== host) host.append(ws);
}

export function enter(opts = {}) {
  active = true;
  mount(opts.host || $('#screen-play'));
  stopTimer();
  clearTimeout(nextTimer);
  clearTimeout(retryTimer);
  $('#play-stage').hidden = true;
  $('#play-loading').hidden = !opts.loading;
  $('#play-empty').hidden = Boolean(opts.loading || state.quiz);
  $('#play-intro').hidden = Boolean(opts.loading || !state.quiz);
  if (state.quiz && !opts.loading) {
    $('#intro-title').textContent = state.quiz.title;
    $('#intro-count').textContent = state.quiz.questions.length;
    const boostNote = $('#intro-boost-note');
    if (boostNote) boostNote.hidden = !isBoostsEnabled();
    const streakNote = $('#intro-streak-note');
    if (streakNote) streakNote.hidden = !isStreakBonusEnabled();
    document.title = `${state.quiz.title} — MedFai`;
    const unfinished = readLastPlay(state.quiz.id);
    $('#start-btn').textContent = unfinished && !unfinished.completed ? 'Tiếp tục lượt chơi' : startLabel;
    preloadQuestionImage(state.quiz.questions[0]?.imageUrl);
  }
}

export function leave() {
  active = false;
  stopTimer();
  clearTimeout(nextTimer);
  clearTimeout(retryTimer);
  fx.clearFx();
}

function beginStage() {
  $('#play-intro').hidden = true;
  $('#play-stage').hidden = false;
  timerBoxEl = $('.timer');
  timerBarEl = $('#timer-bar');
  timerTextEl = $('#timer-text');
  if ($('#play-workspace')?.closest('#panel-play')) {
    $('#play-stage').scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });
  }
}

// Lượt chơi dở (F5 giữa chừng) thì chơi tiếp đúng câu đang dở với thời gian máy chủ đã tính,
// không mở lượt mới để không chơi lại khi đã biết đáp án.
async function resumeAttempt(saved) {
  try {
    const { attempt } = await api(`/api/quizzes/${state.quiz.id}/attempts/${saved.attemptId}`);
    if (attempt.completed) {
      // Máy chủ đã nhận câu cuối nhưng trang bị tải lại trước khi báo về: xem kết quả thay vì mở lượt mới.
      saveLastPlay({ ...saved, completed: true });
      state.lastPlay = null;
      showScreen('result');
      return true;
    }
    attemptId = attempt.attemptId;
    playId = attemptId;
    index = attempt.currentIndex;
    answers = attempt.answered.map((a) => ({
      choice: a.choice,
      elapsedMs: a.elapsedMs,
      freeze: Boolean(a.freeze),
      shield: Boolean(a.shield),
      fifty: Boolean(a.fifty),
    }));
    boostsUsed = {
      freeze: attempt.answered.some((a) => a.freeze),
      shield: attempt.answered.some((a) => a.shield),
      fifty: attempt.answered.some((a) => a.fifty),
    };
    activeBoosts = { freeze: false, shield: false, fifty: false };
    score = 0;
    streak = 0;
    let shieldRemaining = true;
    attempt.answered.forEach((a, i) => {
      const effectiveMs = a.freeze ? 0 : a.elapsedMs;
      if (a.correct) {
        streak += 1;
        score += pointsFor(true, effectiveMs, state.quiz.questions[i]) + streakBonusFor(streak, isStreakBonusEnabled());
      } else if (a.shield && shieldRemaining) {
        shieldRemaining = false;
      } else {
        streak = 0;
      }
    });
    beginStage();
    renderQuestion(attempt.elapsedMs);
    return true;
  } catch (err) {
    if (err.status === 404) return false;
    throw err;
  }
}

async function start() {
  getAudioContext();
  index = 0;
  answers = [];
  score = 0;
  streak = 0;
  playId = null;
  attemptId = null;
  boostsUsed = { freeze: false, shield: false, fifty: false };
  activeBoosts = { freeze: false, shield: false, fifty: false };
  const btn = $('#start-btn');
  setBusy(btn, true, 'Đang mở...');
  try {
    const saved = readLastPlay(state.quiz.id);
    if (saved && !saved.completed && await resumeAttempt(saved)) return;
    const res = await api(`/api/quizzes/${state.quiz.id}/attempts`, { method: 'POST' });
    attemptId = res.attemptId;
    playId = attemptId;
    saveLastPlay({ quizId: state.quiz.id, attemptId, completed: false, localScore: 0 });
    beginStage();
    renderQuestion();
  } catch (err) {
    toastError(err, () => { if (active) start(); });
  } finally {
    setBusy(btn, false);
  }
}

function renderQuestion(alreadyElapsedMs = 0) {
  const q = state.quiz.questions[index];
  const qType = normalizeQuestionType(q.questionType);
  locked = false;
  selectedMulti.clear();
  activeBoosts = { freeze: false, shield: activeBoosts.shield, fifty: false };
  frozenElapsedMs = 0;
  currentGraceMs = gracePeriodMs(q);
  lastTimerLabel = '';
  lastGraceState = null;
  lastDangerState = null;

  if (!timerBoxEl) timerBoxEl = $('.timer');
  if (!timerBarEl) timerBarEl = $('#timer-bar');
  if (!timerTextEl) timerTextEl = $('#timer-text');
  if (timerBoxEl) timerBoxEl.classList.remove('is-frozen', 'danger', 'grace');
  fx.frostOff();

  const card = $('.question-card');
  if (card) {
    card.classList.remove('card-correct', 'card-wrong');
    card.querySelectorAll('.quiz-fx-layer').forEach((el) => el.remove());
  }

  $('#q-number').textContent = index + 1;
  $('#q-total').textContent = state.quiz.questions.length;
  $('#q-score').textContent = score;
  $('#question-progress-bar').style.transform = `scaleX(${(index + 1) / state.quiz.questions.length})`;
  updateStreakHud();
  updateBoostToolbar();

  const typeBadgeLabels = {
    single: 'Chọn 1 đáp án đúng',
    boolean: 'Đúng hay Sai?',
    multiple: 'Chọn tất cả đáp án đúng',
  };
  $('#q-text').innerHTML = `
    <span class="q-type-pill q-type-${qType}">${typeBadgeLabels[qType]}</span>
    <span class="q-main-text">${escapeHtml(q.question)}</span>
  `;

  const mediaWrap = $('#q-media');
  if (mediaWrap) {
    if (q.imageUrl) {
      const credit = q.imageCredit;
      const creditHtml = credit?.name
        ? `<p class="q-image-credit">Ảnh bởi <a href="${escapeHtml(credit.authorUrl || 'https://unsplash.com/?utm_source=lazifai&utm_medium=referral')}" target="_blank" rel="noopener noreferrer">${escapeHtml(credit.name)}</a> trên <a href="${escapeHtml(credit.unsplashUrl || 'https://unsplash.com/?utm_source=lazifai&utm_medium=referral')}" target="_blank" rel="noopener noreferrer">Unsplash</a></p>`
        : '';
      mediaWrap.innerHTML = `<div class="q-media-frame"><img class="q-question-img" src="${escapeHtml(q.imageUrl)}" alt="Hình minh họa câu ${index + 1}" decoding="async"></div>${creditHtml}`;
      mediaWrap.hidden = false;
      // Ảnh bị xoá trên Unsplash hoặc mạng chặn: ẩn khung ảnh để câu hỏi vẫn chơi bình thường, không hiện icon ảnh vỡ.
      const askedAt = index;
      mediaWrap.querySelector('img')?.addEventListener('error', () => {
        console.warn('[playQuiz] Không tải được ảnh câu', askedAt + 1, q.imageUrl);
        if (index === askedAt) mediaWrap.hidden = true;
      }, { once: true });
    } else {
      mediaWrap.innerHTML = '';
      mediaWrap.hidden = true;
    }
  }

  // Tải trước ảnh câu kế tiếp nếu có để chuyển câu mượt mà.
  preloadQuestionImage(state.quiz.questions[index + 1]?.imageUrl);

  $('#q-feedback').className = 'feedback';
  $('#q-feedback').innerHTML = '';

  const optsWrap = $('#q-options');
  optsWrap.className = `options options-${qType}`;

  if (qType === 'boolean') {
    const boolIcons = ['✓', '✕'];
    optsWrap.innerHTML = q.options.slice(0, 2)
      .map((o, j) => `
        <button type="button" class="option option-boolean ${j === 0 ? 'bool-true' : 'bool-false'}" data-choice="${j}">
          <span class="opt-letter">${boolIcons[j] || LETTERS[j]}</span>
          <span>${escapeHtml(o)}</span>
        </button>`)
      .join('');
  } else if (qType === 'multiple') {
    optsWrap.innerHTML = q.options
      .map((o, j) => `
        <button type="button" class="option option-multiple" data-choice="${j}" aria-pressed="false">
          <span class="opt-letter">${LETTERS[j]}</span>
          <span>${escapeHtml(o)}</span>
        </button>`)
      .join('') + `
      <div class="multi-submit-row">
        <button type="button" class="btn btn-primary btn-xl" id="submit-multi-btn" disabled>Chọn tất cả đáp án đúng</button>
      </div>`;
  } else {
    optsWrap.innerHTML = q.options
      .map((o, j) => `
        <button type="button" class="option" data-choice="${j}">
          <span class="opt-letter">${LETTERS[j]}</span>
          <span>${escapeHtml(o)}</span>
        </button>`)
      .join('');
  }

  if (keyboardPlay) optsWrap.querySelector('.option')?.focus({ preventScroll: true });
  keyboardPlay = false;

  shownAt = performance.now();
  startedAt = shownAt - alreadyElapsedMs;
  tick();
}

function tick() {
  if (activeBoosts.freeze) return;
  const elapsed = performance.now() - startedAt;
  const remaining = Math.max(0, TIME_LIMIT_MS - elapsed);
  const inGrace = elapsed <= currentGraceMs;
  const isDanger = remaining <= DANGER_MS;

  if (timerBarEl) {
    timerBarEl.style.transform = `scaleX(${remaining / TIME_LIMIT_MS})`;
  }

  const ceilSec = Math.ceil(remaining / 1000);
  const nextLabel = inGrace
    ? `${ceilSec}s · Đọc đề (${Math.ceil((currentGraceMs - elapsed) / 1000)}s không trừ điểm)`
    : String(ceilSec);
  if (nextLabel !== lastTimerLabel && timerTextEl) {
    lastTimerLabel = nextLabel;
    timerTextEl.textContent = nextLabel;
  }

  if (timerBoxEl) {
    if (inGrace !== lastGraceState) {
      lastGraceState = inGrace;
      timerBoxEl.classList.toggle('grace', inGrace);
    }
    if (isDanger !== lastDangerState) {
      lastDangerState = isDanger;
      timerBoxEl.classList.toggle('danger', isDanger);
    }
  }

  if (remaining <= 0) {
    const q = state.quiz?.questions?.[index];
    if (normalizeQuestionType(q?.questionType) === 'multiple' && selectedMulti.size > 0) {
      answer(encodeMultiChoice([...selectedMulti]));
    } else {
      answer(null);
    }
    return;
  }
  rafId = requestAnimationFrame(tick);
}

function stopTimer() {
  cancelAnimationFrame(rafId);
  rafId = 0;
}

async function answer(choice) {
  if (locked) return;
  locked = true;
  stopTimer();
  fx.frostOff();
  updateBoostToolbar();

  const elapsedMs = activeBoosts.freeze
    ? Math.round(frozenElapsedMs)
    : Math.min(TIME_LIMIT_MS, Math.round(performance.now() - startedAt));
  const usedFreeze = activeBoosts.freeze;
  const usedShield = activeBoosts.shield;
  const usedFifty = activeBoosts.fifty;

  answers.push({ choice, elapsedMs, freeze: usedFreeze, shield: usedShield, fifty: usedFifty });

  const askedIndex = index;
  const askedQuestion = state.quiz.questions[askedIndex];
  const qType = normalizeQuestionType(askedQuestion.questionType);

  const buttons = [...document.querySelectorAll('#q-options .option')];
  buttons.forEach((b) => { b.disabled = true; });
  const multiBtn = $('#submit-multi-btn');
  if (multiBtn) multiBtn.hidden = true;

  if (choice !== null && qType !== 'multiple') {
    buttons[choice]?.classList.add('picked');
  }

  submitAnswer({
    choice,
    elapsedMs,
    usedFreeze,
    usedShield,
    usedFifty,
    askedIndex,
    askedQuestion,
    qType,
    buttons,
  });
}

// Lỗi mạng hoặc máy chủ tạm lỗi (5xx) thì gửi lại; lỗi 4xx là lượt chơi không hợp lệ, gửi lại vô ích.
const isRetryable = (err) => !err.status || err.status >= 500;

async function submitAnswer(ctx, attempt = 0) {
  const { choice, askedIndex, usedFreeze, usedShield, usedFifty } = ctx;
  const feedback = $('#q-feedback');
  let res;
  try {
    res = await api(`/api/quizzes/${state.quiz.id}/check`, {
      method: 'POST',
      body: {
        attemptId,
        questionIndex: askedIndex,
        choice,
        freeze: usedFreeze || undefined,
        shield: usedShield || undefined,
        fifty: usedFifty || undefined,
      },
    });
  } catch (err) {
    if (askedIndex !== index || !active) return;
    if (isRetryable(err) && attempt < RETRY_DELAYS_MS.length) {
      feedback.className = 'feedback';
      feedback.textContent = 'Mạng chập chờn, đang gửi lại đáp án...';
      retryTimer = setTimeout(() => submitAnswer(ctx, attempt + 1), RETRY_DELAYS_MS[attempt]);
      return;
    }
    // Không tự sang câu: câu này chưa được máy chủ ghi nhận, sang câu sau sẽ hỏng cả lượt chơi.
    feedback.className = 'feedback bad feedback-reveal';
    feedback.innerHTML = `${escapeHtml(err.message)} <button type="button" class="btn btn-primary btn-small" id="retry-answer-btn">Thử lại</button>`;
    $('#retry-answer-btn').addEventListener('click', () => {
      feedback.className = 'feedback';
      feedback.textContent = 'Đang gửi lại đáp án...';
      submitAnswer(ctx, RETRY_DELAYS_MS.length);
    }, { once: true });
    return;
  }
  if (askedIndex !== index || !active) return;
  showAnswerResult(ctx, res);
}

function showAnswerResult({ choice, elapsedMs, usedFreeze, usedShield, askedIndex, askedQuestion, qType, buttons }, res) {
  const feedback = $('#q-feedback');
  const correctIndices = decodeMultiChoice(res.correctIndices ?? res.correctIndex);
  // Giữ đáp án máy chủ trả về sau khi đã trả lời để màn tổng kết có "Xem đáp án".
  if (answers[askedIndex]) {
    Object.assign(answers[askedIndex], { correct: Boolean(res.correct), correctIndices, explanation: res.explanation || '' });
  }
  correctIndices.forEach((cIdx) => {
    buttons[cIdx]?.classList.add('correct');
  });

  if (choice !== null && !res.correct) {
    const pickedIndices = qType === 'multiple' ? decodeMultiChoice(choice) : [choice];
    pickedIndices.forEach((pIdx) => {
      if (!correctIndices.includes(pIdx)) buttons[pIdx]?.classList.add('wrong');
    });
  }

  playAnswerSound(Boolean(res.correct));
  triggerCardFeedbackVisual(Boolean(res.correct));

  let shieldSaved = false;
  if (res.correct) {
    streak += 1;
    // Khi trả lời đúng mà đang bọc khiên giữ chuỗi từ trước và chưa gửi tiêu thụ lên server, hoặc dùng ở câu này:
    if (usedShield) activeBoosts.shield = false;
  } else if (usedShield) {
    shieldSaved = true;
    activeBoosts.shield = false;
  } else {
    streak = 0;
  }

  const effectiveMs = usedFreeze ? 0 : elapsedMs;
  const basePts = pointsFor(res.correct, effectiveMs, askedQuestion);
  const streakPts = res.correct ? streakBonusFor(streak, isStreakBonusEnabled()) : 0;
  const pts = basePts + streakPts;
  score += pts;

  $('#q-score').textContent = score;
  updateStreakHud({ shieldSaved });
  playStreakFx({ correct: Boolean(res.correct), streakPts, shieldSaved });
  feedback.className = `feedback ${res.correct ? 'good' : 'bad'} feedback-reveal`;

  const correctLabels = qType === 'boolean'
    ? correctIndices.map((i) => askedQuestion.options[i] || (i === 0 ? 'Đúng' : 'Sai')).join(', ')
    : correctIndices.map((i) => LETTERS[i]).join(', ');

  const bonusNotes = [];
  if (res.correct && usedFreeze) bonusNotes.push('Đóng băng giờ');
  if (res.correct && streakPts > 0) bonusNotes.push(`Chuỗi ${streak} (+${streakPts}đ)`);
  const bonusSuffix = bonusNotes.length ? ` (${bonusNotes.join(' · ')})` : '';

  const head = res.correct
    ? `Chính xác! +${pts} điểm${bonusSuffix}`
    : choice === null
      ? `Hết giờ! Đáp án đúng là ${correctLabels}.${shieldSaved ? ' (Đã giữ chuỗi!)' : ''}`
      : `Chưa đúng rồi! Đáp án đúng là ${correctLabels}.${shieldSaved ? ' (Đã giữ chuỗi!)' : ''}`;
  feedback.innerHTML = `${escapeHtml(head)}${res.explanation ? `<small>${escapeHtml(res.explanation)}</small>` : ''}`;

  const finished = askedIndex === state.quiz.questions.length - 1;
  saveLastPlay({ quizId: state.quiz.id, attemptId, completed: finished, localScore: score });

  nextTimer = setTimeout(() => {
    if (!active) return;
    index += 1;
    if (index < state.quiz.questions.length) {
      renderQuestion();
    } else {
      state.lastPlay = { quizId: state.quiz.id, playId, attemptId, answers: [...answers], localScore: score };
      showScreen('result');
    }
  }, NEXT_DELAY_MS);
}
=======
// Màn 2: chơi quiz — hỗ trợ 3 dạng câu hỏi (single, boolean, multiple), thưởng chuỗi trả lời đúng (Streak >= 3) và 3 quyền trợ giúp (Boost).
import {
  $, state, api, toast, toastError, escapeHtml, loadQuiz, clearSelectedQuiz, showScreen, parseQuizId, setBusy,
  saveLastPlay, readLastPlay,
} from './app.js';
import { isSoundOn } from './celebrate.js';
import * as fx from './fx.js';

const TIME_LIMIT_MS = 30_000;
const MIN_GRACE_MS = 1_000;
const MAX_GRACE_MS = 4_000;
const CHARS_PER_GRACE_SECOND = 80;
const STREAK_MIN_COUNT = 3;
const STREAK_BONUS_STEP = 30;
const DANGER_MS = 5_000;
// Phải khớp NEXT_QUESTION_DELAY_MS trong backend/quizRules.js: máy chủ chỉ tính giờ câu sau khi hết khoảng này.
const NEXT_DELAY_MS = 1_800;
// Mất mạng khi gửi đáp án: tự gửi lại 2 lần (máy chủ không ghi trùng), sau đó mới hiện nút "Thử lại".
const RETRY_DELAYS_MS = [700, 1_800];
const LETTERS = ['A', 'B', 'C', 'D'];
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

let index = 0;
let active = false;
let answers = [];
let score = 0;
let streak = 0;
let startedAt = 0;
let currentGraceMs = MIN_GRACE_MS;
let rafId = 0;
let locked = false;
let nextTimer = 0;
let playId = null;
let attemptId = null;
let retryTimer = 0;
let audioCtx = null;
let selectedMulti = new Set();
let startLabel = '';
let keyboardPlay = false;   // câu vừa rồi trả lời bằng bàn phím: sang câu mới thì đưa focus vào đáp án đầu
let boostsUsed = { freeze: false, shield: false, fifty: false };
let activeBoosts = { freeze: false, shield: false, fifty: false };
let frozenElapsedMs = 0;

// Tham chiếu DOM bộ đếm giờ được cache theo mỗi câu để vòng rAF 60fps không phải querySelector hay ghi lại text/class dư thừa.
let timerBoxEl = null;
let timerBarEl = null;
let timerTextEl = null;
let lastTimerLabel = '';
let lastGraceState = null;
let lastDangerState = null;

// ---------- Hỗ trợ mã hóa/giải mã câu hỏi nhiều đáp án ----------

export function normalizeQuestionType(rawType) {
  const t = String(rawType || 'single').trim().toLowerCase();
  if (t === 'boolean' || t === 'true_false' || t === 'true-false') return 'boolean';
  if (t === 'multiple' || t === 'multi') return 'multiple';
  return 'single';
}

export function encodeMultiChoice(indices) {
  if (!Array.isArray(indices) || indices.length === 0) return -1;
  const mask = indices.reduce((acc, idx) => acc | (1 << Number(idx)), 0);
  return 100 + mask;
}

export function decodeMultiChoice(encodedOrArray, singleFallback = 0) {
  if (Array.isArray(encodedOrArray)) return encodedOrArray.map(Number);
  const num = Number(encodedOrArray);
  if (Number.isInteger(num) && num >= 100) {
    const mask = num - 100;
    const res = [];
    for (let i = 0; i < 4; i += 1) {
      if (mask & (1 << i)) res.push(i);
    }
    return res;
  }
  return Number.isInteger(num) && num >= 0 ? [num] : [singleFallback];
}

// ---------- Bộ tổng hợp âm thanh 8-bit / Meme & Boost bằng Web Audio API ----------

function getAudioContext() {
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) audioCtx = new AudioContextClass();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playBoostSound(type) {
  if (!isSoundOn()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (type === 'freeze') {
      [1046.5, 1318.51, 1567.98].forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now + idx * 0.055);
        gain.gain.setValueAtTime(0.14, now + idx * 0.055);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.25);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.055);
        osc.stop(now + idx * 0.055 + 0.26);
      });
    } else if (type === 'shield') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.22);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.29);
    } else if (type === 'fifty') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(920, now);
      osc.frequency.exponentialRampToValueAtTime(140, now + 0.19);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.22);
    }
  } catch {
    // Bỏ qua nếu trình duyệt chặn phát âm thanh
  }
}

function playAnswerSound(isCorrect) {
  if (!isSoundOn()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (isCorrect) {
      const variant = Math.floor(Math.random() * 3);
      if (variant === 0) {
        const notes = [
          { f: 987.77, t: 0, d: 0.08, type: 'square' },
          { f: 1318.51, t: 0.08, d: 0.32, type: 'square' },
          { f: 1975.53, t: 0.22, d: 0.25, type: 'triangle' },
        ];
        notes.forEach(({ f, t, d, type }) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = type;
          osc.frequency.setValueAtTime(f, now + t);
          gain.gain.setValueAtTime(0.14, now + t);
          gain.gain.exponentialRampToValueAtTime(0.001, now + t + d);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + t);
          osc.stop(now + t + d + 0.02);
        });
      } else if (variant === 1) {
        const freqs = [523.25, 659.25, 783.99, 1046.5];
        freqs.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          const start = now + idx * 0.065;
          const dur = idx === freqs.length - 1 ? 0.35 : 0.1;
          osc.frequency.setValueAtTime(f, start);
          gain.gain.setValueAtTime(0.18, start);
          gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(start);
          osc.stop(start + dur + 0.02);
        });
      } else {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(320, now);
        osc.frequency.exponentialRampToValueAtTime(1200, now + 0.18);
        osc.frequency.setValueAtTime(1567.98, now + 0.19);
        gain.gain.setValueAtTime(0.22, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.46);
      }
    } else {
      const variant = Math.floor(Math.random() * 3);
      if (variant === 0) {
        const steps = [
          { fStart: 392.0, fEnd: 370.0, t: 0, d: 0.22 },
          { fStart: 369.99, fEnd: 349.23, t: 0.24, d: 0.22 },
          { fStart: 349.23, fEnd: 329.63, t: 0.48, d: 0.22 },
          { fStart: 329.63, fEnd: 233.08, t: 0.72, d: 0.55 },
        ];
        steps.forEach(({ fStart, fEnd, t, d }) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(fStart, now + t);
          osc.frequency.linearRampToValueAtTime(fEnd, now + t + d);
          gain.gain.setValueAtTime(0.13, now + t);
          gain.gain.exponentialRampToValueAtTime(0.001, now + t + d);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + t);
          osc.stop(now + t + d + 0.02);
        });
      } else if (variant === 1) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(620, now);
        osc.frequency.exponentialRampToValueAtTime(95, now + 0.38);
        gain.gain.setValueAtTime(0.16, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.44);
      } else {
        [0, 0.18].forEach((offset, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'square';
          const freq = idx === 0 ? 165 : 125;
          const dur = idx === 0 ? 0.14 : 0.34;
          osc.frequency.setValueAtTime(freq, now + offset);
          gain.gain.setValueAtTime(0.14, now + offset);
          gain.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + offset);
          osc.stop(now + offset + dur + 0.02);
        });
      }
    }
  } catch {
    // Bỏ qua nếu trình duyệt chặn tự động phát âm thanh
  }
}

function triggerCardFeedbackVisual(isCorrect) {
  const card = $('.question-card');
  if (!card) return;

  card.classList.remove('card-correct', 'card-wrong');
  void card.offsetWidth;
  card.classList.add(isCorrect ? 'card-correct' : 'card-wrong');

  if (reduceMotion.matches) return;

  card.querySelectorAll('.quiz-fx-layer').forEach((el) => el.remove());

  const layer = document.createElement('div');
  layer.className = 'quiz-fx-layer';
  layer.setAttribute('aria-hidden', 'true');
  const frag = document.createDocumentFragment();

  if (isCorrect) {
    const toneClasses = ['confetti-c1', 'confetti-c2', 'confetti-c3', 'confetti-c4'];
    const total = window.innerWidth < 640 ? 14 : 18;
    for (let i = 0; i < total; i += 1) {
      const p = document.createElement('span');
      p.className = `confetti-bit ${toneClasses[i % toneClasses.length]}`;
      const angle = (Math.PI * 2 * i) / total + (Math.random() - 0.5) * 0.35;
      const dist = 60 + Math.random() * 105;
      const tx = Math.cos(angle) * dist;
      const ty = Math.sin(angle) * dist - 30;
      const rot = (Math.random() - 0.5) * 420;
      p.style.setProperty('--tx', `${tx.toFixed(1)}px`);
      p.style.setProperty('--ty', `${ty.toFixed(1)}px`);
      p.style.setProperty('--rot', `${rot.toFixed(0)}deg`);
      frag.appendChild(p);
    }
  } else {
    for (let idx = 0; idx < 6; idx += 1) {
      const p = document.createElement('span');
      p.className = 'wrong-spark';
      const angle = (Math.PI * 2 * idx) / 6 + (Math.random() - 0.5) * 0.3;
      const dist = 42 + Math.random() * 48;
      const tx = Math.cos(angle) * dist;
      const ty = Math.sin(angle) * dist - 18;
      p.style.setProperty('--tx', `${tx.toFixed(1)}px`);
      p.style.setProperty('--ty', `${ty.toFixed(1)}px`);
      p.style.setProperty('--rot', `${Math.round((Math.random() - 0.5) * 260)}deg`);
      frag.appendChild(p);
    }
  }

  layer.appendChild(frag);
  card.appendChild(layer);
  setTimeout(() => layer.remove(), 1000);
}

// Tải trước ảnh của câu kế tiếp vào bộ nhớ đệm trình duyệt để sang câu mới hiện ngay không bị giật khung.
function preloadQuestionImage(url) {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) return;
  const img = new Image();
  img.decoding = 'async';
  img.src = cleanUrl;
}

// Phải khớp công thức trên máy chủ (backend/quizRules.js → gracePeriodMs, pointsFor, streakBonusFor).
export function gracePeriodMs(question) {
  if (!question) return MIN_GRACE_MS;
  const qText = typeof question === 'string' ? question : String(question?.question || '');
  const optLen = Array.isArray(question?.options)
    ? question.options.reduce((sum, o) => sum + String(o || '').length, 0)
    : 0;
  const totalChars = qText.length + optLen;
  const seconds = Math.ceil(totalChars / CHARS_PER_GRACE_SECOND);
  return Math.min(MAX_GRACE_MS, Math.max(MIN_GRACE_MS, seconds * 1_000));
}

export function pointsFor(isCorrect, elapsedMs, question) {
  if (!isCorrect) return 0;
  const clampedMs = Math.min(TIME_LIMIT_MS, Math.max(0, Number(elapsedMs) || 0));
  const graceMs = gracePeriodMs(question);
  const effectiveMs = clampedMs <= graceMs
    ? 1_000
    : 1_000 + ((clampedMs - graceMs) / (TIME_LIMIT_MS - graceMs)) * (TIME_LIMIT_MS - 1_000);
  const remainingSeconds = Math.floor(Math.max(0, TIME_LIMIT_MS - effectiveMs) / 1000);
  return 100 + remainingSeconds * 10;
}

export function streakBonusFor(currentStreak, enabled = true) {
  if (!enabled) return 0;
  const count = Number(currentStreak) || 0;
  if (count < STREAK_MIN_COUNT) return 0;
  return (count - STREAK_MIN_COUNT + 1) * STREAK_BONUS_STEP;
}

function isStreakBonusEnabled() {
  return state.quiz?.streakBonus !== false;
}

function isBoostsEnabled() {
  return state.quiz?.boostsEnabled !== false;
}

function updateStreakHud(options = {}) {
  const pill = $('#streak-pill');
  const countEl = $('#q-streak');
  const bonusEl = $('#q-streak-bonus');
  if (!pill || !countEl) return;

  const enabled = isStreakBonusEnabled();
  pill.hidden = !enabled;
  countEl.textContent = String(streak);

  const bonus = streakBonusFor(streak, enabled);
  if (bonusEl) {
    bonusEl.hidden = bonus <= 0;
    if (bonus > 0) bonusEl.textContent = `+${bonus}`;
  }

  pill.classList.toggle('is-hot', streak >= STREAK_MIN_COUNT);
  pill.classList.toggle('is-shielded', activeBoosts.shield);

  if (options.shieldSaved) {
    pill.classList.remove('shield-pop-save');
    void pill.offsetWidth;
    pill.classList.add('shield-pop-save');
    setTimeout(() => pill.classList.remove('shield-pop-save'), 800);
  }
}

function updateBoostToolbar() {
  const bar = $('#boost-bar');
  const enabled = isBoostsEnabled();
  if (bar) bar.hidden = !enabled;
  if (!enabled) return;

  const q = state.quiz?.questions?.[index];
  const qType = normalizeQuestionType(q?.questionType);
  const freezeBtn = $('#boost-freeze');
  const shieldBtn = $('#boost-shield');
  const fiftyBtn = $('#boost-fifty');

  if (freezeBtn) {
    freezeBtn.disabled = locked || boostsUsed.freeze || activeBoosts.freeze;
    freezeBtn.classList.toggle('is-active', activeBoosts.freeze);
    freezeBtn.classList.toggle('is-used', boostsUsed.freeze && !activeBoosts.freeze);
  }
  if (shieldBtn) {
    const streakOff = !isStreakBonusEnabled();
    shieldBtn.disabled = locked || boostsUsed.shield || activeBoosts.shield || streakOff;
    shieldBtn.classList.toggle('is-active', activeBoosts.shield);
    shieldBtn.classList.toggle('is-used', boostsUsed.shield && !activeBoosts.shield);
    shieldBtn.title = streakOff
      ? 'Quiz này đã tắt chế độ thưởng chuỗi'
      : 'Bọc bong bóng bảo vệ chuỗi đúng của bạn khỏi 1 lần trả lời sai';
  }
  if (fiftyBtn) {
    const unsupportedType = qType !== 'single';
    fiftyBtn.disabled = locked || boostsUsed.fifty || activeBoosts.fifty || unsupportedType;
    fiftyBtn.classList.toggle('is-active', activeBoosts.fifty);
    fiftyBtn.classList.toggle('is-used', boostsUsed.fifty && !activeBoosts.fifty);
    fiftyBtn.classList.toggle('is-inapplicable', unsupportedType);
    fiftyBtn.title = unsupportedType
      ? 'Chỉ áp dụng cho câu hỏi trắc nghiệm 4 đáp án (không áp dụng cho Đúng/Sai và Chọn nhiều)'
      : 'Chém bay 2 đáp án sai bất kỳ';
  }
}

async function onBoostClick(e) {
  if (!isBoostsEnabled()) return;
  const btn = e.target.closest('.boost-btn[data-boost]');
  if (!btn || btn.disabled || locked) return;
  const boostType = btn.dataset.boost;

  if (boostType === 'freeze') {
    if (boostsUsed.freeze) return;
    boostsUsed.freeze = true;
    activeBoosts.freeze = true;
    frozenElapsedMs = Math.min(TIME_LIMIT_MS, Math.max(0, performance.now() - startedAt));
    stopTimer();
    playBoostSound('freeze');
    const timerBox = timerBoxEl || $('.timer');
    if (timerBox) {
      timerBox.classList.remove('danger');
      timerBox.classList.add('is-frozen');
    }
    fx.frostOn(timerBox);
    const remSec = Math.ceil(Math.max(0, TIME_LIMIT_MS - frozenElapsedMs) / 1000);
    const frozenText = `Đã đóng băng (${remSec}s) · Đúng = trọn 390 điểm`;
    if (timerTextEl) timerTextEl.textContent = frozenText;
    lastTimerLabel = frozenText;
    updateBoostToolbar();
    toast('Đã đóng băng thời gian! Trả lời đúng câu này sẽ nhận trọn 390 điểm.', 'info');
    return;
  }

  if (boostType === 'shield') {
    if (boostsUsed.shield) return;
    boostsUsed.shield = true;
    activeBoosts.shield = true;
    playBoostSound('shield');
    updateStreakHud();
    updateBoostToolbar();
    fx.shieldBurst($('#streak-pill'));
    toast('Khiên giữ chuỗi đã bật! Nếu câu này sai bạn không bị mất chuỗi.', 'info');
    return;
  }

  if (boostType === 'fifty') {
    const q = state.quiz?.questions?.[index];
    if (boostsUsed.fifty || normalizeQuestionType(q?.questionType) !== 'single') return;
    btn.disabled = true;
    const askedIndex = index;
    const askedAttempt = attemptId;
    const isStale = () => !active || locked || index !== askedIndex || attemptId !== askedAttempt;
    try {
      const { removeIndices } = await api(`/api/quizzes/${state.quiz.id}/boost-fifty`, {
        method: 'POST',
        body: { attemptId, questionIndex: index },
      });
      // Đã trả lời hoặc sang câu khác trong lúc chờ: không gạch nhầm đáp án, quyền trợ giúp vẫn còn.
      if (isStale()) return;
      boostsUsed.fifty = true;
      activeBoosts.fifty = true;
      playBoostSound('fifty');
      const optButtons = [...document.querySelectorAll('#q-options .option')];
      const slashed = [];
      (removeIndices || []).forEach((rmIdx, slashOrder) => {
        const targetBtn = optButtons[rmIdx];
        if (!targetBtn) return;
        targetBtn.disabled = true;
        targetBtn.style.setProperty('--slash-delay', `${slashOrder * 110}ms`);
        targetBtn.classList.add('option-slashed');
        slashed.push(targetBtn);
      });
      fx.slashStrike(slashed);
      updateBoostToolbar();
      toast('Đã loại 2 đáp án sai!', 'info');
    } catch (err) {
      if (isStale()) return;
      updateBoostToolbar();
      toast(err.message, 'error');
    }
  }
}

// Hiệu ứng toàn màn hình sau mỗi câu: khiên vừa cứu chuỗi, điểm chuỗi bay lên, pháo hoa ở mốc chuỗi 3 và 5.
const COMBO_MILESTONES = new Set([3, 5]);
function playStreakFx({ correct, streakPts, shieldSaved }) {
  const pill = $('#streak-pill');
  if (shieldSaved) fx.shieldBurst(pill, { saved: true });
  if (!correct || !isStreakBonusEnabled()) return;
  if (streakPts > 0) fx.floatText(`+${streakPts} điểm chuỗi!`, pill);
  if (COMBO_MILESTONES.has(streak)) fx.comboBurst(streak, streakPts);
}

// Bấm đúp vào "Bắt đầu" thì cú thứ hai rơi trúng đáp án vừa hiện: bỏ qua, trừ thao tác bằng bàn phím.
const STRAY_CLICK_MS = 400;
let shownAt = 0;

export function init() {
  startLabel = $('#start-btn').textContent;
  $('#start-btn').addEventListener('click', start);
  $('#change-quiz-intro-btn').addEventListener('click', chooseAnotherQuiz);
  $('#change-quiz-stage-btn').addEventListener('click', chooseAnotherQuiz);
  $('#boost-bar')?.addEventListener('click', onBoostClick);

  $('#open-quiz-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = parseQuizId($('#open-quiz-input').value);
    if (!id) return toast('Đường dẫn hoặc mã quiz không hợp lệ.', 'error');
    const btn = e.submitter;
    setBusy(btn, true, 'Đang mở...');
    try {
      await loadQuiz(id);
      showScreen('play');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(btn, false);
    }
  });

  $('#q-options').addEventListener('click', (e) => {
    if (locked || (e.detail > 0 && performance.now() - shownAt < STRAY_CLICK_MS)) return;
    keyboardPlay = e.detail === 0;
    const submitMultiBtn = e.target.closest('#submit-multi-btn');
    if (submitMultiBtn) {
      if (selectedMulti.size === 0) {
        toast('Hãy chọn ít nhất 1 đáp án trước khi xác nhận!', 'info');
        return;
      }
      const encoded = encodeMultiChoice([...selectedMulti]);
      answer(encoded);
      return;
    }

    const btn = e.target.closest('.option');
    if (!btn || btn.disabled) return;
    const choiceIdx = Number(btn.dataset.choice);
    const q = state.quiz?.questions?.[index];
    const qType = normalizeQuestionType(q?.questionType);

    if (qType === 'multiple') {
      if (selectedMulti.has(choiceIdx)) {
        selectedMulti.delete(choiceIdx);
        btn.classList.remove('picked');
        btn.setAttribute('aria-pressed', 'false');
      } else {
        selectedMulti.add(choiceIdx);
        btn.classList.add('picked');
        btn.setAttribute('aria-pressed', 'true');
      }
      const confirmBtn = $('#submit-multi-btn');
      if (confirmBtn) {
        confirmBtn.disabled = selectedMulti.size === 0;
        confirmBtn.textContent = selectedMulti.size > 0
          ? `Xác nhận đáp án (${selectedMulti.size} lựa chọn) →`
          : 'Chọn tất cả đáp án đúng';
      }
    } else {
      answer(choiceIdx);
    }
  });
}

function chooseAnotherQuiz() {
  clearSelectedQuiz();
  showScreen('play');
  $('#open-quiz-input').focus();
}

export function mount(host) {
  const ws = $('#play-workspace');
  if (ws && host && ws.parentElement !== host) host.append(ws);
}

export function enter(opts = {}) {
  active = true;
  mount(opts.host || $('#screen-play'));
  stopTimer();
  clearTimeout(nextTimer);
  clearTimeout(retryTimer);
  $('#play-stage').hidden = true;
  $('#play-loading').hidden = !opts.loading;
  $('#play-empty').hidden = Boolean(opts.loading || state.quiz);
  $('#play-intro').hidden = Boolean(opts.loading || !state.quiz);
  if (state.quiz && !opts.loading) {
    $('#intro-title').textContent = state.quiz.title;
    $('#intro-count').textContent = state.quiz.questions.length;
    const boostNote = $('#intro-boost-note');
    if (boostNote) boostNote.hidden = !isBoostsEnabled();
    const streakNote = $('#intro-streak-note');
    if (streakNote) streakNote.hidden = !isStreakBonusEnabled();
    document.title = `${state.quiz.title} — MedFai`;
    const unfinished = readLastPlay(state.quiz.id);
    $('#start-btn').textContent = unfinished && !unfinished.completed ? 'Tiếp tục lượt chơi' : startLabel;
    preloadQuestionImage(state.quiz.questions[0]?.imageUrl);
  }
}

export function leave() {
  active = false;
  stopTimer();
  clearTimeout(nextTimer);
  clearTimeout(retryTimer);
  fx.clearFx();
}

function beginStage() {
  $('#play-intro').hidden = true;
  $('#play-stage').hidden = false;
  timerBoxEl = $('.timer');
  timerBarEl = $('#timer-bar');
  timerTextEl = $('#timer-text');
  if ($('#play-workspace')?.closest('#panel-play')) {
    $('#play-stage').scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });
  }
}

// Lượt chơi dở (F5 giữa chừng) thì chơi tiếp đúng câu đang dở với thời gian máy chủ đã tính,
// không mở lượt mới để không chơi lại khi đã biết đáp án.
async function resumeAttempt(saved) {
  try {
    const { attempt } = await api(`/api/quizzes/${state.quiz.id}/attempts/${saved.attemptId}`);
    if (attempt.completed) {
      // Máy chủ đã nhận câu cuối nhưng trang bị tải lại trước khi báo về: xem kết quả thay vì mở lượt mới.
      saveLastPlay({ ...saved, completed: true });
      state.lastPlay = null;
      showScreen('result');
      return true;
    }
    attemptId = attempt.attemptId;
    playId = attemptId;
    index = attempt.currentIndex;
    answers = attempt.answered.map((a) => ({
      choice: a.choice,
      elapsedMs: a.elapsedMs,
      freeze: Boolean(a.freeze),
      shield: Boolean(a.shield),
      fifty: Boolean(a.fifty),
    }));
    boostsUsed = {
      freeze: attempt.answered.some((a) => a.freeze),
      shield: attempt.answered.some((a) => a.shield),
      fifty: attempt.answered.some((a) => a.fifty),
    };
    activeBoosts = { freeze: false, shield: false, fifty: false };
    score = 0;
    streak = 0;
    let shieldRemaining = true;
    attempt.answered.forEach((a, i) => {
      const effectiveMs = a.freeze ? 0 : a.elapsedMs;
      if (a.correct) {
        streak += 1;
        score += pointsFor(true, effectiveMs, state.quiz.questions[i]) + streakBonusFor(streak, isStreakBonusEnabled());
      } else if (a.shield && shieldRemaining) {
        shieldRemaining = false;
      } else {
        streak = 0;
      }
    });
    beginStage();
    renderQuestion(attempt.elapsedMs);
    return true;
  } catch (err) {
    if (err.status === 404) return false;
    throw err;
  }
}

async function start() {
  getAudioContext();
  index = 0;
  answers = [];
  score = 0;
  streak = 0;
  playId = null;
  attemptId = null;
  boostsUsed = { freeze: false, shield: false, fifty: false };
  activeBoosts = { freeze: false, shield: false, fifty: false };
  const btn = $('#start-btn');
  setBusy(btn, true, 'Đang mở...');
  try {
    const saved = readLastPlay(state.quiz.id);
    if (saved && !saved.completed && await resumeAttempt(saved)) return;
    const res = await api(`/api/quizzes/${state.quiz.id}/attempts`, { method: 'POST' });
    attemptId = res.attemptId;
    playId = attemptId;
    saveLastPlay({ quizId: state.quiz.id, attemptId, completed: false, localScore: 0 });
    beginStage();
    renderQuestion();
  } catch (err) {
    toastError(err, () => { if (active) start(); });
  } finally {
    setBusy(btn, false);
  }
}

function renderQuestion(alreadyElapsedMs = 0) {
  const q = state.quiz.questions[index];
  const qType = normalizeQuestionType(q.questionType);
  locked = false;
  selectedMulti.clear();
  activeBoosts = { freeze: false, shield: activeBoosts.shield, fifty: false };
  frozenElapsedMs = 0;
  currentGraceMs = gracePeriodMs(q);
  lastTimerLabel = '';
  lastGraceState = null;
  lastDangerState = null;

  if (!timerBoxEl) timerBoxEl = $('.timer');
  if (!timerBarEl) timerBarEl = $('#timer-bar');
  if (!timerTextEl) timerTextEl = $('#timer-text');
  if (timerBoxEl) timerBoxEl.classList.remove('is-frozen', 'danger', 'grace');
  fx.frostOff();

  const card = $('.question-card');
  if (card) {
    card.classList.remove('card-correct', 'card-wrong');
    card.querySelectorAll('.quiz-fx-layer').forEach((el) => el.remove());
  }

  $('#q-number').textContent = index + 1;
  $('#q-total').textContent = state.quiz.questions.length;
  $('#q-score').textContent = score;
  $('#question-progress-bar').style.transform = `scaleX(${(index + 1) / state.quiz.questions.length})`;
  updateStreakHud();
  updateBoostToolbar();

  const typeBadgeLabels = {
    single: 'Chọn 1 đáp án đúng',
    boolean: 'Đúng hay Sai?',
    multiple: 'Chọn tất cả đáp án đúng',
  };
  $('#q-text').innerHTML = `
    <span class="q-type-pill q-type-${qType}">${typeBadgeLabels[qType]}</span>
    <span class="q-main-text">${escapeHtml(q.question)}</span>
  `;

  const mediaWrap = $('#q-media');
  if (mediaWrap) {
    if (q.imageUrl) {
      const credit = q.imageCredit;
      const creditHtml = credit?.name
        ? `<p class="q-image-credit">Ảnh bởi <a href="${escapeHtml(credit.authorUrl || 'https://unsplash.com/?utm_source=lazifai&utm_medium=referral')}" target="_blank" rel="noopener noreferrer">${escapeHtml(credit.name)}</a> trên <a href="${escapeHtml(credit.unsplashUrl || 'https://unsplash.com/?utm_source=lazifai&utm_medium=referral')}" target="_blank" rel="noopener noreferrer">Unsplash</a></p>`
        : '';
      mediaWrap.innerHTML = `<div class="q-media-frame"><img class="q-question-img" src="${escapeHtml(q.imageUrl)}" alt="Hình minh họa câu ${index + 1}" decoding="async"></div>${creditHtml}`;
      mediaWrap.hidden = false;
      // Ảnh bị xoá trên Unsplash hoặc mạng chặn: ẩn khung ảnh để câu hỏi vẫn chơi bình thường, không hiện icon ảnh vỡ.
      const askedAt = index;
      mediaWrap.querySelector('img')?.addEventListener('error', () => {
        console.warn('[playQuiz] Không tải được ảnh câu', askedAt + 1, q.imageUrl);
        if (index === askedAt) mediaWrap.hidden = true;
      }, { once: true });
    } else {
      mediaWrap.innerHTML = '';
      mediaWrap.hidden = true;
    }
  }

  // Tải trước ảnh câu kế tiếp nếu có để chuyển câu mượt mà.
  preloadQuestionImage(state.quiz.questions[index + 1]?.imageUrl);

  $('#q-feedback').className = 'feedback';
  $('#q-feedback').innerHTML = '';

  const optsWrap = $('#q-options');
  optsWrap.className = `options options-${qType}`;

  if (qType === 'boolean') {
    const boolIcons = ['✓', '✕'];
    optsWrap.innerHTML = q.options.slice(0, 2)
      .map((o, j) => `
        <button type="button" class="option option-boolean ${j === 0 ? 'bool-true' : 'bool-false'}" data-choice="${j}">
          <span class="opt-letter">${boolIcons[j] || LETTERS[j]}</span>
          <span>${escapeHtml(o)}</span>
        </button>`)
      .join('');
  } else if (qType === 'multiple') {
    optsWrap.innerHTML = q.options
      .map((o, j) => `
        <button type="button" class="option option-multiple" data-choice="${j}" aria-pressed="false">
          <span class="opt-letter">${LETTERS[j]}</span>
          <span>${escapeHtml(o)}</span>
        </button>`)
      .join('') + `
      <div class="multi-submit-row">
        <button type="button" class="btn btn-primary btn-xl" id="submit-multi-btn" disabled>Chọn tất cả đáp án đúng</button>
      </div>`;
  } else {
    optsWrap.innerHTML = q.options
      .map((o, j) => `
        <button type="button" class="option" data-choice="${j}">
          <span class="opt-letter">${LETTERS[j]}</span>
          <span>${escapeHtml(o)}</span>
        </button>`)
      .join('');
  }

  if (keyboardPlay) optsWrap.querySelector('.option')?.focus({ preventScroll: true });
  keyboardPlay = false;

  shownAt = performance.now();
  startedAt = shownAt - alreadyElapsedMs;
  tick();
}

function tick() {
  if (activeBoosts.freeze) return;
  const elapsed = performance.now() - startedAt;
  const remaining = Math.max(0, TIME_LIMIT_MS - elapsed);
  const inGrace = elapsed <= currentGraceMs;
  const isDanger = remaining <= DANGER_MS;

  if (timerBarEl) {
    timerBarEl.style.transform = `scaleX(${remaining / TIME_LIMIT_MS})`;
  }

  const ceilSec = Math.ceil(remaining / 1000);
  const nextLabel = inGrace
    ? `${ceilSec}s · Đọc đề (${Math.ceil((currentGraceMs - elapsed) / 1000)}s không trừ điểm)`
    : String(ceilSec);
  if (nextLabel !== lastTimerLabel && timerTextEl) {
    lastTimerLabel = nextLabel;
    timerTextEl.textContent = nextLabel;
  }

  if (timerBoxEl) {
    if (inGrace !== lastGraceState) {
      lastGraceState = inGrace;
      timerBoxEl.classList.toggle('grace', inGrace);
    }
    if (isDanger !== lastDangerState) {
      lastDangerState = isDanger;
      timerBoxEl.classList.toggle('danger', isDanger);
    }
  }

  if (remaining <= 0) {
    const q = state.quiz?.questions?.[index];
    if (normalizeQuestionType(q?.questionType) === 'multiple' && selectedMulti.size > 0) {
      answer(encodeMultiChoice([...selectedMulti]));
    } else {
      answer(null);
    }
    return;
  }
  rafId = requestAnimationFrame(tick);
}

function stopTimer() {
  cancelAnimationFrame(rafId);
  rafId = 0;
}

async function answer(choice) {
  if (locked) return;
  locked = true;
  stopTimer();
  fx.frostOff();
  updateBoostToolbar();

  const elapsedMs = activeBoosts.freeze
    ? Math.round(frozenElapsedMs)
    : Math.min(TIME_LIMIT_MS, Math.round(performance.now() - startedAt));
  const usedFreeze = activeBoosts.freeze;
  const usedShield = activeBoosts.shield;
  const usedFifty = activeBoosts.fifty;

  answers.push({ choice, elapsedMs, freeze: usedFreeze, shield: usedShield, fifty: usedFifty });

  const askedIndex = index;
  const askedQuestion = state.quiz.questions[askedIndex];
  const qType = normalizeQuestionType(askedQuestion.questionType);

  const buttons = [...document.querySelectorAll('#q-options .option')];
  buttons.forEach((b) => { b.disabled = true; });
  const multiBtn = $('#submit-multi-btn');
  if (multiBtn) multiBtn.hidden = true;

  if (choice !== null && qType !== 'multiple') {
    buttons[choice]?.classList.add('picked');
  }

  submitAnswer({
    choice,
    elapsedMs,
    usedFreeze,
    usedShield,
    usedFifty,
    askedIndex,
    askedQuestion,
    qType,
    buttons,
  });
}

// Lỗi mạng hoặc máy chủ tạm lỗi (5xx) thì gửi lại; lỗi 4xx là lượt chơi không hợp lệ, gửi lại vô ích.
const isRetryable = (err) => !err.status || err.status >= 500;

async function submitAnswer(ctx, attempt = 0) {
  const { choice, askedIndex, usedFreeze, usedShield, usedFifty } = ctx;
  const feedback = $('#q-feedback');
  let res;
  try {
    res = await api(`/api/quizzes/${state.quiz.id}/check`, {
      method: 'POST',
      body: {
        attemptId,
        questionIndex: askedIndex,
        choice,
        freeze: usedFreeze || undefined,
        shield: usedShield || undefined,
        fifty: usedFifty || undefined,
      },
    });
  } catch (err) {
    if (askedIndex !== index || !active) return;
    if (isRetryable(err) && attempt < RETRY_DELAYS_MS.length) {
      feedback.className = 'feedback';
      feedback.textContent = 'Mạng chập chờn, đang gửi lại đáp án...';
      retryTimer = setTimeout(() => submitAnswer(ctx, attempt + 1), RETRY_DELAYS_MS[attempt]);
      return;
    }
    // Không tự sang câu: câu này chưa được máy chủ ghi nhận, sang câu sau sẽ hỏng cả lượt chơi.
    feedback.className = 'feedback bad feedback-reveal';
    feedback.innerHTML = `${escapeHtml(err.message)} <button type="button" class="btn btn-primary btn-small" id="retry-answer-btn">Thử lại</button>`;
    $('#retry-answer-btn').addEventListener('click', () => {
      feedback.className = 'feedback';
      feedback.textContent = 'Đang gửi lại đáp án...';
      submitAnswer(ctx, RETRY_DELAYS_MS.length);
    }, { once: true });
    return;
  }
  if (askedIndex !== index || !active) return;
  showAnswerResult(ctx, res);
}

function showAnswerResult({ choice, elapsedMs, usedFreeze, usedShield, askedIndex, askedQuestion, qType, buttons }, res) {
  const feedback = $('#q-feedback');
  const correctIndices = decodeMultiChoice(res.correctIndices ?? res.correctIndex);
  // Giữ đáp án máy chủ trả về sau khi đã trả lời để màn tổng kết có "Xem đáp án".
  if (answers[askedIndex]) {
    Object.assign(answers[askedIndex], { correct: Boolean(res.correct), correctIndices, explanation: res.explanation || '' });
  }
  correctIndices.forEach((cIdx) => {
    buttons[cIdx]?.classList.add('correct');
  });

  if (choice !== null && !res.correct) {
    const pickedIndices = qType === 'multiple' ? decodeMultiChoice(choice) : [choice];
    pickedIndices.forEach((pIdx) => {
      if (!correctIndices.includes(pIdx)) buttons[pIdx]?.classList.add('wrong');
    });
  }

  playAnswerSound(Boolean(res.correct));
  triggerCardFeedbackVisual(Boolean(res.correct));

  let shieldSaved = false;
  if (res.correct) {
    streak += 1;
    // Khi trả lời đúng mà đang bọc khiên giữ chuỗi từ trước và chưa gửi tiêu thụ lên server, hoặc dùng ở câu này:
    if (usedShield) activeBoosts.shield = false;
  } else if (usedShield) {
    shieldSaved = true;
    activeBoosts.shield = false;
  } else {
    streak = 0;
  }

  const effectiveMs = usedFreeze ? 0 : elapsedMs;
  const basePts = pointsFor(res.correct, effectiveMs, askedQuestion);
  const streakPts = res.correct ? streakBonusFor(streak, isStreakBonusEnabled()) : 0;
  const pts = basePts + streakPts;
  score += pts;

  $('#q-score').textContent = score;
  updateStreakHud({ shieldSaved });
  playStreakFx({ correct: Boolean(res.correct), streakPts, shieldSaved });
  feedback.className = `feedback ${res.correct ? 'good' : 'bad'} feedback-reveal`;

  const correctLabels = qType === 'boolean'
    ? correctIndices.map((i) => askedQuestion.options[i] || (i === 0 ? 'Đúng' : 'Sai')).join(', ')
    : correctIndices.map((i) => LETTERS[i]).join(', ');

  const bonusNotes = [];
  if (res.correct && usedFreeze) bonusNotes.push('Đóng băng giờ');
  if (res.correct && streakPts > 0) bonusNotes.push(`Chuỗi ${streak} (+${streakPts}đ)`);
  const bonusSuffix = bonusNotes.length ? ` (${bonusNotes.join(' · ')})` : '';

  const head = res.correct
    ? `Chính xác! +${pts} điểm${bonusSuffix}`
    : choice === null
      ? `Hết giờ! Đáp án đúng là ${correctLabels}.${shieldSaved ? ' (Đã giữ chuỗi!)' : ''}`
      : `Chưa đúng rồi! Đáp án đúng là ${correctLabels}.${shieldSaved ? ' (Đã giữ chuỗi!)' : ''}`;
  feedback.innerHTML = `${escapeHtml(head)}${res.explanation ? `<small>${escapeHtml(res.explanation)}</small>` : ''}`;

  const finished = askedIndex === state.quiz.questions.length - 1;
  saveLastPlay({ quizId: state.quiz.id, attemptId, completed: finished, localScore: score });

  nextTimer = setTimeout(() => {
    if (!active) return;
    index += 1;
    if (index < state.quiz.questions.length) {
      renderQuestion();
    } else {
      state.lastPlay = { quizId: state.quiz.id, playId, attemptId, answers: [...answers], localScore: score };
      showScreen('result');
    }
  }, NEXT_DELAY_MS);
}
>>>>>>> 8e21e588088c09a4e7af39e5b44969bcc6795011
