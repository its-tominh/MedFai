// Màn 3 & 5: điểm + hạng tạm thời, form thu lead (localStorage + PostgreSQL), nút chia sẻ Facebook.
import {
  $, state, api, toast, toastError, storage, escapeHtml, setBusy, copyText, quizUrl, showScreen, formatSeconds,
  readLastPlay,
} from './app.js';
import { openCelebration, closeCelebration } from './celebrate.js';
import { getAccount } from './auth.js';

const PHONE_RE = /^0[35789]\d{8}$/;
const LEAD_FIELDS = ['#lead-name', '#lead-phone', '#lead-consent'];
let displayedScore = 0;

export function normalizePhone(raw) {
  const d = String(raw || '').replace(/[\s.\-()]/g, '');
  if (d.startsWith('+84')) return `0${d.slice(3)}`;
  if (d.startsWith('84') && d.length === 11) return `0${d.slice(2)}`;
  return d;
}

export function init() {
  $('#lead-form').addEventListener('submit', onSubmitLead);
  // Sửa lại ô đang báo lỗi thì bỏ trạng thái lỗi ngay, không đợi bấm gửi lần nữa.
  $('#lead-name').addEventListener('input', (e) => clearLeadError(e.target));
  $('#lead-phone').addEventListener('input', (e) => clearLeadError(e.target));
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
  $('#lead-phone').value = saved?.phone || '';

  setScore(state.lastPlay.localScore);
  $('#result-detail').textContent = 'Đang tính điểm...';
  $('#result-rank').textContent = '';
  try {
    // Đã từng lưu điểm quiz này trên máy này thì đã có tên trên bảng: không tính thêm vào tổng người chơi.
    const returning = storage.get('qlv_history', []).some((h) => h.quizId === state.quiz.id && h.synced);
    const r = await api(`/api/quizzes/${state.quiz.id}/preview-score`, {
      method: 'POST', body: { attemptId: state.lastPlay.attemptId, returning },
    });
    setScore(r.score);
    $('#result-detail').textContent = `Đúng ${r.correctCount}/${state.quiz.questions.length} câu · Tổng thời gian ${formatSeconds(r.completionTime)}`;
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
  return `🔥 Tôi vừa đạt ${score.toLocaleString('vi-VN')} điểm tại Quiz "${state.quiz.title}"! Liệu bạn có vượt qua được tôi? 😎\n👉 Chơi ngay tại: ${quizUrl(state.quiz.id)}\n${hashtagLine}`;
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
  const phone = normalizePhone($('#lead-phone').value);

  if (fullName.length < 2) return showLeadError('#lead-name', 'Vui lòng nhập họ và tên (ít nhất 2 ký tự).');
  if (!PHONE_RE.test(phone)) return showLeadError('#lead-phone', 'Số điện thoại không hợp lệ. Vui lòng nhập số di động 10 chữ số, VD: 0912345678.');
  if (!$('#lead-consent').checked) return showLeadError('#lead-consent', 'Vui lòng đồng ý để người tạo quiz lưu thông tin của bạn.');
  clearLeadErrors();

  const lead = { fullName, phone };
  const btn = $('#lead-submit');
  setBusy(btn, true, 'Đang gửi...');
  try {
    const r = await api(`/api/quizzes/${state.quiz.id}/leads`, {
      method: 'POST', body: { fullName, phone, attemptId: state.lastPlay.attemptId },
    });
    saveLocal(lead, true);
    const improved = r.best.score === r.current.score && r.best.completionTime === r.current.completionTime;
    $('#lead-form').hidden = true;
    $('#lead-done').hidden = false;
    $('#lead-done').innerHTML = `
      <p class="feedback good">Cảm ơn ${escapeHtml(fullName)}! Điểm của bạn đã được ghi danh.</p>
      <p class="lead">${improved
        ? `Bạn đang đứng <b>hạng #${r.rank}</b> trên ${r.totalPlayers} người chơi.`
        : `Thành tích tốt nhất của bạn vẫn là <b>${r.best.score.toLocaleString('vi-VN')} điểm</b> — đang đứng hạng #${r.rank}.`}</p>`;
    $('#result-rank').textContent = `Hạng chính thức: #${r.rank} / ${r.totalPlayers} người chơi`;
    toast('Đã lưu điểm lên bảng xếp hạng!', 'success');
  } catch (error) {
    saveLocal(lead, false);
    err.textContent = `${error.message} Thông tin đã được lưu tạm trên máy của bạn, hãy thử gửi lại.`;
  } finally {
    setBusy(btn, false);
  }
}

async function onCopyShare() {
  const ok = await copyText($('#share-text').value);
  toast(ok ? 'Đã sao chép! Dán vào bài đăng Facebook của bạn nhé.' : 'Không sao chép được, hãy chọn nội dung và sao chép thủ công.', ok ? 'success' : 'error');
}

async function onShareFacebook() {
  await copyText($('#share-text').value);
  toast('Nội dung đã được sao chép — dán vào ô trạng thái Facebook nhé!', 'success', 5000);
  const url = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(quizUrl(state.quiz.id))}`;
  window.open(url, '_blank', 'noopener,width=640,height=560');
}
