// Trò "Đoán bộ phận": mỗi lượt lấy ngẫu nhiên 10 câu trong một bộ, trả lời bằng cách bấm vào mô hình 3D.
// Đúng ngay lần bấm đầu +100, lần thứ hai +50; xem gợi ý trừ 30. Điểm chỉ lưu trên máy (qlv_guess_best).
// Câu về mốc xương có thêm spot: phải bấm gần điểm mốc trên xương đó. Chế độ "Thi chạy trạm" nằm ở stationGame.js.
import { $, api, escapeHtml, storage, toast } from './app.js';
import { openCelebration } from './celebrate.js';
import * as fx from './fx.js';
import * as station from './stationGame.js';
import { answerName, askedAbout, hitsSpot, nearSpot, shuffled } from './stationRules.js';
import { recordOutsideAnswer } from './study.js';

const DATA_URL = '/data/guess-parts.json';
const BEST_KEY = 'qlv_guess_best';
const MIX_ID = 'tron-hop';
const MAX_TRIES = 2;
const SPOT_SLOP_PX = 16;
const NUDGES = [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]];
const POINTS = [100, 50];
const HINT_COST = 30;
const FINISH_DELAY_MS = 500;
const CLEAR_GHOST = 0.16;
const FRAME_MARGIN = 1.3;
const SPOT_FRAME_MM = 110;

const MODES = {
  drill: { label: 'Luyện tập', unit: 'câu', hint: (size) => `Mỗi lượt có ${size} câu lấy ngẫu nhiên. Mỗi câu được bấm ${MAX_TRIES} lần.` },
  station: { label: 'Thi chạy trạm', unit: 'trạm', hint: (size) => `${size} trạm, mỗi trạm ${station.STATION_SECONDS} giây: nhìn chỗ được đánh dấu trên mô hình và chọn đúng tên. Kết quả chỉ hiện khi xong.` },
};
const STATION_STYLES = {
  choice: { label: 'Chọn 4 tên', hint: MODES.station.hint },
  recall: { label: 'Tự gõ tên', hint: (size) => `${size} trạm, mỗi trạm ${station.STATION_SECONDS} giây: tự gõ tên cấu trúc được đánh dấu (không có gợi ý A/B/C/D). Kết quả chỉ hiện khi xong.` },
};

let stage = null;
let data = null;
let round = null;      // { setId, items: [{ q, set, tries, wrong, hinted, status, points }], index, streak, startedAt, done }
let mode = 'drill';     // 'drill' = Luyện tập, 'station' = Thi chạy trạm
let stationStyle = 'choice'; // 'choice' = Chọn 4 tên, 'recall' = Tự gõ tên
let pinned = null;      // điểm mốc xương đang hiện trên mô hình
let hideMode = false;
let finishTimer = 0;
let requestedSet = null;
let recalled = null;    // lượt chơi nhớ từ trước khi tải lại trang, chờ dữ liệu tải xong
let reopen = false;     // vừa dựng lại lượt chơi, chờ mô hình để đưa camera về câu đang mở
// Bấm đúp: cú thứ hai rơi vào câu hoặc nút vừa hiện nên bỏ qua, trừ thao tác bằng bàn phím.
const STRAY_CLICK_MS = 400;
let shownAt = 0;
const isStray = () => performance.now() - shownAt < STRAY_CLICK_MS;

export function init(sharedStage) {
  stage = sharedStage;
  $('#part-side').addEventListener('click', (e) => {
    if (e.detail > 0 && isStray()) return undefined;
    if (station.onClick(e)) return undefined;
    const start = e.target.closest('button[data-set]');
    if (start) return mode === 'station' ? startStations(start.dataset.set) : startRound(start.dataset.set);
    const row = e.target.closest('button[data-question]');
    if (row) return openQuestion(Number(row.dataset.question));
    if (e.target.closest('button[data-exit]')) backToSets();
    return undefined;
  });
  $('#part-side').addEventListener('change', (e) => {
    if (e.target.name === 'part-mode') {
      mode = e.target.value;
      render();
      $(`#part-side [name="part-mode"][value="${mode}"]`)?.focus({ preventScroll: true });
    } else if (e.target.name === 'station-style') {
      stationStyle = e.target.value;
      render();
      $(`#part-side [name="station-style"][value="${stationStyle}"]`)?.focus({ preventScroll: true });
    }
  });
  $('#part-prompt').addEventListener('submit', (e) => {
    if (!e.target.closest('#station-recall-form')) return;
    e.preventDefault();
    station.onSubmit(e);
  });
  $('#part-prompt').addEventListener('input', (e) => {
    station.onInput(e);
  });
  $('#part-prompt').addEventListener('click', (e) => {
    if (e.detail > 0 && isStray()) return;
    if (station.onClick(e)) return;
    const quick = e.target.closest('button[data-set]');
    if (quick) {
      if (mode === 'station') startStations(quick.dataset.set);
      else startRound(quick.dataset.set);
      return;
    }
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

// ---------- Nhớ lượt chơi qua lần tải lại trang ----------

export function snapshot() {
  if (!data) return recalled;
  const saved = { mode, stationStyle, station: station.snapshot(), round: null };
  if (round) {
    const { setId, redo, index, streak, done, items } = round;
    saved.round = {
      setId, redo, index, streak, done, elapsed: (round.pausedAt || performance.now()) - round.startedAt,
      items: items.map(({ q, set, ...item }) => ({ ...item, id: q.id, set: set.id })),
    };
  }
  return saved;
}

export function recall(saved) {
  recalled = saved;
}

function applyRecall() {
  const saved = recalled;
  recalled = null;
  if (!saved || round || station.isOpen()) return;
  const find = ({ id, set: setId }) => {
    const set = setOf(setId);
    return { q: set?.questions.find((q) => q.id === id), set };
  };
  // Bộ câu hỏi đã đổi từ lúc chơi: không dựng lại đúng câu được nên bỏ.
  const usable = (part) => part?.items.length && part.items.every((item) => find(item).q);
  mode = MODES[saved.mode] ? saved.mode : mode;
  const savedStyle = saved.station?.style || saved.stationStyle;
  stationStyle = STATION_STYLES[savedStyle] ? savedStyle : stationStyle;
  if (usable(saved.station)) station.restore(stationHost(saved.station.setId), saved.station, find);
  else if (usable(saved.round)) {
    const { elapsed, items, ...rest } = saved.round;
    round = { ...rest, pausedAt: 0, startedAt: performance.now() - elapsed, items: items.map((item) => ({ ...item, ...find(item) })) };
    reopen = true;
  } else return;
  if (stage.viewer) onModelReady();
}

function startRequested() {
  const id = requestedSet;
  requestedSet = null;
  if (!id || !setOf(id)) return;
  if (station.isOpen() && !station.isDone()) {
    toast(`Bạn đang thi chạy trạm. Bấm "Đổi bộ" để chuyển sang bộ "${titleOf(id)}".`);
    return;
  }
  station.stop();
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
  station.resume();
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
    applyRecall();
    render();
    station.resume();
    startRequested();
  }
}

export function leave() {
  clearTimeout(finishTimer);
  station.pause();
  if (round && !round.pausedAt) round.pausedAt = performance.now();
  setHideMode(false);
  fx.clearFx();
}

export function onModelReady() {
  $('#part-explode').value = '0';
  if (station.isOpen()) {
    station.showStation();
    station.resume();
  } else if (reopen && round) {
    reopen = false;
    openQuestion(round.index);
  } else showLayers();
  renderTools();
}

// Chấm mốc xương nằm trên canvas nên phải dời theo mỗi lần vẽ lại.
export function placePin() {
  const dot = $('#part-pin');
  const at = pinned && stage.viewer?.toScreen(pinned.point);
  dot.hidden = !at?.inside;
  if (!at) return;
  dot.classList.toggle('is-found', pinned.state === 'good');
  dot.style.transform = `translate(${at.x - 22}px, ${at.y - 22}px)`;
}

function pin(point, state = 'good') {
  pinned = point ? { point, state } : null;
  placePin();
}

// ---------- Lượt chơi ----------

const setOf = (id) => data.sets.find((set) => set.id === id);
const titleOf = (id) => (id === MIX_ID ? 'Trộn tất cả' : setOf(id).title);

function startRound(setId) {
  beginRound(setId, draw(setId));
}

function draw(setId) {
  const pool = (setId === MIX_ID ? data.sets : [setOf(setId)]).flatMap((set) => set.questions.map((q) => ({ q, set })));
  return shuffled(pool).slice(0, data.roundSize);
}

const stationHost = (setId) => ({
  stage, pin, exit: backToSets, replay: () => startStations(setId),
  showLayers: ({ q, set }) => {
    shownAt = performance.now();
    setHideMode(false);
    paintSet(set, q);
    stage.viewer.mark({});
  },
});

function startStations(setId) {
  // Tên để chọn lấy từ mô hình, nên phải đợi mô hình tải xong.
  if (!stage.viewer) {
    toast('Mô hình 3D chưa tải xong, bạn thử lại sau vài giây nhé.');
    return;
  }
  shownAt = performance.now();
  resetExplode();
  station.start(stationHost(setId), { setId, title: titleOf(setId), picked: draw(setId), style: stationStyle });
  renderTools();
  $(window.matchMedia('(max-width: 640px)').matches ? '#part-prompt' : '#guess-tabs').scrollIntoView({ block: 'start' });
}

// Chỉ hỏi lại các câu chưa đúng; không ghi vào điểm cao nhất vì lượt này ngắn hơn và đã biết đáp án.
const missedItems = () => round.items.filter((it) => it.status === 'bad');

// Câu vừa trả lời, hoặc các câu sai khi đã xong cả lượt, để hỏi mèo bác sĩ. Câu đang mở thì không cho biết gì vì đó là đáp án.
export function chatContext() {
  if (station.isOpen()) return station.chatContext();
  const item = round?.items[round.index];
  if (!item || item.status === 'open') return null;
  const missed = round.done ? missedItems() : [];
  return askedAbout((missed.length ? missed : [item]).map(({ q, wrong, status }) => ({
    question: q.question, answer: answerName(q, nameOf), explain: q.explain, right: status === 'good',
    picked: wrong.map((key) => (q.spot && q.keys.includes(key) ? 'đúng xương nhưng sai chỗ' : nameOf(key))).join(', '),
  })));
}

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
  station.stop();
  pin(null);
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
  if (item.q.spot) resetExplode();
  if (item.status === 'open') aim(item.set, 'reset');
  else showAnswer(item.q);
  render();
  renderTools();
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
  if (item.q.spot) {
    pickSpot(item, key, x, y);
    return;
  }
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

// Câu mốc xương: bấm đúng xương mà xa điểm mốc vẫn là chưa đúng.
function pickSpot(item, key, x, y) {
  const box = $('#anatomy-canvas-host').getBoundingClientRect();
  // Ngay ở mép xương, tia từ con trỏ có thể trượt ra ngoài nên dò thêm vài điểm ảnh xung quanh.
  const points = NUDGES.map(([dx, dy]) => stage.viewer.spotOf(stage.viewer.pin(key, x - box.left + dx, y - box.top + dy)));
  const onBone = item.q.keys.includes(key);
  const offset = Math.min(...item.q.spot.at.map((at) => {
    const spot = stage.viewer.toScreen(stage.viewer.spotAt(at));
    return Math.hypot(spot.x - (x - box.left), spot.y - (y - box.top));
  }));
  if (points.some((point) => (onBone && hitsSpot(item.q.spot, point)) || nearSpot(item.q.spot, point, offset, SPOT_SLOP_PX))) {
    settle(true, x, y);
    return;
  }
  item.wrong.push(key);
  item.tries += 1;
  if (item.tries >= MAX_TRIES) settle(false);
  else render();
}

function showAnswer(q) {
  if (q.spot) stage.viewer?.focusSpot(stage.viewer.spotAt(q.spot.at[0]), { view: q.view, radius: SPOT_FRAME_MM });
  else stage.viewer?.focus(q.keys, { view: q.view });
}

// Điểm mốc nằm trên cơ thể ở tư thế ghép kín nên câu mốc xương không dùng "Tách rời".
function resetExplode() {
  $('#part-explode').value = '0';
  stage.viewer?.setExplode(0);
}

function settle(correct, x, y) {
  shownAt = performance.now();
  const item = round.items[round.index];
  if (item.status !== 'open') return;
  item.status = correct ? 'good' : 'bad';
  item.points = correct ? POINTS[item.tries] - (item.hinted ? HINT_COST : 0) : 0;
  round.streak = correct && item.tries === 0 ? round.streak + 1 : 0;
  if (!correct) {
    const lessonId = stage.lessonOf?.(item.q.keys);
    if (lessonId) recordOutsideAnswer(lessonId, false);
  }
  stage.viewer?.unhideAll();
  showLayers();
  showAnswer(item.q);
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
    labels: { kicker: redo ? 'Xong lượt luyện câu sai' : `Xong bộ "${titleOf(setId)}"` },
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
  const open = !item || item.status === 'open';
  paintSet(item?.set || data?.sets.find((s) => s.id === 'co'), item?.q, !open);
  const bad = (item?.wrong || []).filter((key) => !item.q.spot || !item.q.keys.includes(key)).map((key) => [key, 'bad']);
  if (item?.q.spot) {
    stage.viewer?.mark(open ? Object.fromEntries(bad) : {});
    pin(open ? null : stage.viewer?.spotAt(item.q.spot.at[0]));
    return;
  }
  pin(null);
  stage.viewer?.mark(Object.fromEntries([...bad, ...(open ? [] : item.q.keys.map((key) => [key, 'good']))]));
}

// q.clear: đáp án nằm sâu, nên khi đã trả lời thì các bộ phận khác mờ đi để thấy nó.
function paintSet(set, q, answered = false) {
  if (q?.clear && answered) {
    const around = Object.fromEntries(set.solid.map((system) => [system, CLEAR_GHOST]));
    stage.viewer?.show({ ghost: { ...set.ghost, ...around }, extra: q.keys });
    return;
  }
  stage.viewer?.show(set ? { solid: set.solid, ghost: set.ghost } : { solid: ['muscles', 'skeleton'] });
  // Lớp nông che mất đáp án được bỏ ra sẵn.
  for (const key of q?.lift || []) stage.viewer?.hide(key);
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
  $('#part-explode').disabled = Boolean((station.current() || round?.items[round.index])?.q.spot);
}

const nameOf = (key) => stage.viewer?.info(key)?.viName || 'bộ phận khác';
const liftedNames = (keys) => [...new Set(keys.map((key) => nameOf(key).replace(/ \((trái|phải)\)$/, '').toLowerCase()))].join(', ');

function render() {
  if (!data) {
    $('#part-prompt').innerHTML = '<p class="guess-question">Đang tải bộ câu hỏi...</p>';
    $('#part-side').innerHTML = '';
    return;
  }
  if (station.isOpen()) return;
  stage.remember();
  if (round) {
    renderQuestion();
    renderList();
  } else {
    $('#part-prompt').innerHTML = `<p class="guess-question">Chọn một bộ câu hỏi để ${mode === 'station' ? 'thi chạy trạm' : 'bắt đầu'}.</p>
      <div class="guess-quick" role="group" aria-label="Chọn nhanh bộ câu hỏi">
        <button type="button" class="btn btn-primary btn-small" data-set="${MIX_ID}">${mode === 'station' ? 'Thi ngay' : 'Chơi ngay'}</button>${data.sets.map((set) => `
        <button type="button" class="preset-pill" data-set="${escapeHtml(set.id)}">${escapeHtml(set.title)}</button>`).join('')}
      </div>`;
    renderSets();
  }
}

function renderSets() {
  const best = storage.get(BEST_KEY, {}) || {};
  const prefix = mode === 'station' ? (stationStyle === 'recall' ? station.STATION_RECALL_PREFIX : station.STATION_PREFIX) : '';
  const bestOf = (set) => best[prefix + set.id];
  const rows = [...data.sets, { id: MIX_ID, title: titleOf(MIX_ID), questions: data.sets.flatMap((s) => s.questions) }];
  const hint = mode === 'station' ? STATION_STYLES[stationStyle].hint(data.roundSize) : MODES[mode].hint(data.roundSize);
  $('#part-side').innerHTML = `
    <h2 class="panel-title">Bộ câu hỏi</h2>
    <div class="kb-modes part-modes" role="radiogroup" aria-label="Cách chơi">${Object.entries(MODES).map(([id, { label }]) => `
      <label class="kb-mode"><input type="radio" name="part-mode" value="${id}"${mode === id ? ' checked' : ''}> ${label}</label>`).join('')}</div>
    ${mode === 'station' ? `<div class="kb-modes part-modes" role="radiogroup" aria-label="Kiểu thi chạy trạm">${Object.entries(STATION_STYLES).map(([id, { label }]) => `
      <label class="kb-mode"><input type="radio" name="station-style" value="${id}"${stationStyle === id ? ' checked' : ''}> ${label}</label>`).join('')}</div>` : ''}
    <p class="hint">${hint}</p>
    <div class="guess-sets">${rows.map((set) => `
      <button type="button" class="guess-row" data-set="${escapeHtml(set.id)}">
        <span><b>${escapeHtml(set.title)}</b><small>${bestOf(set)
    ? `Cao nhất ${bestOf(set).score} điểm, đúng ${bestOf(set).correctCount}/${bestOf(set).total}`
    : `${Math.min(data.roundSize, set.questions.length)} ${MODES[mode].unit} mỗi lượt`}</small></span>
        <span class="guess-row-end">${mode === 'station' ? 'Thi' : 'Chơi'}</span>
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
    if (item.wrong.length) {
      const last = item.wrong.at(-1);
      const miss = item.q.spot && item.q.keys.includes(last) ? 'Đúng xương rồi, nhưng mốc này ở chỗ khác trên xương.' : `Đó là ${nameOf(last)}.`;
      note += `<p class="feedback bad">${escapeHtml(miss)} Bạn còn ${left} lần bấm.</p>`;
    }
    if (item.hinted) note += `<p class="guess-hint">Gợi ý: ${escapeHtml(item.q.hint)}</p>`;
    actions = `${item.hinted ? '' : `<button type="button" class="btn btn-ghost btn-small" data-act="hint">Gợi ý (−${HINT_COST} điểm)</button>`}
      <button type="button" class="btn btn-ghost btn-small" data-act="skip">Xem đáp án</button>`;
  } else {
    const head = item.status === 'good' ? `Chính xác! ${answerName(item.q, nameOf)}.` : `Đáp án: ${answerName(item.q, nameOf)}.`;
    note = `<p class="feedback ${item.status} feedback-reveal">${escapeHtml(head)}<small>${escapeHtml(item.q.explain)}</small></p>`;
    const open = items.some((it) => it.status === 'open');
    actions = `<button type="button" class="btn btn-primary btn-small" data-act="next">${round.done ? 'Chọn bộ khác' : open ? 'Câu tiếp theo' : 'Xem kết quả'}</button>${round.done && missedItems().length
      ? `<button type="button" class="btn btn-ghost btn-small" data-act="redo">Luyện lại ${missedItems().length} câu sai</button>` : ''}${item.status === 'bad' || (round.done && missedItems().length)
      ? '<button type="button" class="btn btn-ghost btn-small" data-ask-cat>Hỏi mèo bác sĩ</button>' : ''}`;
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
