// Màn chiếu của bảng xếp hạng: mã QR vào quiz và Top 10 cỡ lớn cho máy chiếu. Nạp bằng import() khi bấm "Màn chiếu".
// Dữ liệu do leaderboard.js đưa vào mỗi lần tự làm mới, nên màn này không tự gọi API.
import { $, escapeHtml, quizUrl } from './app.js';
import { qrSvg } from './qrCode.js';

let dialog = null;

export const isOpen = () => Boolean(dialog?.open);

function build() {
  dialog = document.createElement('dialog');
  dialog.className = 'board-projector';
  dialog.setAttribute('aria-labelledby', 'projector-title');
  dialog.innerHTML = `
    <section class="projector-join">
      <h2 id="projector-title"></h2>
      <p>Quét mã để vào chơi</p>
      <div class="projector-qr" id="projector-qr"></div>
      <p class="projector-link" id="projector-link"></p>
    </section>
    <section class="projector-board" aria-label="Bảng xếp hạng">
      <h2>Bảng <i>xếp hạng</i></h2>
      <ol id="projector-list"></ol>
      <p class="hint" id="projector-note"></p>
    </section>
    <button type="button" class="btn btn-ghost btn-small projector-close" id="projector-close">Đóng</button>`;
  document.body.append(dialog);
  $('#projector-close').addEventListener('click', close);
  dialog.addEventListener('close', () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); });
  // Esc trong chế độ toàn màn hình chỉ thoát toàn màn hình; coi như người dùng muốn đóng luôn màn chiếu.
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) close(); });
}

export function open(quiz) {
  if (!dialog) build();
  const url = quizUrl(quiz.id);
  $('#projector-title').textContent = quiz.title;
  const qr = $('#projector-qr');
  qr.innerHTML = qrSvg(url);
  qr.setAttribute('role', 'img');
  qr.setAttribute('aria-label', `Mã QR mở quiz ${quiz.title}`);
  $('#projector-link').textContent = location.host;
  $('#projector-list').innerHTML = '';
  $('#projector-note').textContent = 'Đang tải bảng xếp hạng...';
  dialog.showModal();
  // Trình duyệt chặn toàn màn hình thì màn chiếu vẫn phủ kín cửa sổ.
  document.documentElement.requestFullscreen?.().catch(() => {});
}

export function close() {
  if (isOpen()) dialog.close();
}

export function render(players, total, note) {
  if (!isOpen()) return;
  if (players) {
    $('#projector-list').innerHTML = players.length ? players.map((p) => `
      <li><b>${p.rank}</b><span>${escapeHtml(p.fullName)}</span><small>${p.correctCount}/${total} câu</small><strong>${p.score.toLocaleString('vi-VN')}</strong></li>`).join('')
      : '<li class="is-empty">Chưa có ai lưu điểm. Quét mã để là người đầu tiên.</li>';
  }
  $('#projector-note').textContent = note;
}
