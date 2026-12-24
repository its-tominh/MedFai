// Thẻ "Lịch ôn thi" trên trang Study: chọn ngày thi và các khoa, xem việc hôm nay và lịch từng ngày.
import { $, escapeHtml, storage, toast } from './app.js';
import { memoryOf } from './studyMemory.js';
import { EXAM_MAX_DAYS, addDays, dayNumber, planExam, planMinutes } from './studyExam.js';

const EXAM_KEY = 'qlv_study_exam';
const DEFAULT_DAYS = 14;
const HEAVY_MINUTES = 90;
const DAYS_SHOWN = 30;
const REVIEW_AT_ONCE = 10;     // số bài nhiều nhất của một lượt ôn

let host = null;               // { today, ward(), lessons(), statusOf, reviewOf, learnedToday(ids), openLesson, startReview }
let editing = false;
let listOpen = false;

export function initExamCard(callbacks) {
  host = callbacks;
  const card = $('#study-exam');
  $('#study-exam-open').addEventListener('click', () => openForm(!editing));
  card.addEventListener('click', onClick);
  card.addEventListener('submit', save);
  card.addEventListener('input', renderEstimate);
  // Sự kiện toggle không nổi bọt nên phải bắt ở pha capture.
  card.addEventListener('toggle', (e) => { if (e.target.isConnected) listOpen = e.target.open; }, true);
}

export function closeExamForm() {
  editing = false;
}

const readExam = () => {
  const exam = storage.get(EXAM_KEY);
  return exam?.date ? exam : null;
};

const daysLeft = (exam) => dayNumber(exam.date) - dayNumber(host.today());

// Bài thuộc các khoa đã chọn, theo thứ tự khoa trong bệnh viện; bài chung nhiều khoa chỉ tính một lần.
const lessonsIn = (groups) => [...new Set([...host.ward().groups.values()].filter((g) => groups.includes(g.id)).flatMap((g) => g.lessons))]
  .filter((id) => host.lessons().has(id));

function planOf(exam) {
  const ids = lessonsIn(exam.groups);
  return planExam({
    exam, today: host.today(), learnedToday: host.learnedToday(ids),
    lessons: ids.map((id) => ({ id, known: host.statusOf(id) === 'known', record: host.reviewOf(id) })),
  });
}

// Đang có lịch thi thì "Học tiếp" và "Bài tiếp" đi theo phạm vi thi.
export function examLessons() {
  const exam = readExam();
  return exam && daysLeft(exam) >= 0 ? lessonsIn(exam.groups) : [];
}

const examReviewIds = () => {
  const exam = readExam();
  return exam && daysLeft(exam) > 0 ? planOf(exam)[0].review.slice(0, REVIEW_AT_ONCE) : [];
};

export function startExamReview() {
  const ids = examReviewIds();
  if (ids.length) host.startReview(ids);
  return ids.length > 0;
}

function put(exam) {
  storage.set(EXAM_KEY, { ...exam, at: Date.now() });
}

// ---------- Vẽ ----------

const shortDay = (day) => `${Number(day.slice(8))}/${Number(day.slice(5, 7))}`;
const weekday = (day) => ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'][new Date(`${day}T00:00:00Z`).getUTCDay()];

export function renderExamCard() {
  if (!host.lessons().size || editing) return;
  const exam = readExam();
  const card = $('#study-exam');
  card.hidden = !exam;
  $('#study-exam-open').hidden = Boolean(exam);
  $('#study-exam-open').setAttribute('aria-expanded', 'false');
  if (exam) card.innerHTML = examHtml(exam);
}

function examHtml(exam) {
  const left = daysLeft(exam);
  const ids = lessonsIn(exam.groups);
  const known = ids.filter((id) => host.statusOf(id) === 'known').length;
  const firm = ids.filter((id) => host.statusOf(id) === 'known' && !['none', 'due'].includes(memoryOf(host.reviewOf(id)))).length;
  const title = left > 1 ? `Còn <i>${left} ngày</i> tới kỳ thi` : left === 1 ? '<i>Ngày mai</i> thi' : left === 0 ? '<i>Hôm nay</i> thi' : 'Kỳ thi đã qua';
  const plan = left > 0 ? planOf(exam) : [];
  return `
    <div class="study-exam-head">
      <div>
        <p class="eyebrow">Lịch ôn thi, ngày ${shortDay(exam.date)}</p>
        <h2 class="panel-title" id="study-exam-title" tabindex="-1">${title}</h2>
      </div>
      <div class="study-exam-tools">
        <button type="button" class="preset-pill" data-exam-edit>${left < 0 ? 'Đặt kỳ thi mới' : 'Sửa lịch'}</button>
        <button type="button" class="preset-pill" data-exam-drop>Bỏ lịch</button>
      </div>
    </div>
    <div class="study-exam-ready">
      <span>Nắm ${known}/${ids.length} bài trong phạm vi thi, ${firm} bài còn nhớ tốt</span>
      <span class="anatomy-progress-track" aria-hidden="true"><span class="anatomy-progress-fill" style="transform: scaleX(${ids.length ? known / ids.length : 0})"></span></span>
    </div>
    ${left > 0 ? todayHtml(plan[0]) + listHtml(plan) : `<p class="study-exam-note">${left === 0
    ? 'Chúc bạn làm bài tốt. Hôm nay chỉ nên xem lướt lại, không học bài mới.'
    : 'Lịch ôn của từng bài vẫn được giữ. Bạn có thể đặt kỳ thi mới hoặc bỏ lịch này.'}</p>`}`;
}

function todayHtml(tasks) {
  const { learn, review, isFinal } = tasks;
  if (!learn.length && !review.length) {
    return '<p class="study-exam-note is-done">Xong phần của hôm nay. Bạn có thể nghỉ, hoặc bấm "Học tiếp" để học trước bài của ngày mai.</p>';
  }
  const names = learn.map((id) => `<button type="button" class="preset-pill" data-exam-lesson="${escapeHtml(id)}">${escapeHtml(host.lessons().get(id).title)}</button>`).join('');
  const reviewLabel = review.length > REVIEW_AT_ONCE ? `Ôn ${REVIEW_AT_ONCE} bài đầu` : `Ôn ${review.length} bài`;
  return `<div class="study-exam-today">
    <h3>Hôm nay, khoảng ${planMinutes(tasks)} phút</h3>
    ${learn.length ? `<div class="study-exam-task"><p>${learn.length} bài mới</p><div class="study-exam-lessons">${names}</div></div>` : ''}
    ${review.length ? `<div class="study-exam-task"><p>${review.length} bài ${isFinal ? 'ôn tổng' : 'cần ôn lại'}</p>
      <button type="button" class="btn btn-primary btn-small" data-exam-review>${reviewLabel}</button></div>` : ''}
  </div>`;
}

function listHtml(plan) {
  if (plan.length < 2) return '';
  const names = (ids) => ids.map((id) => escapeHtml(host.lessons().get(id).title)).join(', ');
  const rows = plan.slice(0, DAYS_SHOWN).map((tasks, i) => {
    const text = [
      tasks.learn.length ? `Học mới: ${names(tasks.learn)}.` : '',
      tasks.review.length ? `${tasks.isFinal ? 'Ôn tổng' : 'Ôn lại'} ${tasks.review.length} bài.` : '',
    ].filter(Boolean).join(' ') || 'Không có việc.';
    const minutes = planMinutes(tasks);
    return `<li><b>${i ? `${weekday(tasks.day)} ${shortDay(tasks.day)}` : 'Hôm nay'}</b><span>${text}</span><em>${minutes ? `${minutes} phút` : ''}</em></li>`;
  }).join('');
  const more = plan.length - DAYS_SHOWN;
  return `<details class="study-exam-list"${listOpen ? ' open' : ''}><summary>Xem lịch từng ngày</summary>
    <ol>${rows}</ol>${more > 0 ? `<p class="hint">Còn ${more} ngày nữa, lịch tự hiện thêm khi tới gần.</p>` : ''}
    <p class="hint">Lịch tính lại mỗi khi bạn học, nên bỏ lỡ một ngày thì phần còn thiếu tự chia cho các ngày sau.</p></details>`;
}

// ---------- Đặt lịch ----------

function openForm(open) {
  editing = open;
  if (!open) {
    renderExamCard();
    ($('#study-exam-title') || $('#study-exam-open')).focus({ preventScroll: true });
    return;
  }
  if (!host.lessons().size) {
    editing = false;
    return;
  }
  const exam = readExam();
  const today = host.today();
  const date = exam && daysLeft(exam) > 0 ? exam.date : addDays(today, DEFAULT_DAYS);
  const card = $('#study-exam');
  card.hidden = false;
  $('#study-exam-open').setAttribute('aria-expanded', 'true');
  card.innerHTML = `<form class="study-exam-form" novalidate>
    <h2 class="panel-title" id="study-exam-title" tabindex="-1">Lập lịch ôn thi</h2>
    <p class="hint">Chọn ngày thi và phần cần ôn. MedFai chia bài mới cho từng ngày, xen các lượt ôn lại, và để mấy ngày cuối ôn tổng.</p>
    <label class="study-exam-date"><span>Ngày thi</span>
      <input type="date" id="study-exam-date" value="${date}" min="${addDays(today, 1)}" max="${addDays(today, EXAM_MAX_DAYS)}" required aria-describedby="study-exam-estimate"></label>
    <fieldset>
      <legend>Phần cần ôn</legend>
      <button type="button" class="preset-pill" data-exam-all>Chọn tất cả</button>
      <div class="study-exam-groups">${[...host.ward().groups.values()].map((g) => `<label class="study-exam-group">
        <input type="checkbox" name="group" value="${escapeHtml(g.id)}"${exam?.groups.includes(g.id) ? ' checked' : ''}><span>${escapeHtml(g.title)}</span></label>`).join('')}</div>
    </fieldset>
    <p class="study-exam-note" id="study-exam-estimate" role="status"></p>
    <div class="study-exam-actions">
      <button type="submit" class="btn btn-primary btn-small">Lưu lịch</button>
      <button type="button" class="btn btn-ghost btn-small" data-exam-cancel>Huỷ</button>
    </div>
  </form>`;
  renderEstimate();
  $('#study-exam-title').focus({ preventScroll: true });
  card.scrollIntoView({ block: 'nearest' });
}

const boxes = () => [...document.querySelectorAll('#study-exam [name="group"]')];

function draft() {
  const today = host.today();
  const date = $('#study-exam-date').value;
  const groups = boxes().filter((box) => box.checked).map((box) => box.value);
  const left = date ? dayNumber(date) - dayNumber(today) : 0;
  const error = left < 1 ? 'Ngày thi phải từ ngày mai trở đi.' : left > EXAM_MAX_DAYS ? 'Chọn ngày thi trong vòng một năm tới.'
    : groups.length ? '' : 'Chọn ít nhất một phần cần ôn.';
  return { exam: { date, from: today, groups }, error, wrongDate: left < 1 || left > EXAM_MAX_DAYS };
}

function renderEstimate() {
  if (!editing) return;
  const { exam, error } = draft();
  const out = $('#study-exam-estimate');
  out.classList.remove('is-error');
  $('#study-exam-date').removeAttribute('aria-invalid');
  $('[data-exam-all]').textContent = boxes().every((box) => box.checked) ? 'Bỏ chọn tất cả' : 'Chọn tất cả';
  if (error) {
    out.textContent = error;
    return;
  }
  const plan = planOf(exam);
  const fresh = plan.reduce((sum, day) => sum + day.learn.length, 0);
  const most = Math.max(...plan.map(planMinutes));
  out.textContent = `${lessonsIn(exam.groups).length} bài, ${fresh ? `còn ${fresh} bài chưa nắm` : 'đã nắm hết'}. Có ${plan.length} ngày, ngày nhiều nhất khoảng ${most} phút.${most > HEAVY_MINUTES ? ' Như vậy khá nặng, bạn nên bớt phần ít quan trọng.' : ''}`;
}

function save(e) {
  e.preventDefault();
  const { exam, error, wrongDate } = draft();
  if (error) {
    const out = $('#study-exam-estimate');
    out.textContent = error;
    out.classList.add('is-error');
    if (wrongDate) $('#study-exam-date').setAttribute('aria-invalid', 'true');
    (wrongDate ? $('#study-exam-date') : boxes()[0]).focus();
    return;
  }
  put(exam);
  editing = false;
  host.onChange();
  $('#study-exam-title').focus({ preventScroll: true });
  $('#study-exam').scrollIntoView({ block: 'nearest' });
}

function drop() {
  const exam = readExam();
  put({ date: '', from: '', groups: [] });
  host.onChange();
  $('#study-exam-open').focus({ preventScroll: true });
  toast('Đã bỏ lịch ôn thi. Tiến độ học vẫn còn nguyên.', 'info', 6000, {
    label: 'Hoàn tác',
    onClick: () => { put(exam); host.onChange(); },
  });
}

function onClick(e) {
  const btn = e.target.closest('button');
  if (!btn) return;
  if ('examEdit' in btn.dataset) openForm(true);
  else if ('examCancel' in btn.dataset) openForm(false);
  else if ('examDrop' in btn.dataset) drop();
  else if ('examReview' in btn.dataset) startExamReview();
  else if (btn.dataset.examLesson) host.openLesson(btn.dataset.examLesson);
  else if ('examAll' in btn.dataset) {
    const all = boxes().every((box) => box.checked);
    boxes().forEach((box) => { box.checked = !all; });
    renderEstimate();
  }
}
