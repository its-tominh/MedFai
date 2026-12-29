// Trạng thái toàn cục, tiện ích dùng chung và điều hướng giữa các màn hình (SPA).
import * as playQuiz from './playQuiz.js';
import * as resultLead from './resultLead.js';
import * as leaderboard from './leaderboard.js';
import * as progressSync from './progressSync.js';
import * as auth from './auth.js';
import { preloadBody } from './modelQuality.js';

export const state = {
  quiz: null,        // quiz công khai đang chơi: { id, title, questions: [{ question, options }] }
  lastPlay: null,    // { quizId, playId, attemptId, answers: [{ choice, elapsedMs }], localScore }
  current: null,     // tên màn hình đang hiển thị
};

const SCREENS = { play: playQuiz, result: resultLead, leaderboard };   // các màn còn lại: loadAppScreens()
const HASH_BY_SCREEN = { guessing: '#guessing', study: '#study', shift: '#ca-truc', bank: '#bo-cau-hoi', create: '#tao-quiz', leaderboard: '#bang-xep-hang', result: '', play: '' };
// Mở link quiz kèm một trong các địa chỉ này thì vẫn là mở cả ứng dụng, không phải người chơi (index.html dùng cùng danh sách).
const APP_HASHES = ['#tao-quiz', '#bo-cau-hoi', '#guessing', '#study', '#ca-truc'];
// Thứ tự màn để chọn hướng trượt khi chuyển (tiến = sang trái, lùi = sang phải).
const SCREEN_ORDER = ['guessing', 'study', 'shift', 'bank', 'create', 'play', 'result', 'leaderboard'];
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// ---------- Tiện ích ----------

export const $ = (sel, root = document) => root.querySelector(sel);

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export const storage = {
  get(key, fallback = null) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      return false;
    }
    document.dispatchEvent(new CustomEvent('qlv:stored', { detail: { key } }));
    return true;
  },
  remove(key) {
    try { localStorage.removeItem(key); } catch { /* trình duyệt chặn bộ nhớ: bỏ qua */ }
  },
};

// `action` = { label, onClick }: thêm một nút trong thông báo (VD "Thử lại"); bấm xong thì thông báo đóng.
export function toast(message, type = 'info', ms = 3800, action = null) {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const text = document.createElement('span');
  text.textContent = message;
  el.append(text);
  if (action) {
    el.classList.add('has-action');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-action';
    btn.textContent = action.label;
    btn.addEventListener('click', () => {
      el.remove();
      action.onClick();
    }, { once: true });
    el.append(btn);
  }
  $('#toasts').append(el);
  setTimeout(() => el.remove(), ms);
}

// Báo lỗi gọi API; lỗi mạng, quá thời gian hoặc máy chủ tạm lỗi (5xx) thì kèm nút "Thử lại" chạy lại `retry`.
export function toastError(err, retry, ms = 6000) {
  const canRetry = typeof retry === 'function' && (err?.retryable || err?.status >= 500);
  toast(err?.message || 'Có lỗi xảy ra, vui lòng thử lại.', 'error', canRetry ? Math.max(ms, 9000) : ms,
    canRetry ? { label: 'Thử lại', onClick: retry } : null);
}

// AI soạn quiz và nạp tài liệu (đọc file/URL, tạo embedding) chạy lâu hơn hẳn các API khác.
const API_TIMEOUT_MS = 15_000;
const SLOW_API_TIMEOUT_MS = 60_000;
const SLOW_API_RE = /^\/api\/(?:quizzes\/generate|knowledge)(?:\?|$)/;

function requestTimeoutMs(path, method) {
  return method !== 'GET' && SLOW_API_RE.test(path) ? SLOW_API_TIMEOUT_MS : API_TIMEOUT_MS;
}

function networkError(message, extra) {
  return Object.assign(new Error(message), { retryable: true }, extra);
}

// Đọc câu trả lời gửi làm nhiều bước: mỗi dòng một JSON. Trả về phần `done`, các dòng khác đưa cho onEvent.
async function readEvents(res, onEvent) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let rest = '';
  for (;;) {
    const { value, done } = await reader.read();
    const lines = (rest + decoder.decode(value, { stream: !done })).split('\n');
    rest = lines.pop();
    for (const line of lines.filter(Boolean)) {
      const event = JSON.parse(line);
      if (event.error) throw Object.assign(new Error(event.error), { status: event.status });
      if (event.done) return event.done;
      onEvent(event);
    }
    if (done) throw new Error('Đứt giữa chừng');
  }
}

// Tệp trong /data đi cùng bản web với app.js (địa chỉ /r-<mã bản>/..., backend/staticFiles.js), nên không lẫn bản cũ với bản mới.
const addressOf = (path) => (path.startsWith('/data/') ? new URL(`..${path}`, import.meta.url).href : path);

// onEvent: chỉ dùng cho API trả lời làm nhiều bước (application/x-ndjson).
export async function api(path, { method = 'GET', body, admin = false, timeoutMs, onEvent } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const limitMs = timeoutMs ?? requestTimeoutMs(path, method);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), limitMs);
  try {
    let res;
    try {
      res = await fetch(addressOf(path), {
        method, headers, credentials: 'same-origin', signal: controller.signal,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      if (controller.signal.aborted) {
        throw networkError(`Máy chủ phản hồi quá lâu (hơn ${Math.ceil(limitMs / 1000)} giây). Kiểm tra mạng rồi bấm "Thử lại".`, { timeout: true });
      }
      throw networkError('Không kết nối được tới máy chủ. Kiểm tra mạng và thử lại.');
    }
    if (onEvent && res.ok && (res.headers.get('content-type') || '').includes('x-ndjson')) {
      try {
        return await readEvents(res, onEvent);
      } catch (err) {
        if (err.status) throw err;
        throw networkError(controller.signal.aborted ? `Máy chủ phản hồi quá lâu (hơn ${Math.ceil(limitMs / 1000)} giây). Kiểm tra mạng rồi bấm "Thử lại".`
          : 'Mất kết nối khi đang nhận câu trả lời. Kiểm tra mạng và thử lại.', { timeout: controller.signal.aborted });
      }
    }
    const isJson = (res.headers.get('content-type') || '').includes('application/json');
    // Đọc body cũng nằm trong thời hạn: mạng chập chờn có thể treo ở bước này.
    const data = isJson ? await res.json().catch(() => (controller.signal.aborted ? undefined : {})) : null;
    if (data === undefined) {
      throw networkError(`Máy chủ phản hồi quá lâu (hơn ${Math.ceil(limitMs / 1000)} giây). Kiểm tra mạng rồi bấm "Thử lại".`, { timeout: true });
    }
    if (!res.ok) {
      const err = new Error(data?.error || `Máy chủ trả về lỗi (${res.status}).`);
      err.status = res.status;
      if (res.status === 401 && path !== '/api/admin/me') document.dispatchEvent(new Event('qlv:unauthorized'));
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

// Gộp các lần gọi liên tiếp: chỉ chạy `fn` khi đã ngừng gọi `ms` mili giây. `.cancel()` huỷ lần đang chờ.
export function debounce(fn, ms) {
  let id = 0;
  const run = (...args) => {
    clearTimeout(id);
    id = setTimeout(() => { id = 0; fn(...args); }, ms);
  };
  run.cancel = () => { clearTimeout(id); id = 0; };
  return run;
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Dự phòng cho trình duyệt trong app Facebook/Zalo không hỗ trợ Clipboard API.
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

export function setBusy(button, busy, busyLabel = 'Đang xử lý...') {
  if (busy) {
    button.dataset.label = button.innerHTML;
    button.disabled = true;
    button.innerHTML = `<span class="spinner"></span>${escapeHtml(busyLabel)}`;
  } else {
    button.disabled = false;
    if (button.dataset.label) button.innerHTML = button.dataset.label;
  }
}

export function quizUrl(id) {
  return `${location.origin}/?quiz=${encodeURIComponent(id)}`;
}

export function parseQuizId(input) {
  return String(input || '').match(UUID_RE)?.[0]?.toLowerCase() || null;
}

export function formatSeconds(sec) {
  return `${Number(sec).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} giây`;
}

// ---------- Quiz & điều hướng ----------

// Máy chủ trả lời rõ là không mở được quiz này; khác với mất mạng hay máy chủ lỗi, bấm "Thử lại" cũng không ích gì.
export const isRefusal = (err) => err?.status === 403 || err?.status === 404;

export async function loadQuiz(id) {
  const { quiz } = await api(`/api/quizzes/${encodeURIComponent(id)}`);
  if (quiz.endsInMs !== undefined) quiz.endsAt = Date.now() + quiz.endsInMs;
  state.quiz = quiz;
  storage.set('qlv_last_quiz', quiz.id);
  return quiz;
}

// "15:33 ngày 29/12/2026", theo giờ Việt Nam như các câu báo của máy chủ.
export function endTime(iso) {
  const at = (options) => new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', ...options });
  return `${at({ hour: '2-digit', minute: '2-digit' })} ngày ${at({ day: '2-digit', month: '2-digit', year: 'numeric' })}`;
}

// Mở quiz để xem bảng xếp hạng: quiz đã hết hạn vẫn xem được kết quả cuối, chỉ không làm bài được nữa.
export async function loadBoardQuiz(id) {
  try {
    return await loadQuiz(id);
  } catch (err) {
    if (err.status !== 403) throw err;
    const { quiz } = await api(`/api/quizzes/${encodeURIComponent(id)}/leaderboard`);
    if (!quiz.endedAt) throw err;
    state.quiz = { id: quiz.id, title: quiz.title, endedAt: quiz.endedAt, questions: Array(quiz.questionCount).fill({ question: '', options: [] }) };
    return state.quiz;
  }
}

// Lượt chơi gần nhất giữ qua F5 để tiếp tục chơi dở hoặc vẫn lưu được điểm:
// qlv_last_play = { quizId, attemptId, completed, localScore }.
export function saveLastPlay(play) {
  storage.set('qlv_last_play', play);
}

// Quiz đã hết giờ mà máy này có lượt chơi của nó (làm dở hoặc vừa xong rồi tải lại trang): nộp bài và mở lại được kết quả.
async function restoreEndedPlay(id) {
  const saved = readLastPlay(id);
  if (!saved) return false;
  try {
    const { quiz } = await api(`/api/quizzes/${id}/finish`, { method: 'POST', body: { attemptId: saved.attemptId } });
    state.quiz = quiz;
    saveLastPlay({ ...saved, completed: true });
    return true;
  } catch {
    return false;
  }
}

export function readLastPlay(quizId) {
  const play = storage.get('qlv_last_play');
  return play && play.quizId === quizId && play.attemptId ? play : null;
}

export function clearSelectedQuiz() {
  state.quiz = null;
  state.lastPlay = null;
  storage.remove('qlv_last_quiz');
}

export function isPlayerMode() {
  return document.body.classList.contains('is-player');
}

// Ba luồng độc lập của MedFai: "guessing", "study" và "quiz" (mọi màn còn lại).
// Ca trực (shift) mở từ thẻ ở đầu trang Study nên thuộc luồng Study.
const flowOf = (name) => (name === 'shift' ? 'study' : name === 'guessing' || name === 'study' ? name : 'quiz');
let lastQuizScreen = 'bank';     // bấm "Quiz" mặc định mở Danh sách quiz (hoặc mục con vừa mở)

let swapping = false;
let requested = null;            // màn được yêu cầu gần nhất; khác state.current khi hiệu ứng chuyển màn chưa kịp đổi màn

// opts.history: 'push' (mặc định khi đổi màn) | 'replace' (khởi động, cùng màn) | 'none' (đang xử lý nút Back).
export function showScreen(name, opts = {}) {
  // Chủ shop chơi thử và xem bảng xếp hạng ngay trong màn "Tạo quiz"; chỉ khách vào từ link quiz mới dùng màn #screen-play / #screen-leaderboard độc lập.
  if ((name === 'play' || name === 'leaderboard') && !isPlayerMode()) {
    const embeddedTab = name;
    name = 'create';
    opts = { ...opts, tab: embeddedTab, toPanel: true };
  }

  const prev = requested ?? state.current;
  requested = name;
  if (name === 'study' || name === 'guessing') preloadBody();
  const sameScreen = prev === name;
  // Khung chat đang mở thì bước trên cùng là của nó: màn mới thế chỗ, khung chat tự thêm lại bước của mình sau đó.
  const mode = opts.history || (prev && !sameScreen && !swapping && !history.state?.chatOpen ? 'push' : 'replace');
  const adminContext = opts.adminContext
    ?? history.state?.adminContext
    ?? (name === 'create' || name === 'bank' || name === 'guessing' || name === 'study' || name === 'shift');
  const tab = name === 'create' ? (opts.tab ?? history.state?.tab) : undefined;

  const params = new URLSearchParams();
  const keepQuizInUrl = name === 'play' || name === 'result' || name === 'leaderboard'
    || (name === 'create' && (tab === 'play' || tab === 'leaderboard'));
  // Quiz chưa tải xong hoặc tải hỏng vẫn phải còn mã trong địa chỉ, nếu không tải lại trang sẽ rơi vào Study.
  const quizId = state.quiz?.id ?? opts.quizId;
  if (quizId && keepQuizInUrl) params.set('quiz', quizId);
  const url = `${location.pathname}${params.toString() ? `?${params}` : ''}${HASH_BY_SCREEN[name]}`;
  const historyState = { ...(history.state || {}), screen: name, adminContext };
  if (name === 'create' && tab) historyState.tab = tab;
  else delete historyState.tab;
  delete historyState.chatOpen;
  delete historyState.studyOpen;   // dấu "đang mở bài" của study.js chỉ thuộc về bước lịch sử đã tạo nó
  if (mode === 'push') history.pushState(historyState, '', url);
  else if (mode === 'replace') history.replaceState(historyState, '', url);

  const swap = () => {
    swapping = true;
    try {
      // Bấm liên tiếp thì màn thật sự đang mở có thể khác màn lúc bấm: luôn dọn đúng màn đang mở.
      const from = state.current;
      const staying = from === name;
      if (from && !staying) SCREENS[from].leave?.();
      state.current = name;
      for (const key of Object.keys(SCREENS)) $(`#screen-${key}`).hidden = key !== name;
      const flow = flowOf(name);
      if (name === 'create' || name === 'bank') lastQuizScreen = name;
      document.body.dataset.flow = flow;
      $('#quiz-nav').hidden = flow !== 'quiz' || isPlayerMode();
      document.querySelectorAll('.nav-btn').forEach((b) => {
        const active = b.dataset.nav === name || b.dataset.nav === flow;
        b.classList.toggle('active', active);
        if (active) b.setAttribute('aria-current', 'page');
        else b.removeAttribute('aria-current');
      });
      if (!staying) window.scrollTo({ top: 0 });
      SCREENS[name].enter?.({ ...opts, sameScreen: staying });
    } finally {
      swapping = false;
    }
    document.dispatchEvent(new CustomEvent('qlv:screen', { detail: { name } }));
  };

  // View Transitions: trình duyệt không hỗ trợ, người dùng giảm chuyển động, hoặc màn tự chuyển tiếp
  // ngay trong enter() (đang swap) thì đổi màn ngay.
  if (!prev || sameScreen || swapping || !document.startViewTransition || reduceMotion.matches) return swap();
  const back = SCREEN_ORDER.indexOf(name) < SCREEN_ORDER.indexOf(prev);
  document.documentElement.dataset.navDir = back ? 'back' : 'forward';
  // Lần chuyển bị lần sau thay thế chỉ bỏ hiệu ứng, màn vẫn đổi: không phải lỗi.
  document.startViewTransition(swap).ready.catch(() => {});
}

// Khung chat che gần hết màn hẹp nên giữ một bước lịch sử riêng (chatOpen): Back đóng khung chat trước, trang phía sau đứng yên.
// Đăng ký ngay khi nạp module để chạy trước mọi trình nghe popstate khác. `layer(e)` trả về true là đã xử lý xong.
let backLayer = null;
export function setBackLayer(layer) {
  backLayer = layer;
}
const dropChatMark = () => history.replaceState({ ...history.state, chatOpen: undefined }, '', location.href);
window.addEventListener('popstate', (e) => {
  if (backLayer?.(e)) e.stopImmediatePropagation();
  else if (e.state?.chatOpen) dropChatMark();   // bấm Forward tới bước của khung chat đã đóng
});

// Nút Back/Forward của trình duyệt: dựng lại màn từ history.state, nạp lại quiz nếu URL trỏ tới quiz khác.
async function onPopState(e) {
  const params = new URLSearchParams(location.search);
  const id = parseQuizId(params.get('quiz'));
  let target = e.state?.screen
    || (location.hash === '#guessing' && !isPlayerMode() ? 'guessing'
      : location.hash === '#study' && !isPlayerMode() ? 'study'
      : location.hash === '#ca-truc' && !isPlayerMode() ? 'shift'
      : location.hash === '#bo-cau-hoi' && !isPlayerMode() ? 'bank'
      : location.hash === '#tao-quiz' ? 'create'
      : location.hash === '#bang-xep-hang' ? 'leaderboard'
      : id ? 'play' : 'study');
  let tab = e.state?.tab;
  if (isPlayerMode() && (target === 'guessing' || target === 'study' || target === 'shift' || target === 'bank' || target === 'create')) target = 'play';
  if (id && state.quiz?.id !== id) {
    try {
      await (target === 'leaderboard' || tab === 'leaderboard' ? loadBoardQuiz(id) : loadQuiz(id));
    } catch (err) {
      if (isRefusal(err)) playQuiz.explainEmpty(err.message);
      if (!isRefusal(err) || target !== 'play') toastError(err, () => location.reload());
    }
  }
  if (target === 'result' && !state.lastPlay && !readLastPlay(state.quiz?.id)?.completed) {
    target = isPlayerMode() ? 'play' : 'create';
    if (!isPlayerMode()) tab = 'play';
  }
  showScreen(target, { history: 'none', tab });
}

// Phông tiêu đề tới sau tên quiz thì tiêu đề xuống dòng khác đi, nút "Bắt đầu" nhảy chỗ ngay lúc người chơi định bấm.
// Khung chờ đang hiện sẵn nên đợi thêm một chút, quá FONT_WAIT_MS thì thôi.
const FONT_WAIT_MS = 700;
function titleFont() {
  if (!document.fonts?.load) return null;
  return Promise.race([
    document.fonts.load('600 1em Fraunces', 'aấ').catch(() => {}),
    new Promise((resolve) => { setTimeout(resolve, FONT_WAIT_MS); }),
  ]);
}

// Người chơi mở link quiz không vào được các màn này, nên không phải tải mã của chúng rồi mới thấy quiz.
let appScreens = null;
export function loadAppScreens() {
  appScreens ??= Promise.all([
    import('./guessing.js'), import('./study.js'), import('./shift.js'), import('./questionBank.js'), import('./createQuiz.js'),
  ]).then(([guessing, study, shift, bank, create]) => {
    const screens = { guessing, study, shift, bank, create };
    Object.assign(SCREENS, screens);
    for (const mod of Object.values(screens)) mod.init?.();
  });
  return appScreens;
}

// Người chơi vào từ link quiz chưa tải các màn của ứng dụng.
export async function openStudy() {
  await loadAppScreens();
  document.body.classList.remove('is-player');
  showScreen('study');
}

async function boot() {
  if (history.state?.chatOpen) dropChatMark();   // tải lại trang thì khung chat đã đóng
  const params = new URLSearchParams(location.search);
  const id = parseQuizId(params.get('quiz'));
  // Link quiz bị chép thiếu ký tự: vẫn vào màn làm bài để nói rõ, thay vì mở Study như không có gì.
  const brokenLink = params.has('quiz') && !id && !APP_HASHES.includes(location.hash);
  const adminContext = history.state?.adminContext === true;
  const screenBeforeReload = history.state?.screen;
  const tabBeforeReload = history.state?.tab;
  // Chỉ ẩn khu vực admin khi mở link quiz từ bên ngoài, không phải khi admin refresh lúc đang chơi thử hoặc xem bảng xếp hạng.
  document.body.classList.toggle('is-player', (Boolean(id) || brokenLink) && !adminContext && !APP_HASHES.includes(location.hash));
  if (!isPlayerMode()) {
    try {
      await loadAppScreens();
    } catch (err) {
      console.error('[app] Không tải được các màn hình:', err.message);
      toast('Không tải được trang. Kiểm tra mạng rồi thử lại.', 'error', 60_000, { label: 'Thử lại', onClick: () => location.reload() });
      return;
    }
  }
  for (const mod of [playQuiz, resultLead, leaderboard]) mod.init?.();

  document.querySelectorAll('.nav-btn').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const target = btn.dataset.nav === 'quiz' ? lastQuizScreen : btn.dataset.nav;
      if (target === (requested ?? state.current)) return;
      if ((target === 'play' || target === 'leaderboard') && !state.quiz) {
        const lastId = storage.get('qlv_last_quiz');
        if (lastId) await loadQuiz(lastId).catch(() => storage.remove('qlv_last_quiz'));
      }
      showScreen(target);
    })
  );
  window.addEventListener('popstate', onPopState);
  // Khung chat chỉ tải khi bấm mèo bác sĩ hoặc nút "Hỏi mèo bác sĩ".
  const openChat = (options) => import('./companionChat.js').then((chat) => chat.open(options)).catch(() => toast('Chưa mở được khung chat. Kiểm tra mạng rồi thử lại.', 'error'));
  document.addEventListener('qlv:companion-open', () => openChat());
  document.addEventListener('click', (e) => { if (e.target.closest?.('[data-ask-cat]')) openChat({ about: true }); });

  if (!isPlayerMode()) progressSync.init();
  auth.init();
  // Đọc trước khi showScreen() bên dưới đổi địa chỉ trang.
  const wantsBoard = location.hash === '#bang-xep-hang';
  if (location.hash === '#guessing') return showScreen('guessing', { history: 'replace' });
  if (location.hash === '#study') return showScreen('study', { history: 'replace' });
  if (location.hash === '#ca-truc') return showScreen('shift', { history: 'replace' });
  if (brokenLink) {
    playQuiz.explainEmpty('Đường dẫn quiz bị thiếu hoặc sai ký tự, bạn chép lại cả đường dẫn nhé.');
    return showScreen('play', { history: 'replace', adminContext });
  }
  if (id) {
    const loadingScreen = wantsBoard || (!isPlayerMode() && tabBeforeReload === 'leaderboard')
      ? 'leaderboard'
      : 'play';
    showScreen(loadingScreen, { loading: true, history: 'replace', adminContext, quizId: id });
    const fontReady = titleFont();
    try {
      await (loadingScreen === 'leaderboard' ? loadBoardQuiz(id) : loadQuiz(id));
    } catch (err) {
      if (err.status === 403 && !wantsBoard && await restoreEndedPlay(id)) return showScreen('result', { history: 'replace' });
      if (isRefusal(err)) playQuiz.explainEmpty(err.message);
      if (!isRefusal(err) || loadingScreen !== 'play') toastError(err, () => location.reload());
    }
    await fontReady;
  }
  if (!isPlayerMode() && location.hash === '#bo-cau-hoi') return showScreen('bank', { history: 'replace' });
  if (wantsBoard && state.quiz) return showScreen('leaderboard', { history: 'replace' });
  // F5 ở màn kết quả: resultLead.enter() khôi phục lượt chơi từ qlv_last_play, không có thì quay về màn chơi.
  if (screenBeforeReload === 'result' && state.quiz) return showScreen('result', { history: 'replace' });
  if (location.hash === '#tao-quiz') {
    const initialTab = tabBeforeReload || (id ? 'play' : undefined);
    return showScreen('create', { history: 'replace', tab: initialTab });
  }
  // Study là trang chính: mở app không kèm đường dẫn riêng thì vào đây.
  showScreen(id ? 'play' : 'study', { history: 'replace', tab: tabBeforeReload, quizId: id });
}

boot();
