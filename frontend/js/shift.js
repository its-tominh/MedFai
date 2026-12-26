// "Ca trực hôm nay": thẻ đầu trang Study và màn ca trực toàn khung (#ca-truc).
// Một ca: đọc bệnh án, bấm chỗ tổn thương trên mô hình 3D, trả lời 3 câu, rồi mèo chúc mừng.
// Nội dung: /data/shift-cases.json. Chuỗi ngày: shiftLog.js, lưu ở qlv_shift. Câu sai đi vào lịch ôn của Study.
import { $, api, escapeHtml, isPlayerMode, showScreen, state, storage, toastError } from './app.js';
import { closeCelebration, openCelebration } from './celebrate.js';
import { createLesionStage } from './lesionStage.js';
import { closeModelFocus, refreshModelFocus, registerModelFocus, showModelFocusSide } from './modelFocus.js';
import { setPoster } from './modelFiles.js';
import { isLiteModel, isPlainModel, loadLibrary, preloadBody, setModelQuality } from './modelQuality.js';
import { closeShift, dayKey, emptyLog, isDone, lastWeek, pickCase, streakOf } from './shiftLog.js';
import { recordOutsideAnswer } from './study.js';

const PAGE_TITLE = 'Ca trực hôm nay | MedFai';
const LOG_KEY = 'qlv_shift';
const RUN_KEY = 'qlv_shift_run';          // ca đang làm dở, để tải lại trang vẫn làm tiếp được
const REMIND_KEY = 'qlv_shift_reminded';   // { day, flows }: mỗi luồng chỉ nhắc một lần trong ngày
const REMIND_DELAY_MS = 1500;
const smallScreen = matchMedia('(max-width: 640px), (max-height: 480px) and (pointer: coarse)');
const MAX_TRIES = 2;
const LOCATE_POINTS = [100, 50];
const ANSWER_POINTS = 100;
const VIEW_BAR_PX = 52;
const FRAME_MARGIN = 1.5;
const FOUND_GHOST = 0.16;
const TOUCH_SLOP_PX = 16;
const wide = window.matchMedia('(min-width: 921px)');

let cases = null;
let lessonTitles = {};
let run = null;            // { info, day, practice, step, wrong, located, at, answers, spent (ms) }
let resumedAt = 0;
let active = false;
let session = 0;
let viewer = null;
let lesion = null;         // tổn thương trên mô hình, chỉ hiện khi đã có đáp án
let viewerReady = false;
let viewerFailed = false;
let libFailed = false;
let remindTimer = 0;

export function init() {
  $('#shift-open').addEventListener('click', () => showScreen('shift'));
  $('#shift-exit').addEventListener('click', () => showScreen('study'));
  $('#shift-panel').addEventListener('click', onPanelClick);
  lesion = createLesionStage($('#shift-lesion'), {
    viewer: () => (viewerReady ? viewer : null),
    onReady: () => {
      if (!run || !isLocated()) return;
      paint();
      if (run.step === 'locate') render();
    },
  });
  $('#shift-views').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-view]');
    if (btn && viewerReady && !lesion.look(btn.dataset.view)) viewer.look(btn.dataset.view);
  });
  registerModelFocus('shift', {
    frame: '#shift-body', main: '.shift-model', stage: '#shift-stage', sides: '#shift-panel',
    title: () => $('#shift-title')?.textContent || 'Ca trực hôm nay',
    sideLabel: () => (run?.step === 'read' ? 'Bệnh án' : 'Câu hỏi'),
    viewer: () => viewer,
  });
  $('#shift-3d-retry').addEventListener('click', () => {
    // Trình duyệt có thể nhớ lần import() hỏng, nên lỗi thư viện chỉ tải lại trang mới chắc chắn hết.
    if (libFailed) location.reload();
    else if (active) startViewer();
  });
  document.addEventListener('qlv:screen', (e) => {
    clearTimeout(remindTimer);
    window.removeEventListener('scroll', remind);
    if (e.detail.name === 'study') renderCard();
    else if (e.detail.name !== 'shift') remindTimer = setTimeout(remind, REMIND_DELAY_MS);
  });
  document.addEventListener('qlv:progress-synced', () => {
    if (state.current === 'study') renderCard();
  });
  document.addEventListener('visibilitychange', () => {
    // Tab mở qua đêm: quay lại thì thẻ phải là của ngày mới.
    if (!document.hidden && state.current === 'study') renderCard();
    // Khóa máy hay sang tab khác giữa ca thì không tính vào thời gian làm bài.
    if (!active || !run || run.step === 'done') return;
    if (document.hidden) holdClock();
    else resumedAt = performance.now();
  });
}

export async function enter({ sameScreen } = {}) {
  document.title = PAGE_TITLE;
  if (sameScreen && active) return;
  active = true;
  session += 1;
  document.body.classList.add('is-shift');
  await openToday();
}

export function leave() {
  closeModelFocus({ instant: true });
  active = false;
  session += 1;
  document.body.classList.remove('is-shift');
  closeCelebration(true);
  stopViewer();
  if (!run || run.step === 'done') return;
  if (run.practice) run = null;
  else holdClock();
}

const readLog = () => ({ ...emptyLog(), ...storage.get(LOG_KEY) });

const spentMs = () => run.spent + performance.now() - resumedAt;

function holdClock() {
  run.spent = spentMs();
  resumedAt = performance.now();
  saveRun();
}

function saveRun() {
  if (run.practice) return;
  if (run.step === 'done') storage.remove(RUN_KEY);
  else storage.set(RUN_KEY, { ...run, info: undefined, caseId: run.info.id, spent: spentMs() });
}

// Ca làm dở của hôm nay, hoặc null. Bộ ca có thể đã đổi từ lúc lưu nên chỉ nhận khi còn khớp.
function savedRun(list, today) {
  const saved = storage.get(RUN_KEY);
  const info = saved?.day === today && list.find((c) => c.id === saved.caseId);
  return info && saved.answers?.length === info.questions.length ? { ...saved, info } : null;
}

async function loadCases() {
  cases ??= (await api('/data/shift-cases.json')).cases;
  return cases;
}

// ---------- Thẻ trên trang Study ----------

async function renderCard() {
  const log = readLog();
  const today = dayKey();
  const done = isDone(log, today) && Boolean(log.result);
  const streak = streakOf(log, today);
  $('#shift-card').classList.toggle('is-done', done);
  $('#shift-card-kicker').textContent = done ? 'Đã trực hôm nay' : 'Ca trực hôm nay';
  $('#shift-card-streak').hidden = !streak;
  $('#shift-card-streak').textContent = `Chuỗi ${streak} ngày`;
  $('#shift-open').classList.toggle('btn-primary', !done);
  $('#shift-open').classList.toggle('btn-ghost', done);
  $('#shift-card-note').textContent = done ? `Đúng ${log.result.right}/${log.result.total} câu. Mai có ca mới.`
    : streak ? 'Khoảng 5 phút. Trực hôm nay để giữ chuỗi.'
      : log.last ? 'Khoảng 5 phút. Trực hôm nay để bắt đầu chuỗi mới.' : 'Khoảng 5 phút. Trực ca đầu tiên để bắt đầu chuỗi ngày học.';
  $('#shift-card-week').innerHTML = weekHtml(log, today);
  let text = 'Một ca bệnh ngắn đang chờ bạn.';
  let label = done ? 'Xem lại' : 'Vào ca';
  $('#shift-open').textContent = label;
  try {
    const list = await loadCases();
    const half = savedRun(list, today);
    if (!done && half && half.step !== 'read') label = 'Làm tiếp';
    text = done ? list.find((c) => c.id === log.result.caseId)?.disease || '' : (half?.info || pickCase(list, log)).teaser;
  } catch { /* vẫn vào ca được: màn ca trực tự báo lỗi và có nút tải lại */ }
  $('#shift-card-title').textContent = text;
  $('#shift-open').textContent = label;
}

const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

const weekHtml = (log, today) => lastWeek(log, today).map(({ day, done }) => {
  const [y, m, d] = day.split('-').map(Number);
  const state = `${done ? 'đã trực' : 'chưa trực'}${day === today ? ', hôm nay' : ''}`;
  return `<li class="${done ? 'is-done' : ''}${day === today ? ' is-today' : ''}"><span>${WEEKDAYS[new Date(y, m - 1, d).getDay()]}</span><span class="study-sr">: ${state}</span></li>`;
}).join('');

// Mèo ở Guessing và Quiz nhắc một lần mỗi ngày cho từng luồng; mèo đang ẩn thì thôi.
function remind() {
  const today = dayKey();
  const { flow } = document.body.dataset;
  const saved = storage.get(REMIND_KEY);
  const flows = saved?.day === today ? saved.flows : [];
  if (isPlayerMode() || document.hidden || isDone(readLog(), today) || flows.includes(flow)) return;
  // Điện thoại chật: đợi người dùng cuộn rồi mới nhắc, để không che nút ngay lúc vừa mở trang.
  if (smallScreen.matches && !window.scrollY) {
    window.addEventListener('scroll', remind, { once: true, passive: true });
    return;
  }
  const streak = streakOf(readLog(), today);
  const text = streak ? `Chuỗi ${streak} ngày của bạn đang chờ ca hôm nay. Ghé qua khoảng 5 phút nhé?`
    : 'Hôm nay bạn chưa trực ca nào. Ghé qua khoảng 5 phút nhé?';
  const said = !document.dispatchEvent(new CustomEvent('qlv:companion-say', {
    cancelable: true,
    detail: { text, label: 'Vào ca', onClick: () => showScreen('shift') },
  }));
  if (said) storage.set(REMIND_KEY, { day: today, flows: [...flows, flow] });
}

// ---------- Một ca trực ----------

async function openToday() {
  const seq = session;
  viewerFailed = false;
  if (!cases || !Object.keys(lessonTitles).length) {
    setProgress(0);
    $('#shift-panel').innerHTML = '<p class="hint"><span class="spinner"></span>Đang tải ca trực...</p>';
    try {
      const [, roadmap] = await Promise.all([loadCases(), api('/data/study-roadmap.json')]);
      lessonTitles = Object.fromEntries(roadmap.stages.flatMap((s) => [s, ...s.topics]).map((l) => [l.id, l.title]));
    } catch (err) {
      if (seq !== session) return;
      $('#shift-panel').innerHTML = '<p>Chưa tải được ca trực hôm nay.</p><button type="button" class="btn btn-primary" data-act="reload">Thử lại</button>';
      toastError(err);
      return;
    }
    if (seq !== session) return;
  }
  const log = readLog();
  const today = dayKey();
  const unfinished = run && run.step !== 'done' && run.day === today;
  if (!unfinished) {
    const doneCase = isDone(log, today) && log.result && cases.find((c) => c.id === log.result.caseId);
    run = doneCase ? { info: doneCase, step: 'done', summary: log.result } : savedRun(cases, today) || newRun(pickCase(cases, log));
  }
  preloadBody(run.info.sex);
  resumedAt = performance.now();
  render();
  startViewer();
}

const newRun = (info, practice = false) => ({
  info, practice, day: dayKey(), step: 'read', wrong: [], located: null, at: 0, spent: 0,
  answers: info.questions.map((q) => ({ order: shuffled(q.options.map((_, i) => i)), choice: null })),
});

function shuffled(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function onPanelClick(e) {
  const btn = e.target.closest('button');
  // Bấm đúp: cú thứ hai rơi vào nút của bước sau (đáp án, "Xem đáp án") nên bỏ qua.
  if (!btn || e.detail > 1) return;
  const { act, answer, lesson } = btn.dataset;
  if (answer) answerQuestion(Number(answer));
  else if (lesson) showScreen('study', { lesson });
  else if (act === 'locate') goTo('locate');
  else if (act === 'reveal') settle(viewerFailed ? 'skipped' : 'bad');
  else if (act === 'quiz') goTo('quiz');
  else if (act === 'next') nextQuestion();
  else if (act === 'again') restart();
  else if (act === 'home') showScreen('study');
  else if (act === 'memory') showScreen('study', { memory: true });
  else if (act === 'reload') openToday();
}

function goTo(step) {
  run.step = step;
  render();
  paint();
}

function restart() {
  run = newRun(run.info, true);
  resumedAt = performance.now();
  render();
  paint();
}

const isTarget = (key) => run.info.target.keys.includes(key) || run.info.target.keys.includes(viewer.info(key)?.groupKey);

// Ngón tay che mất bộ phận nhỏ (đĩa đệm, túi mật), nên chạm lệch vài điểm ảnh vẫn tính là trúng.
function touchedNear(x, y) {
  const box = $('#shift-canvas-host').getBoundingClientRect();
  return viewer.visibleSpots().some((spot) => isTarget(spot.key) && Math.hypot(box.left + spot.x - x, box.top + spot.y - y) <= TOUCH_SLOP_PX);
}

function onPick(key, x, y, pointerType) {
  if (!key || run?.step !== 'locate' || run.located) return;
  if (isTarget(key) || (pointerType === 'touch' && touchedNear(x, y))) {
    settle('good');
    return;
  }
  if (run.wrong.includes(key)) return;
  run.wrong.push(key);
  if (run.wrong.length >= MAX_TRIES) settle('bad');
  else {
    render();
    showModelFocusSide({ force: true });
    markParts();
  }
}

// result: 'good' | 'bad' | 'skipped' (khung 3D không mở được nên không tính điểm bước này)
function settle(result) {
  if (run.located) return;
  run.located = result;
  if (result === 'bad') recordOutsideAnswer(run.info.lesson, false);
  render();
  showModelFocusSide({ force: true });
  paint();
}

function answerQuestion(choice) {
  const answer = run.answers[run.at];
  if (run.step !== 'quiz' || answer.choice !== null) return;
  answer.choice = choice;
  const question = run.info.questions[run.at];
  if (choice !== question.answer) recordOutsideAnswer(question.lesson, false);
  render();
  // Màn nhỏ: phần giải thích và nút đi tiếp phải nằm trong tầm mắt.
  const next = $('#shift-panel [data-act="next"]');
  next.scrollIntoView({ block: 'nearest' });
  next.focus({ preventScroll: true });
}

function nextQuestion() {
  if (run.at + 1 < run.answers.length) {
    run.at += 1;
    render();
  } else finish();
}

// Từng việc đã làm trong ca: { lesson, ok }.
function results() {
  const { info, located, answers } = run;
  const list = info.questions.map((q, i) => ({ lesson: q.lesson, ok: answers[i].choice === q.answer }));
  if (located !== 'skipped') list.unshift({ lesson: info.lesson, ok: located === 'good' });
  return list;
}

function finish() {
  const { info, practice, day, wrong, located } = run;
  const seconds = spentMs() / 1000;
  const list = results();
  const missed = [...new Set(list.filter((r) => !r.ok).map((r) => r.lesson))];
  const right = list.filter((r) => r.ok).length;
  const summary = { caseId: info.id, right, total: list.length, wrong: missed };
  // Một bài có cả câu đúng lẫn câu sai thì vẫn cần ôn. Làm lại ngay trong ngày cũng không xóa bài khỏi "Cần ôn".
  if (!practice) {
    const known = new Set(list.map((r) => r.lesson).filter((id) => !missed.includes(id)));
    known.forEach((id) => recordOutsideAnswer(id, true));
    storage.set(LOG_KEY, closeShift(readLog(), day, dayKey(), summary));
  }
  run.step = 'done';
  run.summary = summary;
  render();
  const streak = streakOf(readLog(), dayKey());
  const answered = right - (located === 'good' ? 1 : 0);
  openCelebration({
    correctCount: right, total: list.length,
    score: answered * ANSWER_POINTS + (located === 'good' ? LOCATE_POINTS[wrong.length] : 0),
    completionTime: seconds,
    passed: true,
    labels: {
      kicker: 'Hoàn thành ca trực!',
      title: missed.length ? 'Bạn đã trực xong!' : 'Ca trực hoàn hảo!',
      message: missed.length ? 'Bài có câu sai đã vào mục "Cần ôn" của Study.' : '',
      badgeLabel: 'Chuỗi ngày học',
      badgeName: `${streak} ngày`,
      time: seconds < 60 ? undefined : { num: String(Math.round(seconds / 60)), unit: 'phút' },
      continueText: `Mở bài ${lessonTitles[info.lesson]}`,
      replayText: 'Xem kết quả ca',
    },
    onContinue: () => showScreen('study', { lesson: info.lesson }),
    onReplay: focusTitle,
  });
}

// Đã có đáp án về chỗ tổn thương, từ đây mô hình mới được hiện nó.
const isLocated = () => run.step !== 'read' && (run.step !== 'locate' || Boolean(run.located));

// ---------- Hiển thị ----------

const focusTitle = () => $('#shift-title')?.focus({ preventScroll: true });

function setProgress(done) {
  const total = 5;
  $('#shift-progress-fill').style.transform = `scaleX(${done / total})`;
  $('#shift-progress').setAttribute('aria-valuenow', String(done));
}

const button = (act, label, kind = 'btn-primary') => `<button type="button" class="btn ${kind}" data-act="${act}">${label}</button>`;
const heading = (kicker, title) =>
  `<p class="eyebrow">${escapeHtml(kicker)}</p><h1 class="shift-title" id="shift-title" tabindex="-1">${escapeHtml(title)}</h1>`;

function render() {
  const view = { read: readView, locate: locateView, quiz: quizView, done: doneView }[run.step];
  $('#shift-panel').innerHTML = view();
  $('#shift-body').dataset.step = run.step;
  setProgress({ read: 0, locate: run.located ? 2 : 1, quiz: 2 + run.at + (run.answers?.[run.at].choice === null ? 0 : 1), done: 5 }[run.step]);
  $('#shift-panel').scrollTop = 0;
  refreshModelFocus();
  focusTitle();
  saveRun();
}

const storyHtml = () => run.info.story.map((p) => `<p>${escapeHtml(p)}</p>`).join('');

function readView() {
  return `${heading('Bệnh án', run.info.patient)}
    <div class="shift-story">${storyHtml()}</div>
    <div class="shift-actions">${button('locate', 'Khám trên mô hình')}</div>
    <p class="hint">Ca bệnh giả định để ôn tập, không dùng để tự chẩn đoán.</p>`;
}

function lesionHtml() {
  const text = viewerFailed ? null : lesion.textOf(run.info.id);
  return text ? `<p><b>${escapeHtml(text.title)}.</b> ${escapeHtml(text.note)} Bấm "Bình thường" trên khung 3D để so sánh.</p>` : '';
}

const partName = (key) => viewer?.info(key)?.viName || 'bộ phận khác';
// Tên đứng giữa câu thì viết thường chữ đầu, trừ ký hiệu như "T10".
const inSentence = (name) => (/^.\p{Ll}/u.test(name) ? name[0].toLowerCase() + name.slice(1) : name);

function locateView() {
  const { info, wrong, located } = run;
  const { target } = info;
  if (located) {
    const name = target.answer || (viewerReady ? partName(target.keys[0]) : '');
    const verdict = located === 'good' ? `Chính xác! ${name}.` : name ? `Đáp án: ${name}.` : '';
    return `${heading('Chẩn đoán', info.disease)}
      ${verdict ? `<p class="feedback ${located === 'good' ? 'good' : 'bad'}">${escapeHtml(verdict)}</p>` : ''}
      <p>${escapeHtml(target.why)}</p>
      ${lesionHtml()}
      <div class="shift-actions">${button('quiz', 'Trả lời 3 câu hỏi')}</div>`;
  }
  const note = viewerFailed
    ? '<p class="hint">Khung 3D chưa mở được. Bạn có thể bỏ qua bước này, phần còn lại vẫn làm bình thường và không bị trừ điểm.</p>'
    : wrong.length
      ? `<div role="status"><p class="feedback bad">Đó là ${escapeHtml(inSentence(partName(wrong[0])))}. Bạn còn 1 lần bấm.</p><p class="guess-hint">Gợi ý: ${escapeHtml(target.hint)}</p></div>`
      : '<p class="hint">Xoay và phóng to mô hình trước khi bấm. Bạn có 2 lần bấm.</p>';
  return `${heading('Khám', target.ask)}
    ${note}
    <div class="shift-actions">${button('reveal', viewerFailed ? 'Bỏ qua bước này' : 'Xem đáp án', 'btn-ghost')}</div>
    <details class="shift-recap"${wide.matches ? ' open' : ''}><summary>Xem lại bệnh án</summary><p>${escapeHtml(info.patient)}</p>${storyHtml()}</details>`;
}

function quizView() {
  const { info, at, answers } = run;
  const question = info.questions[at];
  const { order, choice } = answers[at];
  const answered = choice !== null;
  const right = choice === question.answer;
  const mark = (i) => (!answered ? '' : i === question.answer ? ' class="is-right"' : i === choice ? ' class="is-wrong"' : '');
  return `${heading(`Câu ${at + 1}/${answers.length} · ${info.disease}`, question.question)}
    <div class="study-quiz-options" role="group" aria-labelledby="shift-title">
      ${order.map((i) => `<button type="button" data-answer="${i}"${mark(i)}${answered ? ' disabled' : ''}>${escapeHtml(question.options[i])}</button>`).join('')}
    </div>
    ${answered ? `<p class="feedback ${right ? 'good' : 'bad'}" role="status">${right ? 'Chính xác.' : 'Chưa đúng, bài này đã vào mục "Cần ôn".'}<small>${escapeHtml(question.explain)}</small></p>
      <div class="shift-actions">${button('next', at + 1 < answers.length ? 'Câu tiếp theo' : 'Hoàn thành ca')}</div>` : ''}`;
}

function doneView() {
  const { info, summary } = run;
  const lessonButton = (id, kind) => `<button type="button" class="btn ${kind}" data-lesson="${escapeHtml(id)}">${escapeHtml(lessonTitles[id] || 'Mở bài')}</button>`;
  const others = summary.wrong.filter((id) => id !== info.lesson);
  const streak = streakOf(readLog(), dayKey());
  return `${heading('Đã trực xong', info.disease)}
    <div class="guess-meta"><span class="chip">${escapeHtml(`Đúng ${summary.right}/${summary.total} câu`)}</span><span class="chip">Chuỗi ${streak} ngày</span></div>
    <ol class="shift-week" aria-label="7 ngày gần đây">${weekHtml(readLog(), dayKey())}</ol>
    <p>${escapeHtml(info.target.why)}</p>
    ${lesionHtml()}
    <details class="shift-recap"><summary>Xem lại câu hỏi và đáp án</summary>${info.questions.map((q) =>
    `<p><strong>${escapeHtml(q.question)}</strong><br>${escapeHtml(q.options[q.answer])}. ${escapeHtml(q.explain)}</p>`).join('')}</details>
    <h2 class="shift-subtitle">Học tiếp bài liên quan</h2>
    <div class="shift-actions">${lessonButton(info.lesson, 'btn-primary')}</div>
    ${others.length ? `<h2 class="shift-subtitle">Bài cần ôn lại</h2><div class="shift-actions">${others.map((id) => lessonButton(id, 'btn-ghost')).join('')}</div>` : ''}
    ${summary.wrong.length ? `<p>Vùng có câu sai đã chuyển đỏ trên bản đồ trí nhớ.</p><div class="shift-actions">${button('memory', 'Xem bản đồ trí nhớ', 'btn-ghost')}</div>` : ''}
    <div class="shift-actions shift-foot">${button('home', 'Về lộ trình', 'btn-ghost')}${button('again', 'Làm lại ca', 'btn-ghost')}</div>`;
}

// ---------- Mô hình 3D ----------

function markParts() {
  const marks = Object.fromEntries((run.step === 'locate' ? run.wrong : []).map((key) => [key, 'bad']));
  if (run.located || run.step === 'done') for (const key of run.info.target.keys) marks[key] = 'good';
  viewer.mark(marks);
}

function paint(immediate = false) {
  if (!viewerReady) return;
  const { step, info } = run;
  const found = isLocated();
  if (found && lesion.open(info.id, { immediate })) return;
  lesion.close();
  if (step === 'read') {
    viewer.show({ solid: ['muscles', 'skeleton'] });
    viewer.mark({});
    viewer.look('front', immediate);
    return;
  }
  const { solid, ghost, extra, frame, view, keys } = info.target;
  // Đã có đáp án: làm mờ các bộ phận xung quanh để chỗ tổn thương không bị che.
  if (found && solid.length) viewer.show({ ghost: { ...ghost, ...Object.fromEntries(solid.map((name) => [name, FOUND_GHOST])) }, extra: keys });
  else viewer.show({ solid, ghost, extra });
  markParts();
  if (found) viewer.focus(keys, { view, immediate });
  else viewer.focus(frame, { view, margin: FRAME_MARGIN, immediate });
}

function stopViewer() {
  lesion.clear();
  viewerReady = false;
  viewer?.dispose();
  viewer = null;
}

function setLoading(text, ratio = 0.06) {
  $('#shift-3d-error').hidden = true;
  $('#shift-3d-loading').hidden = !text;
  if (!text) return;
  $('#shift-3d-loading-text').textContent = text;
  $('#shift-3d-fill').style.transform = `scaleX(${Math.max(0.06, Math.min(1, ratio))})`;
}

function show3dError(message) {
  stopViewer();
  setLoading(null);
  $('#shift-3d-error-text').textContent = message;
  $('#shift-3d-error').hidden = false;
  viewerFailed = true;
  if (run.step === 'locate') render();
}

async function startViewer() {
  const seq = session;
  stopViewer();
  setPoster($('#shift-3d-loading'), run.info.sex);
  setLoading('Đang nạp thư viện 3D...');
  let lib;
  try {
    lib = await loadLibrary(import('./bodyViewer3d.js'));
  } catch {
    libFailed = true;
    if (seq === session) show3dError('Không tải được thư viện 3D. Kiểm tra mạng rồi bấm "Thử lại".');
    return;
  }
  if (seq !== session || viewer) return;
  $('#shift-attribution').textContent = lib.ATTRIBUTION;
  let current;
  try {
    current = lib.createBodyViewer($('#shift-canvas-host'), {
      onPick,
      onHover: () => {},
      canSwap: () => !lesion.isOpen,
      onProgress: (loaded, total) => setLoading(`Đang tải mô hình 3D (${(loaded / 1048576).toFixed(1)} MB)...`, total ? loaded / total : 0.4),
      onLost: () => {
        setModelQuality('lite');
        show3dError('Trình duyệt vừa dừng khung 3D vì thiếu bộ nhớ đồ họa. Bấm "Thử lại" để mở bản mô hình nhẹ hơn.');
      },
    }, { barHeight: () => VIEW_BAR_PX });
  } catch {
    show3dError('Trình duyệt hoặc thiết bị này không bật được WebGL nên chưa xem được mô hình 3D.');
    return;
  }
  viewer = current;
  try {
    if (!await current.load(run.info.sex, { lite: isLiteModel(), plain: isPlainModel() })) return;
  } catch {
    if (viewer === current) show3dError('Không tải được tệp mô hình 3D. Kiểm tra mạng rồi bấm "Thử lại".');
    return;
  }
  if (viewer !== current) return;
  viewerReady = true;
  viewerFailed = false;
  setLoading(null);
  paint(true);
  // Chữ của bước khám nhắc tới khung 3D và tên bộ phận nên vẽ lại khi mô hình đã sẵn sàng.
  if (run.step === 'locate') render();
  lesion.prepare(run.info.id);
}
