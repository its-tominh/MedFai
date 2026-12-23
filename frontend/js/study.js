// Trang Study: lộ trình học giải phẫu dạng sơ đồ nhánh, liên kết hai chiều với mô hình cơ thể 3D.
// Nội dung: /data/study-roadmap.json. Ánh xạ node <-> mesh: /data/study-mesh-map.json.
import { $, api, debounce, escapeHtml, showScreen, storage, toastError } from './app.js';
import { isLiteModel, setModelQuality } from './modelQuality.js';
import { SYSTEM_META, SYSTEM_ORDER, normalizeSearchText } from './anatomyVi.js';

const PAGE_TITLE = 'Study — Lộ trình giải phẫu | MedFai';
const PROGRESS_KEY = 'qlv_study_progress';   // { [nodeId]: 'learning' | 'known' }; không có = chưa học
const LABELS_KEY = 'qlv_study_labels';       // true | false, mặc định bật
const STATUS = { none: 'Chưa học', learning: 'Đang học', known: 'Đã nắm' };
const narrow = window.matchMedia('(max-width: 920px)');    // panel chi tiết thành ngăn kéo từ dưới lên
const singleColumn = window.matchMedia('(max-width: 640px)');

let roadmap = null;            // { levels, stages } sau lần tải đầu
let meshMap = null;            // { [nodeId]: { layers, meshes, view, sex? } }
let lessons = new Map();       // id -> { ...bài học, stage, haystack }
let nodeByMesh = new Map();    // khóa mesh -> id bài cụ thể nhất
let progress = {};
let filter = { query: '', level: 'all', stage: 'all' };
let selectedId = null;
let active = false;
let session = 0;
let viewer = null;
let viewerReady = false;
let libFailed = false;
let mapObserver = null;
let drawFrame = 0;
let escListener = null;

export function init() {
  $('#study-search').addEventListener('input', onSearch);
  $('#study-levels').addEventListener('click', (e) => pickFilter(e, 'level'));
  $('#study-stages').addEventListener('click', (e) => pickFilter(e, 'stage'));
  $('#study-continue').addEventListener('click', () => {
    const next = [...lessons.values()].find((l) => statusOf(l.id) !== 'known') || lessons.values().next().value;
    if (next) openLesson(next.id, { scrollToNode: true });
  });
  $('#study-map').addEventListener('click', (e) => {
    const node = e.target.closest('[data-node]');
    if (node) openLesson(node.dataset.node);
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
  $('#study-layers').addEventListener('change', (e) => {
    if (viewerReady) viewer.setLayer(e.target.value, e.target.checked);
  });
  $('#study-3d-retry').addEventListener('click', () => {
    // Trình duyệt có thể nhớ lần import() hỏng, nên lỗi thư viện chỉ tải lại trang mới chắc chắn hết.
    if (libFailed) location.reload();
    else if (active) startViewer();
  });
}

export function enter(opts = {}) {
  document.title = PAGE_TITLE;
  if (opts.sameScreen && active) return;
  active = true;
  session += 1;
  progress = storage.get(PROGRESS_KEY) || {};
  escListener = (e) => { if (e.key === 'Escape' && selectedId) closeLesson(); };
  document.addEventListener('keydown', escListener);
  mapObserver = new ResizeObserver(scheduleLines);
  mapObserver.observe($('#study-map'));
  start();
}

export function leave() {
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
      const [content, mapping] = await Promise.all([api('/data/study-roadmap.json'), api('/data/study-mesh-map.json')]);
      indexData(content, mapping.nodes);
    } catch (err) {
      if (seq !== session) return;
      $('#study-map').innerHTML = '<div class="study-map-note"><p>Chưa tải được nội dung lộ trình.</p><button type="button" class="btn btn-primary btn-small" data-retry>Thử lại</button></div>';
      toastError(err, () => { if (active) start(); });
      return;
    }
    if (seq !== session) return;
  }
  renderFilters();
  renderMap();
  renderProgress();
  renderDetail();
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
          lesson.function, ...lesson.landmarks].join(' ')),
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
}

// ---------- Bộ lọc và tiến độ ----------

const statusOf = (id) => (STATUS[progress[id]] ? progress[id] : 'none');

function setStatus(id, status) {
  if (!id || !STATUS[status]) return;
  if (status === 'none') delete progress[id];
  else progress[id] = status;
  storage.set(PROGRESS_KEY, progress);
  document.querySelectorAll('#study-map [data-node]').forEach(syncNode);
  renderProgress();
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
}

function renderFilters() {
  const pills = (name, items) => items.map(([value, label]) =>
    `<button type="button" class="preset-pill" data-value="${escapeHtml(value)}" aria-pressed="${filter[name] === value}">${escapeHtml(label)}</button>`).join('');
  $('#study-levels').innerHTML = pills('level', [['all', 'Mọi mức độ'], ...Object.entries(roadmap.levels)]);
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
  filter = { query: '', level: 'all', stage: 'all' };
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
    && terms.every((word) => lesson.haystack.includes(word));
};

// ---------- Sơ đồ lộ trình ----------

function nodeHtml(lesson, main) {
  return `<button type="button" class="study-node${main ? ' is-main' : ''}" data-node="${escapeHtml(lesson.id)}">
    <span class="study-node-text"><b>${escapeHtml(lesson.title)}</b><small>${escapeHtml(lesson.latin)}</small></span>
    <span class="study-node-mark" aria-hidden="true"></span>
    <span class="study-sr" data-status-text></span>
  </button>`;
}

function renderMap() {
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
      <div class="study-stage-main"><span class="study-stage-step">Chặng ${i + 1}</span>${nodeHtml(stage, true)}</div>
      ${branch('left', topics.slice(half))}${branch('right', topics.slice(0, half))}
    </section>`;
  }).join('');
  $('#study-map').innerHTML = html
    ? `<svg class="study-lines" aria-hidden="true"></svg>${html}`
    : '<div class="study-map-note"><p>Không có bài nào khớp bộ lọc.</p><button type="button" class="btn btn-ghost btn-small" data-clear>Xoá bộ lọc</button></div>';
  $('#study-result-count').textContent = `${shown} bài`;
  document.querySelectorAll('#study-map [data-node]').forEach(syncNode);
  scheduleLines();
}

function syncNode(el) {
  const status = statusOf(el.dataset.node);
  el.dataset.status = status;
  $('[data-status-text]', el).textContent = STATUS[status];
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

function openLesson(id, { picked = null, scrollToNode = false } = {}) {
  if (!lessons.has(id)) return;
  selectedId = id;
  renderDetail();
  document.querySelectorAll('#study-map [data-node]').forEach(syncNode);
  if (scrollToNode && !narrow.matches) nodeEl(id)?.scrollIntoView({ block: 'center' });
  if (narrow.matches) $('#study-detail-title').focus({ preventScroll: true });
  showOnBody({ picked, keepCamera: Boolean(picked) });
}

function closeLesson() {
  const id = selectedId;
  const hadFocus = $('#study-detail').contains(document.activeElement);
  selectedId = null;
  renderDetail();
  document.querySelectorAll('#study-map [data-node]').forEach(syncNode);
  if (hadFocus) nodeEl(id)?.focus({ preventScroll: true });
  showOnBody();
}

const nodeEl = (id) => $(`#study-map [data-node="${id}"]`);

function renderDetail() {
  const box = $('#study-detail');
  const lesson = lessons.get(selectedId);
  $('#study-side').classList.toggle('has-detail', Boolean(lesson));
  box.hidden = !lesson;
  if (!lesson) {
    box.innerHTML = '';
    return;
  }
  const order = [...lessons.keys()];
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
    <button type="button" class="btn btn-ghost btn-small study-to-model" data-to-model>Xem trên mô hình 3D</button>
    <h3>Tổng quan</h3><p>${escapeHtml(lesson.overview)}</p>
    <h3>Vị trí</h3><p>${escapeHtml(lesson.location)}</p>
    <h3>Chức năng</h3><p>${escapeHtml(lesson.function)}</p>
    <h3>Mốc cần nhớ</h3><ul>${lesson.landmarks.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>
    <div class="study-quiz">
      <h3 id="study-quiz-title">Tự kiểm tra nhanh</h3>
      <p>${escapeHtml(lesson.quiz.question)}</p>
      <div class="study-quiz-options" role="group" aria-labelledby="study-quiz-title">
        ${lesson.quiz.options.map((o, i) => `<button type="button" data-answer="${i}">${escapeHtml(o)}</button>`).join('')}
      </div>
      <p class="study-quiz-result" id="study-quiz-result" role="status"></p>
    </div>
    <div class="study-detail-links">
      <button type="button" class="btn btn-primary btn-small" data-make-quiz>Tạo quiz chủ đề này</button>
      <button type="button" class="btn btn-ghost btn-small" data-guessing>Mở Guessing</button>
    </div>
    <div class="study-detail-links">${step(order[at - 1], 'Bài trước')}${step(order[at + 1], 'Bài tiếp')}</div>`;
  box.scrollTop = 0;
}

function onDetailClick(e) {
  const btn = e.target.closest('button');
  if (!btn) return;
  if ('close' in btn.dataset) closeLesson();
  else if (btn.dataset.open) openLesson(btn.dataset.open, { scrollToNode: true });
  else if (btn.dataset.answer) answerQuiz(Number(btn.dataset.answer));
  else if ('guessing' in btn.dataset) showScreen('guessing');
  else if ('makeQuiz' in btn.dataset) makeQuiz();
  else if ('toModel' in btn.dataset) {
    // Màn hẹp: ngăn kéo che mô hình, nên ẩn ngăn kéo nhưng giữ bộ phận đang được tô sáng.
    $('#study-detail').hidden = true;
    $('#study-stage').scrollIntoView({ block: 'center' });
  }
}

function answerQuiz(choice) {
  const { quiz } = lessons.get(selectedId);
  document.querySelectorAll('#study-detail [data-answer]').forEach((btn) => {
    const i = Number(btn.dataset.answer);
    btn.disabled = true;
    if (i === quiz.answer) btn.classList.add('is-right');
    else if (i === choice) btn.classList.add('is-wrong');
  });
  $('#study-quiz-result').textContent = `${choice === quiz.answer ? 'Chính xác.' : `Chưa đúng. Đáp án: ${quiz.options[quiz.answer]}.`} ${quiz.explain}`;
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
    viewer = lib.createBodyViewer($('#study-canvas-host'), $('#study-labels'), {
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
  await showOnBody({ immediate: true });
}

const OVERVIEW = { layers: ['muscles', 'skeleton'], meshes: [], view: 'front' };

async function showOnBody(options = {}) {
  if (!viewer) return;
  const current = viewer;
  const target = meshMap[selectedId] || OVERVIEW;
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
  current.show(meshMap[selectedId] || OVERVIEW, { ...options, immediate });
  renderLayers();
}

function renderLayers() {
  const on = viewer.layers;
  $('#study-layers').innerHTML = SYSTEM_ORDER.map((key) =>
    `<label><input type="checkbox" value="${key}"${on.has(key) ? ' checked' : ''}> ${escapeHtml(SYSTEM_META[key].label)}</label>`).join('');
}

function pickOnBody(key) {
  // Bài học gắn với cả nhóm cơ, còn người dùng bấm vào một cơ trong nhóm.
  const { groupKey = key } = viewer.info(key);
  const { meshes = [] } = meshMap[selectedId] || {};
  const keep = meshes.includes(key) || meshes.includes(groupKey);
  openLesson(keep ? selectedId : nodeByMesh.get(key) || nodeByMesh.get(groupKey), { picked: key });
  if (!narrow.matches) nodeEl(selectedId)?.scrollIntoView({ block: 'nearest' });
}

function hoverTip(info, x, y) {
  const tip = $('#study-tooltip');
  tip.hidden = !info;
  if (!info) return;
  $('#study-tooltip-vi').textContent = info.viName;
  $('#study-tooltip-meta').textContent = `${info.groupVi || info.systemVi} (${info.enName})`;
  const stage = $('#study-stage').getBoundingClientRect();
  const left = Math.max(8, Math.min(stage.width - tip.offsetWidth - 8, x - stage.left + 14));
  const above = y - stage.top - tip.offsetHeight - 12;
  tip.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(above < 8 ? y - stage.top + 18 : above)}px, 0)`;
}
