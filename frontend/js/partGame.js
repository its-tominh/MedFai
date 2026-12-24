// Trò "Đoán bộ phận": mỗi lượt lấy ngẫu nhiên 10 câu trong một bộ, trả lời bằng cách bấm vào mô hình 3D.
// Đúng ngay lần bấm đầu +100, lần thứ hai +50; xem gợi ý trừ 30. Điểm chỉ lưu trên máy (qlv_guess_best).
import { $, api, escapeHtml, storage, toast } from './app.js';
import { openCelebration } from './celebrate.js';
import * as fx from './fx.js';

const DATA_URL = '/data/guess-parts.json';
const BEST_KEY = 'qlv_guess_best';
const MIX_ID = 'tron-hop';
const MAX_TRIES = 2;
const POINTS = [100, 50];
const HINT_COST = 30;
const FINISH_DELAY_MS = 500;
const FRAME_MARGIN = 1.3;

let stage = null;
let data = null;
let round = null;      // { setId, items: [{ q, set, tries, wrong, hinted, status, points }], index, streak, startedAt, done }
let hideMode = false;
let finishTimer = 0;
let requestedSet = null;
// Bấm đúp: cú thứ hai rơi vào câu hoặc nút vừa hiện nên bỏ qua, trừ thao tác bằng bàn phím.
const STRAY_CLICK_MS = 400;
let shownAt = 0;
const isStray = () => performance.now() - shownAt < STRAY_CLICK_MS;

export function init(sharedStage) {
  stage = sharedStage;
  $('#part-side').addEventListener('click', (e) => {
    if (e.detail > 0 && isStray()) return undefined;
    const start = e.target.closest('button[data-set]');
    if (start) return startRound(start.dataset.set);
    const row = e.target.closest('button[data-question]');
    if (row) return openQuestion(Number(row.dataset.question));
    if (e.target.closest('button[data-exit]')) backToSets();
    return undefined;
  });
  $('#part-prompt').addEventListener('click', (e) => {
    if (e.detail > 0 && isStray()) return;
    const act = e.target.closest('button[data-act]')?.dataset.act;
    if (act === 'next') nextQuestion();
    else if (act === 'hint') showHint();
    else if (act === 'skip') settle(false);
    else if (act === 'redo') redoMissed();
    else if (act === 'retry-data') enter();
  });
  $('#part-hide').addEventListener('click', () => setHideMode(!hideMode));
  $('#part-unhide').addEventListener('click', () => {
    stage.viewer?.unhideAll();
    renderTools();
  });
  $('#part-explode').addEventListener('input', (e) => stage.viewer?.setExplode(Number(e.target.value) / 100));
}

// Bộ câu hỏi được yêu cầu từ màn khác, bắt đầu khi dữ liệu đã sẵn sàng.
export function requestSet(id) {
  requestedSet = id;
}

function startRequested() {
  const id = requestedSet;
  requestedSet = null;
  if (!id || !setOf(id)) return;
  if (round && !round.done && round.setId !== id && round.items.some((it) => it.status !== 'open')) {
    toast(`Bạn đang chơi dở bộ "${titleOf(round.setId)}". Bấm "Đổi bộ" để chuyển sang bộ "${titleOf(id)}".`);
  } else if (!round || round.done || round.setId !== id) startRound(id);
}

export async function enter() {
  // Thời gian ở màn khác không tính vào lượt chơi.
  if (round?.pausedAt) {
    round.startedAt += performance.now() - round.pausedAt;
    round.pausedAt = 0;
  }
  render();
  if (data) {
    startRequested();
    return;
  }
  try {
    data = await api(DATA_URL);
  } catch {
    if (stage.isActive('parts')) {
      $('#part-prompt').innerHTML = '<p class="guess-question">Không tải được bộ câu hỏi.</p><button type="button" class="btn btn-primary btn-small" data-act="retry-data">Thử lại</button>';
    }
    return;
  }
  if (stage.isActive('parts')) {
    render();
    startRequested();
  }
}

export function leave() {
  clearTimeout(finishTimer);
  if (round && !round.pausedAt) round.pausedAt = performance.now();
  setHideMode(false);
  fx.clearFx();
}

export function onModelReady() {
  $('#part-explode').value = '0';
  showLayers();
  renderTools();
}

// ---------- Lượt chơi ----------

const setOf = (id) => data.sets.find((set) => set.id === id);
const titleOf = (id) => (id === MIX_ID ? 'Trộn tất cả' : setOf(id).title);

function shuffled(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function startRound(setId) {
  const pool = (setId === MIX_ID ? data.sets : [setOf(setId)]).flatMap((set) => set.questions.map((q) => ({ q, set })));
  beginRound(setId, shuffled(pool).slice(0, data.roundSize));
}

// Chỉ hỏi lại các câu chưa đúng; không ghi vào điểm cao nhất vì lượt này ngắn hơn và đã biết đáp án.
const missedItems = () => round.items.filter((it) => it.status === 'bad');

function redoMissed() {
  if (round?.done && missedItems().length) beginRound(round.setId, shuffled(missedItems()), true);
}

function beginRound(setId, picked, redo = false) {
  clearTimeout(finishTimer);
  const items = picked.map(({ q, set }) => ({ q, set, tries: 0, wrong: [], hinted: false, status: 'open', points: 0 }));
  round = { setId, redo, pausedAt: 0, items, index: 0, streak: 0, startedAt: performance.now(), done: false };
  openQuestion(0);
  $('#guess-tabs').scrollIntoView({ block: 'start' });
}

function backToSets() {
  clearTimeout(finishTimer);
  round = null;
  stage.viewer?.look('front');
  showLayers();
  render();
}

function openQuestion(index) {
  shownAt = performance.now();
  round.index = index;
  setHideMode(false);
  showLayers();
  const item = round.items[index];
  if (item.status === 'open') aim(item.set, 'reset');
  else stage.viewer?.focus(item.q.keys, { view: item.q.view });
  render();
}

function nextQuestion() {
  const { items, index } = round;
  if (round.done) return backToSets();
  const order = [...items.keys()].map((i) => (index + 1 + i) % items.length);
  const next = order.find((i) => items[i].status === 'open');
  return next === undefined ? finish() : openQuestion(next);
}

export function onPick(key, x, y) {
  if (!key || isStray()) return;
  if (hideMode) {
    stage.viewer.hide(key);
    renderTools();
    return;
  }
  const item = round?.items[round.index];
  if (!item || item.status !== 'open') return;
  if (item.q.keys.includes(key) || item.q.keys.includes(stage.viewer.info(key)?.groupKey)) {
    settle(true, x, y);
    return;
  }
  if (item.wrong.includes(key)) return;
  item.wrong.push(key);
  item.tries += 1;
  if (item.tries >= MAX_TRIES) settle(false);
  else {
    stage.viewer.mark(Object.fromEntries(item.wrong.map((k) => [k, 'bad'])));
    render();
  }
}

function settle(correct, x, y) {
  shownAt = performance.now();
  const item = round.items[round.index];
  if (item.status !== 'open') return;
  item.status = correct ? 'good' : 'bad';
  item.points = correct ? POINTS[item.tries] - (item.hinted ? HINT_COST : 0) : 0;
  round.streak = correct && item.tries === 0 ? round.streak + 1 : 0;
  stage.viewer?.unhideAll();
  showLayers();
  stage.viewer?.focus(item.q.keys, { view: item.q.view });
  render();
  $('#part-prompt [data-act="next"]')?.focus({ preventScroll: true });
  if (correct) {
    const spot = { getBoundingClientRect: () => ({ left: x, top: y, width: 0, height: 0 }) };
    fx.floatText(`+${item.points} điểm`, spot);
    if (round.streak === 3 || round.streak === 5) fx.comboBurst(round.streak);
  }
  if (round.items.every((it) => it.status !== 'open')) finishTimer = setTimeout(finish, FINISH_DELAY_MS * (correct ? 3 : 5));
}

function showHint() {
  const item = round.items[round.index];
  if (item.status !== 'open' || item.hinted) return;
  item.hinted = true;
  aim(item.set, item.q.view);
  render();
}

function finish() {
  clearTimeout(finishTimer);
  if (!round || round.done) return;
  round.done = true;
  const score = round.items.reduce((sum, it) => sum + it.points, 0);
  const correctCount = round.items.filter((it) => it.status === 'good').length;
  const { setId, redo, items } = round;
  const best = storage.get(BEST_KEY, {}) || {};
  if (!redo && score > (best[setId]?.score ?? -1)) storage.set(BEST_KEY, { ...best, [setId]: { score, correctCount, total: round.items.length } });
  render();
  openCelebration({
    correctCount, total: round.items.length, score,
    completionTime: (performance.now() - round.startedAt) / 1000,
    labels: { kicker: redo ? 'Xong lượt luyện câu sai!' : `Xong bộ "${titleOf(setId)}"!` },
    onReplay: () => (redo ? beginRound(setId, shuffled(items), true) : startRound(setId)),
  });
}

// ---------- Hiển thị ----------

// Bộ câu hỏi về một vùng nhỏ (mặt) thì đưa khung nhìn tới vùng đó ngay từ đầu.
function aim(set, view) {
  if (set.frame) stage.viewer?.focus(set.frame, { view: view === 'reset' ? 'front' : view, margin: FRAME_MARGIN });
  else stage.viewer?.look(view);
}

function showLayers() {
  const item = round?.items[round.index];
  const set = item?.set || data?.sets.find((s) => s.id === 'co');
  stage.viewer?.show(set ? { solid: set.solid, ghost: set.ghost } : { solid: ['muscles', 'skeleton'] });
  // Lớp nông che mất đáp án được bỏ ra sẵn.
  for (const key of item?.q.lift || []) stage.viewer?.hide(key);
  if (!item || item.status === 'open') stage.viewer?.mark(Object.fromEntries((item?.wrong || []).map((k) => [k, 'bad'])));
  else stage.viewer?.mark(Object.fromEntries([...item.wrong.map((k) => [k, 'bad']), ...item.q.keys.map((k) => [k, 'good'])]));
}

function setHideMode(on) {
  hideMode = on;
  renderTools();
}

function renderTools() {
  $('#part-hide').classList.toggle('active', hideMode);
  $('#part-hide').setAttribute('aria-pressed', String(hideMode));
  $('#part-hide').textContent = hideMode ? 'Bấm bộ phận để ẩn' : 'Ẩn bớt';
  $('#part-unhide').hidden = !stage.viewer?.hiddenCount;
}

const nameOf = (key) => stage.viewer?.info(key)?.viName || 'bộ phận khác';
// Đáp án có cả hai bên thì đọc tên chung, bỏ phần "(trái)".
// Câu hỏi về cả nhóm cơ ghi sẵn tên chung trong "answer".
const liftedNames = (keys) => [...new Set(keys.map((key) => nameOf(key).replace(/ \((trái|phải)\)$/, '').toLowerCase()))].join(', ');
const answerName = ({ keys, answer }) => answer || nameOf(keys[0]).replace(/ \((trái|phải)\)$/, keys.length > 1 ? '' : '$&');

function render() {
  if (!data) {
    $('#part-prompt').innerHTML = '<p class="guess-question">Đang tải bộ câu hỏi...</p>';
    $('#part-side').innerHTML = '';
    return;
  }
  if (round) {
    renderQuestion();
    renderList();
  } else {
    $('#part-prompt').innerHTML = '<p class="guess-question">Chọn một bộ câu hỏi để bắt đầu.</p>';
    renderSets();
  }
}

function renderSets() {
  const best = storage.get(BEST_KEY, {}) || {};
  const rows = [...data.sets, { id: MIX_ID, title: titleOf(MIX_ID), questions: data.sets.flatMap((s) => s.questions) }];
  $('#part-side').innerHTML = `
    <h2 class="panel-title">Bộ câu hỏi</h2>
    <p class="hint">Mỗi lượt có ${data.roundSize} câu lấy ngẫu nhiên. Mỗi câu được bấm ${MAX_TRIES} lần.</p>
    <div class="guess-sets">${rows.map((set) => `
      <button type="button" class="guess-row" data-set="${escapeHtml(set.id)}">
        <span><b>${escapeHtml(set.title)}</b><small>${best[set.id]
    ? `Cao nhất ${best[set.id].score} điểm, đúng ${best[set.id].correctCount}/${best[set.id].total}`
    : `${Math.min(data.roundSize, set.questions.length)} câu mỗi lượt`}</small></span>
        <span class="guess-row-end">Chơi</span>
      </button>`).join('')}</div>`;
}

function renderQuestion() {
  const { items, index } = round;
  const item = items[index];
  const score = items.reduce((sum, it) => sum + it.points, 0);
  const left = MAX_TRIES - item.tries;
  let note = '';
  let actions = '';
  if (item.status === 'open') {
    if (item.q.lift && stage.viewer) note += `<p class="hint">Đã bỏ ra: ${escapeHtml(liftedNames(item.q.lift))}.</p>`;
    if (item.wrong.length) note += `<p class="feedback bad">Đó là ${escapeHtml(nameOf(item.wrong.at(-1)))}. Bạn còn ${left} lần bấm.</p>`;
    if (item.hinted) note += `<p class="guess-hint">Gợi ý: ${escapeHtml(item.q.hint)}</p>`;
    actions = `${item.hinted ? '' : `<button type="button" class="btn btn-ghost btn-small" data-act="hint">Gợi ý (−${HINT_COST} điểm)</button>`}
      <button type="button" class="btn btn-ghost btn-small" data-act="skip">Xem đáp án</button>`;
  } else {
    const head = item.status === 'good' ? `Chính xác! ${answerName(item.q)}.` : `Đáp án: ${answerName(item.q)}.`;
    note = `<p class="feedback ${item.status} feedback-reveal">${escapeHtml(head)}<small>${escapeHtml(item.q.explain)}</small></p>`;
    const open = items.some((it) => it.status === 'open');
    actions = `<button type="button" class="btn btn-primary btn-small" data-act="next">${round.done ? 'Chọn bộ khác' : open ? 'Câu tiếp theo' : 'Xem kết quả'}</button>${round.done && missedItems().length
      ? `<button type="button" class="btn btn-ghost btn-small" data-act="redo">Luyện lại ${missedItems().length} câu sai</button>` : ''}`;
  }
  $('#part-prompt').innerHTML = `
    <div class="guess-meta"><span class="chip">Câu ${index + 1}/${items.length}</span><span class="chip">${score} điểm</span></div>
    <p class="guess-question">${escapeHtml(item.q.question)}</p>
    ${note}
    <div class="guess-actions">${actions}</div>`;
}

function renderList() {
  const label = { open: '', good: 'Đúng', bad: 'Chưa đúng' };
  $('#part-side').innerHTML = `
    <div class="anatomy-card-head"><h2 class="panel-title">${escapeHtml(titleOf(round.setId))}</h2>
      <button type="button" class="btn btn-ghost btn-small" data-exit>Đổi bộ</button></div>
    <ol class="guess-list">${round.items.map((item, i) => `
      <li><button type="button" class="guess-row is-${item.status}${i === round.index ? ' is-current' : ''}" data-question="${i}"${i === round.index ? ' aria-current="true"' : ''}>
        <span class="guess-num">${i + 1}</span><span class="guess-row-text">${escapeHtml(item.q.question)}</span>
        ${label[item.status] ? `<span class="guess-row-end">${label[item.status]}</span>` : ''}
      </button></li>`).join('')}</ol>`;
}
