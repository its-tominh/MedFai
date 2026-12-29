// Mục Danh sách quiz công khai (mặc định khi mở luồng Quiz): bố cục bảng kiểu VNOI + Daily Quiz mỗi ngày.
import { $, api, debounce, escapeHtml, loadBoardQuiz, loadQuiz, setBusy, showScreen, toastError } from './app.js';

const BANK_PAGE_TITLE = 'Danh sách quiz — MedFai';
const PAGE_SIZE = 15;
const DAILY_POLL_MS = 4_500;
const MAX_DAILY_POLLS = 6;
const CATEGORY_LABELS = {
  all: 'Tất cả',
  daily: 'Daily Quiz',
  'giai-phau': 'Giải phẫu',
  'sinh-ly': 'Sinh lý',
  'benh-hoc': 'Bệnh học',
  'duoc-ly': 'Dược lý',
  'lam-sang': 'Lâm sàng',
  khac: 'Tổng hợp',
};

let active = false;
let loadSeq = 0;
let dailyPollTimer = 0;
let dailyPollCount = 0;
let filter = { query: '', category: 'all', sort: 'newest', page: 1 };

const onSearch = debounce((e) => {
  const next = e.target.value.trim();
  if (next === filter.query) return;
  filter.query = next;
  filter.page = 1;
  fetchBank();
}, 180);

export function init() {
  $('#bank-search')?.addEventListener('input', onSearch);

  $('#bank-sort')?.addEventListener('change', (e) => {
    filter.sort = e.target.value || 'newest';
    filter.page = 1;
    fetchBank();
  });

  $('#bank-category-tabs')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-bank-cat]');
    if (!btn) return;
    const cat = btn.dataset.bankCat;
    if (cat === filter.category) return;
    filter.category = cat;
    filter.page = 1;
    $('#bank-category-tabs').querySelectorAll('.mine-filter-tab').forEach((t) => {
      const selected = t === btn;
      t.classList.toggle('active', selected);
      t.setAttribute('aria-selected', String(selected));
    });
    fetchBank();
  });

  $('#bank-pagination')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-page]');
    if (!btn || btn.disabled) return;
    filter.page = Number(btn.dataset.page) || 1;
    fetchBank();
    $('#screen-bank .bank-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  $('#bank-go-create-btn')?.addEventListener('click', () => showScreen('create'));
  $('#screen-bank')?.addEventListener('click', onBankActionClick);
}

export function enter() {
  active = true;
  dailyPollCount = 0;
  document.title = BANK_PAGE_TITLE;
  fetchBank({ showSkeleton: true });
}

export function leave() {
  active = false;
  loadSeq += 1;
  onSearch.cancel();
  clearTimeout(dailyPollTimer);
  dailyPollTimer = 0;
}

function buildPublicQuery() {
  const params = new URLSearchParams();
  params.set('page', String(filter.page));
  params.set('limit', String(PAGE_SIZE));
  params.set('sort', filter.sort);
  if (filter.query) params.set('q', filter.query);
  if (filter.category === 'daily') params.set('daily', '1');
  else if (filter.category !== 'all') params.set('category', filter.category);
  return `/api/quizzes/public?${params.toString()}`;
}

function renderLoadingSkeleton() {
  const wrap = $('#bank-list-wrap');
  if (!wrap) return;
  wrap.innerHTML = `
    <div class="bank-skeleton-list" aria-busy="true">
      <p class="visually-hidden" role="status">Đang tải danh sách quiz...</p>
      ${'<div class="bank-skeleton-row" aria-hidden="true"><span class="skeleton sk-line"></span><span class="skeleton sk-line short"></span></div>'.repeat(6)}
    </div>`;
  $('#bank-pagination').hidden = true;
}

async function fetchBank({ showSkeleton = false, silent = false } = {}) {
  clearTimeout(dailyPollTimer);
  dailyPollTimer = 0;
  const seq = ++loadSeq;
  if (showSkeleton) renderLoadingSkeleton();
  try {
    const data = await api(buildPublicQuery());
    if (!active || seq !== loadSeq) return;
    renderDailyCard(data.daily);
    updateCategoryCounts(data.categoryCounts || {});
    renderTable(data.quizzes || [], data.total || 0, data.page || 1, data.limit || PAGE_SIZE);
    if (data.daily?.status === 'generating' && dailyPollCount < MAX_DAILY_POLLS) {
      dailyPollCount += 1;
      dailyPollTimer = setTimeout(() => fetchBank({ silent: true }), DAILY_POLL_MS);
    }
  } catch (err) {
    if (!active || seq !== loadSeq) return;
    if (!silent) {
      $('#bank-list-wrap').innerHTML = `
        <div class="bank-empty">
          <p class="form-error">${escapeHtml(err.message)}</p>
          <button type="button" class="btn btn-ghost btn-small" data-bank-action="reload">Thử lại</button>
        </div>`;
      $('#bank-pagination').hidden = true;
      toastError(err, () => fetchBank({ showSkeleton: true }));
    }
  }
}

function formatDateVi(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function renderDailyCard(daily) {
  const box = $('#bank-daily-card');
  if (!box) return;
  if (!daily) {
    box.innerHTML = '';
    return;
  }
  if (daily.quiz) {
    const q = daily.quiz;
    box.innerHTML = `
      <div class="bank-daily-box">
        <div class="bank-daily-head">
          <span class="bank-daily-pill">Daily Quiz #${Number(q.dailyNumber || daily.number)}</span>
          <span class="bank-cat-badge">${escapeHtml(q.categoryLabel || 'Tổng hợp')}</span>
        </div>
        <h2 class="bank-daily-title">${escapeHtml(q.title)}</h2>
        <p class="hint">${q.questionCount} câu · ${Number(q.playCount).toLocaleString('vi-VN')} lượt làm · Đề mới mỗi sáng</p>
        <div class="row bank-daily-actions">
          <button type="button" class="btn btn-primary btn-small" data-bank-action="play" data-id="${escapeHtml(q.id)}">Làm Daily Quiz →</button>
          <button type="button" class="btn btn-ghost btn-small" data-bank-action="board" data-id="${escapeHtml(q.id)}">BXH</button>
        </div>
      </div>`;
    return;
  }
  if (daily.status === 'generating') {
    box.innerHTML = `
      <div class="bank-daily-box is-generating">
        <div class="bank-daily-head">
          <span class="bank-daily-pill">Daily Quiz #${Number(daily.number)}</span>
        </div>
        <h2 class="bank-daily-title"><span class="spinner"></span>Đang tạo bộ đề hôm nay...</h2>
        <p class="hint">AI đang soạn 5 câu y khoa ngẫu nhiên cho ngày ${escapeHtml(daily.date)}. Danh sách sẽ tự cập nhật sau vài giây.</p>
      </div>`;
    return;
  }
  box.innerHTML = `
    <div class="bank-daily-box is-muted">
      <div class="bank-daily-head">
        <span class="bank-daily-pill">Daily Quiz #${Number(daily.number)}</span>
      </div>
      <h2 class="bank-daily-title">Đề mới mỗi sáng</h2>
      <p class="hint">Tự động sinh mỗi sáng khi máy chủ đã cấu hình khóa AI. Bạn vẫn có thể chọn các bộ đề bên dưới.</p>
    </div>`;
}

function updateCategoryCounts(counts) {
  const tabs = $('#bank-category-tabs');
  if (!tabs) return;
  tabs.querySelectorAll('.mine-filter-tab').forEach((btn) => {
    const key = btn.dataset.bankCat;
    const base = CATEGORY_LABELS[key] || key;
    const n = counts[key] ?? 0;
    btn.textContent = `${base} (${n})`;
    btn.hidden = !n && key !== 'all' && key !== filter.category;
  });
}

function renderTable(quizzes, total, page, limit) {
  const wrap = $('#bank-list-wrap');
  const pagBox = $('#bank-pagination');
  if (!wrap || !pagBox) return;

  if (!quizzes.length) {
    wrap.innerHTML = `
      <div class="bank-empty">
        <p class="hint">${filter.query || filter.category !== 'all'
          ? 'Không có bộ quiz nào khớp với bộ lọc hiện tại.'
          : 'Chưa có quiz công khai nào. Bạn có thể tự tạo một bộ đề mới.'}</p>
        ${filter.query || filter.category !== 'all'
          ? '<button type="button" class="btn btn-ghost btn-small" data-bank-action="clear-filter">Xoá bộ lọc</button>'
          : ''}
      </div>`;
    pagBox.hidden = true;
    return;
  }

  const startIdx = (page - 1) * limit;
  wrap.innerHTML = `
    <div class="bank-table" role="table" aria-label="Danh sách bộ câu hỏi công khai">
      <div class="bank-row bank-head" role="row">
        <span class="bank-col-num" role="columnheader">#</span>
        <span class="bank-col-title" role="columnheader">Bộ câu hỏi</span>
        <span class="bank-col-cat" role="columnheader">Phân loại</span>
        <span class="bank-col-count" role="columnheader">Số câu</span>
        <span class="bank-col-plays" role="columnheader">Lượt làm</span>
        <span class="bank-col-actions" role="columnheader">Thao tác</span>
      </div>
      ${quizzes.map((q, i) => {
        const code = q.isDaily ? `D${q.dailyNumber || ''}` : String(startIdx + i + 1);
        const subMeta = [
          q.topic && q.topic !== q.title ? q.topic : '',
          `Bởi ${q.authorName}`,
          formatDateVi(q.createdAt),
        ].filter(Boolean).join(' · ');
        const closedBadge = !q.playable
          ? `<span class="status-badge ${q.availabilityState === 'scheduled' ? 'badge-scheduled' : 'badge-expired'}">${q.availabilityState === 'scheduled' ? 'Chưa tới giờ' : 'Hết hạn'}</span>`
          : '';
        return `
          <div class="bank-row ${q.isDaily ? 'is-daily' : ''}" role="row">
            <span class="bank-col-num" role="cell">${escapeHtml(code)}</span>
            <div class="bank-col-title" role="cell">
              <div class="bank-title-line">
                <b class="bank-quiz-title">${escapeHtml(q.title)}</b>
                ${q.isDaily ? '<span class="bank-daily-tag">Daily</span>' : ''}
                ${closedBadge}
              </div>
              <small class="bank-quiz-sub">${escapeHtml(subMeta)}</small>
            </div>
            <span class="bank-col-cat" role="cell"><span class="bank-cat-badge">${escapeHtml(q.categoryLabel)}</span></span>
            <span class="bank-col-count" role="cell"><b class="bank-metric">${q.questionCount}</b><small class="bank-metric-unit"> câu</small></span>
            <span class="bank-col-plays" role="cell"><b class="bank-metric">${Number(q.playCount).toLocaleString('vi-VN')}</b><small class="bank-metric-unit"> lượt</small></span>
            <div class="bank-col-actions" role="cell">
              <button type="button" class="btn btn-primary btn-small" data-bank-action="play" data-id="${escapeHtml(q.id)}" ${!q.playable ? 'disabled title="Bộ quiz hiện ngoài thời hạn mở"' : ''}>Làm bài</button>
              <button type="button" class="btn btn-ghost btn-small" data-bank-action="board" data-id="${escapeHtml(q.id)}">BXH</button>
            </div>
          </div>`;
      }).join('')}
    </div>`;

  const totalPages = Math.max(1, Math.ceil(total / limit));
  const fromNum = startIdx + 1;
  const toNum = startIdx + quizzes.length;
  const pageButtons = Array.from({ length: totalPages }, (_, idx) => {
    const p = idx + 1;
    return `<button type="button" class="page-tab ${p === page ? 'active' : ''}" data-page="${p}" aria-current="${p === page ? 'page' : 'false'}">Trang ${p}</button>`;
  }).join('');

  pagBox.innerHTML = `
    <span class="hint">Hiển thị ${fromNum}–${toNum} trong tổng số ${total.toLocaleString('vi-VN')} bộ quiz công khai</span>
    ${totalPages > 1 ? `
      <div class="page-tabs-row" role="navigation" aria-label="Chuyển trang danh sách quiz công khai">
        <button type="button" class="page-tab" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>← Trước</button>
        ${pageButtons}
        <button type="button" class="page-tab" data-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''}>Tiếp →</button>
      </div>` : ''}`;
  pagBox.hidden = false;
}

async function onBankActionClick(e) {
  const btn = e.target.closest('button[data-bank-action]');
  if (!btn || btn.disabled) return;
  const { bankAction, id } = btn.dataset;
  if (bankAction === 'reload') {
    fetchBank({ showSkeleton: true });
    return;
  }
  if (bankAction === 'clear-filter') {
    filter = { query: '', category: 'all', sort: 'newest', page: 1 };
    if ($('#bank-search')) $('#bank-search').value = '';
    const defaultSort = document.querySelector('input[name="bank-sort"][value="newest"]');
    if (defaultSort) defaultSort.checked = true;
    $('#bank-category-tabs')?.querySelectorAll('.mine-filter-tab').forEach((t) => {
      const selected = t.dataset.bankCat === 'all';
      t.classList.toggle('active', selected);
      t.setAttribute('aria-selected', String(selected));
    });
    fetchBank({ showSkeleton: true });
    return;
  }
  if (bankAction === 'play' || bankAction === 'board') {
    setBusy(btn, true, 'Đang mở...');
    try {
      await (bankAction === 'play' ? loadQuiz(id) : loadBoardQuiz(id));
      showScreen(bankAction === 'play' ? 'play' : 'leaderboard');
    } catch (err) {
      toastError(err, () => btn.click());
    } finally {
      if (btn.isConnected) setBusy(btn, false);
    }
  }
}
