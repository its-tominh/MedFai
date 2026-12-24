// "Kết quả học" trên trang Study: số câu mỗi ngày, khoa cần ôn thêm và sổ câu sai.
import { $, escapeHtml, storage } from './app.js';
import { lastDays, studyStreak, weakGroups, wrongList } from './studyStats.js';

const CHART_DAYS = 14;
const WARDS_SHOWN = 5;
const WRONG_SHOWN = 20;        // cũng là số câu nhiều nhất của một lượt ôn câu sai

let host = null;               // { today, log, wrong, ward(), lessons(), isDue, firmCount, quizOf(id, qid), source(quiz), review(items), openWard }
let open = false;

const card = () => $('#study-stats');

export function initStatsCard(callbacks) {
  host = callbacks;
  $('#study-stats-open').addEventListener('click', () => toggle(!open));
  card().addEventListener('click', onClick);
  card().addEventListener('pointerover', (e) => showDay(e.target.closest('[data-day-text]')));
}

export function closeStats() {
  open = false;
  card().hidden = true;
  $('#study-stats-open').setAttribute('aria-expanded', 'false');
}

function toggle(next) {
  if (!host.lessons().size) return;
  if (!next) {
    closeStats();
    $('#study-stats-open').focus({ preventScroll: true });
    return;
  }
  open = true;
  card().hidden = false;
  $('#study-stats-open').setAttribute('aria-expanded', 'true');
  renderStats();
  $('#study-stats-title').focus({ preventScroll: true });
  card().scrollIntoView({ block: 'nearest' });
}

// Nội dung bài có thể đã đổi: câu không còn thì bỏ qua.
const wrongItems = () => wrongList(host.wrong())
  .map((item) => ({ ...item, quiz: host.lessons().has(item.id) ? host.quizOf(item.id, item.qid) : null })).filter((item) => item.quiz);

export function renderStats() {
  if (!open) return;
  const wrong = wrongItems();
  const days = lastDays(host.log(), host.today(), CHART_DAYS);
  const week = days.slice(-7);
  const sum = (list, key) => list.reduce((all, day) => all + day[key], 0);
  const answered = sum(week, 'n');
  const weak = weakGroups([...host.ward().groups.values()], wrong, host.isDue).slice(0, WARDS_SHOWN);
  const tiles = [
    ['Chuỗi ngày học', `${studyStreak(host.log(), host.today())} ngày`],
    ['7 ngày qua', `${answered} câu`],
    ['Tỉ lệ đúng 7 ngày', answered ? `${Math.round((sum(week, 'right') / answered) * 100)}%` : 'Chưa có'],
    ['Bài còn nhớ tốt', `${host.firmCount()}/${host.lessons().size}`],
  ];
  card().innerHTML = `
    <div class="study-exam-head">
      <h2 class="panel-title" id="study-stats-title" tabindex="-1">Kết quả học</h2>
      <button type="button" class="btn btn-ghost btn-small" data-stats-close>Đóng</button>
    </div>
    <dl class="study-stats-tiles">${tiles.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>
    <h3>Số câu mỗi ngày</h3>
    ${chartHtml(days)}
    ${weak.length ? `<h3>Khoa nên ôn thêm</h3>
      <ul class="study-stats-wards">${weak.map((row) => `<li><button type="button" data-stats-ward="${escapeHtml(row.id)}"><b>${escapeHtml(row.title)}</b>
        <span>${[row.wrong && `${row.wrong} câu sai`, row.due && `${row.due} bài đến hạn`].filter(Boolean).join(', ')}</span></button></li>`).join('')}</ul>` : ''}
    <h3>Sổ câu sai${wrong.length ? ` (${wrong.length})` : ''}</h3>
    ${wrong.length ? wrongHtml(wrong) : '<p class="study-exam-note">Chưa có câu nào. Câu bạn trả lời sai sẽ nằm ở đây cho tới khi bạn làm đúng lại.</p>'}`;
}

const shortDay = (day) => `${Number(day.slice(8))}/${Number(day.slice(5, 7))}`;

// Một chuỗi số liệu nên không cần chú giải; mỗi cột có câu mô tả riêng cho trình đọc màn hình và khi rê chuột.
function chartHtml(days) {
  const most = Math.max(...days.map((day) => day.n));
  if (!most) return '<p class="study-exam-note">Chưa có dữ liệu. Biểu đồ bắt đầu từ câu đầu tiên bạn trả lời.</p>';
  const text = (day) => `${shortDay(day.day)}: ${day.n ? `${day.n} câu, đúng ${day.right}` : 'không học'}`;
  return `<ol class="study-stats-chart">${days.map((day, i) => `<li data-day-text="${text(day)}">
      <span class="visually-hidden">${text(day)}</span>
      <span class="study-stats-value" aria-hidden="true">${day.n && (day.n === most || i === days.length - 1) ? day.n : ''}</span>
      <i style="height: ${Math.max(day.n ? 3 : 0, (day.n / most) * 100)}px"></i>
      <span class="study-stats-day" aria-hidden="true">${i === days.length - 1 ? 'Nay' : (days.length - 1 - i) % 4 ? '' : shortDay(day.day)}</span></li>`).join('')}</ol>
    <p class="hint" id="study-stats-day-text" aria-hidden="true">${text(days.at(-1))}</p>`;
}

function showDay(bar) {
  if (bar) $('#study-stats-day-text').textContent = bar.dataset.dayText;
}

function wrongHtml(wrong) {
  const shown = wrong.slice(0, WRONG_SHOWN);
  return `<div class="study-exam-actions"><button type="button" class="btn btn-primary btn-small" data-stats-review>Ôn ${shown.length} câu sai</button></div>
    <p class="hint">Tự nhớ đáp án rồi bấm vào câu để đối chiếu.${wrong.length > shown.length ? ` Đang hiện ${shown.length} câu sai gần nhất.` : ''}</p>
    <div class="study-stats-wrong">${shown.map(({ id, quiz }) => `<details>
      <summary><span>${escapeHtml(quiz.question)}</span><em>${escapeHtml(host.lessons().get(id).title)}</em></summary>
      <p class="is-answer">${escapeHtml(quiz.options[quiz.answer])}</p>
      <p>${escapeHtml(quiz.explain)}</p>
      ${quiz.source ? `<p class="hint">${escapeHtml(host.source(quiz))}</p>` : ''}</details>`).join('')}</div>`;
}

function onClick(e) {
  const btn = e.target.closest('button');
  if (!btn) return;
  if ('statsClose' in btn.dataset) toggle(false);
  else if ('statsReview' in btn.dataset) host.review(wrongItems().slice(0, WRONG_SHOWN));
  else if (btn.dataset.statsWard) host.openWard(btn.dataset.statsWard);
}
