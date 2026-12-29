// Màn 4: Top 10 người chơi (điểm cao nhất, cùng điểm thì ai nhanh hơn xếp trên), tự làm mới 10 giây/lần.
import { $, state, api, storage, escapeHtml, showScreen, formatSeconds, toast, endTime } from './app.js';

const REFRESH_MS = 10_000;
let timer = 0;
let active = false;
let projector = null;   // boardProjector.js, chỉ nạp khi bấm "Màn chiếu"

export function mount(host) {
  const ws = $('#leaderboard-workspace');
  if (ws && host && ws.parentElement !== host) host.append(ws);
}

export function init() {
  $('#lb-play-btn').addEventListener('click', () => showScreen('play'));
  $('#lb-project-btn').addEventListener('click', async () => {
    try {
      projector ??= await import('./boardProjector.js');
    } catch {
      toast('Chưa mở được màn chiếu. Bạn kiểm tra mạng rồi bấm lại nhé.', 'error');
      return;
    }
    if (!active || !state.quiz) return;
    projector.open(state.quiz);
    refresh();
  });
  document.addEventListener('visibilitychange', () => {
    if (!active) return;
    if (document.hidden) stop();
    else refresh();
  });
}

export function enter(opts = {}) {
  active = true;
  mount(opts.host || $('#screen-leaderboard'));
  // Bản nháp chưa mở cho người khác nên mã QR sẽ dẫn vào trang báo lỗi.
  $('#lb-project-btn').hidden = Boolean(opts.loading) || !state.quiz || state.quiz.status === 'draft';
  stop();
  $('#lb-play-btn').hidden = Boolean(state.quiz?.endedAt);
  if (opts.loading) {
    $('#lb-quiz-title').textContent = 'Đang tải quiz...';
    $('#lb-list').innerHTML = `<li class="visually-hidden" role="status">Đang tải bảng xếp hạng...</li>${
      '<li class="lb-row lb-skeleton" aria-hidden="true"><span class="skeleton sk-rank"></span><span class="skeleton sk-line"></span><span class="skeleton sk-score"></span></li>'.repeat(5)}`;
    $('#lb-updated').textContent = '';
    return;
  }
  if (!state.quiz) {
    $('#lb-quiz-title').textContent = 'Chưa chọn quiz. Hãy chọn quiz bên dưới hoặc mở đường dẫn quiz trước.';
    $('#lb-list').innerHTML = '<li class="hint">Bảng xếp hạng sẽ hiện ở đây sau khi bạn chọn quiz.</li>';
    $('#lb-updated').textContent = '';
    return;
  }
  renderTitle(state.quiz.endedAt);
  // Skeleton chỉ dựng một lần khi vào màn; các lần tự làm mới 10 giây thay thẳng nội dung, không hiệu ứng.
  $('#lb-list').innerHTML = `<li class="visually-hidden" role="status">Đang tải bảng xếp hạng...</li>${
    '<li class="lb-row lb-skeleton" aria-hidden="true"><span class="skeleton sk-rank"></span><span class="skeleton sk-line"></span><span class="skeleton sk-score"></span></li>'.repeat(5)}`;
  $('#lb-updated').textContent = '';
  refresh();
}

// Quiz đã kết thúc: bảng là kết quả cuối, không còn làm bài được nên cất nút "Chơi ngay".
function renderTitle(endedAt) {
  $('#lb-quiz-title').innerHTML = escapeHtml(state.quiz.title) + (endedAt ? `<br>Quiz đã kết thúc lúc ${escapeHtml(endTime(endedAt))}.` : '');
  $('#lb-play-btn').hidden = Boolean(endedAt);
}

export function leave() {
  active = false;
  projector?.close();
  stop();
}

function stop() {
  clearTimeout(timer);
  timer = 0;
}

async function refresh() {
  stop();
  if (!state.quiz || !active) return;
  const quizId = state.quiz.id;
  const playerId = storage.get('qlv_lead')?.playerId;
  try {
    const { quiz, leaderboard, updatedAt } = await api(`/api/quizzes/${quizId}/leaderboard${playerId ? `?player=${playerId}` : ''}`);
    if (!active || state.quiz?.id !== quizId) return;
    renderTitle(quiz.endedAt);
    $('#lb-list').innerHTML = leaderboard.length
      ? leaderboard.map((p) => `
        <li class="lb-row ${p.isYou ? 'me' : ''}">
          <span class="lb-rank">${p.rank}</span>
          <span>
            <span class="lb-name">${escapeHtml(p.fullName)}${p.isYou ? ' (bạn)' : ''}</span>
            <span class="lb-meta">${p.correctCount}/${state.quiz.questions.length} câu · ${formatSeconds(p.completionTime)}</span>
          </span>
          <span class="lb-score">${p.score.toLocaleString('vi-VN')}</span>
        </li>`).join('')
      : '<li class="hint">Chưa có ai lưu điểm cho quiz này.</li>';
    $('#lb-updated').textContent = `Cập nhật lúc ${new Date(updatedAt).toLocaleTimeString('vi-VN')} · tự làm mới mỗi 10 giây`;
    projector?.render(leaderboard, state.quiz.questions.length, $('#lb-updated').textContent);
  } catch (err) {
    if (!active || state.quiz?.id !== quizId) return;
    // Lần tải đầu bị lỗi: bỏ khung chờ; đã có danh sách thì giữ lại danh sách cũ.
    if ($('#lb-list .lb-skeleton')) $('#lb-list').innerHTML = '<li class="hint">Chưa tải được bảng xếp hạng, đang tự thử lại.</li>';
    $('#lb-updated').textContent = `Không tải được bảng xếp hạng: ${err.message}`;
    projector?.render(null, 0, 'Mất kết nối, đang tự thử lại.');
  }
  if (active && !document.hidden) timer = setTimeout(refresh, REFRESH_MS);
}
