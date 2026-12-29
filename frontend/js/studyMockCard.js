// "Thi thử" trên trang Study: chọn khoa và số câu, làm bài có đồng hồ, nộp rồi mới thấy đáp án.
import { $, escapeHtml, storage } from './app.js';
import * as fx from './fx.js';
import { MOCK_SECONDS, MOCK_SIZES, addMockResult, answersToRecord, clockText, isRight, mockList, pickMock, scoreMock } from './studyMock.js';
import { shuffle } from './studyQuestions.js';
import { playSound } from './studySound.js';

const MOCK_KEY = 'qlv_study_mock';     // { groups, size, run: { endAt, startAt, at, items: [{ id, qid, order, choice, flag, group }] } | null }, không đồng bộ
const RESULTS_KEY = 'qlv_study_mocks'; // { [mốc ms]: { right, total } }, đồng bộ theo tài khoản
const HURRY_MS = 60000;                // phút cuối đồng hồ đổi màu
const SPOKEN_MINUTES = [5, 1];         // chỉ đọc giờ còn lại cho trình đọc màn hình ở các mốc này

let host = null;        // { ward(), lessons(), count(id), pick(id), toItem(id, qid), quizOf(id, qid), scope(), record(items), review(items), openLesson, source(quiz), onClose, onView }
let view = null;        // null | 'form' | 'run' | 'done'
let run = null;         // như run trong bộ nhớ, mỗi câu kèm quiz
let asking = false;     // đang hỏi lại trước khi nộp
let timer = 0;

const card = () => $('#study-mock');
const load = () => storage.get(MOCK_KEY) || {};
const save = (change) => storage.set(MOCK_KEY, { ...load(), ...change });
export const mockResults = () => mockList(storage.get(RESULTS_KEY) || {});
const groupOf = (id) => host.ward().groups.get(id);
const answered = () => run.items.filter((item) => item.choice !== null).length;

export function initMockCard(callbacks) {
  host = callbacks;
  moveOldResults();
  $('#study-mock-open').addEventListener('click', () => {
    // Vào Study để mở một bài cụ thể thì bài thi dở chưa hiện: bấm nút là làm tiếp, không ra đề mới đè lên.
    if (view) {
      close();
      return;
    }
    if (load().run) resumeMock();
    if (!view) openForm();
  });
  card().addEventListener('click', onClick);
  card().addEventListener('change', renderEstimate);
  card().addEventListener('submit', (e) => { e.preventDefault(); begin(); });
}

// Kết quả trước đây nằm chung khoá với bài đang làm nên không đồng bộ được.
function moveOldResults() {
  const { past, ...rest } = load();
  if (!past) return;
  storage.set(RESULTS_KEY, past.reduce((all, row) => addMockResult(all, row.at, row), storage.get(RESULTS_KEY) || {}));
  storage.set(MOCK_KEY, rest);
}

// Mở lại bài đang làm dở. Đồng hồ là giờ thật nên vẫn chạy khi rời trang; hết giờ thì nộp luôn phần đã làm.
export function resumeMock() {
  const kept = load().run;
  if (view || !kept) return;
  const items = kept.items.map((item) => ({ ...item, quiz: item.quiz || (host.lessons().has(item.id) ? host.quizOf(item.id, item.qid) : null) }));
  // Nội dung bài học đã đổi từ lúc làm: không chấm được cho đúng nên bỏ.
  if (items.some((item) => !item.quiz || item.order.length !== item.quiz.options.length || !groupOf(item.group))) {
    save({ run: null });
    return;
  }
  run = { ...kept, items };
  startRun();
}

export function leaveMock() {
  clearInterval(timer);
  view = null;
  run = null;
  asking = false;
  show();
}

export const isMockRunning = () => view === 'run';

// Rời bài đang làm mà không nộp: bài và đồng hồ nằm trong bộ nhớ, bấm "Thi thử" là làm tiếp.
export function pauseMock() {
  if (view === 'run') close();
}

function show() {
  card().hidden = !view;
  $('#screen-study').classList.toggle('is-mock', view === 'run' || view === 'done');
  $('#study-mock-open').setAttribute('aria-expanded', String(Boolean(view)));
  host.onView();
}

function close() {
  const wasForm = view === 'form';
  leaveMock();
  if (!wasForm) host.onClose();
  $('#study-mock-open').focus({ preventScroll: true });
}

function focusTitle() {
  $('#study-mock-title').focus({ preventScroll: true });
}

// ---------- Chọn đề ----------

function openForm() {
  if (!host.lessons().size) return;
  view = 'form';
  show();
  const { groups, size = MOCK_SIZES[1] } = load();
  const past = mockResults();
  const all = [...host.ward().groups.values()];
  const chosen = groups || host.scope();
  const picked = chosen.length ? chosen : all.map((g) => g.id);
  card().innerHTML = `<form class="study-exam-form" novalidate>
    <h2 class="panel-title" id="study-mock-title" tabindex="-1">Thi thử</h2>
    <p class="hint">Mỗi câu ${MOCK_SECONDS} giây tính chung cả bài. Đáp án chỉ hiện sau khi nộp, đồng hồ vẫn chạy khi bạn rời trang.</p>
    <div class="study-mock-sizes"><span id="study-mock-size-label">Số câu</span>
      <div class="kb-modes" role="radiogroup" aria-labelledby="study-mock-size-label">${MOCK_SIZES.map((n) =>
    `<label class="kb-mode"><input type="radio" name="mock-size" value="${n}"${n === size ? ' checked' : ''}> ${n}</label>`).join('')}</div></div>
    <fieldset>
      <legend>Khoa có trong đề</legend>
      <button type="button" class="preset-pill" data-mock-all>Chọn tất cả</button>
      <div class="study-exam-groups">${all.map((g) => `<label class="study-exam-group">
        <input type="checkbox" name="mock-group" value="${escapeHtml(g.id)}"${picked.includes(g.id) ? ' checked' : ''}><span>${escapeHtml(g.title)}</span></label>`).join('')}</div>
    </fieldset>
    <p class="study-exam-note" id="study-mock-estimate" role="status"></p>
    ${past.length ? `<p class="hint">Các lần gần đây: ${past.slice(-5).map((p) => `${p.right}/${p.total}`).join(', ')}.</p>` : ''}
    <div class="study-exam-actions">
      <button type="submit" class="btn btn-primary btn-small">Bắt đầu thi</button>
      <button type="button" class="btn btn-ghost btn-small" data-mock-close>Huỷ</button>
    </div>
  </form>`;
  renderEstimate();
  focusTitle();
  card().scrollIntoView({ block: 'nearest' });
}

const boxes = () => [...document.querySelectorAll('#study-mock [name="mock-group"]')];

function draft() {
  const groups = boxes().filter((box) => box.checked).map((box) => box.value);
  const size = Number($('#study-mock [name="mock-size"]:checked').value);
  const wards = groups.map(groupOf);
  const ids = [...new Set(wards.flatMap((g) => g.lessons))];
  return { groups, size, wards, ids, count: Math.min(size, ids.reduce((sum, id) => sum + host.count(id), 0)) };
}

function renderEstimate() {
  if (view !== 'form') return;
  const { groups, size, count } = draft();
  const out = $('#study-mock-estimate');
  out.classList.remove('is-error');
  $('[data-mock-all]').textContent = groups.length === boxes().length ? 'Bỏ chọn tất cả' : 'Chọn tất cả';
  if (!groups.length) out.textContent = 'Chọn ít nhất một khoa.';
  else {
    out.textContent = `${count} câu trong ${Math.ceil((count * MOCK_SECONDS) / 60)} phút, ${count < groups.length ? `lấy ngẫu nhiên ${count} trong ${groups.length} khoa` : `chia đều cho ${groups.length} khoa`}.${
      count < size ? ' Các khoa đã chọn chỉ có chừng này câu.' : ''}`;
  }
}

function begin() {
  const { groups, size, wards, ids } = draft();
  if (!groups.length) {
    $('#study-mock-estimate').classList.add('is-error');
    boxes()[0].focus();
    return;
  }
  // Xáo khoa và bài, không thì đề ngắn luôn hỏi các khoa và bài đứng đầu danh sách.
  const mixed = shuffle(wards).map((g) => ({ id: g.id, lessons: shuffle(g.lessons) }));
  const items = pickMock(mixed, new Map(ids.map((id) => [id, host.pick(id)])), size)
    .map(({ id, qid, group }) => ({ ...host.toItem(id, qid), group, flag: false }));
  const now = Date.now();
  run = { startAt: now, endAt: now + items.length * MOCK_SECONDS * 1000, at: 0, items };
  save({ groups, size });
  keepRun();
  playSound('open');
  startRun();
}

// Câu về cơ có phương án nhiễu chọn ngẫu nhiên mỗi lần dựng, nên phải giữ nguyên câu; câu soạn sẵn thì chỉ cần mã.
function keepRun() {
  save({ run: { ...run, items: run.items.map(({ quiz, ...item }) => (quiz.muscle ? { ...item, quiz } : item)) } });
}

// ---------- Làm bài ----------

function startRun() {
  view = 'run';
  asking = false;
  show();
  clearInterval(timer);
  if (Date.now() >= run.endAt) {
    submit(true);
    return;
  }
  renderRun();
  timer = setInterval(tick, 500);
  focusTitle();
  card().scrollIntoView({ block: 'start' });
}

function tick() {
  const left = run.endAt - Date.now();
  if (left <= 0) {
    submit(true);
    return;
  }
  const clock = $('#study-mock-clock');
  const text = clockText(left);
  if (clock.textContent === text) return;
  clock.textContent = text;
  clock.classList.toggle('is-hurry', left <= HURRY_MS);
  const spoken = SPOKEN_MINUTES.find((minutes) => text === `${minutes}:00`);
  if (spoken) $('#study-mock-spoken').textContent = `Còn ${spoken} phút.`;
}

const dotState = (item, i) => [item.choice !== null && 'is-done', item.flag && 'is-flag', i === run.at && 'is-now'].filter(Boolean).join(' ');
const dotLabel = (item, i) => `Câu ${i + 1}, ${item.choice === null ? 'chưa trả lời' : 'đã trả lời'}${item.flag ? ', đã đánh dấu' : ''}`;

function renderRun() {
  const { items, at } = run;
  const item = items[at];
  const blank = items.length - answered();
  card().innerHTML = `
    <div class="study-mock-bar">
      <h2 class="study-mock-count" id="study-mock-title" tabindex="-1">Câu ${at + 1}/${items.length}</h2>
      <span class="study-mock-clock${run.endAt - Date.now() <= HURRY_MS ? ' is-hurry' : ''}" id="study-mock-clock" role="timer" aria-label="Thời gian còn lại">${clockText(run.endAt - Date.now())}</span>
      <button type="button" class="btn btn-ghost btn-small" data-mock-ask>Nộp bài</button>
      <span class="visually-hidden" id="study-mock-spoken" role="status"></span>
    </div>
    ${asking ? `<div class="study-mock-ask" role="alertdialog" aria-labelledby="study-mock-ask">
      <p id="study-mock-ask">${blank ? `Còn ${blank} câu chưa trả lời, các câu này tính là sai.` : 'Bạn đã trả lời hết.'} Nộp bài bây giờ?</p>
      <button type="button" class="btn btn-primary btn-small" data-mock-submit>Nộp bài</button>
      <button type="button" class="btn btn-ghost btn-small" data-mock-back>Làm tiếp</button></div>` : ''}
    <div class="study-mock-body">
      <div class="study-quiz">
        <p id="study-mock-question">${escapeHtml(item.quiz.question)}</p>
        <div class="study-quiz-options" role="group" aria-labelledby="study-mock-question">
          ${item.order.map((i) => `<button type="button" data-mock-answer="${i}" aria-pressed="${i === item.choice}">${escapeHtml(item.quiz.options[i])}</button>`).join('')}
        </div>
        <div class="study-mock-steps">
          <button type="button" class="btn btn-ghost btn-small" data-mock-go="${at - 1}"${at ? '' : ' disabled'}>Câu trước</button>
          <button type="button" class="preset-pill study-hard" data-mock-flag aria-pressed="${item.flag}">Đánh dấu</button>
          ${at + 1 < items.length ? `<button type="button" class="btn btn-primary btn-small" data-mock-go="${at + 1}">Câu tiếp</button>`
    : '<button type="button" class="btn btn-primary btn-small" data-mock-ask>Nộp bài</button>'}
        </div>
      </div>
      <nav class="study-mock-dots" aria-label="Danh sách câu">${items.map((it, i) =>
    `<button type="button" class="${dotState(it, i)}" data-mock-go="${i}" aria-label="${dotLabel(it, i)}"${i === at ? ' aria-current="true"' : ''}>${i + 1}</button>`).join('')}</nav>
    </div>`;
}

function answer(choice) {
  const item = run.items[run.at];
  // Bấm lại đáp án đang chọn thì bỏ chọn.
  item.choice = item.choice === choice ? null : choice;
  keepRun();
  playSound('flip');
  document.querySelectorAll('[data-mock-answer]').forEach((btn) => btn.setAttribute('aria-pressed', String(Number(btn.dataset.mockAnswer) === item.choice)));
  syncDot();
}

function syncDot() {
  const dot = $(`.study-mock-dots [data-mock-go="${run.at}"]`);
  dot.className = dotState(run.items[run.at], run.at);
  dot.setAttribute('aria-label', dotLabel(run.items[run.at], run.at));
}

function go(at) {
  run.at = at;
  asking = false;
  keepRun();
  renderRun();
  focusTitle();
}

function ask(open) {
  asking = open;
  renderRun();
  if (open) $('[data-mock-submit]').focus();
  else focusTitle();
}

// ---------- Nộp bài ----------

function submit(late = false) {
  clearInterval(timer);
  view = 'done';
  run.late = late;
  run.usedMs = Math.min(Date.now(), run.endAt) - run.startAt;
  const { right, total } = scoreMock(run.items);
  // Xoá bài đang làm trước khi ghi lịch ôn, để tải lại trang không tính hai lần.
  save({ run: null });
  storage.set(RESULTS_KEY, addMockResult(storage.get(RESULTS_KEY) || {}, Date.now(), { right, total }));
  host.record(answersToRecord(run.items));
  show();
  renderDone();
  playSound('done');
  if (right / total >= 0.8) fx.confettiRain({ durationMs: 1600 });
  focusTitle();
  card().scrollIntoView({ block: 'start' });
}

const wrongItems = () => run.items.filter((item) => !isRight(item));

function renderDone() {
  const { right, total, blank, groups } = scoreMock(run.items);
  const wrong = wrongItems();
  card().innerHTML = `
    <div class="study-exam-head">
      <div>
        <p class="eyebrow">Kết quả thi thử</p>
        <h2 class="panel-title" id="study-mock-title" tabindex="-1">Đúng <i>${right}/${total} câu</i></h2>
        <p class="hint">${run.late ? 'Hết giờ, bài đã tự nộp' : `Làm trong ${clockText(run.usedMs)}`}${blank ? `, ${blank} câu bỏ trống` : ''}.</p>
      </div>
      <button type="button" class="btn btn-ghost btn-small" data-mock-close>Đóng</button>
    </div>
    <h3>Theo từng khoa</h3>
    <ul class="study-mock-groups">${groups.map((g) => `<li><span>${escapeHtml(groupOf(g.id).title)}</span><b>${g.right}/${g.total}</b>
      <span class="anatomy-progress-track" aria-hidden="true"><span class="anatomy-progress-fill" style="transform: scaleX(${g.right / g.total})"></span></span></li>`).join('')}</ul>
    <div class="study-exam-actions">
      ${wrong.length ? `<button type="button" class="btn btn-primary btn-small" data-mock-review>Ôn lại ${wrong.length} câu sai</button>` : ''}
      <button type="button" class="btn btn-ghost btn-small" data-mock-again>Thi đề khác</button>
    </div>
    ${wrong.length ? `<h3>Xem lại câu sai</h3>${wrong.map((item) => wrongHtml(item)).join('')}`
    : '<p class="study-exam-note is-done">Bạn trả lời đúng tất cả.</p>'}`;
}

function wrongHtml({ id, quiz, choice }) {
  return `<article class="study-mock-wrong">
    <h4>${escapeHtml(quiz.question)}</h4>
    <p class="is-yours">${choice === null ? 'Bạn bỏ trống câu này.' : `Bạn chọn: ${escapeHtml(quiz.options[choice])}`}</p>
    <p class="is-answer">Đáp án: ${escapeHtml(quiz.options[quiz.answer])}</p>
    <p>${escapeHtml(quiz.explain)}</p>
    ${quiz.source ? `<p class="hint">${escapeHtml(host.source(quiz))}</p>` : ''}
    <button type="button" class="preset-pill" data-mock-lesson="${escapeHtml(id)}">Mở bài ${escapeHtml(host.lessons().get(id).title)}</button>
  </article>`;
}

function onClick(e) {
  const btn = e.target.closest('button');
  if (!btn) return;
  const { dataset } = btn;
  if (dataset.mockAnswer) answer(Number(dataset.mockAnswer));
  else if (dataset.mockGo) go(Number(dataset.mockGo));
  else if ('mockFlag' in dataset) {
    const item = run.items[run.at];
    item.flag = !item.flag;
    btn.setAttribute('aria-pressed', String(item.flag));
    keepRun();
    syncDot();
  } else if ('mockAsk' in dataset) ask(true);
  else if ('mockBack' in dataset) ask(false);
  else if ('mockSubmit' in dataset) submit();
  else if ('mockClose' in dataset) close();
  else if ('mockAgain' in dataset) {
    leaveMock();
    openForm();
  } else if ('mockReview' in dataset) {
    const items = wrongItems();
    leaveMock();
    host.review(items);
  } else if (dataset.mockLesson) {
    leaveMock();
    host.openLesson(dataset.mockLesson);
  } else if ('mockAll' in dataset) {
    const all = boxes().every((box) => box.checked);
    boxes().forEach((box) => { box.checked = !all; });
    renderEstimate();
  }
}
