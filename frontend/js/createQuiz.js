// Màn 1: tạo quiz thủ công, AI soạn giúp (RAG + Gemini), duyệt nháp & cài thời hạn trước khi công khai, nạp kho tri thức, quản lý quiz & xuất lead.
import {
  $, api, storage, toast, toastError, debounce, escapeHtml, setBusy, copyText, quizUrl, loadBoardQuiz, loadQuiz, showScreen,
  state, clearSelectedQuiz,
} from './app.js';
import * as playQuiz from './playQuiz.js';
import * as leaderboard from './leaderboard.js';
import { normalizeQuestionType, encodeMultiChoice, decodeMultiChoice } from './playQuiz.js';
import { formatShareHashtags } from './resultLead.js';
import { normalizeSearchText } from './anatomyVi.js';
import { getAccount, refreshSession, requireAuth } from './auth.js';

const LETTERS = ['A', 'B', 'C', 'D'];
const MIN_QUESTIONS = 3;
const MAX_QUESTIONS = 10;
const DEFAULT_QUESTIONS = 5;
const MAX_KB_FILE_BYTES = 25 * 1024 * 1024;
const KB_DIRECT_FILE_BYTES = 3 * 1024 * 1024;   // file lớn hơn thì tải lên theo từng phần
const KB_STEP_TIMEOUT_MS = 60_000;
const KB_QUOTA_WAIT_MS = 60_000;
const KB_QUOTA_RETRIES = 5;
const MAX_IMAGE_FILE_BYTES = 15 * 1024 * 1024;
const KB_SOURCE_LABELS = { text: 'Văn bản', file: 'File', url: 'Link' };
const QUIZ_CATEGORY_OPTIONS = [
  ['giai-phau', 'Giải phẫu'],
  ['sinh-ly', 'Sinh lý'],
  ['benh-hoc', 'Bệnh học'],
  ['duoc-ly', 'Dược lý'],
  ['lam-sang', 'Lâm sàng'],
  ['khac', 'Tổng hợp'],
];
const QUIZ_CATEGORY_LABELS = Object.fromEntries(QUIZ_CATEGORY_OPTIONS);
const aiSteps = (count) => ['Đọc tài liệu ôn tập', 'Chọn kiến thức trọng tâm', `Soạn ${count} câu hỏi`, 'Kiểm tra đáp án', 'Lưu bản nháp'];
const AI_STEP_MS = 3_500;
const unsplashClientCache = new Map();
const MINE_SEARCH_DEBOUNCE_MS = 150;
let aiStepTimer = 0;
let kbDocs = [];
let kbIngestingId = null;  // tài liệu dài đang được nạp tiếp trong trang này
export const dismissConfirm = () => closeConfirm?.();
let closeConfirm = null;   // hộp xác nhận xoá đang mở: gọi để đóng (coi như Huỷ)
let adminSession = null;
let lastCreated = null;
let myQuizzes = [];
let mineFilter = { query: '', status: 'all', pageSize: 5, page: 1 };
let activeTab = 'ai';
let tabRestoreSeq = 0;
const DEFAULT_PAGE_TITLE = 'MedFai — Tạo quiz ôn tập cho sinh viên y';

// Tự nhận diện thông minh loại câu hỏi & các đáp án đúng (kể cả khi AI hoặc bản nháp cũ thiếu trường)
function detectSmartQuestionMeta(q) {
  if (!q || typeof q !== 'object') return { qType: 'single', correctList: [] };   // câu mới: người soạn tự đánh dấu đáp án đúng
  const opts = Array.isArray(q.options) ? q.options.map((o) => String(o || '').trim()).filter(Boolean) : [];
  let qType = normalizeQuestionType(q.questionType);

  // 1. Nếu chỉ có 2 đáp án (VD: Đúng / Sai) -> chắc chắn là boolean
  if (opts.length === 2) {
    qType = 'boolean';
  }

  // 2. Nếu có correctIndices >= 2, hoặc correctIndex >= 100, hoặc tiêu đề ghi "(Chọn nhiều đáp án)" -> multiple
  const rawMulti = decodeMultiChoice(q.correctIndices ?? q.correctIndex, -1);
  if (
    rawMulti.length >= 2 ||
    Number(q.correctIndex) >= 100 ||
    /chọn nhiều đáp án|những .* nào sau đây/i.test(String(q.question || ''))
  ) {
    if (opts.length > 2) qType = 'multiple';
  }

  // 3. Nếu là multiple nhưng mới chỉ có 1 đáp án được đánh dấu, tự động dò thêm trong phần giải thích (explanation)
  let correctList = rawMulti.filter((x) => x >= 0);
  if (qType === 'multiple' && correctList.length < 2 && q.explanation && opts.length === 4) {
    const exp = String(q.explanation).toLowerCase();
    // Lấy vế đầu câu giải thích (trước dấu chấm hoặc chấm phẩy chỉ câu sai)
    const firstClause = exp.split(/[.;]/)[0] || exp;
    const matched = [];
    opts.forEach((optText, idx) => {
      const cleanOpt = optText.toLowerCase().trim();
      if (cleanOpt && firstClause.includes(cleanOpt)) {
        matched.push(idx);
      }
    });
    if (matched.length >= 2) correctList = matched;
  }

  if (correctList.length === 0) {
    correctList = [Math.max(0, Number(q.correctIndex) || 0)];
  }
  return { qType, correctList };
}

// Sự kiện "error" của ảnh không nổi bọt nên bắt ở pha capture cho mọi ảnh trong màn Tạo quiz.
function onCreateImageError(e) {
  const img = e.target;
  if (!(img instanceof HTMLImageElement)) return;
  const thumbCard = img.closest('.unsplash-thumb-card');
  if (thumbCard) {
    console.warn('[unsplash] Ảnh gợi ý không tải được, đã ẩn:', img.currentSrc || img.src);
    thumbCard.hidden = true;
    return;
  }
  if (img.classList.contains('q-image-preview') && img.getAttribute('src')) {
    console.warn('[createQuiz] Ảnh minh họa không tải được:', img.src);
    const wrap = img.closest('.q-image-preview-wrap');
    if (wrap) wrap.hidden = true;
    toast('Ảnh minh họa không tải được (link hỏng hoặc ảnh đã bị xoá). Hãy chọn ảnh khác hoặc tải ảnh từ máy lên.', 'error');
  }
}

// Chữ đang soạn chỉ nằm trên trang: tải lại hoặc đóng tab khi chưa lưu thì trình duyệt hỏi lại.
const unsaved = { manual: false, review: false };

function markUnsaved(e) {
  if (e.target.closest('#manual-form')) unsaved.manual = true;
  else if (e.target.closest('#created-result')) unsaved.review = true;
}

const EDIT_BUTTONS = ['clear-q-image', 'remove-question', 'review-add-question', 'pick-unsplash-photo', 'auto-unsplash']
  .map((action) => `button[data-action="${action}"]`).join(', ');

// Khung sửa quiz sắp bị đóng hoặc thay bằng quiz khác: hỏi trước khi bỏ phần chưa lưu. Trả về false là ở lại.
async function mayDropReview() {
  if (!unsaved.review) return true;
  const ok = await confirmDialog({
    title: 'Bỏ phần vừa sửa?',
    body: `Bạn đã sửa quiz "${lastCreated?.title || ''}" nhưng chưa lưu. Nếu tiếp tục, phần vừa sửa sẽ mất.`,
    confirmLabel: 'Bỏ thay đổi',
  });
  if (ok) unsaved.review = false;
  return ok;
}

export function init() {
  document.addEventListener('input', markUnsaved);
  document.addEventListener('change', markUnsaved);
  window.addEventListener('beforeunload', (e) => {
    if (unsaved.manual || unsaved.review) e.preventDefault();
  });
  buildEditors();
  initCustomSelects();
  $('#screen-create').addEventListener('error', onCreateImageError, true);

  // Xoá, thêm câu hoặc đổi ảnh không phát ra sự kiện nhập liệu nhưng cũng là sửa chưa lưu.
  for (const [box, key] of [['#manual-form', 'manual'], ['#created-result', 'review']]) {
    $(box).addEventListener('click', (e) => { if (e.target.closest(EDIT_BUTTONS)) unsaved[key] = true; });
  }

  document.querySelectorAll('.tab').forEach((tab) =>
    tab.addEventListener('click', () => {
      if (tab.dataset.tab !== activeTab) selectTab(tab.dataset.tab);
    })
  );
  $('#tour-step-tabs').addEventListener('keydown', onTabKeydown);

  document.addEventListener('qlv:auth-changed', (e) => {
    onAuthChanged(e.detail?.account || null);
  });
  $('#ai-form').addEventListener('submit', onGenerate);
  $('#figure-submit').addEventListener('click', onGenerateFromFigures);
  $('#ai-count').addEventListener('change', syncAiSubmitLabel);
  $('#ai-count').addEventListener('input', syncAiSubmitLabel);
  syncAiSubmitLabel();
  $('#manual-form').addEventListener('submit', onManualSave);
  $('#add-question-btn')?.addEventListener('click', () => addEditorQuestion('#question-editors', 'correct'));
  $('#knowledge-form').addEventListener('submit', onIngest);
  document.querySelectorAll('input[name="kb-mode"]').forEach((r) => r.addEventListener('change', showKnowledgeMode));
  $('#kb-docs').addEventListener('click', onKnowledgeListClick);
  showKnowledgeMode();

  $('#mine-search').addEventListener('input', onMineSearch);
  $('#mine-page-size').addEventListener('change', (e) => {
    mineFilter.pageSize = Number(e.target.value) || 5;
    mineFilter.page = 1;
    renderMyQuizzes();
  });
  $('#mine-status-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-status]');
    if (!btn) return;
    mineFilter.status = btn.dataset.status;
    mineFilter.page = 1;
    $('#mine-status-tabs').querySelectorAll('.mine-filter-tab').forEach((t) => {
      const active = t === btn;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', String(active));
    });
    renderMyQuizzes();
  });
  $('#mine-pagination').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-page]');
    if (!btn || btn.disabled) return;
    mineFilter.page = Number(btn.dataset.page) || 1;
    renderMyQuizzes();
    $('#panel-mine').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  $('#my-quizzes').addEventListener('click', onQuizListClick);
  $('#created-result').addEventListener('click', onQuizListClick);
  $('#question-editors').addEventListener('click', onQuestionEditorClick);
  $('#play-quick-picks')?.addEventListener('click', onPlayQuickPickClick);
  $('#lb-quick-picks')?.addEventListener('click', onLeaderboardQuickPickClick);

  // Khi Admin đổi menu loại câu hỏi hoặc chọn file ảnh minh họa
  document.addEventListener('change', (e) => {
    const select = e.target.closest('.q-type-select');
    if (select) {
      const fs = select.closest('.q-editor');
      if (fs) syncQuestionEditorType(fs, select.value);
      return;
    }
    const imgFileInput = e.target.closest('.q-image-file');
    if (imgFileInput) {
      onQuestionImageFileChange(imgFileInput);
    }
  });

  document.addEventListener('input', (e) => {
    const imgUrlInput = e.target.closest('.q-image-url');
    if (imgUrlInput) {
      const fs = imgUrlInput.closest('.q-editor');
      if (fs) updateQuestionImagePreview(fs, imgUrlInput.value.trim(), false);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.classList?.contains('q-unsplash-query')) {
      e.preventDefault();
      const fs = e.target.closest('.q-editor');
      const searchBtn = fs?.querySelector('button[data-action="search-unsplash"]');
      if (fs && searchBtn) searchUnsplashForEditor(fs, searchBtn, false);
    }
  });
}

export function enter(opts = {}) {
  if (!opts.sameScreen) {
    refreshHealth();
    if (getAccount()) onAuthChanged(getAccount());
    else refreshSession();
  }
  const targetTab = opts.tab || activeTab;
  if (opts.tab || targetTab === 'play' || targetTab === 'leaderboard') {
    selectTab(targetTab, opts);
    // Từ màn khác bấm "Làm bài" hay "BXH": khung cần xem nằm dưới phần giới thiệu của màn Tạo quiz.
    if (opts.toPanel && !opts.sameScreen && !opts.loading) $(`#panel-${targetTab}`).scrollIntoView({ behavior: 'instant', block: 'start' });
  } else {
    document.title = DEFAULT_PAGE_TITLE;
  }
}

// Mở form AI với chủ đề điền sẵn từ màn khác (Study, khung chat). Chữ người dùng đang soạn thì giữ nguyên.
let filledTopic = '';
export function openWithTopic(topic) {
  const input = $('#ai-topic');
  if (!input.value.trim() || input.value === filledTopic) {
    filledTopic = topic;
    input.value = topic;
  } else if (input.value !== topic) toast('Ô chủ đề đang có chữ bạn soạn nên được giữ nguyên.');
  showScreen('create', { tab: 'ai' });
}

export function leave() {
  clearInterval(aiStepTimer);
  onMineSearch.cancel();
  aiStepTimer = 0;
  tabRestoreSeq += 1;
  closeConfirm?.();
  closeCustomSelect(false);
  if (activeTab === 'play') playQuiz.leave();
  if (activeTab === 'leaderboard') leaderboard.leave();
}

// Gõ liên tục chỉ lọc lại danh sách một lần sau khi ngừng gõ 150 ms; cùng từ khoá thì không vẽ lại.
const onMineSearch = debounce((e) => {
  const nextQuery = e.target.value.trim();
  if (nextQuery === mineFilter.query) return;
  mineFilter.query = nextQuery;
  mineFilter.page = 1;
  renderMyQuizzes();
}, MINE_SEARCH_DEBOUNCE_MS);

function syncCreateUrl(tabName) {
  if (state.current !== 'create') return;
  const params = new URLSearchParams();
  if ((tabName === 'play' || tabName === 'leaderboard') && state.quiz) params.set('quiz', state.quiz.id);
  const url = `${location.pathname}${params.toString() ? `?${params}` : ''}#tao-quiz`;
  const nextState = { ...(history.state || {}), screen: 'create', tab: tabName, adminContext: true };
  history.replaceState(nextState, '', url);
}

function selectTab(name, opts = {}) {
  const prevTab = activeTab;
  activeTab = name;
  tabRestoreSeq += 1;
  if (prevTab === 'play' && name !== 'play') {
    playQuiz.leave();
    document.title = DEFAULT_PAGE_TITLE;
  }
  if (prevTab === 'leaderboard' && name !== 'leaderboard') {
    leaderboard.leave();
    document.title = DEFAULT_PAGE_TITLE;
  }
  document.querySelectorAll('.tab').forEach((t) => {
    const active = t.dataset.tab === name;
    t.classList.toggle('active', active);
    t.setAttribute('aria-selected', String(active));
    t.tabIndex = active ? 0 : -1;
  });
  document.querySelectorAll('.tab-panel').forEach((p) => { p.hidden = p.dataset.panel !== name; });
  if (name === 'play') {
    $('#created-result').hidden = true;
    renderPlayQuickPicks();
    openEmbeddedPlay(opts);
  } else if (name === 'leaderboard') {
    $('#created-result').hidden = true;
    renderLeaderboardQuickPicks();
    openEmbeddedLeaderboard(opts);
  } else {
    document.title = DEFAULT_PAGE_TITLE;
    if (unsaved.review) $('#created-result').hidden = false;   // khung đang sửa dở bị giấu lúc xem tab Chơi, BXH
    if (name === 'mine') loadMyQuizzes();
    if (name === 'knowledge') loadKnowledgeDocs();
  }
  syncCreateUrl(name);
}

function openEmbeddedPlay(opts = {}) {
  const host = $('#panel-play');
  if (opts.loading || state.quiz) {
    playQuiz.enter({ ...opts, host });
    return;
  }
  const lastId = storage.get('qlv_last_quiz');
  if (!lastId) {
    playQuiz.enter({ host });
    return;
  }
  const seq = ++tabRestoreSeq;
  playQuiz.enter({ loading: true, host });
  loadQuiz(lastId)
    .then(() => {
      if (seq !== tabRestoreSeq || activeTab !== 'play' || state.current !== 'create') return;
      playQuiz.enter({ host });
      syncCreateUrl('play');
    })
    .catch(() => {
      storage.remove('qlv_last_quiz');
      if (seq !== tabRestoreSeq || activeTab !== 'play' || state.current !== 'create') return;
      playQuiz.enter({ host });
    });
}

function openEmbeddedLeaderboard(opts = {}) {
  const host = $('#panel-leaderboard');
  if (opts.loading || state.quiz) {
    leaderboard.enter({ ...opts, host });
    return;
  }
  const lastId = storage.get('qlv_last_quiz');
  if (!lastId) {
    leaderboard.enter({ host });
    return;
  }
  const seq = ++tabRestoreSeq;
  leaderboard.enter({ loading: true, host });
  loadQuiz(lastId)
    .then(() => {
      if (seq !== tabRestoreSeq || activeTab !== 'leaderboard' || state.current !== 'create') return;
      leaderboard.enter({ host });
      syncCreateUrl('leaderboard');
    })
    .catch(() => {
      storage.remove('qlv_last_quiz');
      if (seq !== tabRestoreSeq || activeTab !== 'leaderboard' || state.current !== 'create') return;
      leaderboard.enter({ host });
    });
}

function renderPlayQuickPicks() {
  const box = $('#play-quick-picks');
  if (!box) return;
  const playable = myQuizzes.filter((q) => getQuizState(q).playable).slice(0, 6);
  if (!adminSession || playable.length === 0) {
    box.innerHTML = '';
    box.hidden = true;
    return;
  }
  box.innerHTML = `<span class="preset-title">Quiz đang mở của bạn:</span>${
    playable.map((q) => `<button type="button" class="preset-pill" data-pick-quiz="${escapeHtml(q.id)}">${escapeHtml(q.title)}</button>`).join('')
  }`;
  box.hidden = false;
}

function renderLeaderboardQuickPicks() {
  const box = $('#lb-quick-picks');
  if (!box) return;
  const published = myQuizzes.filter((q) => getQuizState(q).key !== 'draft').slice(0, 6);
  if (!adminSession || published.length === 0) {
    box.innerHTML = '';
    box.hidden = true;
    return;
  }
  box.innerHTML = `<span class="preset-title">Xem bảng xếp hạng quiz:</span>${
    published.map((q) => `<button type="button" class="preset-pill" data-pick-lb="${escapeHtml(q.id)}">${escapeHtml(q.title)}</button>`).join('')
  }`;
  box.hidden = false;
}

async function onPlayQuickPickClick(e) {
  const btn = e.target.closest('button[data-pick-quiz]');
  if (!btn) return;
  const id = btn.dataset.pickQuiz;
  setBusy(btn, true, 'Đang mở...');
  try {
    await loadQuiz(id);
    showScreen('play');
  } catch (err) {
    toastError(err, () => btn.click());
  } finally {
    if (btn.isConnected) setBusy(btn, false);
  }
}

// Quiz chưa mở hoặc đã hết hạn thì máy chủ không trả bản công khai, nhưng người soạn vẫn cần xem bảng xếp hạng.
// Bản nháp và quiz chưa tới giờ chỉ chủ quiz xem được, nên lấy qua trang quản lý.
async function openBoardQuiz(id) {
  try {
    await loadBoardQuiz(id);
  } catch (err) {
    if (err.status !== 403) throw err;
    const { quiz } = await api(`/api/quizzes/${encodeURIComponent(id)}/detail`, { admin: true });
    state.quiz = {
      id: quiz.id,
      title: quiz.title,
      topic: quiz.topic,
      hashtags: quiz.hashtags,
      streakBonus: Boolean(quiz.streak_bonus),
      boostsEnabled: Boolean(quiz.boosts_enabled),
      questions: quiz.questions.map(({ questionType, question, options, imageUrl, imageCredit }) => (
        { questionType, question, options, imageUrl, imageCredit })),
    };
  }
}

async function onLeaderboardQuickPickClick(e) {
  const btn = e.target.closest('button[data-pick-lb]');
  if (!btn) return;
  const id = btn.dataset.pickLb;
  setBusy(btn, true, 'Đang mở...');
  try {
    await openBoardQuiz(id);
    showScreen('leaderboard');
  } catch (err) {
    toastError(err, () => btn.click());
  } finally {
    if (btn.isConnected) setBusy(btn, false);
  }
}

function onTabKeydown(e) {
  const tabs = [...document.querySelectorAll('.tab')];
  const current = tabs.indexOf(document.activeElement);
  if (current < 0) return;
  const next = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: tabs.length - 1 }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  const tab = tabs[(next + tabs.length) % tabs.length];
  if (tab.dataset.tab !== activeTab) selectTab(tab.dataset.tab);
  tab.focus();
}

function requireToken() {
  return requireAuth('Đăng nhập tài khoản MedFai để tạo quiz và quản lý tài liệu ôn tập.');
}

function onAuthChanged(account) {
  adminSession = account;
  if (account) {
    loadMyQuizzes();
    if (activeTab === 'knowledge') loadKnowledgeDocs();
  } else {
    $('#kb-shared-row').hidden = true;
    myQuizzes = [];
    renderPlayQuickPicks();
    renderLeaderboardQuickPicks();
    $('#my-quizzes').innerHTML = '<p class="hint">Đăng nhập để xem danh sách quiz.</p>';
    $('#mine-pagination').hidden = true;
    $('#kb-docs').innerHTML = '<p class="hint">Đăng nhập để xem tài liệu ôn tập đã nạp.</p>';
  }
}

async function refreshHealth() {
  const box = $('#health');
  try {
    const h = await api('/api/health');
    const aiService = h.ai || h.gemini;
    const problems = [
      [h.database, 'Chưa lưu được dữ liệu'],
      [aiService, 'Chưa tạo được câu hỏi bằng AI'],
      [h.pinecone, 'Chưa dùng được tài liệu ôn tập'],
    ].filter(([s]) => !s?.ok);
    box.innerHTML = problems
      .map(([, label]) => `<span class="chip bad">${label}</span>`)
      .join('');
  } catch (err) {
    box.innerHTML = `<span class="chip bad">${escapeHtml(err.message)}</span>`;
  }
}

// ---------- Hỗ trợ đính kèm hình ảnh (URL hoặc tải file) cho từng câu hỏi ----------

function compressImageToDataUrl(file, maxDim = 960, quality = 0.82) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpe?g|webp|gif)$/i.test(file.type)) {
      reject(new Error('Chỉ hỗ trợ file ảnh PNG, JPG, WEBP hoặc GIF.'));
      return;
    }
    if (file.size > MAX_IMAGE_FILE_BYTES) {
      reject(new Error('File ảnh quá lớn (tối đa 15 MB).'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được file ảnh trên máy của bạn.'));
    reader.onload = () => {
      const rawDataUrl = String(reader.result || '');
      if (file.type === 'image/gif' && rawDataUrl.length <= 450_000) {
        resolve(rawDataUrl);
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('File ảnh không hợp lệ.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, width);
        canvas.height = Math.max(1, height);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const outType = file.type === 'image/png' ? 'image/webp' : 'image/jpeg';
        const compressed = canvas.toDataURL(outType, quality);
        resolve(compressed.length < rawDataUrl.length ? compressed : rawDataUrl);
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

function renderImageCreditHtml(credit) {
  if (!credit || !credit.name) return '';
  const defaultUnsplash = 'https://unsplash.com/?utm_source=lazifai&utm_medium=referral';
  const authorUrl = credit.authorUrl || defaultUnsplash;
  const unsplashUrl = credit.unsplashUrl || defaultUnsplash;
  return `<p class="q-image-credit">Ảnh bởi <a href="${escapeHtml(authorUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(credit.name)}</a> trên <a href="${escapeHtml(unsplashUrl)}" target="_blank" rel="noopener noreferrer">Unsplash</a></p>`;
}

function readFieldsetCredit(fs) {
  if (!fs?.dataset?.creditName) return null;
  const defaultUnsplash = 'https://unsplash.com/?utm_source=lazifai&utm_medium=referral';
  return {
    name: fs.dataset.creditName,
    authorUrl: fs.dataset.creditAuthorUrl || defaultUnsplash,
    unsplashUrl: fs.dataset.creditUnsplashUrl || defaultUnsplash,
  };
}

function setFieldsetCredit(fs, credit) {
  if (!fs) return;
  if (credit && credit.name) {
    fs.dataset.creditName = credit.name;
    fs.dataset.creditAuthorUrl = credit.authorUrl || 'https://unsplash.com/?utm_source=lazifai&utm_medium=referral';
    fs.dataset.creditUnsplashUrl = credit.unsplashUrl || 'https://unsplash.com/?utm_source=lazifai&utm_medium=referral';
  } else {
    delete fs.dataset.creditName;
    delete fs.dataset.creditAuthorUrl;
    delete fs.dataset.creditUnsplashUrl;
  }
}

function updateQuestionImagePreview(fs, urlValue, credit = undefined) {
  const urlInput = fs.querySelector('.q-image-url');
  const previewWrap = fs.querySelector('.q-image-preview-wrap');
  const previewImg = fs.querySelector('.q-image-preview');
  const clearBtn = fs.querySelector('.q-image-clear');
  const creditSlot = fs.querySelector('.q-image-credit-slot');
  const clean = String(urlValue || '').trim();
  if (urlInput && urlInput.value !== clean) {
    urlInput.value = clean;
  }
  if (!clean || credit === false) {
    setFieldsetCredit(fs, null);
  } else if (credit && credit.name) {
    setFieldsetCredit(fs, credit);
  }
  const hasImage = /^https?:\/\/\S+$/i.test(clean) || /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(clean);
  if (previewWrap && previewImg) {
    previewWrap.hidden = !hasImage;
    if (hasImage) previewImg.src = clean;
    else previewImg.removeAttribute('src');
  }
  if (creditSlot) {
    const activeCredit = hasImage ? readFieldsetCredit(fs) : null;
    creditSlot.innerHTML = activeCredit ? renderImageCreditHtml(activeCredit) : '';
  }
  if (clearBtn) clearBtn.hidden = !clean;
}

async function onQuestionImageFileChange(fileInput) {
  const file = fileInput.files?.[0];
  if (!file) return;
  const fs = fileInput.closest('.q-editor');
  if (!fs) return;
  try {
    const dataUrl = await compressImageToDataUrl(file);
    updateQuestionImagePreview(fs, dataUrl, false);
    toast('Đã đính kèm ảnh minh họa cho câu hỏi.', 'success');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    fileInput.value = '';
  }
}

async function searchUnsplashForEditor(fs, btn, autoPickFirst = false) {
  if (!requireToken()) return;
  const queryInput = fs.querySelector('.q-unsplash-query');
  const qText = fs.querySelector('.q-text')?.value.trim() || '';
  const fallbackTopic = $('#review-topic')?.value.trim() || $('#ai-topic')?.value.trim() || $('#manual-title')?.value.trim() || '';
  const keyword = (queryInput?.value.trim() || qText || fallbackTopic).slice(0, 100);
  if (keyword.length < 2) {
    toast('Hãy nhập từ khoá tìm ảnh hoặc nhập nội dung câu hỏi trước.', 'info');
    queryInput?.focus();
    return;
  }
  if (queryInput && !queryInput.value.trim()) {
    queryInput.value = keyword;
  }
  const resultsBox = fs.querySelector('.q-unsplash-results');
  const cacheKey = keyword.toLowerCase();
  let photos = unsplashClientCache.get(cacheKey);

  if (!photos) {
    setBusy(btn, true, 'Đang tìm...');
    if (resultsBox) resultsBox.innerHTML = '<p class="hint"><span class="spinner"></span>Đang tìm ảnh trên Unsplash...</p>';
    try {
      // Máy chủ chờ Unsplash tối đa 10 giây; chờ thêm một chút cho đường truyền.
      const res = await api(`/api/unsplash/search?q=${encodeURIComponent(keyword)}`, { admin: true, timeoutMs: 12_000 });
      photos = Array.isArray(res?.photos) ? res.photos : [];
      if (photos.length > 0) {
        if (unsplashClientCache.size >= 40) {
          const oldest = unsplashClientCache.keys().next().value;
          unsplashClientCache.delete(oldest);
        }
        unsplashClientCache.set(cacheKey, photos);
      }
    } catch (err) {
      if (resultsBox) resultsBox.innerHTML = `<p class="form-error">${escapeHtml(err.message)}</p>`;
      toast(err.message, 'error');
      return;
    } finally {
      setBusy(btn, false);
    }
  }

  if (!Array.isArray(photos) || photos.length === 0) {
    if (resultsBox) resultsBox.innerHTML = '<p class="hint">Không tìm thấy ảnh phù hợp. Hãy thử từ khoá ngắn hơn (ưu tiên tiếng Anh, VD: heart anatomy, stethoscope).</p>';
    return;
  }
  if (autoPickFirst) {
    const picked = photos[0];
    updateQuestionImagePreview(fs, picked.url, picked.credit);
    toast(`Đã tự động chọn ảnh từ ${picked.credit?.name || 'Unsplash'}.`, 'success');
  }
  if (resultsBox) {
    resultsBox.innerHTML = photos.map((p) => `
      <div class="unsplash-thumb-card">
        <button
          type="button"
          class="unsplash-thumb-btn"
          data-action="pick-unsplash-photo"
          data-url="${escapeHtml(p.url)}"
          data-credit-name="${escapeHtml(p.credit?.name || '')}"
          data-credit-author-url="${escapeHtml(p.credit?.authorUrl || '')}"
          data-credit-unsplash-url="${escapeHtml(p.credit?.unsplashUrl || '')}"
          title="Chọn ảnh này">
          <img src="${escapeHtml(p.thumbUrl || p.url)}" alt="${escapeHtml(p.alt || keyword)}" loading="lazy" decoding="async">
        </button>
        <small class="unsplash-thumb-credit">
          <a href="${escapeHtml(p.credit?.authorUrl || 'https://unsplash.com/?utm_source=lazifai&utm_medium=referral')}" target="_blank" rel="noopener noreferrer">${escapeHtml(p.credit?.name || 'Unsplash')}</a>
        </small>
      </div>`).join('');
  }
}

function handleEditorUnsplashAction(e) {
  const toggleBtn = e.target.closest('button[data-action="toggle-unsplash"]');
  if (toggleBtn) {
    const fs = toggleBtn.closest('.q-editor');
    const picker = fs?.querySelector('.q-unsplash-picker');
    if (picker) {
      picker.hidden = !picker.hidden;
      if (!picker.hidden) {
        const qInput = picker.querySelector('.q-unsplash-query');
        if (qInput && !qInput.value.trim()) {
          qInput.value = fs.querySelector('.q-text')?.value.trim() || '';
        }
        qInput?.focus();
      }
    }
    return true;
  }
  const searchBtn = e.target.closest('button[data-action="search-unsplash"]');
  if (searchBtn) {
    const fs = searchBtn.closest('.q-editor');
    if (fs) searchUnsplashForEditor(fs, searchBtn, false);
    return true;
  }
  const autoBtn = e.target.closest('button[data-action="auto-unsplash"]');
  if (autoBtn) {
    const fs = autoBtn.closest('.q-editor');
    if (fs) searchUnsplashForEditor(fs, autoBtn, true);
    return true;
  }
  const pickBtn = e.target.closest('button[data-action="pick-unsplash-photo"]');
  if (pickBtn) {
    const fs = pickBtn.closest('.q-editor');
    if (fs) {
      updateQuestionImagePreview(fs, pickBtn.dataset.url, {
        name: pickBtn.dataset.creditName,
        authorUrl: pickBtn.dataset.creditAuthorUrl,
        unsplashUrl: pickBtn.dataset.creditUnsplashUrl,
      });
      toast(`Đã chọn ảnh của ${pickBtn.dataset.creditName || 'Unsplash'}.`, 'success');
    }
    return true;
  }
  return false;
}

function onQuestionEditorClick(e) {
  if (handleEditorUnsplashAction(e)) return;
  const clearBtn = e.target.closest('button[data-action="clear-q-image"]');
  if (clearBtn) {
    const fs = clearBtn.closest('.q-editor');
    if (fs) updateQuestionImagePreview(fs, '', false);
    return;
  }
  const removeBtn = e.target.closest('button[data-action="remove-question"]');
  if (removeBtn) {
    removeEditorQuestion(removeBtn, '#question-editors', 'correct');
  }
}

// ---------- Soạn thủ công & Khung chỉnh sửa đa dạng câu hỏi ----------

// Dòng nguồn dưới mỗi câu; câu AI soạn mà không dẫn tài liệu thì nói rõ để người tạo quiz đối chiếu.
function renderQuestionSources(q) {
  if (q?.sources?.length) {
    const quote = q.sourceQuote ? `. Trích: “${escapeHtml(q.sourceQuote)}”` : '';
    return `<small class="q-sources">Nguồn: ${q.sources.map(escapeHtml).join(', ')}${quote}</small>`;
  }
  return q?.missingSource ? '<small class="hint">Chưa có nguồn: chưa tìm thấy đoạn tài liệu xác nhận câu này, hãy đối chiếu giáo trình.</small>' : '';
}

function renderEditorFieldset(i, prefix = 'correct', q = null, totalCount = DEFAULT_QUESTIONS) {
  const { qType, correctList } = detectSmartQuestionMeta(q);
  const isBool = qType === 'boolean';
  const isMulti = qType === 'multiple';
  const opts = Array.isArray(q?.options) ? q.options : [];
  const imageUrl = String(q?.imageUrl || '').trim();
  const hasValidImg = /^https?:\/\/\S+$/i.test(imageUrl) || /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,/i.test(imageUrl);
  const credit = q?.imageCredit && q.imageCredit.name ? q.imageCredit : null;
  const disableRemove = totalCount <= MIN_QUESTIONS;

  return `
    <fieldset
      class="q-editor stack ${prefix === 'review-correct' ? 'review-q-editor' : ''}"
      data-q="${i}"
      ${q?.sources?.length ? `data-sources="${escapeHtml(JSON.stringify(q.sources))}"` : ''}
      ${q?.sources?.length && q.sourceQuote ? `data-source-quote="${escapeHtml(q.sourceQuote)}"` : ''}
      ${credit ? `data-credit-name="${escapeHtml(credit.name)}" data-credit-author-url="${escapeHtml(credit.authorUrl || '')}" data-credit-unsplash-url="${escapeHtml(credit.unsplashUrl || '')}"` : ''}>
      <div class="q-editor-head">
        <legend class="q-editor-legend">Câu ${i + 1}</legend>
        <div class="q-editor-head-actions">
          <select class="q-type-select" aria-label="Loại câu hỏi ${i + 1}">
            <option value="single" ${qType === 'single' ? 'selected' : ''}>Trắc nghiệm 4 đáp án (1 đúng)</option>
            <option value="boolean" ${qType === 'boolean' ? 'selected' : ''}>Đúng / Sai (2 đáp án)</option>
            <option value="multiple" ${qType === 'multiple' ? 'selected' : ''}>Chọn nhiều đáp án đúng</option>
          </select>
          <button
            type="button"
            class="btn btn-ghost btn-small q-remove-btn"
            data-action="remove-question"
            ${disableRemove ? 'disabled title="Quiz cần tối thiểu 3 câu hỏi"' : 'title="Xoá câu hỏi này"'}>Xoá câu</button>
        </div>
      </div>
      <input class="q-text" aria-label="Nội dung câu hỏi" maxlength="300" value="${escapeHtml(q?.question || '')}" placeholder="Nhập câu hỏi y khoa ${i + 1} (VD: Cơ nào gấp cẳng tay?)" required>
      <div class="q-image-box">
        <div class="q-image-controls">
          <input class="q-image-url" type="url" aria-label="Đường dẫn ảnh minh họa" value="${escapeHtml(imageUrl)}" placeholder="Dán URL hình ảnh minh họa (https://...), tải ảnh hoặc tìm trên Unsplash">
          <label class="btn btn-ghost btn-small q-image-upload-btn">
            <span>Tải ảnh lên</span>
            <input type="file" class="q-image-file" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
          </label>
          <button type="button" class="btn btn-ghost btn-small q-unsplash-btn" data-action="toggle-unsplash">Tìm ảnh Unsplash</button>
          <button type="button" class="btn btn-ghost btn-small q-image-clear" data-action="clear-q-image" ${imageUrl ? '' : 'hidden'}>Xoá ảnh</button>
        </div>
        <div class="q-unsplash-picker" hidden>
          <div class="q-unsplash-search-row">
            <input type="search" class="q-unsplash-query" aria-label="Từ khoá tìm ảnh" maxlength="100" placeholder="Nhập từ khoá ảnh (để trống sẽ tự lấy theo câu hỏi)...">
            <button type="button" class="btn btn-primary btn-small" data-action="search-unsplash">Tìm trên Unsplash</button>
            <button type="button" class="btn btn-ghost btn-small" data-action="auto-unsplash">Chọn tự động 1 ảnh</button>
          </div>
          <div class="q-unsplash-results"></div>
        </div>
        <div class="q-image-preview-wrap" ${hasValidImg ? '' : 'hidden'}>
          <img class="q-image-preview" ${hasValidImg ? `src="${escapeHtml(imageUrl)}"` : ''} alt="Ảnh minh họa câu ${i + 1}" loading="lazy" decoding="async">
        </div>
        <div class="q-image-credit-slot">${hasValidImg && credit ? renderImageCreditHtml(credit) : ''}</div>
      </div>
      ${LETTERS.map((l, j) => {
        const hiddenRow = isBool && j >= 2;
        const defaultVal = isBool ? (j === 0 ? (opts[0] || 'Đúng') : (opts[1] || 'Sai')) : (opts[j] || '');
        const checked = correctList.includes(j);
        return `
          <div class="opt-row" data-opt-row="${j}" ${hiddenRow ? 'hidden' : ''}>
            <label class="opt-pick">
              <input
                type="${isMulti ? 'checkbox' : 'radio'}"
                class="q-correct-input"
                name="${prefix}-${i}"
                value="${j}"
                aria-label="Chọn ${l} là đáp án đúng"
                ${checked ? 'checked' : ''}>
              <span class="opt-letter">${l}</span>
            </label>
            <input class="q-opt" aria-label="Đáp án ${l}" maxlength="150" value="${escapeHtml(defaultVal)}" placeholder="Đáp án ${l}" ${hiddenRow ? '' : 'required'}>
          </div>`;
      }).join('')}
      <input class="q-explanation" aria-label="Giải thích đáp án" maxlength="400" value="${escapeHtml(q?.explanation || '')}" placeholder="Giải thích cơ chế hoặc lý do đáp án đúng (không bắt buộc)">
      <p class="hint q-type-hint">${
        isMulti
          ? 'Chọn tất cả đáp án đúng (tối thiểu 2 đáp án).'
          : isBool
            ? 'Điền 2 đáp án A và B, rồi chọn đáp án đúng.'
            : 'Chọn 1 đáp án đúng.'
      }</p>
      ${renderQuestionSources(q)}
    </fieldset>`;
}

function reindexEditorContainer(containerSelector = '#question-editors', prefix = 'correct') {
  const wrap = $(containerSelector);
  if (!wrap) return;
  const fieldsets = [...wrap.querySelectorAll('.q-editor')];
  const total = fieldsets.length;
  const disableRemove = total <= MIN_QUESTIONS;

  fieldsets.forEach((fs, idx) => {
    fs.dataset.q = String(idx);
    const legend = fs.querySelector('legend');
    if (legend) legend.textContent = `Câu ${idx + 1}`;
    const select = fs.querySelector('.q-type-select');
    if (select) {
      select.setAttribute('aria-label', `Loại câu hỏi ${idx + 1}`);
      syncCustomSelect(select.closest('.cselect')?.cselect);
    }
    const textInput = fs.querySelector('.q-text');
    if (textInput) textInput.placeholder = `Nhập câu hỏi y khoa ${idx + 1} (VD: Cơ nào gấp cẳng tay?)`;
    const previewImg = fs.querySelector('.q-image-preview');
    if (previewImg) previewImg.alt = `Ảnh minh họa câu ${idx + 1}`;
    fs.querySelectorAll('.q-correct-input').forEach((inp) => {
      inp.name = `${prefix}-${idx}`;
    });
    const removeBtn = fs.querySelector('.q-remove-btn');
    if (removeBtn) {
      removeBtn.disabled = disableRemove;
      removeBtn.title = disableRemove ? 'Quiz cần tối thiểu 3 câu hỏi' : 'Xoá câu hỏi này';
    }
  });

  if (containerSelector === '#question-editors') {
    const addBtn = $('#add-question-btn');
    if (addBtn) {
      addBtn.disabled = total >= MAX_QUESTIONS;
      addBtn.textContent = total >= MAX_QUESTIONS ? `Đã đạt tối đa (${MAX_QUESTIONS} câu)` : '+ Thêm câu hỏi';
    }
    const hint = $('#manual-question-count-hint');
    if (hint) {
      hint.textContent = `Đang có ${total}/${MAX_QUESTIONS} câu hỏi (tối thiểu ${MIN_QUESTIONS}, tối đa ${MAX_QUESTIONS} câu)`;
    }
    const submitBtn = $('#manual-submit');
    if (submitBtn) {
      submitBtn.textContent = `Lưu bản nháp ${total} câu hỏi`;
    }
  } else if (containerSelector === '#review-editors') {
    const addBtn = $('#review-add-question-btn');
    if (addBtn) {
      addBtn.disabled = total >= MAX_QUESTIONS;
      addBtn.textContent = total >= MAX_QUESTIONS ? `Đã đạt tối đa (${MAX_QUESTIONS} câu)` : '+ Thêm câu hỏi';
    }
    const hint = $('#review-question-count-hint');
    if (hint) {
      hint.textContent = `Đang có ${total}/${MAX_QUESTIONS} câu hỏi (tối thiểu ${MIN_QUESTIONS}, tối đa ${MAX_QUESTIONS} câu)`;
    }
  }
}

function addEditorQuestion(containerSelector = '#question-editors', prefix = 'correct') {
  const wrap = $(containerSelector);
  if (!wrap) return;
  const currentCount = wrap.querySelectorAll('.q-editor').length;
  if (currentCount >= MAX_QUESTIONS) {
    toast(`Mỗi quiz tối đa ${MAX_QUESTIONS} câu hỏi.`, 'info');
    return;
  }
  const temp = document.createElement('div');
  temp.innerHTML = renderEditorFieldset(currentCount, prefix, null, currentCount + 1).trim();
  const newFs = temp.firstElementChild;
  if (!newFs) return;
  wrap.appendChild(newFs);
  reindexEditorContainer(containerSelector, prefix);
  newFs.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  newFs.querySelector('.q-text')?.focus();
}

function removeEditorQuestion(btn, containerSelector = '#question-editors', prefix = 'correct') {
  const wrap = $(containerSelector);
  if (!wrap) return;
  const fieldsets = wrap.querySelectorAll('.q-editor');
  if (fieldsets.length <= MIN_QUESTIONS) {
    toast(`Quiz cần tối thiểu ${MIN_QUESTIONS} câu hỏi.`, 'error');
    return;
  }
  const fs = btn.closest('.q-editor');
  if (!fs) return;
  fs.remove();
  reindexEditorContainer(containerSelector, prefix);
}

function syncQuestionEditorType(fs, rawType) {
  const qType = normalizeQuestionType(rawType);
  const isBool = qType === 'boolean';
  const isMulti = qType === 'multiple';

  fs.querySelectorAll('.opt-row').forEach((row, j) => {
    const checkInput = row.querySelector('.q-correct-input');
    const textInput = row.querySelector('.q-opt');
    if (checkInput) {
      checkInput.type = isMulti ? 'checkbox' : 'radio';
    }

    if (isBool && j >= 2) {
      row.hidden = true;
      if (textInput) textInput.required = false;
      if (checkInput) checkInput.checked = false;
    } else {
      row.hidden = false;
      if (textInput) {
        textInput.required = true;
        if (isBool && !textInput.value.trim()) {
          textInput.value = j === 0 ? 'Đúng' : 'Sai';
        }
      }
    }
  });

  const hint = fs.querySelector('.q-type-hint');
  if (hint) {
    hint.textContent = isMulti
      ? 'Chọn tất cả đáp án đúng (tối thiểu 2 đáp án).'
      : isBool
        ? 'Điền 2 đáp án A và B, rồi chọn đáp án đúng.'
        : 'Chọn 1 đáp án đúng.';
  }
}

// Đưa người soạn tới câu còn thiếu đáp án đúng; quiz dài thì chỉ báo số câu là chưa đủ.
function reportMissingAnswer(rootSelector, i) {
  toast(`Câu ${i + 1}: chưa chọn đáp án đúng.`, 'error');
  const editor = document.querySelectorAll(rootSelector)[i];
  editor.scrollIntoView({ block: 'center' });
  $('.q-correct-input', editor).focus({ preventScroll: true });
}

function resetManualForm() {
  $('#manual-form').reset();
  buildEditors();
  unsaved.manual = false;
}

function buildEditors() {
  const wrap = $('#question-editors');
  wrap.innerHTML = Array.from({ length: DEFAULT_QUESTIONS }, (_, i) => renderEditorFieldset(i, 'correct', null, DEFAULT_QUESTIONS)).join('');
  reindexEditorContainer('#question-editors', 'correct');
}

function readEditors(rootSelector = '#question-editors .q-editor', radioPrefix = 'correct') {
  return [...document.querySelectorAll(rootSelector)].map((fs, i) => {
    const question = $('.q-text', fs).value.trim();
    const imageUrl = $('.q-image-url', fs)?.value.trim() || '';
    const allOptInputs = [...fs.querySelectorAll('.opt-row:not([hidden]) .q-opt')];
    const nonEmptyOptions = allOptInputs.map((o) => o.value.trim()).filter(Boolean);

    let questionType = normalizeQuestionType($('.q-type-select', fs)?.value);
    // Nếu người dùng/AI chỉ điền đúng 2 đáp án (như Đúng / Sai) và để trống C, D -> tự chuyển sang boolean
    if (nonEmptyOptions.length === 2) {
      questionType = 'boolean';
    }

    const options = questionType === 'boolean'
      ? nonEmptyOptions.slice(0, 2)
      : allOptInputs.map((o) => o.value.trim());

    const checkedInputs = [...fs.querySelectorAll(`input[name="${radioPrefix}-${i}"]:checked`)];
    const checkedIndices = checkedInputs
      .map((el) => Number(el.value))
      .filter((idx) => idx >= 0 && idx < options.length);

    if (checkedIndices.length >= 2 && questionType !== 'boolean') {
      questionType = 'multiple';
    }

    let correctIndex = -1;
    let correctIndices = undefined;

    if (questionType === 'multiple') {
      correctIndices = checkedIndices;
      correctIndex = checkedIndices.length >= 2
        ? encodeMultiChoice(checkedIndices)
        : (checkedIndices[0] ?? -1);
    } else {
      correctIndex = checkedIndices.length > 0 ? checkedIndices[0] : -1;
    }

    const explanation = $('.q-explanation', fs)?.value.trim() || '';
    const item = { questionType, question, options, correctIndex, explanation };
    if (correctIndices) item.correctIndices = correctIndices;
    if (imageUrl) {
      item.imageUrl = imageUrl;
      const credit = readFieldsetCredit(fs);
      if (credit) item.imageCredit = credit;
    }
    return item;
  });
}

function fillEditors(quiz) {
  $('#manual-title').value = quiz.title;
  const hashtagsInput = $('#manual-hashtags');
  if (hashtagsInput) hashtagsInput.value = quiz.hashtags || '';
  const catSelect = $('#manual-category');
  if (catSelect) {
    catSelect.value = quiz.category || '';
    syncCustomSelect(catSelect.closest('.cselect')?.cselect);
  }
  const publicToggle = $('#manual-is-public');
  if (publicToggle) publicToggle.checked = (quiz.is_public ?? quiz.isPublic ?? true) !== false;
  const streakToggle = $('#manual-streak-bonus');
  if (streakToggle) streakToggle.checked = Boolean(quiz.streak_bonus ?? quiz.streakBonus ?? true);
  const boostsToggle = $('#manual-boosts-enabled');
  if (boostsToggle) boostsToggle.checked = Boolean(quiz.boosts_enabled ?? quiz.boostsEnabled ?? true);
  const wrap = $('#question-editors');
  const total = quiz.questions.length;
  wrap.innerHTML = quiz.questions.map((q, i) => renderEditorFieldset(i, 'correct', q, total)).join('');
  reindexEditorContainer('#question-editors', 'correct');
}

// Dán nhầm một câu hai lần: vẫn lưu, chỉ nhắc để người soạn xem lại.
function warnSameQuestions(questions) {
  const plain = (text) => text.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
  const places = new Map();
  questions.forEach((q, i) => {
    const key = JSON.stringify([plain(q.question), q.options.map(plain).sort()]);
    places.set(key, [...(places.get(key) || []), i + 1]);
  });
  const same = [...places.values()].filter((list) => list.length > 1).map((list) => `câu ${list.join(', ')}`);
  if (same.length) toast(`Có câu hỏi giống hệt nhau: ${same.join('; ')}. Bạn xem lại nhé.`, 'info', 8000);
}

async function onManualSave(e) {
  e.preventDefault();
  if (!requireToken()) return;
  const questions = readEditors();
  if (questions.length < MIN_QUESTIONS || questions.length > MAX_QUESTIONS) {
    return toast(`Quiz phải có từ ${MIN_QUESTIONS} đến ${MAX_QUESTIONS} câu hỏi.`, 'error');
  }
  const missing = questions.findIndex((q) => q.correctIndex < 0);
  if (missing >= 0) return reportMissingAnswer('#question-editors .q-editor', missing);
  const streakBonus = Boolean($('#manual-streak-bonus')?.checked ?? true);
  const boostsEnabled = Boolean($('#manual-boosts-enabled')?.checked ?? true);
  const isPublic = Boolean($('#manual-is-public')?.checked ?? true);
  const category = $('#manual-category')?.value || undefined;
  const hashtags = $('#manual-hashtags')?.value.trim() || undefined;

  const btn = e.submitter;
  if (!await mayDropReview()) return;
  setBusy(btn, true, 'Đang lưu bản nháp...');
  try {
    const { quiz } = await api('/api/quizzes', {
      method: 'POST',
      admin: true,
      body: { title: $('#manual-title').value, category, isPublic, hashtags, questions, streakBonus, boostsEnabled, status: 'draft' },
    });
    toast('Đã lưu bản nháp. Kiểm tra câu hỏi và thời hạn trước khi công khai.', 'success');
    warnSameQuestions(questions);
    // Bản nháp mở ngay bên dưới để sửa tiếp; dọn ô soạn để bấm lưu lần nữa không tạo quiz trùng.
    resetManualForm();
    renderCreated(quiz);
    loadMyQuizzes();
  } catch (err) {
    if (err.timeout) err.message += ' Máy chủ có thể vẫn tạo xong bản nháp: hãy xem mục "Quiz của tôi" trước khi thử lại để tránh trùng.';
    toastError(err, () => e.target.requestSubmit(btn));
  } finally {
    setBusy(btn, false);
  }
}

// ---------- Ô chọn tuỳ biến (thay danh sách sổ xuống mặc định của hệ điều hành) ----------
// <select> gốc vẫn nằm trong DOM (ẩn) và giữ giá trị. Chọn trên danh sách mới thì đổi select.selectedIndex rồi bắn
// 'input' + 'change' như người dùng tự chọn, nên mọi listener cũ (đổi loại câu, nhãn "Tạo N câu hỏi") chạy y như trước.
const CUSTOM_SELECT = '#ai-count, #ai-category, #manual-category, #review-category, .q-type-select';
let customSelectSeq = 0;
let openSelect = null;

function initCustomSelects() {
  const root = $('#screen-create');
  root.querySelectorAll(CUSTOM_SELECT).forEach(enhanceSelect);
  // Ô soạn câu hỏi được vẽ lại bằng innerHTML (thêm/xoá câu, mở bản nháp): select mới sinh ra thì bọc luôn.
  new MutationObserver(() => {
    root.querySelectorAll(CUSTOM_SELECT).forEach((s) => { if (!s.dataset.enhanced) enhanceSelect(s); });
  }).observe(root, { childList: true, subtree: true });
  document.addEventListener('pointerdown', (e) => {
    if (openSelect && !openSelect.wrap.contains(e.target)) closeCustomSelect(false);
  });
}

function enhanceSelect(select) {
  select.dataset.enhanced = '1';
  const id = `cselect-${++customSelectSeq}`;
  const wrap = document.createElement('div');
  wrap.className = `cselect${select.classList.contains('q-type-select') ? ' is-pill' : ''}`;

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'cselect-trigger';
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.setAttribute('aria-controls', `${id}-list`);
  if (select.getAttribute('aria-describedby')) trigger.setAttribute('aria-describedby', select.getAttribute('aria-describedby'));
  const valueEl = document.createElement('span');
  valueEl.className = 'cselect-value';
  const chevron = document.createElement('span');
  chevron.className = 'cselect-chevron';
  chevron.setAttribute('aria-hidden', 'true');
  trigger.append(valueEl, chevron);

  const list = document.createElement('ul');
  list.className = 'cselect-list';
  list.id = `${id}-list`;
  list.setAttribute('role', 'listbox');
  list.tabIndex = -1;
  list.hidden = true;
  [...select.options].forEach((opt, i) => {
    const li = document.createElement('li');
    li.id = `${id}-opt-${i}`;
    li.className = 'cselect-option';
    li.setAttribute('role', 'option');
    li.textContent = opt.textContent;
    list.append(li);
  });

  // Nút đứng trước select: bấm vào chữ của <label> bao ngoài sẽ mở danh sách thay vì focus select đã ẩn.
  select.before(wrap);
  wrap.append(trigger, select, list);
  select.classList.add('cselect-native');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');

  const ctl = { select, wrap, trigger, list, valueEl, active: -1 };
  wrap.cselect = ctl;
  syncCustomSelect(ctl);

  trigger.addEventListener('click', () => (openSelect === ctl ? closeCustomSelect(true) : openCustomSelect(ctl)));
  trigger.addEventListener('keydown', (e) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
      e.preventDefault();
      openCustomSelect(ctl);
    }
  });
  list.addEventListener('keydown', (e) => onCustomSelectKey(ctl, e));
  list.addEventListener('click', (e) => {
    // Danh sách nằm trong <label>: chặn trình duyệt "bấm hộ" nút mở (control của label) làm danh sách mở lại.
    e.preventDefault();
    const li = e.target.closest('.cselect-option');
    if (li) chooseCustomOption(ctl, [...list.children].indexOf(li));
  });
  list.addEventListener('pointermove', (e) => {
    const li = e.target.closest('.cselect-option');
    if (li) setActiveOption(ctl, [...list.children].indexOf(li), false);
  });
  // Tab ra khỏi danh sách (hoặc focus đi chỗ khác) thì đóng, không đổi giá trị.
  wrap.addEventListener('focusout', (e) => {
    if (openSelect === ctl && !wrap.contains(e.relatedTarget)) closeCustomSelect(false);
  });
}

function syncCustomSelect(ctl) {
  if (!ctl) return;
  const { select, trigger, list, valueEl } = ctl;
  const selected = select.options[select.selectedIndex];
  valueEl.textContent = selected?.textContent || '';
  const name = select.getAttribute('aria-label')
    || select.closest('label')?.firstChild?.textContent.trim() || '';
  trigger.setAttribute('aria-label', name ? `${name}: ${valueEl.textContent}` : valueEl.textContent);
  [...list.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === select.selectedIndex)));
}

function setActiveOption(ctl, index, scroll = true) {
  const items = [...ctl.list.children];
  const i = Math.max(0, Math.min(items.length - 1, index));
  items.forEach((li, j) => li.classList.toggle('is-active', j === i));
  ctl.active = i;
  ctl.list.setAttribute('aria-activedescendant', items[i].id);
  if (scroll) items[i].scrollIntoView({ block: 'nearest' });
}

function openCustomSelect(ctl) {
  if (openSelect && openSelect !== ctl) closeCustomSelect(false);
  openSelect = ctl;
  const { trigger, list } = ctl;
  list.hidden = false;
  // Không đủ chỗ phía dưới mà phía trên rộng hơn thì mở lên trên.
  const rect = trigger.getBoundingClientRect();
  const below = window.innerHeight - rect.bottom;
  ctl.wrap.classList.toggle('is-up', below < list.offsetHeight + 12 && rect.top > below);
  trigger.setAttribute('aria-expanded', 'true');
  setActiveOption(ctl, Math.max(0, ctl.select.selectedIndex));
  list.focus({ preventScroll: true });
}

function closeCustomSelect(returnFocus) {
  const ctl = openSelect;
  if (!ctl) return;
  openSelect = null;
  ctl.list.hidden = true;
  ctl.list.removeAttribute('aria-activedescendant');
  ctl.trigger.setAttribute('aria-expanded', 'false');
  if (returnFocus) ctl.trigger.focus({ preventScroll: true });
}

function chooseCustomOption(ctl, index) {
  const { select } = ctl;
  if (index >= 0 && index !== select.selectedIndex) {
    select.selectedIndex = index;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
  syncCustomSelect(ctl);
  closeCustomSelect(true);
}

function onCustomSelectKey(ctl, e) {
  const last = ctl.list.children.length - 1;
  const moves = { ArrowDown: ctl.active + 1, ArrowUp: ctl.active - 1, Home: 0, End: last, PageDown: ctl.active + 5, PageUp: ctl.active - 5 };
  if (e.key in moves) {
    e.preventDefault();
    setActiveOption(ctl, moves[e.key]);
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    chooseCustomOption(ctl, ctl.active);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    closeCustomSelect(true);
  } else if (e.key === 'Tab') {
    // Đóng và trả focus về nút để Tab đi tiếp đúng thứ tự trong form.
    closeCustomSelect(false);
    ctl.trigger.focus({ preventScroll: true });
  }
}

// ---------- AI soạn giúp ----------

// Số câu admin chọn (3–10, mặc định 5); máy chủ kiểm tra lại.
function aiQuestionCount() {
  const n = Number($('#ai-count')?.value);
  return Number.isInteger(n) && n >= 3 && n <= 10 ? n : 5;
}

function syncAiSubmitLabel() {
  const n = aiQuestionCount();
  $('#ai-submit').textContent = `Tạo ${n} câu hỏi (Bản nháp)`;
}

async function onGenerate(e) {
  e.preventDefault();
  if (!requireToken()) return;
  if (!await mayDropReview()) return;
  const btn = $('#ai-submit');
  const questionCount = aiQuestionCount();
  const hashtags = $('#ai-hashtags')?.value.trim() || undefined;
  const category = $('#ai-category')?.value || undefined;
  const isPublic = Boolean($('#ai-is-public')?.checked ?? true);
  const autoImages = Boolean($('#ai-auto-images')?.checked ?? true);
  setBusy(btn, true, `Đang soạn ${questionCount} câu hỏi...`);
  showGenerating(questionCount);
  try {
    const { quiz, warnings, sources } = await api('/api/quizzes/generate', {
      method: 'POST',
      admin: true,
      body: {
        topic: $('#ai-topic').value,
        title: $('#ai-title').value.trim() || undefined,
        category,
        isPublic,
        hashtags,
        autoImages,
        questionCount,
        status: 'draft',
      },
    });
    stopGenerating();
    toast('Đã tạo bản nháp. Đối chiếu đáp án với giáo trình rồi bấm Công khai.', 'success');
    renderCreated(quiz, { warnings, sources });
    loadMyQuizzes();
  } catch (err) {
    stopGenerating();
    $('#created-result').hidden = true;
    if (err.timeout) {
      err.message += ' Máy chủ có thể vẫn tạo xong bản nháp: hãy xem mục "Quiz của tôi" trước khi thử lại để tránh trùng.';
      loadMyQuizzes();
    }
    toastError(err, () => $('#ai-form').requestSubmit(btn), 7000);
  } finally {
    setBusy(btn, false);
  }
}

// Quiz che tên từ hình trong sách: cùng chủ đề và số câu với form AI, máy chủ không gọi AI.
async function onGenerateFromFigures() {
  if (!requireToken()) return;
  const topicInput = $('#ai-topic');
  if (!topicInput.reportValidity()) return;
  if (!await mayDropReview()) return;
  const btn = $('#figure-submit');
  setBusy(btn, true, 'Đang tìm hình...');
  try {
    const { quiz, warnings, sources } = await api('/api/quizzes/from-figures', {
      method: 'POST',
      admin: true,
      body: {
        topic: topicInput.value,
        title: $('#ai-title').value.trim() || undefined,
        category: $('#ai-category')?.value || undefined,
        isPublic: Boolean($('#ai-is-public')?.checked ?? true),
        hashtags: $('#ai-hashtags')?.value.trim() || undefined,
        questionCount: aiQuestionCount(),
      },
    });
    toast('Đã tạo bản nháp từ hình trong sách. Đối chiếu từng câu rồi bấm Công khai.', 'success');
    renderCreated(quiz, { warnings, sources });
    $('#created-result').scrollIntoView({ behavior: 'smooth', block: 'start' });
    loadMyQuizzes();
  } catch (err) {
    toastError(err, onGenerateFromFigures, 7000);
  } finally {
    setBusy(btn, false);
  }
}

function showGenerating(count) {
  const steps = aiSteps(count);
  const box = $('#created-result');
  box.innerHTML = `
    <div class="ai-progress" aria-busy="true">
      <p class="ai-progress-head" role="status" id="ai-progress-status">Bước 1/${steps.length}: ${steps[0]}...</p>
      <ol class="ai-steps">${steps.map((s, i) => `<li class="${i === 0 ? 'is-current' : ''}">${s}</li>`).join('')}</ol>
      ${'<div class="skeleton-q" aria-hidden="true"><span class="skeleton sk-line"></span><span class="skeleton sk-line short"></span><span class="skeleton sk-option"></span><span class="skeleton sk-option"></span></div>'.repeat(count)}
    </div>`;
  box.hidden = false;
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });

  let step = 0;
  clearInterval(aiStepTimer);
  aiStepTimer = setInterval(() => {
    if (step >= steps.length - 1) return clearInterval(aiStepTimer);
    step += 1;
    box.querySelectorAll('.ai-steps li').forEach((li, i) => {
      li.classList.toggle('is-done', i < step);
      li.classList.toggle('is-current', i === step);
    });
    const status = box.querySelector('#ai-progress-status');
    if (status) status.textContent = `Bước ${step + 1}/${steps.length}: ${steps[step]}...`;
  }, AI_STEP_MS);
}

function stopGenerating() {
  clearInterval(aiStepTimer);
  aiStepTimer = 0;
}

// ---------- Kho tri thức ----------

function knowledgeMode() {
  return document.querySelector('input[name="kb-mode"]:checked')?.value || 'text';
}

function showKnowledgeMode() {
  const mode = knowledgeMode();
  document.querySelectorAll('[data-kb]').forEach((el) => { el.hidden = el.dataset.kb !== mode; });
  $('#kb-title-hint').textContent = mode === 'text' ? '' : '(không bắt buộc, để trống sẽ lấy tên file hoặc tiêu đề trang)';
}

function readFileBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(new Error('Không đọc được file trên máy của bạn.'));
    reader.readAsDataURL(file);
  });
}

async function uploadInParts(file, onProgress) {
  const { uploadId, partBytes } = await api('/api/knowledge/uploads', { method: 'POST', admin: true, body: { name: file.name, size: file.size } });
  const total = Math.ceil(file.size / partBytes);
  for (let i = 0; i < total; i += 1) {
    onProgress(`Đang tải file lên ${Math.round((i / total) * 100)}%...`);
    await api(`/api/knowledge/uploads/${uploadId}/parts/${i}`, {
      method: 'PUT', admin: true, timeoutMs: KB_STEP_TIMEOUT_MS,
      body: { dataBase64: await readFileBase64(file.slice(i * partBytes, (i + 1) * partBytes)) },
    });
  }
  return uploadId;
}

async function buildKnowledgeBody(onProgress) {
  const mode = knowledgeMode();
  const title = $('#kb-title').value.trim();
  if (mode === 'text') {
    if (!title) throw new Error('Vui lòng nhập tiêu đề tài liệu.');
    const text = $('#kb-text').value;
    if (text.trim().length < 50) throw new Error('Nội dung quá ngắn (tối thiểu 50 ký tự).');
    return { title, text };
  }
  if (mode === 'file') {
    const file = $('#kb-file').files[0];
    if (!file) throw new Error('Vui lòng chọn file cần nạp.');
    if (file.size > MAX_KB_FILE_BYTES) throw new Error('File quá lớn (tối đa 25 MB).');
    if (file.size > KB_DIRECT_FILE_BYTES) return { title: title || undefined, uploadId: await uploadInParts(file, onProgress) };
    return { title: title || undefined, file: { name: file.name, dataBase64: await readFileBase64(file) } };
  }
  const url = $('#kb-url').value.trim();
  if (!/^https?:\/\//i.test(url)) throw new Error('Vui lòng nhập link bắt đầu bằng http:// hoặc https://');
  return { title: title || undefined, url };
}

async function onIngest(e) {
  e.preventDefault();
  if (!requireToken()) return;
  const btn = e.submitter;
  setBusy(btn, true, 'Đang đọc & nạp tài liệu...');
  const onProgress = (label) => { btn.innerHTML = `<span class="spinner"></span>${escapeHtml(label)}`; };
  try {
    const body = await buildKnowledgeBody(onProgress);
    onProgress('Đang đọc & nạp tài liệu...');
    if (!$('#kb-shared-row').hidden && $('#kb-shared').checked) body.shared = true;
    const { document, warnings } = await api('/api/knowledge', { method: 'POST', admin: true, body });
    if (document.ready) toast(`Đã lưu "${document.title}" vào tài liệu ôn tập.`, 'success');
    warnings.forEach((w) => toast(w, 'info', 7000));
    e.target.reset();
    showKnowledgeMode();
    await loadKnowledgeDocs();
    if (!document.ready) continueIngest(document);
  } catch (err) {
    if (err.timeout) err.message += ' Tài liệu có thể vẫn đang được lưu: hãy xem danh sách bên dưới trước khi thử lại.';
    toastError(err, () => e.target.requestSubmit(btn), 7000);
  } finally {
    setBusy(btn, false);
  }
}

function readableSource(name) {
  try { return decodeURI(name); } catch { return name; }
}

const ingestPercent = (d) => Math.floor((d.embeddedCount / d.chunkCount) * 100);

const ingestStatusText = (d) => (kbIngestingId === d.id
  ? `Đang nạp ${ingestPercent(d)}%, hãy giữ trang này mở`
  : `Mới nạp ${ingestPercent(d)}%, bấm "Nạp tiếp" để dùng cả tài liệu`);

// Tài liệu dài được nạp thành nhiều lượt nối tiếp. Đóng trang giữa chừng thì phần đã nạp vẫn dùng được và bấm "Nạp tiếp" sau.
async function continueIngest(doc) {
  if (kbIngestingId) {
    toast('Đang nạp một tài liệu khác. Vui lòng đợi nạp xong rồi bấm "Nạp tiếp".', 'info');
    return;
  }
  kbIngestingId = doc.id;
  const show = (text) => {
    const line = document.querySelector(`[data-kb-status="${doc.id}"]`);
    if (line) line.textContent = text;
    const btn = document.querySelector(`[data-action="kb-continue"][data-id="${doc.id}"]`);
    if (btn) btn.hidden = true;
  };
  let current = doc;
  let quotaWaits = 0;
  try {
    while (!current.ready) {
      show(ingestStatusText(current));
      try {
        ({ document: current } = await api(`/api/knowledge/${doc.id}/continue`, { method: 'POST', admin: true, timeoutMs: KB_STEP_TIMEOUT_MS }));
        quotaWaits = 0;
      } catch (err) {
        // Hết lượt gọi trong phút này thì đợi rồi tự nạp tiếp.
        if (err.status !== 429 || quotaWaits >= KB_QUOTA_RETRIES) throw err;
        quotaWaits += 1;
        show(`Đã nạp ${ingestPercent(current)}%, đang đợi 1 phút vì hết lượt gọi AI`);
        await new Promise((resolve) => { setTimeout(resolve, KB_QUOTA_WAIT_MS); });
      }
    }
    toast(`Đã nạp xong "${current.title}".`, 'success');
  } catch (err) {
    // 404: tài liệu vừa bị xoá trong lúc nạp, không cần báo lỗi.
    if (err.status !== 404) toast(`Chưa nạp hết "${doc.title}": ${err.message}`, 'error', 7000);
  } finally {
    kbIngestingId = null;
    loadKnowledgeDocs();
  }
}

function renderKnowledgeDoc(d, canManage) {
  const source = `${KB_SOURCE_LABELS[d.sourceType] || ''}${d.sourceName ? `: ${escapeHtml(readableSource(d.sourceName))}` : ''}`;
  const size = `${d.pageCount ? `${d.pageCount} trang · ` : ''}${d.chunkCount} đoạn · ${d.charCount.toLocaleString('vi-VN')} ký tự`;
  const resumable = canManage && !d.ready && kbIngestingId !== d.id;
  return `
        <div class="quiz-item">
          <div>
            <b>${escapeHtml(d.title)}</b>
            <small>${source} · ${size} · ${new Date(d.createdAt).toLocaleString('vi-VN')}</small>
            ${canManage && !d.ready ? `<small data-kb-status="${d.id}" role="status">${escapeHtml(ingestStatusText(d))}</small>` : ''}
          </div>
          ${canManage ? `<div class="row">
            ${resumable ? `<button class="btn btn-primary btn-small" type="button" data-action="kb-continue" data-id="${d.id}">Nạp tiếp</button>` : ''}
            <button class="btn btn-ghost btn-small" type="button" data-action="kb-delete" data-id="${d.id}" data-title="${escapeHtml(d.title)}">Xoá</button>
          </div>` : ''}
        </div>`;
}

async function loadKnowledgeDocs() {
  const box = $('#kb-docs');
  if (!adminSession) return;
  box.innerHTML = '<p class="hint"><span class="spinner"></span>Đang tải...</p>';
  try {
    const { documents, shared, canManageShared } = await api('/api/knowledge', { admin: true });
    kbDocs = [...documents, ...shared];
    $('#kb-shared-row').hidden = !canManageShared;
    const own = documents.length
      ? documents.map((d) => renderKnowledgeDoc(d, true)).join('')
      : '<p class="hint">Chưa có tài liệu nào. Nạp bài giảng hoặc giáo trình đầu tiên để câu hỏi sát với nội dung bạn học.</p>';
    box.innerHTML = own + (shared.length
      ? `<h3 class="panel-title kb-list-title">Kho y khoa chung</h3>${shared.map((d) => renderKnowledgeDoc(d, canManageShared)).join('')}`
      : '');
  } catch (err) {
    box.innerHTML = `<p class="form-error">${escapeHtml(err.message)}</p>`;
  }
}

async function onKnowledgeListClick(e) {
  const resume = e.target.closest('button[data-action="kb-continue"]');
  if (resume) {
    const doc = kbDocs.find((d) => d.id === resume.dataset.id);
    if (doc) continueIngest(doc);
    return;
  }
  const btn = e.target.closest('button[data-action="kb-delete"]');
  if (!btn) return;
  if (!window.confirm(`Xoá "${btn.dataset.title}" khỏi tài liệu ôn tập? Quiz mới sẽ không dùng nội dung này nữa.`)) return;
  setBusy(btn, true, 'Đang xoá...');
  try {
    await api(`/api/knowledge/${btn.dataset.id}`, { method: 'DELETE', admin: true });
    toast('Đã xoá khỏi tài liệu ôn tập.', 'success');
    loadKnowledgeDocs();
  } catch (err) {
    toast(err.message, 'error');
    setBusy(btn, false);
  }
}

// ---------- Duyệt nháp, cài đặt thời hạn & Công khai quiz ----------

function getQuizState(q) {
  const status = q.status || 'published';
  const startsAt = q.starts_at ?? q.startsAt ?? null;
  const endsAt = q.ends_at ?? q.endsAt ?? null;
  const now = Date.now();
  if (status === 'draft') {
    return { key: 'draft', label: 'Bản nháp', badgeClass: 'badge-draft', playable: false };
  }
  if (startsAt && new Date(startsAt).getTime() > now) {
    return { key: 'scheduled', label: 'Chưa tới giờ', badgeClass: 'badge-scheduled', playable: false };
  }
  if (endsAt && new Date(endsAt).getTime() < now) {
    return { key: 'expired', label: 'Đã hết hạn', badgeClass: 'badge-expired', playable: false };
  }
  return { key: 'active', label: 'Đang mở', badgeClass: 'badge-active', playable: true };
}

function toDatetimeLocal(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDatetimeLocal(val) {
  if (!val || !String(val).trim()) return null;
  const d = new Date(String(val).trim());
  if (Number.isNaN(d.getTime())) throw new Error('Thời gian đã chọn không hợp lệ.');
  return d.toISOString();
}

function formatScheduleSummary(q) {
  const startsAt = q.starts_at ?? q.startsAt;
  const endsAt = q.ends_at ?? q.endsAt;
  if (!startsAt && !endsAt) return 'Mở tự do (không giới hạn thời gian)';
  const parts = [];
  if (startsAt) parts.push(`Mở từ: ${new Date(startsAt).toLocaleString('vi-VN')}`);
  if (endsAt) parts.push(`Đóng lúc: ${new Date(endsAt).toLocaleString('vi-VN')}`);
  return parts.join(' · ');
}

function renderCreated(quiz, { warnings = [], sources = [] } = {}) {
  unsaved.review = false;
  lastCreated = quiz;
  const box = $('#created-result');
  const url = quizUrl(quiz.id);
  const st = getQuizState(quiz);
  const isDraft = (quiz.status || 'published') === 'draft';
  const startsVal = toDatetimeLocal(quiz.starts_at ?? quiz.startsAt);
  const endsVal = toDatetimeLocal(quiz.ends_at ?? quiz.endsAt);
  const streakEnabled = Boolean(quiz.streak_bonus ?? quiz.streakBonus ?? true);
  const boostsEnabled = Boolean(quiz.boosts_enabled ?? quiz.boostsEnabled ?? true);
  const isPublic = (quiz.is_public ?? quiz.isPublic ?? true) !== false;
  const currentCat = quiz.category || 'khac';
  const categoryOptionsHtml = QUIZ_CATEGORY_OPTIONS
    .map(([k, label]) => `<option value="${k}" ${currentCat === k ? 'selected' : ''}>${escapeHtml(label)}</option>`)
    .join('');
  const qCount = Array.isArray(quiz.questions) ? quiz.questions.length : DEFAULT_QUESTIONS;
  const questions = quiz.questions.map((q) => ({ ...q, missingSource: quiz.source === 'ai' && !q.sources?.length }));

  if (isDraft) {
    box.innerHTML = `
      <div class="review-head-row">
        <span class="status-badge ${st.badgeClass}">${st.label} · Chưa mở cho người chơi</span>
        <button class="btn btn-ghost btn-small" type="button" data-action="close-review">Thu gọn</button>
      </div>
      <h2 class="panel-title">Kiểm tra & Cài đặt trước khi Công khai</h2>
      <p class="hint">Bạn có thể thêm/xoá câu hỏi (3–10 câu), đổi dạng câu hỏi, đính kèm hình ảnh minh họa (URL hoặc tải ảnh), chọn phân loại, bật/tắt công khai lên danh sách chung, thưởng chuỗi, quyền trợ giúp và thời hạn trước khi bấm <b>Công khai quiz ngay</b>.</p>
      ${warnings.map((w) => `<p class="warn">${escapeHtml(w)}</p>`).join('')}
      ${sources.length ? `<p class="hint">Dựa trên: ${sources.map(escapeHtml).join(', ')}</p>` : ''}

      <div class="review-settings-box stack">
        <div class="schedule-grid">
          <label>Tên quiz
            <input id="review-title" maxlength="200" value="${escapeHtml(quiz.title)}" required>
          </label>
          <label>Chủ đề
            <input id="review-topic" maxlength="150" value="${escapeHtml(quiz.topic || '')}" placeholder="Không bắt buộc">
          </label>
        </div>
        <div class="schedule-grid">
          <label>Phân loại
            <select id="review-category">${categoryOptionsHtml}</select>
          </label>
          <label>Hashtag chia sẻ khi người chơi hoàn thành quiz (không bắt buộc)
            <input id="review-hashtags" maxlength="200" value="${escapeHtml(quiz.hashtags || '')}" placeholder="VD: #GiaiPhau #SinhLy #Y2 (hiện cùng #MedFai #OnTapYKhoa)">
          </label>
        </div>
        <div class="schedule-grid">
          <label>Thời gian bắt đầu mở (để trống = mở ngay)
            <input type="datetime-local" id="review-starts-at" value="${escapeHtml(startsVal)}">
          </label>
          <label>Thời gian kết thúc / đóng (để trống = không giới hạn)
            <input type="datetime-local" id="review-ends-at" value="${escapeHtml(endsVal)}">
          </label>
        </div>
        <label class="check streak-setting-toggle">
          <input type="checkbox" id="review-is-public" ${isPublic ? 'checked' : ''}>
          <span>Công khai lên trang Danh sách quiz chung (tắt nếu chỉ muốn chia sẻ qua link trực tiếp)</span>
        </label>
        <label class="check streak-setting-toggle">
          <input type="checkbox" id="review-streak-bonus" ${streakEnabled ? 'checked' : ''}>
          <span>Thưởng điểm chuỗi trả lời đúng (từ câu đúng thứ 3 liên tiếp: +30, +60, +90 điểm)</span>
        </label>
        <label class="check streak-setting-toggle">
          <input type="checkbox" id="review-boosts-enabled" ${boostsEnabled ? 'checked' : ''}>
          <span>Cho phép người chơi dùng 3 quyền trợ giúp (Đóng băng giờ, Giữ chuỗi, Chém 50% sai)</span>
        </label>
      </div>

      <div id="review-editors" class="stack">
        ${questions.map((q, i) => renderEditorFieldset(i, 'review-correct', q, qCount)).join('')}
      </div>
      <div class="row manual-question-bar">
        <button class="btn btn-ghost" type="button" id="review-add-question-btn" data-action="review-add-question" ${qCount >= MAX_QUESTIONS ? 'disabled' : ''}>${qCount >= MAX_QUESTIONS ? `Đã đạt tối đa (${MAX_QUESTIONS} câu)` : '+ Thêm câu hỏi'}</button>
        <span class="hint" id="review-question-count-hint">Đang có ${qCount}/${MAX_QUESTIONS} câu hỏi (tối thiểu ${MIN_QUESTIONS}, tối đa ${MAX_QUESTIONS} câu)</span>
      </div>

      <div class="row review-actions-row">
        <button class="btn btn-primary btn-xl" type="button" data-action="publish" data-id="${quiz.id}">Công khai quiz ngay</button>
        <button class="btn btn-ghost" type="button" data-action="save-draft" data-id="${quiz.id}">Lưu bản nháp</button>
      </div>`;
  } else {
    box.innerHTML = `
      <div class="review-head-row">
        <span class="status-badge ${st.badgeClass}">${st.label}</span>
        <button class="btn btn-ghost btn-small" type="button" data-action="close-review">Thu gọn</button>
      </div>
      <h2 class="panel-title">Quiz đã công khai: ${escapeHtml(quiz.title)}</h2>
      ${warnings.map((w) => `<p class="warn">${escapeHtml(w)}</p>`).join('')}
      ${sources.length ? `<p class="hint">Dựa trên: ${sources.map(escapeHtml).join(', ')}</p>` : ''}
      <p class="hint">Đường dẫn chia sẻ cho lớp, nhóm học (${escapeHtml(formatScheduleSummary(quiz))} · ${isPublic ? 'Hiển thị trên Danh sách quiz' : 'Chỉ mở qua link'} · ${escapeHtml(QUIZ_CATEGORY_LABELS[currentCat] || 'Tổng hợp')} · ${streakEnabled ? 'Có thưởng chuỗi đúng' : 'Tắt thưởng chuỗi'} · ${boostsEnabled ? 'Có quyền trợ giúp' : 'Tắt quyền trợ giúp'}):</p>
      <div class="link-box">
        <input value="${escapeHtml(url)}" readonly aria-label="Đường dẫn quiz">
        <button class="btn btn-ghost btn-small" type="button" data-action="copy" data-id="${quiz.id}">Sao chép</button>
      </div>
      <div class="row">
        <button class="btn btn-primary" type="button" data-action="copy-post" data-id="${quiz.id}">Sao chép link + bài đăng mẫu</button>
        <button class="btn btn-ghost btn-small" type="button" data-action="play" data-id="${quiz.id}" ${!st.playable ? 'disabled title="Quiz hiện đang ngoài thời hạn mở"' : ''}>Chơi thử</button>
        <button class="btn btn-ghost btn-small" type="button" data-action="board" data-id="${quiz.id}">Bảng xếp hạng</button>
        <button class="btn btn-ghost btn-small" type="button" data-action="edit">Sao chép thành nháp mới</button>
      </div>

      <div class="review-settings-box stack">
        <h3 class="panel-title">Hiển thị công khai, Phân loại, Thời hạn & Hashtag</h3>
        <p class="hint">Bộ câu hỏi đã khóa sau khi công khai để đảm bảo công bằng trên bảng xếp hạng; bạn vẫn có thể bật/tắt hiển thị trên Danh sách quiz, đổi phân loại, thời hạn và hashtag.</p>
        <label class="check streak-setting-toggle">
          <input type="checkbox" id="review-is-public" ${isPublic ? 'checked' : ''}>
          <span>Công khai lên trang Danh sách quiz chung</span>
        </label>
        <div class="schedule-grid">
          <label>Phân loại
            <select id="review-category">${categoryOptionsHtml}</select>
          </label>
          <label>Hashtag chia sẻ khi người chơi hoàn thành quiz
            <input id="review-hashtags" maxlength="200" value="${escapeHtml(quiz.hashtags || '')}" placeholder="VD: #GiaiPhau #SinhLy #Y2 (hiện cùng #MedFai #OnTapYKhoa)">
          </label>
        </div>
        <div class="schedule-grid">
          <label>Thời gian bắt đầu mở
            <input type="datetime-local" id="review-starts-at" value="${escapeHtml(startsVal)}">
          </label>
          <label>Thời gian kết thúc (đóng)
            <input type="datetime-local" id="review-ends-at" value="${escapeHtml(endsVal)}">
          </label>
        </div>
        <div class="row">
          <button class="btn btn-primary btn-small" type="button" data-action="save-schedule" data-id="${quiz.id}">Lưu cài đặt</button>
          <button class="btn btn-ghost btn-small" type="button" data-action="clear-schedule" data-id="${quiz.id}">Xoá thời hạn (Mở tự do)</button>
        </div>
      </div>

      ${questions.map((q, i) => {
        const { correctList } = detectSmartQuestionMeta(q);
        const correctSet = new Set(correctList);
        return `
        <div class="preview-q">
          <b>Câu ${i + 1}. ${escapeHtml(q.question)}</b>
          ${q.imageUrl ? `<div class="q-image-preview-wrap"><img class="q-image-preview" src="${escapeHtml(q.imageUrl)}" alt="Ảnh minh họa câu ${i + 1}" loading="lazy" decoding="async"></div>${q.imageCredit?.name ? renderImageCreditHtml(q.imageCredit) : ''}` : ''}
          <ol type="A">${q.options.map((o, j) => `<li class="${correctSet.has(j) ? 'correct' : ''}">${escapeHtml(o)}${correctSet.has(j) ? ' (đáp án đúng)' : ''}</li>`).join('')}</ol>
          ${q.explanation ? `<small class="hint">${escapeHtml(q.explanation)}</small>` : ''}
          ${renderQuestionSources(q)}
        </div>`;
      }).join('')}`;
  }

  box.hidden = false;
  box.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function readReviewDraftPayload(targetStatus) {
  const title = $('#review-title')?.value.trim() || '';
  const topic = $('#review-topic')?.value.trim() || '';
  const category = $('#review-category')?.value || undefined;
  const isPublic = Boolean($('#review-is-public')?.checked ?? true);
  const hashtags = $('#review-hashtags')?.value.trim() || null;
  const startsAt = fromDatetimeLocal($('#review-starts-at')?.value);
  const endsAt = fromDatetimeLocal($('#review-ends-at')?.value);
  const streakBonus = Boolean($('#review-streak-bonus')?.checked ?? true);
  const boostsEnabled = Boolean($('#review-boosts-enabled')?.checked ?? true);
  if (startsAt && endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
    throw new Error('Thời gian kết thúc phải sau thời gian bắt đầu.');
  }
  const questions = readEditors('#review-editors .review-q-editor', 'review-correct');
  if (questions.length < MIN_QUESTIONS || questions.length > MAX_QUESTIONS) {
    throw new Error(`Quiz phải có từ ${MIN_QUESTIONS} đến ${MAX_QUESTIONS} câu hỏi.`);
  }
  const missing = questions.findIndex((q) => q.correctIndex < 0);
  if (missing >= 0) {
    reportMissingAnswer('#review-editors .review-q-editor', missing);
    return null;
  }
  // Nguồn đi theo từng khung câu hỏi, nên xoá một câu ở giữa không làm lệch nguồn của các câu sau.
  document.querySelectorAll('#review-editors .review-q-editor').forEach((fs, i) => {
    if (fs.dataset.sources) questions[i].sources = JSON.parse(fs.dataset.sources);
    if (fs.dataset.sourceQuote) questions[i].sourceQuote = fs.dataset.sourceQuote;
  });
  return { title, topic: topic || null, category, isPublic, hashtags, questions, streakBonus, boostsEnabled, startsAt, endsAt, status: targetStatus };
}

async function saveDraftOrPublish(id, targetStatus, btn) {
  let payload;
  try {
    payload = readReviewDraftPayload(targetStatus);
  } catch (err) {
    toast(err.message, 'error');
    return;
  }
  if (!payload) return;
  if (targetStatus === 'published' && payload.endsAt && new Date(payload.endsAt).getTime() <= Date.now()) {
    toast('Giờ đóng của quiz đã qua. Bạn sửa hoặc xoá giờ đóng rồi công khai lại nhé.', 'error', 7000);
    $('#review-ends-at')?.focus();
    return;
  }
  setBusy(btn, true, targetStatus === 'published' ? 'Đang công khai...' : 'Đang lưu nháp...');
  try {
    const { quiz } = await api(`/api/quizzes/${id}`, {
      method: 'PUT',
      admin: true,
      body: payload,
    });
    toast(
      targetStatus === 'published'
        ? 'Đã công khai quiz. Giờ bạn có thể chia sẻ link cho lớp hoặc nhóm học.'
        : 'Đã lưu bản nháp.',
      'success'
    );
    warnSameQuestions(payload.questions);
    renderCreated(quiz);
    loadMyQuizzes();
  } catch (err) {
    toastError(err, () => saveDraftOrPublish(id, targetStatus, btn));
  } finally {
    setBusy(btn, false);
  }
}

async function savePublishedSchedule(id, clearAll, btn) {
  let startsAt = null;
  let endsAt = null;
  const hashtags = $('#review-hashtags')?.value.trim() || null;
  const category = $('#review-category')?.value || undefined;
  const isPublic = Boolean($('#review-is-public')?.checked ?? true);
  try {
    if (!clearAll) {
      startsAt = fromDatetimeLocal($('#review-starts-at')?.value);
      endsAt = fromDatetimeLocal($('#review-ends-at')?.value);
      if (startsAt && endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
        throw new Error('Thời gian kết thúc phải sau thời gian bắt đầu.');
      }
    }
  } catch (err) {
    toast(err.message, 'error');
    return;
  }
  setBusy(btn, true, 'Đang cập nhật...');
  try {
    const { quiz } = await api(`/api/quizzes/${id}`, {
      method: 'PUT',
      admin: true,
      body: { startsAt, endsAt, hashtags, category, isPublic },
    });
    toast(clearAll ? 'Đã xoá giới hạn thời gian, quiz mở tự do.' : 'Đã lưu cài đặt quiz.', 'success');
    renderCreated(quiz);
    loadMyQuizzes();
  } catch (err) {
    toastError(err, () => savePublishedSchedule(id, clearAll, btn));
  } finally {
    setBusy(btn, false);
  }
}

async function openQuizManager(id, btn) {
  setBusy(btn, true, 'Đang mở...');
  try {
    const { quiz } = await api(`/api/quizzes/${id}/detail`, { admin: true });
    renderCreated(quiz);
  } catch (err) {
    toastError(err, () => openQuizManager(id, btn));
  } finally {
    setBusy(btn, false);
  }
}

function buildSamplePost(quiz) {
  const subject = quiz.topic || quiz.title;
  const hashtagLine = formatShareHashtags(quiz.hashtags);
  return `Mình chia sẻ bộ ${quiz.questions?.length || 5} câu ôn tập về ${subject}. Làm bài tại: ${quizUrl(quiz.id)}\n${hashtagLine}`;
}

async function loadMyQuizzes() {
  const box = $('#my-quizzes');
  if (!adminSession) return;
  box.innerHTML = '<p class="hint"><span class="spinner"></span>Đang tải...</p>';
  try {
    const { quizzes } = await api('/api/quizzes', { admin: true });
    myQuizzes = quizzes || [];
    renderMyQuizzes();
  } catch (err) {
    box.innerHTML = `<p class="form-error">${escapeHtml(err.message)}</p>
      <button type="button" class="btn btn-ghost btn-small" data-action="reload-mine">Thử lại</button>`;
    $('#mine-pagination').hidden = true;
  }
}

function updateStatusTabCounts() {
  const counts = { all: myQuizzes.length, draft: 0, active: 0, scheduled: 0, expired: 0 };
  myQuizzes.forEach((q) => {
    const st = getQuizState(q);
    counts[st.key] = (counts[st.key] || 0) + 1;
  });
  const baseLabels = {
    all: 'Tất cả',
    draft: 'Nháp',
    active: 'Đang mở',
    scheduled: 'Chưa tới giờ',
    expired: 'Hết hạn',
  };
  $('#mine-status-tabs').querySelectorAll('.mine-filter-tab').forEach((btn) => {
    const key = btn.dataset.status;
    const n = counts[key] ?? 0;
    btn.textContent = `${baseLabels[key] || key} (${n})`;
  });
}

function renderMyQuizzes() {
  const box = $('#my-quizzes');
  const pagBox = $('#mine-pagination');
  if (!adminSession) {
    box.innerHTML = '<p class="hint">Đăng nhập để xem danh sách quiz.</p>';
    pagBox.hidden = true;
    return;
  }

  updateStatusTabCounts();
  renderPlayQuickPicks();
  renderLeaderboardQuickPicks();

  if (myQuizzes.length === 0) {
    box.innerHTML = '<p class="hint">Chưa có quiz nào. Dùng tab "Tạo nhanh bằng AI" hoặc "Tự soạn" để bắt đầu.</p>';
    pagBox.hidden = true;
    return;
  }

  const wanted = normalizeSearchText(mineFilter.query);
  const filtered = myQuizzes.filter((q) => {
    const st = getQuizState(q);
    if (mineFilter.status !== 'all' && st.key !== mineFilter.status) return false;
    if (wanted) {
      if (!normalizeSearchText(`${q.title || ''} ${q.topic || ''}`).includes(wanted)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    box.innerHTML = '<p class="hint">Không tìm thấy quiz nào khớp với bộ lọc hiện tại.</p>';
    pagBox.hidden = true;
    return;
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / mineFilter.pageSize));
  if (mineFilter.page > totalPages) mineFilter.page = totalPages;
  if (mineFilter.page < 1) mineFilter.page = 1;

  const startIdx = (mineFilter.page - 1) * mineFilter.pageSize;
  const pageItems = filtered.slice(startIdx, startIdx + mineFilter.pageSize);

  box.innerHTML = pageItems.map((q) => {
    const st = getQuizState(q);
    const isDraft = st.key === 'draft';
    const isPublic = (q.isPublic ?? q.is_public ?? true) !== false;
    const catLabel = QUIZ_CATEGORY_LABELS[q.category] || 'Tổng hợp';
    return `
      <div class="quiz-item">
        <div>
          <div class="quiz-item-title-row">
            <b>${escapeHtml(q.title)}</b>
            <span class="status-badge ${st.badgeClass}">${st.label}</span>
            <span class="status-badge">${escapeHtml(catLabel)}</span>
            ${!isDraft ? `<span class="status-badge">${isPublic ? 'Công khai' : 'Chỉ qua link'}</span>` : ''}
          </div>
          <small>${q.source === 'ai' ? `Tạo bằng AI · ${q.rag_used ? 'Có nguồn từ tài liệu' : 'Chưa có nguồn'}` : 'Tự soạn'} · ${q.questionCount || 5} câu · Tạo lúc ${new Date(q.created_at).toLocaleString('vi-VN')}</small>
          <small>${escapeHtml(formatScheduleSummary(q))}</small>
          <dl class="quiz-stats">
            <div><dt>Lượt chơi</dt><dd>${Number(q.playCount).toLocaleString('vi-VN')}</dd></div>
            <div><dt>Người lưu điểm</dt><dd>${Number(q.leadCount).toLocaleString('vi-VN')}</dd></div>
            ${q.playCount > 0 ? `<div><dt>Tỷ lệ lưu điểm</dt><dd>${Math.round((q.leadCount / q.playCount) * 100)}%</dd></div>` : ''}
          </dl>
        </div>
        <div class="row">
          ${isDraft
            ? `<button class="btn btn-primary btn-small" type="button" data-action="manage" data-id="${q.id}">Chỉnh sửa & Công khai</button>`
            : `<button class="btn btn-ghost btn-small" type="button" data-action="copy" data-id="${q.id}">Sao chép link</button>
               <button class="btn btn-ghost btn-small" type="button" data-action="play" data-id="${q.id}" ${!st.playable ? 'disabled title="Quiz hiện đang ngoài thời hạn mở"' : ''}>Chơi thử</button>
               <button class="btn btn-ghost btn-small" type="button" data-action="board" data-id="${q.id}">Bảng xếp hạng</button>
               <button class="btn btn-ghost btn-small" type="button" data-action="manage" data-id="${q.id}">Thời hạn & Chi tiết</button>
               <button class="btn btn-primary btn-small" type="button" data-action="csv" data-id="${q.id}">Tải kết quả (CSV)</button>`}
          <button class="btn btn-ghost btn-small btn-delete" type="button" data-action="delete" data-id="${q.id}">Xoá</button>
        </div>
      </div>`;
  }).join('');

  const fromNum = startIdx + 1;
  const toNum = startIdx + pageItems.length;
  const pageButtons = Array.from({ length: totalPages }, (_, idx) => {
    const p = idx + 1;
    return `<button type="button" class="page-tab ${p === mineFilter.page ? 'active' : ''}" data-page="${p}" aria-current="${p === mineFilter.page ? 'page' : 'false'}">Trang ${p}</button>`;
  }).join('');

  pagBox.innerHTML = `
    <span class="hint">Hiển thị ${fromNum}–${toNum} trong tổng số ${filtered.length} quiz</span>
    <div class="page-tabs-row" role="navigation" aria-label="Chuyển trang danh sách quiz">
      <button type="button" class="page-tab" data-page="${mineFilter.page - 1}" ${mineFilter.page <= 1 ? 'disabled' : ''}>← Trước</button>
      ${pageButtons}
      <button type="button" class="page-tab" data-page="${mineFilter.page + 1}" ${mineFilter.page >= totalPages ? 'disabled' : ''}>Tiếp →</button>
    </div>`;
  pagBox.hidden = false;
}

async function onQuizListClick(e) {
  if (handleEditorUnsplashAction(e)) return;
  const clearImgBtn = e.target.closest('button[data-action="clear-q-image"]');
  if (clearImgBtn) {
    const fs = clearImgBtn.closest('.q-editor');
    if (fs) updateQuestionImagePreview(fs, '', false);
    return;
  }
  const removeQBtn = e.target.closest('button[data-action="remove-question"]');
  if (removeQBtn) {
    removeEditorQuestion(removeQBtn, '#review-editors', 'review-correct');
    return;
  }
  const addQBtn = e.target.closest('button[data-action="review-add-question"]');
  if (addQBtn) {
    addEditorQuestion('#review-editors', 'review-correct');
    return;
  }
  const btn = e.target.closest('button[data-action]');
  if (!btn) return;
  const { action, id } = btn.dataset;
  try {
    if (action === 'copy') {
      toast((await copyText(quizUrl(id))) ? 'Đã sao chép đường dẫn quiz.' : 'Không sao chép được, hãy chọn và sao chép thủ công.');
    } else if (action === 'copy-post' && lastCreated) {
      const ok = await copyText(buildSamplePost(lastCreated));
      toast(ok ? 'Đã sao chép bài đăng mẫu. Dán vào nhóm lớp rồi chỉnh theo ý bạn.' : 'Không sao chép được, hãy thử lại.', ok ? 'success' : 'error');
    } else if (action === 'play') {
      await loadQuiz(id);
      showScreen('play');
      $('#panel-play')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (action === 'board') {
      await openBoardQuiz(id);
      showScreen('leaderboard');
      $('#panel-leaderboard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (action === 'edit' && lastCreated) {
      fillEditors(lastCreated);
      $('#manual-title').value = `${lastCreated.title} (bản sửa)`;
      selectTab('manual');
      $('#panel-manual').scrollIntoView({ behavior: 'smooth', block: 'start' });
      toast('Đã chép vào form Tự soạn. Chỉnh sửa rồi bấm "Lưu bản nháp quiz".');
    } else if (action === 'manage') {
      if (await mayDropReview()) await openQuizManager(id, btn);
    } else if (action === 'publish') {
      await saveDraftOrPublish(id, 'published', btn);
    } else if (action === 'save-draft') {
      await saveDraftOrPublish(id, 'draft', btn);
    } else if (action === 'save-schedule') {
      await savePublishedSchedule(id, false, btn);
    } else if (action === 'clear-schedule') {
      await savePublishedSchedule(id, true, btn);
    } else if (action === 'close-review') {
      if (!await mayDropReview()) return;
      $('#created-result').hidden = true;
    } else if (action === 'csv') {
      await downloadLeads(id, btn);
    } else if (action === 'delete') {
      await deleteQuiz(id, btn);
    } else if (action === 'reload-mine') {
      await loadMyQuizzes();
    }
  } catch (err) {
    toastError(err, action === 'play' || action === 'board' ? () => btn.click() : null);
  }
}

// Hộp xác nhận dùng lại kính mờ của popup "Xem hướng dẫn nhanh?". Trả về true khi bấm nút xác nhận;
// Huỷ, Esc, bấm ra ngoài hoặc rời màn đều là false. Focus mặc định ở "Huỷ" vì hành động không hoàn tác được.
export function confirmDialog({ title, body, confirmLabel }) {
  closeConfirm?.();
  const modal = $('#confirm-modal');
  const okBtn = $('#confirm-ok');
  const cancelBtn = $('#confirm-cancel');
  $('#confirm-title').textContent = title;
  $('#confirm-body').textContent = body;
  okBtn.textContent = confirmLabel;
  const lastFocus = document.activeElement;
  modal.hidden = false;
  cancelBtn.focus({ preventScroll: true });
  return new Promise((resolve) => {
    const onClick = (e) => {
      if (e.target.closest('#confirm-ok')) finish(true);
      else if (e.target.closest('#confirm-cancel') || e.target === modal) finish(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        (document.activeElement === cancelBtn ? okBtn : cancelBtn).focus();
      }
    };
    function finish(result) {
      closeConfirm = null;
      modal.hidden = true;
      modal.removeEventListener('click', onClick);
      document.removeEventListener('keydown', onKey, true);
      if (lastFocus?.isConnected) lastFocus.focus({ preventScroll: true });
      resolve(result);
    }
    modal.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey, true);
    closeConfirm = () => finish(false);
  });
}

async function deleteQuiz(id, btn) {
  const quiz = myQuizzes.find((q) => q.id === id);
  if (!quiz) return;
  const plays = Number(quiz.playCount) || 0;
  const leads = Number(quiz.leadCount) || 0;
  const ok = await confirmDialog({
    title: 'Xoá quiz này?',
    body: `"${quiz.title}" sẽ bị xoá vĩnh viễn cùng ${plays.toLocaleString('vi-VN')} lượt chơi và `
      + `kết quả của ${leads.toLocaleString('vi-VN')} người đã lưu điểm. Không thể khôi phục.`
      + (leads > 0 ? ' Nếu cần giữ kết quả, hãy tải CSV trước khi xoá.' : ''),
    confirmLabel: 'Xoá vĩnh viễn',
  });
  if (!ok) return;
  setBusy(btn, true, 'Đang xoá...');
  try {
    await api(`/api/quizzes/${id}`, { method: 'DELETE', admin: true });
    myQuizzes = myQuizzes.filter((q) => q.id !== id);
    if (lastCreated?.id === id) {
      lastCreated = null;
      unsaved.review = false;
      $('#created-result').hidden = true;
    }
    if (state.quiz?.id === id) clearSelectedQuiz();
    renderMyQuizzes();
    toast(`Đã xoá quiz "${quiz.title}".`, 'success');
  } catch (err) {
    toastError(err, () => deleteQuiz(id, btn));
  } finally {
    if (btn.isConnected) setBusy(btn, false);
  }
}

async function downloadLeads(id, btn) {
  setBusy(btn, true, 'Đang tải...');
  try {
    const res = await fetch(`/api/quizzes/${id}/leads.csv`, { credentials: 'same-origin' });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Không tải được kết quả người chơi.');
    }
    const blobUrl = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = `ket-qua-quiz-${id.slice(0, 8)}.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
  } finally {
    setBusy(btn, false);
  }
}
