// Trang Study: lộ trình học giải phẫu dạng sơ đồ nhánh, liên kết hai chiều với mô hình cơ thể 3D.
// Nội dung: /data/study-roadmap.json. Bài thuộc khoa nào: /data/study-departments.json. Ánh xạ node <-> mesh: /data/study-mesh-map.json. Nguyên ủy, bám tận, thần kinh và động tác từng cơ: /data/study-muscles.json.
import { $, api, debounce, escapeHtml, showScreen, storage, toastError } from './app.js';
import { closeModelFocus, refreshModelFocus, registerModelFocus } from './modelFocus.js';
import { isLiteModel, setModelQuality } from './modelQuality.js';
import { SYSTEM_META, SYSTEM_ORDER, normalizeSearchText } from './anatomyVi.js';
import { dayText, lastReviewOf, memoryLabel, memoryOf, nextReview, regionOwners } from './studyMemory.js';
import { lessonQuizzes, muscleName, muscleQuizIds, quizById, shuffle } from './studyQuestions.js';

const PAGE_TITLE = 'Study — Lộ trình giải phẫu | MedFai';
const PROGRESS_KEY = 'qlv_study_progress';   // { [nodeId]: 'learning' | 'known' }; không có = chưa học
const LABELS_KEY = 'qlv_study_labels';       // true | false, mặc định bật
const STATUS_AT_KEY = 'qlv_study_status_at'; // { [nodeId]: thời điểm (ms) đổi trạng thái }, để đồng bộ hai máy biết lần nào sau
const REVIEW_KEY = 'qlv_study_review';       // { [nodeId]: { step, due, last } }: due = thời điểm (ms) cần ôn lại, last = lần trả lời gần nhất
const SEEN_KEY = 'qlv_study_seen';           // { [nodeId]: [mã câu đã trả lời đúng] }: lượt ôn sau hỏi câu khác trước
const LAST_KEY = 'qlv_study_last';           // id bài mở gần nhất
const MEMORY_KEY = 'qlv_study_memory';       // true khi đã mở hoặc đã bỏ qua gợi ý bản đồ trí nhớ
const GROUP_KEY = 'qlv_study_group';         // 'ward' | 'system' | 'map': xem theo khoa (mặc định), theo hệ cơ quan hay sơ đồ lộ trình
const WARD_TEST_SIZE = 10;                   // số câu của một lượt "Kiểm tra khoa", "Kiểm tra hệ"
const MEMORY_HINT_FROM = 3;                  // có lịch ôn của chừng này bài mới gợi ý, để bản đồ không toàn màu xám
const REVIEW_SIZE = 10;
const ZONE_SIZE = 5;                         // số câu của một lượt "Ôn vùng này"
const REVIEW_ALL_MAX = 20;                   // "Ôn hết" hỏi nhiều nhất chừng này bài một lượt
const PER_LESSON = 5;                        // số câu nhiều nhất cho một bài trong một lượt ôn chung
const PARTS_OPEN = 8;                        // bài có nhiều bộ phận hơn thì danh sách thu gọn sẵn
const PART_HITS = 8;
const STATUS = { none: 'Chưa học', learning: 'Đang học', known: 'Đã nắm' };
const narrow = window.matchMedia('(max-width: 920px)');    // panel chi tiết thành ngăn kéo từ dưới lên
const singleColumn = window.matchMedia('(max-width: 640px)');

const noFilter = () => ({ query: '', level: 'all', stage: 'all', status: 'all' });

let roadmap = null;            // { levels, stages } sau lần tải đầu
let meshMap = null;            // { [nodeId]: { layers, meshes, view, sex? } }
// Hai cách xếp dạng danh sách, cùng cấu trúc khối -> nhóm (khoa hoặc hệ) -> id bài. Một bài có thể thuộc nhiều khoa, tiến độ dùng chung.
let lists = {};                // { ward: { unit, blocks, groups }, system: ... }; groups: id nhóm -> nhóm
let groupBy = 'ward';
let wardId = null;             // khoa hoặc hệ đang mở, null = danh sách
let lessons = new Map();       // id -> { ...bài học, stage, haystack }
let nodeByMesh = new Map();    // khóa mesh -> id bài cụ thể nhất
let muscles = {};              // { [cơ, không kèm bên]: { group, origin, insertion, nerve, action } }
let progress = {};
let reviews = {};
let seen = {};
// Lượt ôn: { items: [{ id, qid, quiz, order, choice, again? }], at, lesson?, zone?, repeat?, memory? }
// lesson: làm thêm câu hỏi của một bài; zone: ôn một vùng trên bản đồ; repeat: câu sai được hỏi lại cuối lượt tới khi đúng.
let review = null;
let paused = null;             // lượt ôn đang dở khi mở một bài từ lượt đó, để quay lại làm tiếp
let part = null;               // bộ phận đang chọn trong bài: { base, keys, isolate }
let mode = 'body';             // 'body' = Giải phẫu, 'memory' = bản đồ trí nhớ
let held = null;               // lịch ôn lúc bắt đầu lượt ôn: bản đồ giữ màu cũ, xong lượt mới đổi màu một thể
let apart = 0;                 // thanh "Tách rời", 0..1
let apartOpen = false;
let filter = noFilter();
let selectedId = null;
let active = false;
let session = 0;
let viewer = null;
let viewerReady = false;
let libFailed = false;
let mapObserver = null;
let drawFrame = 0;
let escListener = null;
let pendingLesson = null;      // bài được mở sẵn từ màn khác (ca trực)

export function init() {
  // Tiến độ từ tài khoản vừa về: nạp lại, nếu không lần lưu sau sẽ ghi đè bằng bản cũ trong bộ nhớ.
  document.addEventListener('qlv:progress-synced', () => {
    if (!active) return;
    loadProgress();
    syncProgress();
    if (mode === 'memory' && !review) showOnBody({ keepCamera: true });
  });
  $('#study-search').addEventListener('input', onSearch);
  $('#study-levels').addEventListener('click', (e) => pickFilter(e, 'level'));
  $('#study-stages').addEventListener('click', (e) => pickFilter(e, 'stage'));
  $('#study-groups').addEventListener('change', (e) => {
    storage.set(GROUP_KEY, e.target.value);
    groupBy = e.target.value;
    wardId = null;
    clearFilter();
  });
  $('#study-continue').addEventListener('click', () => {
    const next = nextLesson();
    if (next) openLesson(next, { scrollToNode: true });
  });
  $('#study-review').addEventListener('click', startReview);
  $('#study-statuses').addEventListener('click', (e) => pickFilter(e, 'status'));
  $('#study-part-hits').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-part]');
    const found = btn && partsOf().find((p) => p.base === btn.dataset.part);
    if (found) openLesson(lessonOfPart(found.info), { part: { ...found, isolate: true }, scrollToNode: true });
  });
  $('#study-map').addEventListener('click', (e) => {
    const node = e.target.closest('[data-node]');
    const ward = e.target.closest('[data-ward]');
    if (ward) openWard(ward.dataset.ward);
    else if (e.target.closest('[data-ward-back]')) closeWard();
    else if (e.target.closest('[data-ward-next]')) openLesson(nextInWard(openedWard()));
    else if (e.target.closest('[data-ward-test]')) startWardTest(openedWard());
    else if (node && mode === 'memory') openZone(node.dataset.node);
    else if (node) openLesson(node.dataset.node);
    else if (e.target.closest('[data-retry]')) start();
    else if (e.target.closest('[data-clear]')) clearFilter();
  });
  $('#study-detail').addEventListener('click', onDetailClick);
  $('#study-detail').addEventListener('change', (e) => {
    if (e.target.name === 'study-status') setStatus(selectedId, e.target.value);
  });
  $('#study-views').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-view]');
    if (btn && viewerReady) viewer.look(btn.dataset.view);
  });
  $('#study-labels-btn').addEventListener('click', () => {
    storage.set(LABELS_KEY, !labelsOn());
    syncLabels();
  });
  $('#study-apart-btn').addEventListener('click', () => openApart(!apartOpen));
  $('#study-apart').addEventListener('input', (e) => setApart(Number(e.target.value) / 100));
  $('#study-apart-all').addEventListener('click', () => setApart(apart ? 0 : 1));
  $('#study-layers').addEventListener('change', (e) => {
    if (viewerReady) viewer.setLayer(e.target.value, e.target.checked);
  });
  $('#study-modes').addEventListener('change', (e) => pickMode(e.target.value));
  $('#study-memory-try').addEventListener('click', () => pickMode('memory'));
  $('#study-memory-later').addEventListener('click', () => {
    storage.set(MEMORY_KEY, true);
    renderMemoryBar();
  });
  $('#study-review-due').addEventListener('click', reviewDue);
  document.addEventListener('visibilitychange', () => {
    // Tab mở qua đêm: có bài vừa đến hạn thì lộ trình và bản đồ phải đổi màu theo.
    if (document.hidden || !active || !roadmap) return;
    syncProgress();
    if (mode === 'memory' && !review) showOnBody({ keepCamera: true });
  });
  registerModelFocus('study', {
    frame: '#study-side', main: '.study-stage-panel', stage: '#study-stage', sides: '#study-detail',
    title: () => lessons.get(selectedId)?.title || (review ? 'Lượt ôn tập' : mode === 'memory' ? 'Bản đồ trí nhớ' : 'Cơ thể người'),
    sideLabel: () => (review ? 'Câu hỏi' : 'Bài học'),
    sideFirst: () => true,
    viewer: () => viewer,
  });
  $('#study-3d-retry').addEventListener('click', () => {
    // Trình duyệt có thể nhớ lần import() hỏng, nên lỗi thư viện chỉ tải lại trang mới chắc chắn hết.
    if (libFailed) location.reload();
    else if (active) startViewer();
  });
}

function loadProgress() {
  progress = storage.get(PROGRESS_KEY) || {};
  reviews = storage.get(REVIEW_KEY) || {};
  seen = storage.get(SEEN_KEY) || {};
}

export function enter(opts = {}) {
  document.title = PAGE_TITLE;
  if (opts.sameScreen && active) return;
  active = true;
  session += 1;
  pendingLesson = opts.lesson || null;
  groupBy = ['system', 'map'].includes(storage.get(GROUP_KEY)) ? storage.get(GROUP_KEY) : 'ward';
  loadProgress();
  if (opts.memory) {
    leaveReview();
    selectedId = null;
    storage.set(MEMORY_KEY, true);
  }
  mode = opts.memory || (review && mode === 'memory') ? 'memory' : 'body';
  apart = 0;
  apartOpen = false;
  escListener = (e) => { if (e.key === 'Escape' && (selectedId || review)) closeLesson(); };
  document.addEventListener('keydown', escListener);
  mapObserver = new ResizeObserver(scheduleLines);
  mapObserver.observe($('#study-map'));
  start();
}

export function leave() {
  closeModelFocus({ instant: true });
  active = false;
  session += 1;
  onSearch.cancel();
  document.removeEventListener('keydown', escListener);
  mapObserver?.disconnect();
  mapObserver = null;
  cancelAnimationFrame(drawFrame);
  drawFrame = 0;
  stopViewer();
}

async function start() {
  const seq = session;
  if (!roadmap) {
    $('#study-map').innerHTML = '<div class="study-map-note"><span class="spinner"></span><p class="hint">Đang tải lộ trình...</p></div>';
    try {
      const [content, mapping, muscleFacts, hospital] = await Promise.all(
        ['study-roadmap', 'study-mesh-map', 'study-muscles', 'study-departments'].map((name) => api(`/data/${name}.json`)));
      muscles = muscleFacts;
      lists = {
        ward: groupList('khoa', hospital.blocks),
        system: groupList('hệ', [{ id: 'he-co-quan', title: 'Các hệ cơ quan', departments: content.stages.map((stage) => ({
          id: stage.id, title: stage.title, about: stage.function, lessons: [stage, ...stage.topics].map((l) => l.id) })) }]),
      };
      indexData(content, mapping.nodes);
    } catch (err) {
      if (seq !== session) return;
      $('#study-map').innerHTML = '<div class="study-map-note"><p>Chưa tải được nội dung lộ trình.</p><button type="button" class="btn btn-primary btn-small" data-retry>Thử lại</button></div>';
      toastError(err, () => { if (active) start(); });
      return;
    }
    if (seq !== session) return;
  }
  syncMode();
  renderFilters();
  renderMap();
  renderProgress();
  renderDetail();
  if (pendingLesson) openLesson(pendingLesson, { scrollToNode: true });
  pendingLesson = null;
  startViewer();
}

function indexData(content, nodes) {
  roadmap = content;
  meshMap = nodes;
  lessons = new Map();
  nodeByMesh = new Map();
  for (const stage of content.stages) {
    for (const lesson of [stage, ...stage.topics]) {
      lessons.set(lesson.id, {
        ...lesson, stage,
        haystack: normalizeSearchText([lesson.title, lesson.latin, stage.short, lesson.overview, lesson.location,
          lesson.function, lesson.clinical, ...lesson.landmarks].join(' ')),
      });
    }
  }
  // Một mesh có thể thuộc nhiều bài (cả hệ và từng cơ quan): bấm trên mô hình thì mở bài có ít mesh nhất.
  for (const id of lessons.keys()) {
    for (const key of nodes[id].meshes) {
      const prev = nodeByMesh.get(key);
      if (!prev || nodes[id].meshes.length < nodes[prev].meshes.length) nodeByMesh.set(key, id);
    }
  }
  for (const [key, { group }] of Object.entries(muscles)) {
    const lesson = lessons.get(nodeByMesh.get(group) || nodeByMesh.get(`${group}_l`));
    if (lesson) (lesson.muscles ??= []).push(key);
  }
}

// ---------- Bộ lọc và tiến độ ----------

const statusOf = (id) => (STATUS[progress[id]] ? progress[id] : 'none');

function setStatus(id, status) {
  if (!id || !STATUS[status]) return;
  if (status === 'none') delete progress[id];
  else progress[id] = status;
  storage.set(STATUS_AT_KEY, { ...storage.get(STATUS_AT_KEY), [id]: Date.now() });
  storage.set(PROGRESS_KEY, progress);
  syncProgress();
}

function syncProgress() {
  if (!roadmap) return;
  document.querySelectorAll('#study-map [data-node]').forEach(syncNode);
  document.querySelectorAll('#study-map [data-stage-step]').forEach(syncStep);
  document.querySelectorAll('#study-map [data-ward-progress]').forEach(syncWard);
  renderProgress();
}

// Bài mở gần nhất nếu chưa nắm, không thì bài chưa nắm kế tiếp sau nó, hết thì quay lại từ đầu.
function nextLesson() {
  const ids = [...lessons.keys()];
  const from = Math.max(0, ids.indexOf(storage.get(LAST_KEY)));
  return [...ids.slice(from), ...ids.slice(0, from)].find((id) => statusOf(id) !== 'known') || ids[from];
}

const isDue = (id) => reviews[id]?.due <= Date.now();

function recordAnswer(id, correct, qid) {
  if (qid !== undefined) markSeen(id, qid, correct);
  reviews[id] = nextReview(reviews[id], correct);
  storage.set(REVIEW_KEY, reviews);
  if (statusOf(id) === 'none') setStatus(id, 'learning');
  else syncProgress();
}

function markSeen(id, qid, correct) {
  const others = (seen[id] || []).filter((item) => item !== qid);
  seen[id] = correct ? [...others, qid] : others;
  storage.set(SEEN_KEY, seen);
}

// Câu trả lời ở màn khác (ca trực) cũng vào lịch ôn, kể cả khi trang Study chưa từng mở.
export function recordOutsideAnswer(id, correct) {
  progress = storage.get(PROGRESS_KEY) || {};
  reviews = storage.get(REVIEW_KEY) || {};
  recordAnswer(id, correct);
}

function renderProgress() {
  const ids = [...lessons.keys()];
  const known = ids.filter((id) => statusOf(id) === 'known').length;
  const learning = ids.filter((id) => statusOf(id) === 'learning').length;
  const percent = Math.round((known / ids.length) * 100);
  $('#study-progress-percent').textContent = `${percent}%`;
  $('#study-progress-text').textContent = `${known} trên ${ids.length} bài đã nắm, ${learning} bài đang học`;
  $('#study-progress-fill').style.transform = `scaleX(${known / ids.length})`;
  $('#study-progress-bar').setAttribute('aria-valuenow', String(percent));
  $('#study-continue').textContent = known || learning ? 'Học tiếp' : 'Bắt đầu học';
  const due = ids.filter(isDue).length;
  const button = $('#study-review');
  button.disabled = !known && !learning;
  button.textContent = due ? `Ôn tập (${due})` : 'Ôn tập';
  $('#study-review-hint').textContent = button.disabled ? 'Học ít nhất 1 bài để mở phần ôn tập.'
    : due ? `${due} bài cần ôn lại.` : 'Chưa có bài nào đến hạn ôn, bạn vẫn có thể ôn thêm.';
  renderMemoryBar();
}

function renderFilters() {
  for (const input of document.querySelectorAll('#study-groups input')) input.checked = input.value === groupBy;
  $('#study-stages').hidden = groupBy !== 'map';
  const pills = (name, items) => items.map(([value, label]) =>
    `<button type="button" class="preset-pill" data-value="${escapeHtml(value)}" aria-pressed="${filter[name] === value}">${escapeHtml(label)}</button>`).join('');
  $('#study-levels').innerHTML = pills('level', [['all', 'Mọi mức độ'], ...Object.entries(roadmap.levels)]);
  const states = [['all', 'Mọi trạng thái'], ...Object.entries(STATUS), ['due', 'Cần ôn']];
  $('#study-statuses').innerHTML = states.map(([value, label]) =>
    `<button type="button" class="preset-pill" data-value="${value}" aria-pressed="${filter.status === value}">${value === 'all' ? '' : `<span data-status="${value}" aria-hidden="true"></span>`}${label}</button>`).join('');
  $('#study-stages').innerHTML = pills('stage', [['all', 'Tất cả chủ đề'], ...roadmap.stages.map((s) => [s.id, s.short])]);
}

function pickFilter(e, name) {
  const btn = e.target.closest('[data-value]');
  if (!btn) return;
  filter[name] = btn.dataset.value;
  for (const pill of e.currentTarget.children) pill.setAttribute('aria-pressed', String(pill === btn));
  renderMap();
}

const onSearch = debounce(() => {
  filter.query = normalizeSearchText($('#study-search').value);
  if (roadmap) renderMap();
}, 150);

function clearFilter() {
  filter = noFilter();
  $('#study-search').value = '';
  renderFilters();
  renderMap();
}

// Ưu tiên bài chứa nguyên cụm từ ("thần kinh quay"); không có bài nào thì mới khớp từng từ rời.
function queryTerms() {
  const { query } = filter;
  return [...lessons.values()].some((l) => l.haystack.includes(query)) ? [query] : query.split(/\s+/);
}

const matches = ({ id }, terms) => {
  const lesson = lessons.get(id);
  return (filter.level === 'all' || lesson.level === filter.level)
    && (filter.stage === 'all' || lesson.stage.id === filter.stage)
    && (filter.status === 'all' || (filter.status === 'due' ? isDue(id) : statusOf(id) === filter.status))
    && terms.every((word) => lesson.haystack.includes(word));
};

// ---------- Sơ đồ lộ trình ----------

function nodeHtml(lesson, main) {
  return `<button type="button" class="study-node${main ? ' is-main' : ''}" data-node="${escapeHtml(lesson.id)}">
    <span class="study-node-text"><b>${escapeHtml(lesson.title)}</b><small>${escapeHtml(lesson.latin)}</small><em data-mem-text></em></span>
    <span class="study-node-mark" aria-hidden="true"></span>
    <span class="study-sr" data-status-text></span>
  </button>`;
}

// ---------- Xem theo khoa, theo hệ ----------

const groupList = (unit, blocks) => ({ unit, blocks, groups: new Map(blocks.flatMap((b) => b.departments).map((g) => [g.id, g])) });
const openedWard = () => lists[groupBy]?.groups.get(wardId);

const isFiltering = () => Boolean(filter.query) || filter.level !== 'all' || filter.status !== 'all';
const nextInWard = (ward) => ward.lessons.find((id) => statusOf(id) !== 'known') || ward.lessons[0];

function openWard(id) {
  wardId = id;
  renderMap();
  $('#study-ward-title').focus({ preventScroll: true });
  $('#study-groups').scrollIntoView({ block: 'nearest' });
}

function closeWard() {
  const from = wardId;
  wardId = null;
  renderMap();
  $(`#study-map [data-ward="${from}"]`)?.focus({ preventScroll: true });
  $('#study-groups').scrollIntoView({ block: 'nearest' });
}

// Đi qua các bài trong nhóm, bài đến hạn và bài chưa nắm được hỏi trước.
function startWardTest(ward) {
  const rank = (lessonId) => (isDue(lessonId) ? 0 : statusOf(lessonId) === 'known' ? 2 : 1);
  const ids = shuffle(ward.lessons).sort((a, b) => rank(a) - rank(b));
  openReview({ items: roundOf(ids, WARD_TEST_SIZE), at: 0, ward });
}

const wardProgressHtml = (ward) => `<span class="study-ward-progress" data-ward-progress="${escapeHtml(ward.id)}">
  <span class="hint"></span><span class="anatomy-progress-track" aria-hidden="true"><span class="anatomy-progress-fill"></span></span></span>`;

function syncWard(el) {
  const { lessons: ids } = lists[groupBy].groups.get(el.dataset.wardProgress);
  const known = ids.filter((id) => statusOf(id) === 'known').length;
  const due = ids.filter(isDue).length;
  $('.hint', el).textContent = `Nắm ${known}/${ids.length} bài${due ? `, ${due} bài cần ôn` : ''}`;
  $('.anatomy-progress-fill', el).style.transform = `scaleX(${known / ids.length})`;
}

const wardNodes = (ids) => `<div class="study-ward-lessons">${ids.map((id) => nodeHtml(lessons.get(id), false)).join('')}</div>`;

// Danh sách khoa hoặc hệ; đang tìm hoặc lọc thì hiện thẳng các bài khớp, xếp dưới nhóm của chúng.
function wardListHtml(terms) {
  if (!isFiltering()) {
    return { shown: lessons.size, html: lists[groupBy].blocks.map((block) => `<section class="study-ward-block" aria-labelledby="study-block-${block.id}">
      <h2 id="study-block-${block.id}">${escapeHtml(block.title)}</h2>
      <div class="study-ward-grid">${block.departments.map((ward) => `<button type="button" class="study-ward" data-ward="${escapeHtml(ward.id)}">
        <b>${escapeHtml(ward.title)}</b><span class="study-ward-about">${escapeHtml(ward.about)}</span>${wardProgressHtml(ward)}</button>`).join('')}</div>
    </section>`).join('') };
  }
  const listed = new Set();
  const html = [...lists[groupBy].groups.values()].map((ward) => {
    const ids = ward.lessons.filter((id) => !listed.has(id) && matches({ id }, terms));
    ids.forEach((id) => listed.add(id));
    return ids.length ? `<section class="study-ward-block"><h2>${escapeHtml(ward.title)}</h2>${wardNodes(ids)}</section>` : '';
  }).join('');
  return { shown: listed.size, html };
}

function wardHtml(ward, terms) {
  const { unit } = lists[groupBy];
  const ids = ward.lessons.filter((id) => matches({ id }, terms));
  return { shown: ids.length, html: `<div class="study-ward-head">
      <button type="button" class="btn btn-ghost btn-small" data-ward-back>Tất cả ${unit}</button>
      <h2 class="panel-title" id="study-ward-title" tabindex="-1">${escapeHtml(ward.title)}</h2>
      <p>${escapeHtml(ward.about)}</p>
      ${wardProgressHtml(ward)}
      <div class="study-ward-actions">
        <button type="button" class="btn btn-primary btn-small" data-ward-next>Học ${unit} này</button>
        <button type="button" class="btn btn-ghost btn-small" data-ward-test>Kiểm tra ${unit} (${WARD_TEST_SIZE} câu)</button>
      </div>
    </div>
    ${ids.length ? wardNodes(ids) : NO_MATCH}` };
}

const NO_MATCH = '<div class="study-map-note"><p>Không có bài nào khớp bộ lọc.</p><button type="button" class="btn btn-ghost btn-small" data-clear>Xoá bộ lọc</button></div>';

function renderWards() {
  const terms = queryTerms();
  const { shown, html } = wardId ? wardHtml(openedWard(), terms) : wardListHtml(terms);
  $('#study-map').innerHTML = html || NO_MATCH;
  $('#study-result-count').textContent = `${shown} bài`;
  document.querySelectorAll('#study-map [data-node]').forEach(syncNode);
  document.querySelectorAll('#study-map [data-ward-progress]').forEach(syncWard);
  renderPartHits();
}

// ---------- Xem theo sơ đồ lộ trình ----------

function renderMap() {
  if (groupBy !== 'map') {
    renderWards();
    return;
  }
  let shown = 0;
  const terms = queryTerms();
  const html = roadmap.stages.map((stage, i) => {
    const topics = stage.topics.filter((t) => matches(t, terms));
    const stageMatches = matches(stage, terms);
    if (!topics.length && !stageMatches) return '';
    shown += topics.length + (stageMatches ? 1 : 0);
    const half = Math.ceil(topics.length / 2);
    const branch = (side, list) => `<div class="study-branch is-${side}">${list.map((t) => nodeHtml(t, false)).join('')}</div>`;
    return `<section class="study-stage" aria-label="Chặng ${i + 1}: ${escapeHtml(stage.title)}">
      <div class="study-stage-main"><span class="study-stage-step" data-stage-step="${i}"></span>${nodeHtml(stage, true)}</div>
      ${branch('left', topics.slice(half))}${branch('right', topics.slice(0, half))}
    </section>`;
  }).join('');
  $('#study-map').innerHTML = html
    ? `<svg class="study-lines" aria-hidden="true"></svg>${html}`
    : NO_MATCH;
  $('#study-result-count').textContent = `${shown} bài`;
  document.querySelectorAll('#study-map [data-node]').forEach(syncNode);
  document.querySelectorAll('#study-map [data-stage-step]').forEach(syncStep);
  renderPartHits();
  scheduleLines();
}

function syncStep(el) {
  const index = Number(el.dataset.stageStep);
  const stage = roadmap.stages[index];
  const ids = [stage, ...stage.topics].map((l) => l.id);
  el.textContent = `Chặng ${index + 1} · nắm ${ids.filter((id) => statusOf(id) === 'known').length}/${ids.length}`;
}

function syncNode(el) {
  const status = statusOf(el.dataset.node);
  el.dataset.status = status;
  el.toggleAttribute('data-due', isDue(el.dataset.node));
  const memory = shownMemory(el.dataset.node);
  el.dataset.mem = memory;
  $('[data-mem-text]', el).textContent = memory === 'none' ? '' : memoryLabel(memory);
  $('[data-status-text]', el).textContent = STATUS[status] + (isDue(el.dataset.node) ? ', cần ôn lại' : '');
  if (el.dataset.node === selectedId) el.setAttribute('aria-current', 'true');
  else el.removeAttribute('aria-current');
}

function scheduleLines() {
  if (!drawFrame) drawFrame = requestAnimationFrame(drawLines);
}

// Đường nối đo từ vị trí thật của node, nên đúng với mọi bề rộng và mọi bộ lọc.
function drawLines() {
  drawFrame = 0;
  const map = $('#study-map');
  const svg = $('.study-lines', map);
  if (!svg) return;
  const base = map.getBoundingClientRect();
  const boxOf = (el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left - base.left, right: r.right - base.left, top: r.top - base.top, bottom: r.bottom - base.top,
      cx: r.left - base.left + r.width / 2, cy: r.top - base.top + r.height / 2 };
  };
  const stacked = singleColumn.matches;
  let paths = '';
  let prev = null;
  for (const stage of map.querySelectorAll('.study-stage')) {
    const main = boxOf($('.study-node.is-main', stage));
    const x = stacked ? main.left + 16 : main.cx;
    if (prev) paths += `<path class="is-spine" d="M${x} ${prev.bottom}V${main.top}"/>`;
    for (const el of stage.querySelectorAll('.study-branch .study-node')) {
      const t = boxOf(el);
      if (stacked) {
        paths += `<path d="M${x} ${t.cy}H${t.left}"/>`;
      } else {
        const toRight = t.left > main.cx;
        const from = toRight ? main.right : main.left;
        const to = toRight ? t.left : t.right;
        const mid = (from + to) / 2;
        paths += `<path d="M${from} ${main.cy}C${mid} ${main.cy} ${mid} ${t.cy} ${to} ${t.cy}"/>`;
      }
    }
    prev = main;
    if (stacked) {
      const last = [...stage.querySelectorAll('.study-branch .study-node')].pop();
      if (last && stage === map.lastElementChild) paths += `<path class="is-spine" d="M${x} ${main.bottom}V${boxOf(last).cy}"/>`;
    }
  }
  svg.innerHTML = paths;
}

// ---------- Panel chi tiết ----------

function openLesson(id, { part: pickedPart = null, scrollToNode = false } = {}) {
  if (!lessons.has(id)) return;
  leaveReview();
  selectedId = id;
  setMode('body');
  part = pickedPart;
  storage.set(LAST_KEY, id);
  renderDetail();
  document.querySelectorAll('#study-map [data-node]').forEach(syncNode);
  if (scrollToNode && !narrow.matches) nodeEl(id)?.scrollIntoView({ block: 'center' });
  if (narrow.matches) $('#study-detail-title').focus({ preventScroll: true });
  showOnBody({ keepCamera: Boolean(part && !part.isolate) });
  // Vừa chọn một bộ phận cụ thể: đưa phần thông tin của nó vào tầm mắt trong khung bài học.
  const card = part && $('#study-parts .study-part-card:not([hidden])');
  if (card) {
    const box = $('#study-detail');
    box.scrollTop += $('#study-parts').getBoundingClientRect().top - box.getBoundingClientRect().top - 8;
  }
}

// Lượt ôn chung đang dở thì cất lại để làm tiếp sau.
function leaveReview() {
  if (review && !review.lesson && review.at < review.items.length) paused = review;
  review = null;
  held = null;
}

function closeLesson() {
  // Đang làm thêm câu hỏi của một bài thì quay về bài đó.
  if (review?.lesson) {
    openLesson(review.lesson);
    return;
  }
  if (review?.zone && review.at < review.items.length) {
    const { zone } = review;
    review = null;
    held = null;
    openZone(zone);
    return;
  }
  const id = selectedId;
  const hadFocus = $('#study-detail').contains(document.activeElement);
  selectedId = null;
  part = null;
  review = null;
  held = null;
  renderDetail();
  // Đang lọc theo trạng thái thì bài vừa đổi trạng thái có thể không còn khớp bộ lọc.
  if (filter.status === 'all') document.querySelectorAll('#study-map [data-node]').forEach(syncNode);
  else renderMap();
  if (hadFocus) (nodeEl(id) || $('#study-review')).focus({ preventScroll: true });
  showOnBody();
}

const nodeEl = (id) => $(`#study-map [data-node="${id}"]`);

function renderDetail() {
  const box = $('#study-detail');
  const lesson = lessons.get(selectedId);
  $('#study-side').classList.toggle('has-detail', Boolean(lesson || review));
  box.hidden = !lesson && !review;
  box.classList.remove('is-short');
  renderMemoryBar();
  renderApart();
  refreshModelFocus();
  if (review) {
    renderReview();
    return;
  }
  if (lesson && mode === 'memory') {
    renderZone(lesson);
    return;
  }
  if (!lesson) {
    box.innerHTML = '';
    return;
  }
  // Đang mở một khoa hoặc hệ thì "Bài trước", "Bài tiếp" đi theo thứ tự của nhóm đó.
  const inWard = openedWard()?.lessons;
  const order = inWard && inWard.includes(lesson.id) ? inWard : [...lessons.keys()];
  const at = order.indexOf(lesson.id);
  const step = (id, label) => (id ? `<button type="button" class="btn btn-ghost btn-small" data-open="${escapeHtml(id)}">${label}</button>` : '');
  const status = statusOf(lesson.id);
  box.innerHTML = `
    <div class="study-detail-head">
      <div class="study-detail-tags"><span class="chip">${escapeHtml(lesson.stage.short)}</span><span class="chip">${escapeHtml(roadmap.levels[lesson.level])}</span></div>
      <button type="button" class="btn btn-ghost btn-small study-close" data-close>Đóng</button>
    </div>
    <h2 class="panel-title" id="study-detail-title" tabindex="-1">${escapeHtml(lesson.title)}</h2>
    <p class="hint study-latin">(${escapeHtml(lesson.latin)})</p>
    <div class="kb-modes study-status" role="radiogroup" aria-label="Trạng thái học">
      ${Object.entries(STATUS).map(([value, label]) => `<label class="kb-mode"><input type="radio" name="study-status" value="${value}"${value === status ? ' checked' : ''}> ${label}</label>`).join('')}
    </div>
    ${resumeHtml()}
    <button type="button" class="btn btn-ghost btn-small study-to-model" data-to-model>Xem trên mô hình 3D</button>
    <h3>Tổng quan</h3><p>${escapeHtml(lesson.overview)}</p>
    <h3>Vị trí</h3><p>${escapeHtml(lesson.location)}</p>
    <h3>Chức năng</h3><p>${escapeHtml(lesson.function)}</p>
    <div id="study-parts"></div>
    <h3>Mốc cần nhớ</h3><ul>${lesson.landmarks.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>
    <h3>Liên hệ lâm sàng</h3><p class="study-clinical">${escapeHtml(lesson.clinical)}</p>
    ${[lesson.quiz, lesson.clinicalQuiz].map((quiz, i) => `<div class="study-quiz" data-quiz="${i}">
      <h3 id="study-quiz-title-${i}">${i ? 'Câu hỏi lâm sàng' : 'Tự kiểm tra nhanh'}</h3>
      ${quizHtml(quiz, shuffledOrder(quiz), `study-quiz-title-${i}`)}
    </div>`).join('')}
    <button type="button" class="btn btn-ghost btn-small" data-practice>Làm thêm câu hỏi bài này</button>
    <p class="hint">${lesson.muscles ? 'Có thêm câu hỏi về nguyên ủy, bám tận và thần kinh của từng cơ. ' : ''}Câu chưa làm đúng được hỏi trước.</p>
    <div class="study-detail-links">
      <button type="button" class="btn btn-primary btn-small" data-make-quiz>Tạo quiz chủ đề này</button>
      <button type="button" class="btn btn-ghost btn-small" data-guessing>${practiceOf(lesson) ? 'Luyện trên mô hình' : 'Mở Guessing'}</button>
    </div>
    <div class="study-detail-links">${step(order[at - 1], 'Bài trước')}${step(order[at + 1], 'Bài tiếp')}</div>`;
  box.scrollTop = 0;
  renderParts();
}

// Câu vừa trả lời đã xem lời giải rồi, nên quay lại ở câu kế tiếp.
const resumeAt = () => Math.min(paused.at + (paused.items[paused.at].choice === null ? 0 : 1), paused.items.length - 1);

const resumeHtml = () => (paused
  ? `<div class="study-detail-links"><button type="button" class="btn btn-primary btn-small" data-resume>Làm tiếp lượt ôn (câu ${resumeAt() + 1}/${paused.items.length})</button></div>` : '');

function resumeReview() {
  const next = { ...paused, at: resumeAt() };
  if (next.memory) setMode('memory');
  openReview(next);
}

const practiceOf = (lesson) => lesson.practice || lesson.stage.practice;

const shuffledOrder = (quiz) => shuffle(quiz.options.map((_, i) => i));

// choice khác null: vẽ lại câu đã trả lời.
function quizHtml(quiz, order, titleId, choice = null) {
  const mark = (i) => (choice === null ? '' : i === quiz.answer ? ' class="is-right"' : i === choice ? ' class="is-wrong"' : '');
  return `<p>${escapeHtml(quiz.question)}</p>
    <div class="study-quiz-options" role="group" aria-labelledby="${titleId}">
      ${order.map((i) => `<button type="button" data-answer="${i}"${mark(i)}${choice === null ? '' : ' disabled'}>${escapeHtml(quiz.options[i])}</button>`).join('')}
    </div>
    <p class="study-quiz-result" role="status">${choice === null ? '' : escapeHtml(verdict(quiz, choice))}</p>`;
}

const verdict = (quiz, choice) =>
  `${choice === quiz.answer ? 'Chính xác.' : `Chưa đúng. Đáp án: ${quiz.options[quiz.answer]}.`} ${quiz.explain}`;

// ---------- Từng bộ phận trong bài ----------

const baseOf = (key) => key.replace(/_[lr]$/, '');
const sideless = (name) => name.replace(/ \((trái|phải)\)$/, '');
const lessonOfPart = (info) => nodeByMesh.get(info.key) || nodeByMesh.get(info.groupKey);

// Bộ phận có trong mô hình đang mở, gộp hai bên trái phải; meshes = null là mọi bộ phận.
function partsOf(meshes = null) {
  if (!viewerReady) return [];
  const found = new Map();
  for (const info of viewer.infos()) {
    if (meshes && !meshes.includes(info.key) && !meshes.includes(info.groupKey)) continue;
    const base = baseOf(info.key);
    if (!found.has(base)) found.set(base, { base, name: sideless(info.viName), keys: [], info });
    found.get(base).keys.push(info.key);
  }
  return [...found.values()];
}

const partButton = (p) =>
  `<button type="button" class="preset-pill" data-part="${escapeHtml(p.base)}" aria-pressed="${p.base === part?.base}">${escapeHtml(p.name)}</button>`;

const FACT_ROWS = [['origin', 'Nguyên ủy'], ['insertion', 'Bám tận'], ['nerve', 'Thần kinh chi phối'], ['action', 'Động tác']];

function renderParts() {
  const box = $('#study-parts');
  if (!box || !selectedId) return;
  const parts = partsOf(meshMap[selectedId].meshes);
  // Bài chỉ có một cơ (cơ hoành): hiện luôn thẻ của cơ đó, không cần danh sách để chọn.
  const single = parts.length === 1;
  const chosen = single ? parts[0] : part && parts.find((p) => p.base === part.base);
  const facts = chosen && muscles[chosen.base];
  if (!parts.length || (single && !facts)) {
    box.innerHTML = '';
    return;
  }
  const wasOpen = $('details', box)?.open;
  const list = single ? '' : `
    <details${wasOpen ?? parts.length <= PARTS_OPEN ? ' open' : ''}><summary>Từng bộ phận trong bài (${parts.length})</summary>
      <div class="study-pills">${parts.map(partButton).join('')}</div></details>`;
  box.innerHTML = `${list}
    <div class="study-part-card" role="status"${chosen ? '' : ' hidden'}>${chosen ? `
      <p><b>${escapeHtml(chosen.name)}</b> <i>(${escapeHtml(chosen.info.enName)})</i></p>
      ${facts ? FACT_ROWS.map(([field, label]) => `<p><b>${label}:</b> ${escapeHtml(facts[field])}</p>`).join('') : ''}
      ${single ? '' : '<button type="button" class="btn btn-ghost btn-small" data-whole>Xem lại cả bài</button>'}` : ''}
    </div>`;
}

function selectPart(base) {
  const found = partsOf(meshMap[selectedId].meshes).find((p) => p.base === base);
  part = found && base !== part?.base ? { ...found, isolate: !apart } : null;
  const at = $('#study-detail').scrollTop;
  showOnBody();
  $('#study-detail').scrollTop = at;
  // Danh sách vừa được vẽ lại: trả focus về đúng nút.
  $(`#study-parts [data-part="${base}"]`)?.focus({ preventScroll: true });
}

function renderPartHits() {
  const box = $('#study-part-hits');
  const hits = filter.query.length < 2 ? [] : partsOf()
    .filter((p) => lessonOfPart(p.info) && normalizeSearchText(`${p.name} ${p.info.enName}`).includes(filter.query)).slice(0, PART_HITS);
  box.hidden = !hits.length;
  box.innerHTML = hits.length ? `<span class="hint">Bộ phận trên mô hình</span><div class="study-pills">${hits.map(partButton).join('')}</div>` : '';
}

// ---------- Bản đồ trí nhớ ----------

const shownReviews = () => held || reviews;
const shownMemory = (id) => memoryOf(shownReviews()[id]);
const dueLessons = () => [...lessons.keys()].filter(isDue).sort((a, b) => reviews[a].due - reviews[b].due);

function setMode(next) {
  if (mode === next) return;
  mode = next;
  syncMode();
}

// ---------- Tách rời ----------

// Bấm nút thì tách một phần ngay để thấy tác dụng, sau đó người dùng kéo tiếp hoặc bấm "Tách hết".
const APART_START = 0.3;

function openApart(open) {
  apartOpen = open;
  setApart(open ? APART_START : 0);
}

function setApart(value) {
  // Đang tách riêng một cơ thì quay lại cả bài, vì tách rời cần nhiều bộ phận.
  const whole = value > 0 && part?.isolate;
  if (whole) part = null;
  apart = value;
  hoverTip(null);
  if (viewerReady) viewer.setApart(value);
  renderApart();
  if (whole) showOnBody();
}

// Câu hỏi ôn và bản đồ trí nhớ cần cơ thể nguyên vẹn, nên cất công cụ này đi.
function renderApart() {
  const off = mode === 'memory' || Boolean(review);
  if (off && (apart || apartOpen)) {
    apartOpen = false;
    apart = 0;
    if (viewerReady) viewer.setApart(0);
  }
  const percent = Math.round(apart * 100);
  $('#study-apart-btn').hidden = off;
  $('#study-apart-btn').setAttribute('aria-pressed', String(apartOpen));
  $('#study-apart-bar').hidden = !apartOpen;
  $('#study-stage').classList.toggle('is-apart', apartOpen);
  $('#study-apart').value = String(percent);
  $('#study-apart-val').textContent = `${percent}%`;
  $('#study-apart-all').textContent = percent ? 'Ghép lại' : 'Tách hết';
}

function syncMode() {
  for (const input of document.querySelectorAll('#study-modes input')) input.checked = input.value === mode;
  $('#study-map').classList.toggle('is-memory', mode === 'memory');
  $('#study-stage').classList.toggle('is-memory', mode === 'memory');
  renderMemoryBar();
}

// Người dùng tự đổi chế độ: bài đang chọn được giữ lại, trừ màn hẹp vì ngăn kéo sẽ che mất mô hình.
function pickMode(next) {
  if (!roadmap) {
    syncMode();
    return;
  }
  if (next === 'memory') storage.set(MEMORY_KEY, true);
  setMode(next);
  if (narrow.matches && !review) selectedId = null;
  part = null;
  renderDetail();
  document.querySelectorAll('#study-map [data-node]').forEach(syncNode);
  showOnBody();
}

function renderMemoryBar() {
  if (!roadmap) return;
  const inMemory = mode === 'memory';
  const count = Object.keys(reviews).filter((id) => lessons.has(id)).length;
  $('#study-memory-hint').hidden = inMemory || Boolean(review) || count < MEMORY_HINT_FROM || Boolean(storage.get(MEMORY_KEY));
  $('#study-memory-hint-text').textContent = `Bạn đã học ${count} bài. Xem vùng nào sắp quên trên mô hình nhé?`;
  $('#study-memory-legend').hidden = !inMemory;
  $('#study-memory-bar').hidden = !inMemory || Boolean(review);
  if (!inMemory) return;
  const due = dueLessons();
  const zones = new Set(regionOwners(meshMap, reviews).values());
  const onBody = due.filter((id) => zones.has(id)).length;
  const others = due.length - onBody;
  const next = Object.keys(reviews).filter((id) => lessons.has(id)).sort((a, b) => reviews[a].due - reviews[b].due)[0];
  $('#study-memory-text').textContent = onBody && others ? `${onBody} vùng và ${others} bài khác cần ôn hôm nay`
    : onBody ? `${onBody} vùng cần ôn hôm nay`
      : others ? `${others} bài cần ôn hôm nay`
        : next ? `Hôm nay không có vùng nào cần ôn. Gần nhất: ${lessons.get(next).title}, ${dayText(reviews[next].due)}.`
          : 'Chưa có vùng nào lên màu. Học một bài rồi trả lời câu hỏi để bắt đầu.';
  $('#study-review-due').hidden = !due.length;
  $('#study-review-due').textContent = due.length > REVIEW_ALL_MAX ? `Ôn ${REVIEW_ALL_MAX} bài đầu` : 'Ôn hết';
}

function openZone(id, { keepCamera = false, scrollToNode = false } = {}) {
  if (!lessons.has(id)) return;
  leaveReview();
  selectedId = id;
  part = null;
  renderDetail();
  document.querySelectorAll('#study-map [data-node]').forEach(syncNode);
  if (scrollToNode && !narrow.matches) nodeEl(id)?.scrollIntoView({ block: 'nearest' });
  if (narrow.matches) $('#study-detail-title').focus({ preventScroll: true });
  showOnBody({ keepCamera });
}

function renderZone(lesson) {
  const box = $('#study-detail');
  const record = reviews[lesson.id];
  const memory = memoryOf(record);
  const learned = record || statusOf(lesson.id) !== 'none';
  const facts = [];
  if (record) {
    facts.push(['Ôn gần nhất', dayText(lastReviewOf(record))]);
    if (!record.step) facts.push(['Kết quả', 'có câu trả lời sai, nên ôn lại ngay']);
    else facts.push([memory === 'due' ? 'Đến hạn' : 'Hạn ôn tiếp theo', dayText(record.due)], ['Độ vững', `mức ${record.step}/5`]);
  }
  const reviewButton = `<button type="button" class="btn btn-${memory.startsWith('good') ? 'ghost' : 'primary'} btn-small" data-zone-review>${zoneMeshes(lesson.id).length ? 'Ôn vùng này' : 'Ôn bài này'}</button>`;
  box.classList.add('is-short');
  box.innerHTML = `
    <div class="study-detail-head"><span class="chip study-mem-chip" data-mem="${memory}">${learned && !record ? 'Chưa ôn' : memoryLabel(memory)}</span>
      <button type="button" class="btn btn-ghost btn-small study-close" data-close>Đóng</button></div>
    <h2 class="panel-title" id="study-detail-title" tabindex="-1">${escapeHtml(lesson.title)}</h2>
    ${facts.length ? `<dl class="study-mem-facts">${facts.map(([label, text]) => `<div><dt>${label}</dt><dd>${escapeHtml(text)}</dd></div>`).join('')}</dl>`
    : `<p>${learned ? 'Bạn đã học bài này nhưng chưa trả lời câu hỏi nào, nên bản đồ chưa biết bạn nhớ tới đâu.' : 'Bạn chưa học bài này. Học và trả lời câu hỏi trong bài thì vùng này sẽ lên màu.'}</p>`}
    <div class="study-detail-links">${learned ? reviewButton : ''}
      <button type="button" class="btn btn-${learned ? 'ghost' : 'primary'} btn-small" data-open="${escapeHtml(lesson.id)}">Mở bài</button></div>
    ${resumeHtml()}`;
  box.scrollTop = 0;
}

const zoneMeshes = (id) => (meshMap[id]?.meshes || []).filter((key) => key !== 'skin');

// Câu sai được hỏi lại ở cuối lượt, nên xong lượt là mọi vùng trong lượt đều đã nhớ lại được.
const startZoneReview = (id) => openReview({ items: pickQuestions(id, ZONE_SIZE), at: 0, zone: id, repeat: true });

function reviewDue() {
  const ids = dueLessons().slice(0, REVIEW_ALL_MAX);
  if (ids.length === 1) startZoneReview(ids[0]);
  else if (ids.length) openReview({ items: roundOf(ids, Math.max(REVIEW_SIZE, ids.length)), at: 0, repeat: true });
}

const cssColor = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

// Trạng thái nhớ của từng bộ phận, cho studyBody3d.js. focusId: bài đang được chọn hoặc vừa trả lời.
function memoryMap(focusId = null) {
  const owners = regionOwners(meshMap, shownReviews());
  const states = new Map([...lessons.keys()].map((id) => [id, shownMemory(id)]));
  const lessonAt = (info) => owners.get(info.key) || owners.get(info.groupKey);
  const running = review && review.at < review.items.length;
  const colors = {};
  return {
    stateOf: (info) => states.get(lessonAt(info)) || 'none',
    colorOf: (state) => (colors[state] ??= cssColor(`--mem-${state}`)),
    lineColor: cssColor('--mem-line'),
    labelFor(info) {
      const id = lessonAt(info);
      if (!id) return null;
      const state = states.get(id);
      const focused = id === focusId;
      // Đang làm câu hỏi thì không hiện tên các vùng khác, vì tên vùng có thể gợi ý đáp án.
      if (!focused && (running || (state !== 'due' && state !== 'soon'))) return null;
      return { id, name: `${lessons.get(id).title}: ${memoryLabel(state).toLowerCase()}`, first: focused || state === 'due', plain: state !== 'due' };
    },
    lessonAt,
  };
}

// Vùng cần đưa vào khung: bài đang chọn, vùng đang ôn, hoặc bài của câu vừa trả lời; không có thì cả người.
function memoryFocus() {
  if (!review) return selectedId;
  if (review.zone) return review.zone;
  const item = review.items[review.at];
  return item && item.choice !== null ? item.id : null;
}

function memoryTarget() {
  const id = memoryFocus();
  if (id) return { meshes: zoneMeshes(id), view: meshMap[id].view, sex: zoneMeshes(id).length ? meshMap[id].sex : undefined };
  // Xong một lượt nhiều vùng: nhìn từ phía thấy được nhiều vùng vừa ôn hơn.
  const views = review && review.at >= review.items.length ? [...new Set(review.items.map((it) => it.id))].map((it) => meshMap[it].view) : [];
  return { meshes: [], view: views.filter((v) => v === 'back').length * 2 > views.length ? 'back' : 'front' };
}

// Xong lượt ôn: mô hình hiện màu cũ, rồi từng vùng đổi sang màu mới; lộ trình đổi màu cùng nhịp.
async function settleMemory() {
  if (!held) return;
  const round = review;
  const before = new Map([...lessons.keys()].map((id) => [id, shownMemory(id)]));
  await showOnBody();
  if (review !== round) return;
  held = null;
  const changed = [...lessons.keys()].filter((id) => shownMemory(id) !== before.get(id));
  const map = memoryMap(memoryFocus());
  if (mode === 'memory' && viewerReady) viewer.flipMemory(map, (info) => Math.max(0, changed.indexOf(map.lessonAt(info))));
  changed.forEach((id, i) => nodeEl(id)?.style.setProperty('--flip-order', i));
  syncProgress();
}

// ---------- Ôn tập ----------

// Bài đến hạn trước, rồi bài đã học mà chưa trả lời câu nào, cuối cùng là bài sắp đến hạn.
function startReview() {
  const rank = (id) => (isDue(id) ? 0 : reviews[id] ? 2 : 1);
  const pool = [...lessons.keys()].filter((id) => reviews[id] || statusOf(id) !== 'none')
    .sort((a, b) => rank(a) - rank(b) || (reviews[a]?.due || 0) - (reviews[b]?.due || 0));
  if (!pool.length) return;
  openReview({ items: roundOf(pool.slice(0, REVIEW_SIZE), REVIEW_SIZE), at: 0 });
}

// Ít bài thì mỗi bài được hỏi nhiều câu, xoay vòng qua các bài cho đủ lượt.
function roundOf(ids, size) {
  const queues = ids.map((id) => pickQuestions(id, PER_LESSON));
  return Array.from({ length: PER_LESSON }, (_, i) => queues.map((queue) => queue[i])).flat().filter(Boolean).slice(0, size);
}

const startPractice = (id) => openReview({ items: pickQuestions(id, REVIEW_SIZE), at: 0, lesson: id });

// Câu chưa trả lời đúng lên trước; bài về cơ xen kẽ câu của bài với câu về từng cơ.
function pickQuestions(id, count) {
  const lesson = lessons.get(id);
  const done = seen[id] || [];
  const fresh = (ids) => {
    const mixed = shuffle(ids);
    return [...mixed.filter((qid) => !done.includes(qid)), ...mixed.filter((qid) => done.includes(qid))];
  };
  const own = fresh(lessonQuizzes(lesson).map((_, i) => String(i)));
  const byMuscle = fresh(muscleQuizIds(muscles, lesson.muscles || []));
  const queue = byMuscle.length && Math.random() < 0.5 ? [byMuscle, own] : [own, byMuscle];
  const items = [];
  for (let turn = 0; items.length < count && (own.length || byMuscle.length); turn += 1) {
    const qid = queue[turn % 2].shift();
    const quiz = qid && quizById(lesson, muscles, qid);
    if (quiz) items.push({ id, qid, quiz, order: shuffledOrder(quiz), choice: null });
  }
  return items;
}

function openReview(next) {
  review = { ...next, memory: mode === 'memory' };
  held = structuredClone(reviews);
  paused = null;
  selectedId = null;
  part = null;
  renderDetail();
  document.querySelectorAll('#study-map [data-node]').forEach(syncNode);
  $('#study-detail-title').focus({ preventScroll: true });
  showOnBody();
}

// Bấm đúp: cú thứ hai rơi vào nút vừa hiện của câu sau nên bỏ qua, trừ thao tác bằng bàn phím.
const STRAY_CLICK_MS = 400;
let reviewShownAt = 0;

function renderReview() {
  reviewShownAt = performance.now();
  const box = $('#study-detail');
  const { items, at } = review;
  const close = '<button type="button" class="btn btn-ghost btn-small study-close" data-close>Đóng</button>';
  if (at >= items.length) {
    const wrong = [...new Set(items.filter((it) => it.choice !== it.quiz.answer).map((it) => it.id))];
    const firstTry = items.filter((it) => !it.again);
    const right = firstTry.filter((it) => it.choice === it.quiz.answer).length;
    const onMap = review.memory && mode === 'memory';
    box.classList.toggle('is-short', onMap);
    box.innerHTML = `
      <div class="study-detail-head"><span class="chip">Xong lượt ôn</span>${close}</div>
      <h2 class="panel-title" id="study-detail-title" tabindex="-1">Đúng ${right}/${firstTry.length} câu${review.repeat && wrong.length ? ' ngay lần đầu' : ''}</h2>
      ${onMap ? `<p>${escapeHtml(roundText([...new Set(items.map((it) => it.id))]))}</p>` : ''}
      ${wrong.length ? `<h3>Bài nên xem lại</h3><div class="study-review-list">${wrong.map((id) =>
    `<button type="button" class="btn btn-ghost btn-small" data-open="${escapeHtml(id)}">${escapeHtml(lessons.get(id).title)}</button>`).join('')}</div>`
    : onMap ? '' : '<p>Bạn đã trả lời đúng tất cả. Các bài này sẽ quay lại sau vài ngày để bạn nhớ lâu hơn.</p>'}
      <div class="study-detail-links">${onMap ? mapButtons() : '<button type="button" class="btn btn-primary btn-small" data-review-again>Ôn lượt nữa</button>'}</div>`;
  } else {
    const item = items[at];
    const lesson = lessons.get(item.id);
    const done = item.choice !== null;
    // Tên bài chỉ hiện sau khi trả lời để không gợi ý đáp án.
    box.innerHTML = `
      <div class="study-detail-head"><span class="chip">Câu ${at + 1}/${items.length}${item.again ? ' · hỏi lại' : ''}</span>${close}</div>
      <h2 class="panel-title" id="study-detail-title" tabindex="-1">${done ? escapeHtml(item.quiz.muscle ? muscleName(item.quiz.muscle) : lesson.title) : 'Ôn tập'}</h2>
      <div class="study-quiz">${quizHtml(item.quiz, item.order, 'study-detail-title', item.choice)}</div>
      ${done ? `<div class="study-detail-links">
        <button type="button" class="btn btn-primary btn-small" data-review-next>${at + 1 < items.length ? 'Câu tiếp theo' : 'Xem kết quả'}</button>
        <button type="button" class="btn btn-ghost btn-small" data-open="${escapeHtml(item.id)}">Mở bài này</button></div>` : ''}`;
  }
  box.scrollTop = 0;
}

// Lượt ôn vừa làm bản đồ thay đổi ra sao. Gọi khi lịch ôn đã cập nhật.
function roundText(ids) {
  const green = ids.filter((id) => memoryOf(reviews[id]).startsWith('good') && !memoryOf(held?.[id]).startsWith('good'));
  const red = ids.filter(isDue);
  const parts = [];
  if (green.length === 1) parts.push(`${lessons.get(green[0]).title} đã chuyển xanh. Hạn ôn tiếp theo: ${dayText(reviews[green[0]].due)}.`);
  else if (green.length) parts.push(`${green.length} bài đã chuyển xanh.`);
  if (red.length) parts.push(red.length === 1 ? `${lessons.get(red[0]).title} vẫn cần ôn lại.` : `${red.length} bài vẫn cần ôn lại.`);
  return parts.join(' ') || 'Các bài này vẫn còn nhớ tốt, lịch ôn giữ nguyên.';
}

function mapButtons() {
  const left = dueLessons().length;
  return left ? `<button type="button" class="btn btn-primary btn-small" data-review-due>Ôn tiếp ${left} bài còn lại</button><button type="button" class="btn btn-ghost btn-small" data-close>Xem bản đồ</button>`
    : '<button type="button" class="btn btn-primary btn-small" data-close>Xem bản đồ</button>';
}

function onDetailClick(e) {
  const btn = e.target.closest('button');
  if (!btn || (review && e.detail > 0 && performance.now() - reviewShownAt < STRAY_CLICK_MS)) return;
  if ('close' in btn.dataset) closeLesson();
  else if (btn.dataset.open) openLesson(btn.dataset.open, { scrollToNode: true });
  else if (btn.dataset.part) selectPart(btn.dataset.part);
  else if ('whole' in btn.dataset) selectPart(part.base);
  else if (btn.dataset.answer) answerQuiz(btn);
  else if ('resume' in btn.dataset) resumeReview();
  else if ('practice' in btn.dataset) startPractice(selectedId);
  else if ('zoneReview' in btn.dataset) startZoneReview(selectedId);
  else if ('reviewDue' in btn.dataset) reviewDue();
  else if ('reviewAgain' in btn.dataset) (review.lesson ? startPractice(review.lesson) : review.ward ? startWardTest(review.ward) : startReview());
  else if ('reviewNext' in btn.dataset) {
    review.at += 1;
    renderReview();
    $('#study-detail-title').focus({ preventScroll: true });
    if (review.at < review.items.length) showOnBody();
    else finishRound();
  } else if ('guessing' in btn.dataset) showScreen('guessing', { guessSet: practiceOf(lessons.get(selectedId)) });
  else if ('makeQuiz' in btn.dataset) makeQuiz();
  else if ('toModel' in btn.dataset) {
    // Màn hẹp: ngăn kéo che mô hình, nên ẩn ngăn kéo nhưng giữ bộ phận đang được tô sáng.
    $('#study-detail').hidden = true;
    $('#study-stage').scrollIntoView({ block: 'center' });
  }
}

function finishRound() {
  // Màn hẹp: ngăn kéo che nửa dưới, nên đưa mô hình lên trên để thấy vùng vừa ôn đổi màu.
  if (mode === 'memory' && narrow.matches) $('#study-stage').scrollIntoView({ block: 'start' });
  settleMemory();
}

function answerQuiz(btn) {
  const choice = Number(btn.dataset.answer);
  if (review) {
    const item = review.items[review.at];
    item.choice = choice;
    const correct = choice === item.quiz.answer;
    if (!correct && review.repeat) review.items.push({ ...item, order: shuffledOrder(item.quiz), choice: null, again: true });
    recordAnswer(item.id, correct, item.qid);
    renderReview();
    $('[data-review-next]').focus({ preventScroll: true });
    showOnBody();
    return;
  }
  const lesson = lessons.get(selectedId);
  const box = btn.closest('[data-quiz]');
  const quiz = box.dataset.quiz === '1' ? lesson.clinicalQuiz : lesson.quiz;
  box.querySelectorAll('[data-answer]').forEach((option) => {
    const i = Number(option.dataset.answer);
    option.disabled = true;
    if (i === quiz.answer) option.classList.add('is-right');
    else if (i === choice) option.classList.add('is-wrong');
  });
  $('.study-quiz-result', box).textContent = verdict(quiz, choice);
  recordAnswer(lesson.id, choice === quiz.answer, box.dataset.quiz);
  $(`#study-detail [name="study-status"][value="${statusOf(lesson.id)}"]`).checked = true;
}

// Chỉ điền sẵn chủ đề khi ô còn trống hoặc do Study điền trước đó, để không ghi đè chữ người dùng đang soạn.
let filledTopic = '';
function makeQuiz() {
  const input = $('#ai-topic');
  const lesson = lessons.get(selectedId);
  if (!input.value.trim() || input.value === filledTopic) {
    filledTopic = `Giải phẫu: ${lesson.title}`;
    input.value = filledTopic;
  }
  showScreen('create', { tab: 'ai' });
}

// ---------- Mô hình 3D ----------

function stopViewer() {
  viewerReady = false;
  viewer?.dispose();
  viewer = null;
  hoverTip(null);
}

function setLoading(text, ratio = 0.06) {
  $('#study-3d-error').hidden = true;
  $('#study-3d-loading').hidden = !text;
  if (!text) return;
  $('#study-3d-loading-text').textContent = text;
  $('#study-3d-fill').style.transform = `scaleX(${Math.max(0.06, Math.min(1, ratio))})`;
}

function show3dError(message) {
  stopViewer();
  setLoading(null);
  $('#study-3d-error-text').textContent = message;
  $('#study-3d-error').hidden = false;
}

const labelsOn = () => storage.get(LABELS_KEY, true) !== false;

function syncLabels() {
  $('#study-labels-btn').setAttribute('aria-pressed', String(labelsOn()));
  viewer?.setLabels(labelsOn());
}

async function startViewer() {
  const seq = session;
  stopViewer();
  setLoading('Đang nạp thư viện 3D...');
  let lib;
  try {
    lib = await import('./studyBody3d.js');
  } catch {
    libFailed = true;
    if (seq === session) show3dError('Không tải được thư viện 3D. Kiểm tra mạng rồi bấm "Thử lại". Lộ trình bên cạnh vẫn dùng bình thường.');
    return;
  }
  if (seq !== session || viewer) return;
  $('#study-attribution').textContent = lib.ATTRIBUTION;
  try {
    viewer = lib.createBodyViewer($('#study-canvas-host'), $('#study-labels'), $('#study-pulse'), {
      onPick: pickOnBody,
      onHover: hoverTip,
      onProgress: (loaded, total) => setLoading(`Đang tải mô hình 3D (${(loaded / 1048576).toFixed(1)} MB)...`, total ? loaded / total : 0.4),
      onLost: () => {
        setModelQuality('lite');
        show3dError('Trình duyệt vừa dừng khung 3D vì thiếu bộ nhớ đồ họa. Bấm "Thử lại" để mở bản mô hình nhẹ hơn.');
      },
    });
  } catch {
    show3dError('Trình duyệt hoặc thiết bị này không bật được WebGL nên chưa xem được mô hình 3D. Lộ trình bên cạnh vẫn dùng bình thường.');
    return;
  }
  syncLabels();
  if (apart) viewer.setApart(apart);
  await showOnBody({ immediate: true });
}

// Đang ôn thì chỉ hiện bộ phận sau khi đã trả lời.
function bodyTarget() {
  const item = review?.items[review.at];
  return meshMap[item && item.choice !== null ? item.id : selectedId] || OVERVIEW;
}

// Câu hỏi về một cơ: trả lời xong thì tách riêng cơ đó trên mô hình.
function reviewedMuscle() {
  const item = review?.items[review.at];
  const found = item?.choice != null && item.quiz.muscle && partsOf().find((p) => p.base === item.quiz.muscle);
  return found ? { ...found, isolate: true } : null;
}

const OVERVIEW = { layers: ['muscles', 'skeleton'], meshes: [], view: 'front' };

async function showOnBody(options = {}) {
  if (!viewer) return;
  const current = viewer;
  const target = mode === 'memory' ? memoryTarget() : bodyTarget();
  const sex = target.sex || current.sex || 'male';
  let immediate = options.immediate;
  if (sex !== current.sex) {
    viewerReady = false;
    immediate = true;
    setLoading('Đang tải mô hình 3D...');
    try {
      if (!await current.load(sex, { lite: isLiteModel() })) return;
    } catch {
      if (current === viewer) show3dError('Không tải được tệp mô hình 3D. Kiểm tra mạng rồi bấm "Thử lại". Lộ trình bên cạnh vẫn dùng bình thường.');
      return;
    }
    if (current !== viewer) return;
    setLoading(null);
  }
  viewerReady = true;
  // Trong lúc tải, người dùng có thể đã chọn bài khác: luôn hiện bài mới nhất.
  const shown = part || reviewedMuscle();
  if (mode === 'memory') current.showMemory(memoryMap(memoryFocus()), memoryTarget(), { ...options, immediate, pick: shown?.keys });
  else current.show(bodyTarget(), { ...options, immediate, pick: shown?.keys, isolate: shown?.isolate });
  renderLayers();
  renderParts();
  renderPartHits();
}

function renderLayers() {
  const on = viewer.layers;
  $('#study-layers').innerHTML = SYSTEM_ORDER.map((key) =>
    `<label><input type="checkbox" value="${key}"${on.has(key) ? ' checked' : ''}> ${escapeHtml(SYSTEM_META[key].label)}</label>`).join('');
}

function pickOnBody(key) {
  if (review) return;
  // Bài học gắn với cả nhóm cơ, còn người dùng bấm vào một cơ trong nhóm.
  const info = viewer.info(key);
  if (mode === 'memory') {
    openZone(memoryMap().lessonAt(info), { keepCamera: true, scrollToNode: true });
    return;
  }
  const { groupKey = key } = info;
  const { meshes = [] } = meshMap[selectedId] || {};
  const keep = meshes.includes(key) || meshes.includes(groupKey);
  openLesson(keep ? selectedId : nodeByMesh.get(key) || nodeByMesh.get(groupKey), { part: { base: baseOf(key), keys: [key], isolate: false } });
  if (!narrow.matches) nodeEl(selectedId)?.scrollIntoView({ block: 'nearest' });
}

function hoverTip(info, x, y) {
  const tip = $('#study-tooltip');
  tip.hidden = !info;
  if (!info) return;
  $('#study-tooltip-vi').textContent = info.viName;
  $('#study-tooltip-meta').textContent = `${info.groupVi || info.systemVi} (${info.enName})`;
  if (mode === 'memory') {
    // Tên bài và trạng thái nhớ; đang làm câu hỏi thì chỉ hiện trạng thái để không gợi ý.
    const map = memoryMap();
    const id = map.lessonAt(info);
    const label = memoryLabel(map.stateOf(info));
    const running = review && review.at < review.items.length;
    $('#study-tooltip-vi').textContent = running || !id ? label : lessons.get(id).title;
    $('#study-tooltip-meta').textContent = running || !id ? '' : label;
  }
  const stage = $('#study-stage').getBoundingClientRect();
  const left = Math.max(8, Math.min(stage.width - tip.offsetWidth - 8, x - stage.left + 14));
  const above = y - stage.top - tip.offsetHeight - 12;
  tip.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(above < 8 ? y - stage.top + 18 : above)}px, 0)`;
}
