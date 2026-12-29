// "Thi chạy trạm" của trò Đoán bộ phận: 10 trạm, mỗi trạm một cấu trúc được đánh dấu trên mô hình và 4 tên để chọn.
// Hết giờ thì tự sang trạm sau, không quay lại, chỉ biết đúng sai khi xong. partGame.js gọi các hàm ở đây khi lượt thi đang mở.
import { $, escapeHtml, storage } from './app.js';
import { openCelebration } from './celebrate.js';
import { answerName, askedAbout, matchStationTyped, stationChoices, stationSide } from './stationRules.js';
import { recordOutsideAnswer } from './study.js';

const BEST_KEY = 'qlv_guess_best';
export const STATION_PREFIX = 'tram-';
export const STATION_RECALL_PREFIX = 'tram-go-';
export const STATION_SECONDS = 40;
const POINTS = 100;
const HURRY_SECONDS = 10;
const TICK_MS = 250;
const MARGIN = 1.9;
const SPOT_RADIUS_MM = 90;
// Bộ phận chiếm ít hơn chừng này khung hình thì coi như bị che, các lớp khác sẽ mờ đi.
const MIN_VISIBLE = 0.0015;
const DIMMED = 0.2;
const isThin = (layer) => layer === 'vessels' || layer === 'nerves';

let host = null;       // { stage, showLayers(item), pin(point, state), exit(), replay() }
let exam = null;       // { setId, title, items: [{ q, set, answer, choices, choice }], index, deadline, left, startedAt, spent, done }
let ticker = 0;

export const isOpen = () => Boolean(exam);
export const isDone = () => Boolean(exam?.done);
export const current = () => exam?.items[exam.index] || null;

export function start(nextHost, { setId, title, picked, style = 'choice' }) {
  host = nextHost;
  const { viewer } = host.stage;
  const examStyle = style === 'recall' ? 'recall' : 'choice';
  const nameOf = (key) => viewer.info(key)?.viName || '';
  const aliasesOf = (q) => (q.spot || q.answer
    ? (q.aliases || [])
    : [...new Set([...(q.aliases || []), ...q.keys.map((k) => viewer.info(k)?.enName?.replace(/\s*\((?:Left|Right)\)$/, '')).filter(Boolean)])]);
  const placeOf = (q) => (q.spot ? viewer.spotAt(q.spot.at[0]) : viewer.centerOf(stationSide(q.keys)[0]));
  const distance = (a, b) => placeOf(a).distanceTo(placeOf(b));
  exam = {
    setId, title, style: examStyle, index: 0, left: STATION_SECONDS * 1000, deadline: 0, spent: 0, done: false,
    items: picked.map(({ q, set }) => ({
      q,
      set,
      answer: answerName(q, nameOf),
      aliases: aliasesOf(q),
      choices: examStyle === 'recall' ? [] : stationChoices(q, set, nameOf, distance),
      choice: examStyle === 'recall' ? '' : null,
    })),
  };
  openStation(0);
}

// Lượt thi đang mở, để tải lại trang vẫn thi tiếp (guessing.js giữ). Câu hỏi chỉ ghi mã, nội dung lấy lại từ dữ liệu.
export function snapshot() {
  if (!exam) return null;
  const left = exam.deadline ? Math.max(0, exam.deadline - performance.now()) : exam.left;
  const { setId, title, style, index, spent, done, items } = exam;
  return {
    setId, title, style, index, left, spent, done,
    items: items.map(({ q, set, answer, aliases, choices, choice }) => ({
      id: q.id, set: set.id, answer, aliases, choices, choice,
    })),
  };
}

// find({ id, set }) -> { q, set }. Đồng hồ chạy tiếp khi mô hình tải xong (partGame.onModelReady).
export function restore(nextHost, saved, find) {
  host = nextHost;
  const style = saved.style === 'recall' ? 'recall' : 'choice';
  exam = {
    ...saved,
    style,
    deadline: 0,
    items: saved.items.map((item) => ({ aliases: [], ...item, ...find(item) })),
  };
}

export function stop() {
  clearInterval(ticker);
  exam = null;
}

// Rời tab hoặc màn hình thì đồng hồ dừng, quay lại chạy tiếp.
export function pause() {
  clearInterval(ticker);
  if (exam && !exam.done && exam.deadline) {
    exam.left = Math.max(0, exam.deadline - performance.now());
    exam.deadline = 0;
  }
}

export function resume() {
  if (!exam) return;
  render();
  if (!exam.done && !exam.deadline && host.stage.viewer) runClock();
}

function runClock() {
  clearInterval(ticker);
  exam.deadline = performance.now() + exam.left;
  ticker = setInterval(tick, TICK_MS);
  tick();
}

function tick() {
  const left = Math.max(0, exam.deadline - performance.now());
  const seconds = Math.ceil(left / 1000);
  const clock = $('#station-clock');
  if (clock) {
    clock.textContent = `${seconds} giây`;
    clock.classList.toggle('is-hurry', seconds <= HURRY_SECONDS);
  }
  const bar = $('#station-bar');
  if (bar) bar.style.transform = `scaleX(${left / (STATION_SECONDS * 1000)})`;
  if (left <= 0) next();
}

function openStation(index) {
  exam.index = index;
  exam.left = STATION_SECONDS * 1000;
  exam.deadline = 0;
  showStation();
  render();
  if (host.stage.viewer) runClock();
}

// Đưa camera tới cấu trúc của trạm đang xem; mô hình vừa tải lại cũng gọi hàm này.
export function showStation() {
  const { viewer } = host.stage;
  if (!viewer || !exam) return;
  const item = current();
  const { q, set } = item;
  host.showLayers(item);
  if (q.spot) {
    const point = viewer.spotAt(q.spot.at[0]);
    host.pin(point, exam.done ? 'good' : 'ask');
    viewer.focusSpot(point, { view: q.view, radius: SPOT_RADIUS_MM });
    return;
  }
  host.pin(null);
  // Đáp án có nhiều phần thì đánh dấu đủ, camera chỉ cần tới một bên.
  const near = stationSide(q.keys);
  // Mạch và dây thần kinh chen sát nhau, cùng màu: làm mờ cả lớp để thấy rõ cái đang hỏi.
  const spotlight = (dim) => viewer.show({
    solid: set.solid.filter((layer) => !dim(layer)),
    ghost: { ...set.ghost, ...Object.fromEntries(set.solid.filter(dim).map((layer) => [layer, DIMMED])) },
    extra: q.keys,
  });
  if (set.solid.some(isThin)) spotlight(isThin);
  const best = near.map((key) => ({ key, ...viewer.bestView(key, MARGIN) })).sort((a, b) => b.share - a.share)[0];
  if (best.share < MIN_VISIBLE) spotlight(() => true);
  viewer.mark(Object.fromEntries(q.keys.map((key) => [key, exam.done ? 'good' : 'select'])));
  viewer.focus(near, { view: best.share ? best.view : q.view, margin: MARGIN });
}

function next() {
  if (exam.style === 'recall') current().choice = String(current().choice || '').trim();
  exam.spent += STATION_SECONDS * 1000 - Math.max(0, exam.deadline - performance.now());
  clearInterval(ticker);
  if (exam.index + 1 < exam.items.length) openStation(exam.index + 1);
  else finish();
}

const isRight = (item) => (exam?.style === 'recall'
  ? matchStationTyped(item.choice, item.answer, { extraNames: item.aliases })
  : item.choice === item.answer);

// Các trạm sai của lượt vừa nộp, để hỏi mèo bác sĩ. Đang thi thì không cho biết gì.
export function chatContext() {
  if (!exam.done) return null;
  const missed = exam.items.filter((item) => !isRight(item));
  return askedAbout((missed.length ? missed : [current()]).map((item) => ({
    question: 'Cấu trúc được đánh dấu trên mô hình tên là gì?', answer: item.answer, picked: item.choice || '', explain: item.q.explain, right: isRight(item),
  })));
}

function finish() {
  exam.done = true;
  const { items, setId, title } = exam;
  for (const item of items) {
    if (!isRight(item)) {
      const lessonId = host.stage.lessonOf?.(item.q.keys);
      if (lessonId) recordOutsideAnswer(lessonId, false);
    }
  }
  const correctCount = items.filter(isRight).length;
  const score = correctCount * POINTS;
  const key = (exam.style === 'recall' ? STATION_RECALL_PREFIX : STATION_PREFIX) + setId;
  const best = storage.get(BEST_KEY, {}) || {};
  if (score > (best[key]?.score ?? -1)) storage.set(BEST_KEY, { ...best, [key]: { score, correctCount, total: items.length } });
  showStation();
  render();
  openCelebration({
    correctCount, total: items.length, score, completionTime: exam.spent / 1000,
    labels: { kicker: `Xong lượt chạy trạm "${title}"` },
    onReplay: host.replay,
  });
}

export function onInput(e) {
  if (!exam || exam.done || exam.style !== 'recall') return false;
  const input = e.target.closest('#station-recall-input');
  if (!input) return false;
  current().choice = input.value;
  const nextBtn = $('#station-next');
  if (nextBtn) nextBtn.textContent = nextLabel();
  host.stage.remember();
  return true;
}

export function onSubmit(e) {
  if (!exam || exam.done || exam.style !== 'recall') return false;
  const input = e?.target?.querySelector?.('#station-recall-input') || $('#station-recall-input');
  if (input) current().choice = input.value.trim();
  next();
  return true;
}

// Trả về true nếu cú bấm thuộc về lượt thi.
export function onClick(e) {
  if (!exam) return false;
  const option = e.target.closest('button[data-station-choice]');
  if (option && !exam.done && exam.style !== 'recall') {
    const item = current();
    item.choice = item.choices[Number(option.dataset.stationChoice)];
    for (const btn of document.querySelectorAll('#part-prompt [data-station-choice]')) {
      const picked = btn === option;
      btn.classList.toggle('picked', picked);
      btn.setAttribute('aria-pressed', String(picked));
    }
    $('#station-next').textContent = nextLabel();
    return true;
  }
  const act = e.target.closest('button[data-station-act]')?.dataset.stationAct;
  if (act === 'next') next();
  else if (act === 'exit') host.exit();
  else if (act === 'replay') host.replay();
  const row = e.target.closest('button[data-station]');
  if (row && exam.done) {
    exam.index = Number(row.dataset.station);
    showStation();
    render();
  }
  return Boolean(act || row);
}

// ---------- Hiển thị ----------

function nextLabel() {
  if (exam.index + 1 === exam.items.length) return 'Nộp bài';
  const hasChoice = exam.style === 'recall' ? Boolean(String(current().choice || '').trim()) : Boolean(current().choice);
  return hasChoice ? 'Trạm tiếp theo' : 'Bỏ qua trạm này';
}

function render() {
  host.stage.remember();
  const item = current();
  const { items, index, done } = exam;
  const ask = item.q.spot ? 'Mốc xương ở chỗ chấm đỏ tên là gì?' : 'Cấu trúc đang được tô sáng tên là gì?';
  if (done) {
    const right = isRight(item);
    const verb = exam.style === 'recall' ? 'gõ' : 'chọn';
    const yours = right ? '' : item.choice ? ` Bạn đã ${verb}: ${item.choice}.` : ` Bạn chưa ${verb} đáp án.`;
    $('#part-prompt').innerHTML = `
      <div class="guess-meta"><span class="chip">Trạm ${index + 1}/${items.length}</span><span class="chip">Đúng ${items.filter(isRight).length}/${items.length}</span></div>
      <p class="feedback ${right ? 'good' : 'bad'}">${escapeHtml(`${right ? 'Đúng' : 'Đáp án'}: ${item.answer}.${yours}`)}<small>${escapeHtml(item.q.explain)}</small></p>
      <div class="guess-actions"><button type="button" class="btn btn-primary btn-small" data-station-act="replay">Thi lượt khác</button>
        <button type="button" class="btn btn-ghost btn-small" data-station-act="exit">Chọn bộ khác</button>${items.every(isRight) ? ''
    : '<button type="button" class="btn btn-ghost btn-small" data-ask-cat>Hỏi mèo bác sĩ</button>'}</div>`;
  } else {
    const answerArea = exam.style === 'recall'
      ? `<form id="station-recall-form" class="stack"><input id="station-recall-input" type="text" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Gõ tên cấu trúc (có hoặc không dấu)..." aria-label="Tên cấu trúc" value="${escapeHtml(item.choice || '')}"><div class="guess-actions"><button type="submit" class="btn btn-primary btn-small">Xác nhận trạm</button></div></form>`
      : `<div class="options station-options">${item.choices.map((name, i) => `
        <button type="button" class="option${item.choice === name ? ' picked' : ''}" data-station-choice="${i}" aria-pressed="${item.choice === name}"><span class="opt-letter">${'ABCD'[i]}</span><span>${escapeHtml(name)}</span></button>`).join('')}</div>`;
    $('#part-prompt').innerHTML = `
      <div class="guess-meta station-meta"><span class="chip">Trạm ${index + 1}/${items.length}</span><span class="chip station-clock" id="station-clock" role="timer" aria-live="off">${STATION_SECONDS} giây</span>
        <button type="button" class="btn btn-primary btn-small" id="station-next" data-station-act="next">${nextLabel()}</button></div>
      <div class="station-track" aria-hidden="true"><span id="station-bar"></span></div>
      <p class="guess-question">${ask}</p>
      ${answerArea}`;
  }
  const state = (it) => (isRight(it) ? ['is-good', 'Đúng'] : ['is-bad', it.choice ? 'Sai' : 'Bỏ trống']);
  $('#part-side').innerHTML = `
    <div class="anatomy-card-head"><h2 class="panel-title">${escapeHtml(exam.title)}</h2>
      <button type="button" class="btn btn-ghost btn-small" data-station-act="exit">Đổi bộ</button></div>
    ${done ? '' : `<p class="hint">Mỗi trạm ${STATION_SECONDS} giây. Hết giờ thì tự sang trạm sau và không quay lại được. Kết quả hiện khi xong ${items.length} trạm.</p>`}
    <ol class="guess-list">${items.map((it, i) => {
    const [tone, label] = done ? state(it) : ['is-open', i < index ? 'Đã qua' : i === index ? 'Đang làm' : ''];
    return `
      <li><button type="button" class="guess-row ${tone}${i === index ? ' is-current' : ''}" data-station="${i}"${done ? '' : ' disabled'}${i === index ? ' aria-current="true"' : ''}>
        <span class="guess-num">${i + 1}</span><span class="guess-row-text">${done ? escapeHtml(it.answer) : `Trạm ${i + 1}`}</span>
        ${label ? `<span class="guess-row-end">${label}</span>` : ''}
      </button></li>`;
  }).join('')}</ol>`;
}
