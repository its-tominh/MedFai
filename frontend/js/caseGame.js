// Trò "Đoán bệnh": lăn vòng chọn để đổi lớp cơ thể, bấm điểm sáng để thu dấu hiệu, rồi chọn chẩn đoán.
// Dấu hiệu nhìn thấy được thì mô hình hiện luôn chỗ tổn thương (lesionStage.js).
// Đoán đúng lần đầu +200, lần hai +100, mỗi dấu hiệu +50. Bệnh đã tìm ra được lưu thành thẻ (qlv_guess_cases).
import { $, api, escapeHtml, storage } from './app.js';
import { openCelebration } from './celebrate.js';
import { createLesionStage } from './lesionStage.js';
import { showModelFocusSide } from './modelFocus.js';
import { recordOutsideAnswer } from './study.js';

const DATA_URL = '/data/guess-cases.json';
const SAVE_KEY = 'qlv_guess_cases';
const MAX_GUESSES = 2;
const GUESS_POINTS = [200, 100];
const CLUE_POINTS = 50;
const WHEEL_STEP_MS = 160;

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const narrow = window.matchMedia('(max-width: 920px)');
let stage = null;
let lesion = null;
let data = null;
let layerIndex = 0;
let play = null;       // { info, options, found: Set, wrong: [], status: 'open' | 'good' | 'bad', startedAt, pausedAt }
let recalled = null;   // ca đang chơi trước khi tải lại trang, chờ dữ liệu tải xong
let scrollFrame = 0;
let lastWheelAt = 0;
let drag = null;

export function init(sharedStage) {
  stage = sharedStage;
  lesion = createLesionStage($('#case-lesion'), {
    viewer: () => (stage.isActive('cases') ? stage.viewer : null),
    onReady: () => { if (lesionHere()) showLayer(); },
    covered: () => $('.layer-picker').offsetWidth / $('#anatomy-stage').offsetWidth,
  });
  $('#case-side').addEventListener('click', (e) => {
    const option = e.target.closest('button[data-option]');
    if (option) return guess(option.dataset.option);
    const pick = e.target.closest('button[data-case]');
    // Bấm lại đúng ca đang chơi dở thì giữ nguyên, không xoá dấu hiệu đã tìm.
    if (pick) return pick.dataset.case === play?.info.id && play.status === 'open' ? undefined : startCase(pick.dataset.case);
    if (e.target.closest('button[data-next]')) startCase(nextCaseId());
    return undefined;
  });
  $('#case-prompt').addEventListener('click', (e) => { if (e.target.closest('button[data-retry]')) enter(); });
  $('#case-markers').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-clue]');
    if (btn) collect(Number(btn.dataset.clue));
  });
  initRoller();
}

export async function enter() {
  // Thời gian ở màn khác không tính vào ca đang chơi.
  if (play?.pausedAt) {
    play.startedAt += performance.now() - play.pausedAt;
    play.pausedAt = 0;
  }
  render();
  if (!data) {
    try {
      data = await api(DATA_URL);
    } catch {
      if (stage.isActive('cases')) {
        $('#case-prompt').innerHTML = '<p class="guess-question">Không tải được các ca bệnh.</p><button type="button" class="btn btn-primary btn-small" data-retry>Thử lại</button>';
      }
      return;
    }
    if (!stage.isActive('cases')) return;
    renderRoller();
  }
  if (play) render();
  else if (!applyRecall()) startCase(nextCaseId());
  rollTo(layerIndex, true);
}

export function snapshot() {
  if (!play) return recalled;
  const { info, options, found, wrong, status } = play;
  return { id: info.id, options, found: [...found], wrong, status, layer: layerIndex, elapsed: (play.pausedAt || performance.now()) - play.startedAt };
}

export function recall(saved) {
  recalled = saved;
}

function applyRecall() {
  const saved = recalled;
  recalled = null;
  const info = data.cases.find((c) => c.id === saved?.id);
  if (!info || !info.options.every((text) => saved.options.includes(text)) || !data.layers[saved.layer]) return false;
  const { options, found, wrong, status, layer, elapsed } = saved;
  play = { info, options, found: new Set(found), wrong, status, startedAt: performance.now() - elapsed, pausedAt: 0 };
  layerIndex = layer;
  stage.syncBody();
  showLayer();
  render();
  return true;
}

export function leave() {
  cancelAnimationFrame(scrollFrame);
  scrollFrame = 0;
  drag = null;
  lesion.clear();
  if (play && !play.pausedAt) play.pausedAt = performance.now();
}

export const patientSex = () => play?.info.sex;

// Nút góc nhìn: đang xem tổn thương thì xoay quanh chỗ đó.
export const lesionOpen = () => Boolean(lesion?.isOpen);
export const look = (side) => lesion.look(side);

export function onModelReady() {
  if (!data || !play) return;
  stage.viewer.look(play.info.view, true);
  showLayer();
  lesion.prepare(play.info.id);
}

// ---------- Vòng chọn lớp ----------

const itemHeight = () => $('#layer-roller').firstElementChild?.offsetHeight || 48;

function initRoller() {
  const roller = $('#layer-roller');
  roller.addEventListener('scroll', () => {
    if (!scrollFrame) {
      scrollFrame = requestAnimationFrame(() => {
        scrollFrame = 0;
        const next = Math.max(0, Math.min((data?.layers.length || 1) - 1, Math.round(roller.scrollTop / itemHeight())));
        if (next !== layerIndex) setLayer(next);
      });
    }
  }, { passive: true });
  roller.addEventListener('wheel', (e) => {
    e.preventDefault();
    const now = performance.now();
    if (now - lastWheelAt < WHEEL_STEP_MS || !e.deltaY) return;
    lastWheelAt = now;
    rollTo(layerIndex + Math.sign(e.deltaY));
  }, { passive: false });
  roller.addEventListener('keydown', (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    rollTo(layerIndex + step);
  });
  // Màn cảm ứng cuộn sẵn; chuột thì kéo vòng chọn như lăn.
  roller.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button === 0) drag = { y: e.clientY, top: roller.scrollTop, moved: false };
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (Math.abs(e.clientY - drag.y) > 4) {
      drag.moved = true;
      roller.classList.add('is-dragging');
    }
    if (drag.moved) roller.scrollTop = drag.top - (e.clientY - drag.y);
  });
  window.addEventListener('pointerup', () => {
    if (!drag) return;
    const { moved } = drag;
    // Giữ cờ tới hết sự kiện click ngay sau đó để thả tay không bị tính là bấm.
    setTimeout(() => { drag = null; }, 0);
    roller.classList.remove('is-dragging');
    if (moved) rollTo(layerIndex);
  });
  roller.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-layer-index]');
    if (btn && !drag?.moved) rollTo(Number(btn.dataset.layerIndex));
  });
}

function renderRoller() {
  $('#layer-roller').innerHTML = data.layers.map((layer, i) => `
    <button type="button" class="layer-item" tabindex="-1" data-layer-index="${i}">${escapeHtml(layer.label)}</button>`).join('');
}

function rollTo(index, immediate = false) {
  if (!data) return;
  const next = Math.max(0, Math.min(data.layers.length - 1, index));
  if (next !== layerIndex) setLayer(next);
  $('#layer-roller').scrollTo({ top: next * itemHeight(), behavior: immediate || reduceMotion.matches ? 'instant' : 'smooth' });
}

function setLayer(index) {
  layerIndex = index;
  stage.remember();
  showLayer();
}

const clueAt = (layer) => play.info.clues.findIndex((c) => c.layer === layer.id);

// Chỉ hiện tổn thương ở lớp có dấu hiệu đó và sau khi đã tìm ra dấu hiệu (hoặc ca đã xong), để không lộ trước.
function lesionHere() {
  const layer = data.layers[layerIndex];
  return lesion.layersOf(play.info.id).includes(layer.id) && (play.status !== 'open' || play.found.has(clueAt(layer)));
}

function showLayer() {
  if (!data || !play) return;
  const layer = data.layers[layerIndex];
  for (const btn of document.querySelectorAll('#layer-roller .layer-item')) {
    const i = Number(btn.dataset.layerIndex);
    btn.classList.toggle('active', i === layerIndex);
    btn.setAttribute('aria-pressed', String(i === layerIndex));
  }
  if (lesionHere() && lesion.open(play.info.id)) {
    // Điểm sáng nằm ngay trên chỗ tổn thương nên cất đi.
    $('#case-markers').innerHTML = '';
    $('#layer-status').textContent = layerNote();
    return;
  }
  if (lesion.close()) stage.viewer?.look(play.info.view);
  $('#layer-status').textContent = layerNote();
  const marks = play.info.clues.filter((c, i) => c.layer === layer.id && play.found.has(i)).flatMap((c) => c.marks);
  stage.viewer?.show({ solid: layer.solid, ghost: layer.ghost, extra: layer.extra });
  stage.viewer?.mark(Object.fromEntries(marks.map((key) => [key, 'hint'])));
  $('#case-markers').innerHTML = play.info.clues.map((clue, i) => (clue.layer === layer.id ? `
    <button type="button" class="case-marker${play.found.has(i) ? ' is-found' : ''}" data-clue="${i}"
      aria-label="${play.found.has(i) ? escapeHtml(clue.title) : `Xem dấu hiệu ở lớp ${escapeHtml(layer.label)}`}"></button>` : '')).join('');
  placeMarkers();
}

function layerNote() {
  const layer = data.layers[layerIndex];
  const clue = clueAt(layer);
  if (lesion.isOpen) {
    // Tên và mô tả tổn thương gần như nói thẳng đáp án nên chỉ hiện khi ca đã xong.
    if (play.status === 'open') return `${play.info.clues[clue].title}. ${play.info.clues[clue].text} Bấm "Bình thường" để so sánh.`;
    const { title, note } = lesion.textOf(play.info.id);
    return `${title}. ${note}`;
  }
  if (clue < 0) return `Lớp ${layer.label}: không thấy bất thường.`;
  return play.found.has(clue) ? `${play.info.clues[clue].title}. ${play.info.clues[clue].text}` : `Lớp ${layer.label}: có điểm bất thường, hãy bấm vào.`;
}

export function placeMarkers() {
  if (!play) return;
  for (const btn of document.querySelectorAll('#case-markers .case-marker')) {
    const spot = stage.viewer?.locate(play.info.clues[btn.dataset.clue].anchor);
    btn.hidden = !spot?.inside;
    if (spot) btn.style.transform = `translate3d(${spot.x.toFixed(1)}px, ${spot.y.toFixed(1)}px, 0) translate(-50%, -50%)`;
  }
}

// ---------- Ca bệnh ----------

// Ca vừa đoán xong, để hỏi mèo bác sĩ. Ca đang đoán thì không cho biết gì vì đó là đáp án.
export function chatContext() {
  if (!play || play.status === 'open') return null;
  const { patient, clues, disease, explain } = play.info;
  return {
    kind: 'case', label: disease, topic: disease,
    text: [`Ca bệnh giả định: ${patient}`, ...clues.map(({ title, text }) => `${title}: ${text}`), `Chẩn đoán: ${disease}`, explain].join('\n'),
  };
}

const solved = () => storage.get(SAVE_KEY, {}) || {};

function nextCaseId() {
  const done = solved();
  const from = play ? data.cases.findIndex((c) => c.id === play.info.id) + 1 : 0;
  const order = data.cases.map((_, i) => data.cases[(from + i) % data.cases.length]);
  return (order.find((c) => !done[c.id] && c.id !== play?.info.id) || order[0]).id;
}

function startCase(id) {
  const info = data.cases.find((c) => c.id === id);
  const options = info.options.map((text) => ({ text, sort: Math.random() })).sort((a, b) => a.sort - b.sort).map((o) => o.text);
  play = { info, options, found: new Set(), wrong: [], status: 'open', startedAt: performance.now(), pausedAt: 0 };
  layerIndex = 0;
  lesion.close();
  stage.syncBody();
  rollTo(0, true);
  stage.viewer?.look(info.view);
  showLayer();
  render();
  if (stage.viewer) lesion.prepare(id);
}

function collect(index) {
  if (!play.found.has(index)) {
    play.found.add(index);
    const hadFocus = $('#case-markers').contains(document.activeElement);
    showLayer();
    render();
    showModelFocusSide();
    if (hadFocus) (lesion.isOpen ? $('#case-lesion button') : $(`#case-markers [data-clue="${index}"]`))?.focus({ preventScroll: true });
  }
  // Màn hẹp: dấu hiệu đã hiện ngay dưới mô hình, cuộn xuống danh sách sẽ làm mất mô hình đang xem.
  if (narrow.matches) return;
  const card = document.querySelector(`#case-side [data-found="${index}"]`);
  card?.scrollIntoView({ block: 'nearest', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
}

function guess(text) {
  if (play.status !== 'open' || !play.found.size || play.wrong.includes(text)) return;
  if (text === play.info.disease) {
    play.status = 'good';
    finish();
    return;
  }
  play.wrong.push(text);
  if (play.wrong.length >= MAX_GUESSES) {
    play.status = 'bad';
    finish();
    return;
  }
  render();
  // Danh sách vừa được vẽ lại: giữ người dùng bàn phím ở đáp án kế tiếp.
  $('#case-side [data-option]:not(:disabled)')?.focus({ preventScroll: true });
}

function finish() {
  const { info, found, wrong, status, startedAt } = play;
  const right = status === 'good';
  if (status === 'bad') {
    const keys = info.clues.flatMap((c) => [c.anchor, ...(c.marks || [])]);
    const lessonId = stage.lessonOf?.(keys);
    if (lessonId) recordOutsideAnswer(lessonId, false);
  }
  const score = right ? GUESS_POINTS[wrong.length] + found.size * CLUE_POINTS : 0;
  let stars = 0;
  if (right) stars = wrong.length ? 1 : found.size === info.clues.length ? 3 : 2;
  const done = solved();
  if (right && score > (done[info.id]?.score ?? 0)) storage.set(SAVE_KEY, { ...done, [info.id]: { score, stars } });
  render();
  // Đóng hộp chúc mừng là thấy ngay chỗ tổn thương kèm lời giải thích.
  const lesionLayer = data.layers.findIndex((layer) => layer.id === lesion.layersOf(info.id).at(-1));
  if (lesionLayer >= 0) rollTo(lesionLayer);
  showLayer();
  const caseId = info.id;
  openCelebration({
    correctCount: right ? MAX_GUESSES - wrong.length : 0, total: MAX_GUESSES, score,
    completionTime: (performance.now() - startedAt) / 1000,
    passed: right,
    labels: {
      kicker: right ? 'Đúng bệnh' : 'Chưa tìm ra bệnh',
      title: right ? 'Chẩn đoán chính xác.' : undefined,
      message: right ? '' : `Đáp án là ${info.disease}. Xem lại các dấu hiệu rồi thử ca khác.`,
      accuracySub: right ? `Đúng ở lần đoán ${wrong.length + 1}` : `Đã đoán ${MAX_GUESSES} lần`,
      badgeLabel: right ? 'Thẻ bệnh' : 'Xếp loại',
      badgeName: right ? info.disease : undefined,
    },
    onReplay: () => startCase(caseId),
  });
}

// ---------- Hiển thị ----------

function render() {
  if (!data || !play) {
    $('#case-prompt').innerHTML = '<p class="guess-question">Đang tải ca bệnh...</p>';
    $('#case-side').innerHTML = '';
    return;
  }
  stage.remember();
  const { info, options, found, wrong, status } = play;
  const number = data.cases.findIndex((c) => c.id === info.id) + 1;
  $('#case-prompt').innerHTML = `
    <div class="guess-meta"><span class="chip">Ca ${number}/${data.cases.length}</span><span class="chip">${found.size}/${info.clues.length} dấu hiệu</span><span class="chip">${info.sex === 'female' ? 'Cơ thể nữ' : 'Cơ thể nam'}</span></div>
    <p class="guess-question">${escapeHtml(info.patient)}</p>`;

  const clues = info.clues.map((clue, i) => (found.has(i) ? `
    <li class="case-clue" data-found="${i}"><b>${escapeHtml(clue.title)}</b><span>${escapeHtml(clue.text)}</span></li>`
    : '<li class="case-clue is-empty">Chưa tìm thấy</li>')).join('');
  const open = status === 'open';
  const optionRows = options.map((text) => {
    const state = wrong.includes(text) ? 'bad' : !open && text === info.disease ? 'good' : 'open';
    return `<button type="button" class="guess-row is-${state}" data-option="${escapeHtml(text)}" ${!open || !found.size || state === 'bad' ? 'disabled' : ''}>
      <span class="guess-row-text">${escapeHtml(text)}</span>${state === 'open' ? '' : `<span class="guess-row-end">${state === 'good' ? 'Đúng' : 'Chưa đúng'}</span>`}</button>`;
  }).join('');
  let note = '';
  if (!found.size) note = '<p class="hint">Tìm ít nhất 1 dấu hiệu để bắt đầu đoán. Tìm đủ thì điểm cao hơn.</p>';
  else if (open && wrong.length) note = '<p class="feedback bad">Chưa đúng. Bạn còn 1 lần đoán, thử tìm thêm dấu hiệu.</p>';
  else if (!open) note = `<p class="feedback ${status}">${status === 'good' ? 'Chính xác!' : `Đáp án: ${escapeHtml(info.disease)}.`}<small>${escapeHtml(info.explain)}</small></p>
    <button type="button" class="btn btn-primary" data-next>Ca tiếp theo</button>
    <button type="button" class="btn btn-ghost" data-ask-cat>Hỏi mèo bác sĩ</button>`;

  const done = solved();
  const cards = data.cases.map((c, i) => {
    const won = done[c.id];
    return `<button type="button" class="case-card${won ? ' is-won' : ''}${c.id === info.id ? ' is-current' : ''}" data-case="${escapeHtml(c.id)}">
      <b>${won ? escapeHtml(c.disease) : `Ca ${i + 1}`}</b><small>${won ? `${won.stars}/3 sao` : 'Chưa giải'}</small></button>`;
  }).join('');

  $('#case-side').innerHTML = `
    <div class="panel anatomy-card stack">
      <h2 class="panel-title">Dấu hiệu đã tìm</h2><ol class="case-clues">${clues}</ol>
    </div>
    <div class="panel anatomy-card stack">
      <h2 class="panel-title">Bệnh nhân bị gì?</h2>
      <div class="guess-sets">${optionRows}</div>${note}
    </div>
    <div class="panel anatomy-card stack">
      <div class="anatomy-card-head"><h2 class="panel-title">Bộ thẻ bệnh</h2><span class="hint">${Object.keys(done).length}/${data.cases.length} thẻ</span></div>
      <div class="case-cards">${cards}</div>
      <p class="hint">Ca bệnh giả định để ôn tập, không dùng để tự chẩn đoán.</p>
    </div>`;
}
