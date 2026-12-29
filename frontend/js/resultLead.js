// Màn 3 & 5: điểm + hạng tạm thời, form thu lead (localStorage + PostgreSQL), nút chia sẻ Facebook.
import {
  $, state, api, toast, toastError, storage, escapeHtml, setBusy, copyText, quizUrl, showScreen, formatSeconds,
  readLastPlay, saveLastPlay,
} from './app.js';
import { openCelebration, closeCelebration } from './celebrate.js';
import { getAccount } from './auth.js';

const LEAD_FIELDS = ['#lead-name', '#lead-consent'];
let displayedScore = 0;

// Như crypto.randomUUID(), nhưng chạy được cả trên Safari trước 15.4.
function newPlayerId() {
  const hex = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

// Mã ngẫu nhiên để máy chủ nhận ra cùng một người chơi khi chơi lại. Đổi tên thì coi là người khác,
// để hai bạn dùng chung một máy không ghi đè điểm của nhau.
function playerIdFor(fullName) {
  const saved = storage.get('qlv_lead');
  const sameName = saved?.fullName?.toLowerCase() === fullName.toLowerCase();
  return (sameName && saved.playerId) || newPlayerId();
}

export function init() {
  // Bản cũ từng lưu số điện thoại trên máy người chơi: xoá đi khi mở lại trang.
  const saved = storage.get('qlv_lead');
  if (saved?.phone) storage.set('qlv_lead', { fullName: saved.fullName });
  $('#lead-form').addEventListener('submit', onSubmitLead);
  // Sửa lại ô đang báo lỗi thì bỏ trạng thái lỗi ngay, không đợi bấm gửi lần nữa.
  $('#lead-name').addEventListener('input', (e) => clearLeadError(e.target));
  $('#lead-consent').addEventListener('change', (e) => clearLeadError(e.target));
  $('#share-copy').addEventListener('click', onCopyShare);
  $('#share-fb').addEventListener('click', onShareFacebook);
  $('#replay-btn').addEventListener('click', () => showScreen('play'));
  $('#to-leaderboard-btn').addEventListener('click', () => showScreen('leaderboard'));
}

// F5 ở màn kết quả xoá state.lastPlay; lượt đã chơi xong vẫn còn trong qlv_last_play nên khôi phục để khách lưu được điểm.
function restoreLastPlay() {
  if (!state.quiz || state.lastPlay?.quizId === state.quiz.id) return;
  const saved = readLastPlay(state.quiz.id);
  if (!saved?.completed) return;
  state.lastPlay = {
    quizId: saved.quizId, playId: saved.attemptId, attemptId: saved.attemptId,
    answers: [], localScore: Number(saved.localScore) || 0,
  };
}

export async function enter() {
  restoreLastPlay();
  if (!state.lastPlay || !state.quiz || state.lastPlay.quizId !== state.quiz.id) {
    showScreen('play');
    return;
  }
  $('#result-quiz-title').textContent = state.quiz.title;
  $('#lead-form').hidden = false;
  $('#lead-done').hidden = true;
  clearLeadErrors();
  // Mỗi quiz có thể thuộc người tạo khác nhau: người chơi tự đồng ý lại ở từng lượt.
  $('#lead-consent').checked = false;
  const saved = storage.get('qlv_lead');
  const account = getAccount();
  $('#lead-name').value = saved?.fullName || account?.displayName || '';

  setScore(state.lastPlay.localScore);
  $('#result-detail').textContent = 'Đang tính điểm...';
  $('#result-rank').textContent = '';
  const savedAs = savedLead();
  if (savedAs) showSaved(savedAs);
  try {
    // Đã từng lưu điểm quiz này trên máy này thì đã có tên trên bảng: không tính thêm vào tổng người chơi.
    const returning = storage.get('qlv_history', []).some((h) => h.quizId === state.quiz.id && h.synced);
    const r = await api(`/api/quizzes/${state.quiz.id}/preview-score`, {
      method: 'POST', body: { attemptId: state.lastPlay.attemptId, returning },
    });
    setScore(r.score);
    const { attemptId } = state.lastPlay;
    $('#result-detail').textContent = `Đúng ${r.correctCount}/${state.quiz.questions.length} câu · Tổng thời gian ${formatSeconds(r.completionTime)}`;
    if (savedAs) {
      await refreshSaved(savedAs, attemptId);
      return;
    }
    $('#result-rank').textContent = `Hạng tạm thời: #${r.rank} / ${r.totalPlayers} người chơi`;
    // Màn tổng kết theo số câu đúng chính thức của máy chủ (>= 60% ăn mừng, dưới 60% động viên).
    // Phủ lên trên màn kết quả; "Tiếp tục" dẫn thẳng tới form lưu số.
    if (state.current === 'result') {
      openCelebration({
        attemptId: state.lastPlay.attemptId,
        correctCount: r.correctCount,
        total: state.quiz.questions.length,
        score: r.score,
        completionTime: r.completionTime,
        questions: state.quiz.questions,
        answers: state.lastPlay.answers,
        onContinue: focusLeadForm,
        onReplay: () => showScreen('play'),
      });
    }
  } catch (err) {
    $('#result-detail').textContent = 'Chưa xếp hạng được lúc này.';
    toastError(err, () => { if (state.current === 'result') enter(); });
  }
}

// Lượt này đã lưu điểm rồi (tải lại trang, hoặc quay lại màn kết quả): hiện "Đã lưu điểm" thay vì mời điền lại.
function savedLead() {
  const saved = readLastPlay(state.quiz.id);
  return saved?.attemptId === state.lastPlay.attemptId && saved.lead?.playerId ? saved.lead : null;
}

function showSaved(lead, r = null) {
  $('#lead-form').hidden = true;
  $('#lead-done').hidden = false;
  const improved = r && r.best.score === r.current.score && r.best.completionTime === r.current.completionTime;
  $('#lead-done').innerHTML = `
      <p class="feedback good">Đã lưu điểm cho ${escapeHtml(lead.fullName)}.</p>
      ${!r ? '' : `<p class="lead">${improved
        ? `Bạn đang đứng <b>hạng #${r.rank}</b> trên ${r.totalPlayers} người chơi.`
        : `Thành tích tốt nhất của bạn vẫn là <b>${r.best.score.toLocaleString('vi-VN')} điểm</b>, đang đứng hạng #${r.rank}.`}</p>`}`;
  if (r) $('#result-rank').textContent = `Hạng chính thức: #${r.rank} / ${r.totalPlayers} người chơi`;
}

// Gửi lại đúng người, đúng lượt thì máy chủ không ghi thêm, chỉ trả về hạng hiện tại.
async function refreshSaved(lead, attemptId) {
  try {
    const r = await api(`/api/quizzes/${state.quiz.id}/leads`, { method: 'POST', body: { ...lead, attemptId } });
    if (state.current === 'result' && state.lastPlay?.attemptId === attemptId) showSaved(lead, r);
  } catch (err) {
    console.warn('[resultLead] Chưa lấy được hạng chính thức:', err.message);
  }
}

export function leave() {
  closeCelebration(true);
}

function focusLeadForm() {
  const panel = $('#lead-panel');
  panel?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const target = $('#lead-form').hidden ? $('#share-copy') : $('#lead-name');
  target?.focus({ preventScroll: true });
}

function setScore(score) {
  displayedScore = score;
  $('#result-score').textContent = score.toLocaleString('vi-VN');
  $('#share-text').value = buildShareText(score);
}

export function formatShareHashtags(customHashtags) {
  const base = ['#MedFai', '#OnTapYKhoa'];
  const seen = new Set(base.map((h) => h.toLowerCase()));
  const extra = String(customHashtags || '')
    .split(/[\s,;]+/)
    .map((token) => token.replace(/^#+/, '').trim())
    .filter(Boolean)
    .map((token) => `#${token}`)
    .filter((tag) => {
      const lower = tag.toLowerCase();
      if (seen.has(lower)) return false;
      seen.add(lower);
      return true;
    });
  return [...base, ...extra].join(' ');
}

export function buildShareText(score) {
  const hashtagLine = formatShareHashtags(state.quiz?.hashtags);
  return `Mình vừa đạt ${score.toLocaleString('vi-VN')} điểm ở quiz "${state.quiz.title}". Vào làm thử xem được bao nhiêu điểm: ${quizUrl(state.quiz.id)}\n${hashtagLine}`;
}

// Lưu lịch sử trên máy để người chơi không mất thông tin khi mạng/máy chủ lỗi.
function saveLocal(lead, synced) {
  storage.set('qlv_lead', lead);
  const saved = storage.get('qlv_history', []);
  const history = Array.isArray(saved) ? saved : [];
  history.unshift({
    quizId: state.quiz.id,
    quizTitle: state.quiz.title,
    score: displayedScore,
    synced,
    at: new Date().toISOString(),
  });
  storage.set('qlv_history', history.slice(0, 50));
}

// Báo lỗi ngay tại ô sai: aria-invalid + aria-describedby để trình đọc màn hình đọc kèm lời nhắc, rồi đưa con trỏ vào ô đó.
function showLeadError(selector, message) {
  clearLeadErrors();
  const input = $(selector);
  input.setAttribute('aria-invalid', 'true');
  input.setAttribute('aria-describedby', 'lead-error');
  $('#lead-error').textContent = message;
  input.focus();
}

function clearLeadError(input) {
  if (input.getAttribute('aria-invalid') !== 'true') return;
  input.removeAttribute('aria-invalid');
  input.removeAttribute('aria-describedby');
  $('#lead-error').textContent = '';
}

function clearLeadErrors() {
  LEAD_FIELDS.forEach((sel) => {
    $(sel).removeAttribute('aria-invalid');
    $(sel).removeAttribute('aria-describedby');
  });
  $('#lead-error').textContent = '';
}

async function onSubmitLead(e) {
  e.preventDefault();
  const err = $('#lead-error');
  const fullName = $('#lead-name').value.replace(/\s+/g, ' ').trim();

  if (fullName.length < 2) return showLeadError('#lead-name', 'Vui lòng nhập họ và tên (ít nhất 2 ký tự).');
  if (!$('#lead-consent').checked) return showLeadError('#lead-consent', 'Vui lòng đồng ý để người tạo quiz lưu thông tin của bạn.');
  clearLeadErrors();

  const lead = { fullName, playerId: playerIdFor(fullName) };
  const btn = $('#lead-submit');
  setBusy(btn, true, 'Đang gửi...');
  try {
    const r = await api(`/api/quizzes/${state.quiz.id}/leads`, {
      method: 'POST', body: { ...lead, attemptId: state.lastPlay.attemptId },
    });
    saveLocal(lead, true);
    saveLastPlay({
      quizId: state.quiz.id, attemptId: state.lastPlay.attemptId, completed: true, localScore: displayedScore, lead,
    });
    showSaved(lead, r);
    toast('Đã lưu điểm lên bảng xếp hạng.', 'success');
  } catch (error) {
    // Lượt này đã lưu dưới tên khác: gửi lại cũng vô ích, và không được đè tên vừa gõ lên người chơi đang nhớ trên máy.
    if (error.status === 409) {
      err.textContent = error.message;
      return;
    }
    if (error.status === 404) {
      err.textContent = 'Quiz này đã bị xoá nên không lưu điểm được nữa.';
      return;
    }
    saveLocal(lead, false);
    // Lỗi do thông tin nhập (400) thì gửi lại y như cũ cũng không được: chỉ nói lý do.
    if (error.status === 400) showLeadError('#lead-name', error.message);
    else err.textContent = `${error.message} Thông tin đã được lưu tạm trên máy của bạn, hãy thử gửi lại.`;
  } finally {
    setBusy(btn, false);
  }
}

async function onCopyShare() {
  const ok = await copyText($('#share-text').value);
  toast(ok ? 'Đã sao chép. Bạn có thể dán vào Facebook hoặc nhóm lớp.' : 'Không sao chép được, hãy chọn nội dung và sao chép thủ công.', ok ? 'success' : 'error');
}

async function onShareFacebook() {
  await copyText($('#share-text').value);
  toast('Đã sao chép nội dung, bạn dán vào ô đăng bài trên Facebook nhé.', 'success', 5000);
  const url = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(quizUrl(state.quiz.id))}`;
  window.open(url, '_blank', 'noopener,width=640,height=560');
}
