// Luồng Guessing: hai trò chơi trên mô hình cơ thể 3D (Đoán bộ phận, Đoán bệnh), phần Khám phá và phần Mô phỏng.
// File này giữ khung 3D dùng chung, thanh tab và phần Khám phá; ba tab còn lại nằm ở partGame.js, caseGame.js và simTab.js.
// Three.js và mô hình chỉ được tải trong enter(), leave() dọn sạch.
import { $, api, debounce, escapeHtml, showScreen, storage, toast } from './app.js';
import { closeCelebration } from './celebrate.js';
import { closeModelFocus, registerModelFocus } from './modelFocus.js';
import { setPoster } from './modelFiles.js';
import { isLiteModel, isPlainModel, loadLibrary, setModelQuality } from './modelQuality.js';
import { buildLessonResolver } from './stationRules.js';
import * as partGame from './partGame.js';
import * as caseGame from './caseGame.js';
import * as simTab from './simTab.js';

const PAGE_TITLE = 'Guessing — MedFai';
const SKIN_DEFAULT = 0.35;
const CAMERA_BAR_PX = 60;
const touch = window.matchMedia('(pointer: coarse)');
const HINTS = {
  touch: 'Một ngón để xoay, hai ngón để phóng to và dời, chạm hai lần để xem gần.',
  touchTable: 'Vuốt ngang để xem các bộ phận khác, chạm để xem tên, hai ngón để phóng to.',
  mouse: 'Kéo chuột trái để xoay, kéo chuột phải để dời, cuộn để phóng to.',
  mouseTable: 'Kéo ngang để xem các bộ phận khác, cuộn để phóng to, bấm để xem chỗ của bộ phận trên cơ thể.',
};
const EXPLODE_BAR_PX = 56;      // thanh ở đáy khung: Tách rời của Khám phá, nút chạy của Mô phỏng
const FOCUS_MARGIN = 2.2;
const MIN_VISIBLE = 0.012;      // nhìn thấy ít hơn mức này thì coi như bị che
const REVEAL_GHOST = 0.16;
const LAYER_PRESETS = {
  all: ['skin', 'muscles', 'skeleton', 'organs', 'vessels', 'nerves'],
  musculoskeletal: ['muscles', 'skeleton', 'joints'],
  organs: ['skeleton', 'organs', 'vessels'],
  skeleton: ['skeleton', 'joints'],
};
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const stacked = window.matchMedia('(max-width: 920px)');   // bảng điều khiển nằm dưới mô hình
const FOCUS_SIDE = { parts: 'Danh sách câu', cases: 'Dấu hiệu', explore: 'Lớp và tìm kiếm', sim: 'Kịch bản' };   // tên nút cột bên khi phóng to
const TABS = { parts: partGame, cases: caseGame, explore: null, sim: simTab };

let libs = null;               // module 3D giữ lại sau lần nạp đầu
let libFailed = false;
let viewer = null;
let modelReady = false;
let active = false;
let sessionSeq = 0;
let tab = 'parts';
let sex = 'male';
let requestedSex = null;       // cơ thể đang có hoặc đang tải

// Trạng thái riêng của phần Khám phá.
let skinOpacity = SKIN_DEFAULT;
let explodeAmount = 0;
let activePreset = 'all';
let sliceView = null;          // sliceView.js, chỉ nạp khi bấm "Lát cắt"
let sliceOn = false;
let soloSystem = null;
let selectedKey = null;
let pendingPart = null;        // bộ phận mèo bác sĩ yêu cầu mở, chờ mô hình tải xong
let layerVisible = { skin: true, muscles: true, skeleton: true, organs: true, vessels: true, nerves: true, joints: false };
let resolveLesson = null;
let lessonPromise = null;

function loadLessonMap() {
  if (resolveLesson) return Promise.resolve(resolveLesson);
  lessonPromise ??= Promise.all([
    api('/data/study-mesh-map.json').catch(() => null),
    api('/data/part-lessons.json').catch(() => null),
    api('/data/study-muscles.json').catch(() => null),
  ]).then(([meshMap, partLessons, muscles]) => {
    if (meshMap?.nodes) {
      resolveLesson = buildLessonResolver({
        nodes: meshMap.nodes,
        partLessons: partLessons || {},
        muscles: muscles || {},
      });
    } else {
      lessonPromise = null;
    }
    return resolveLesson;
  }).catch(() => {
    lessonPromise = null;
    return null;
  });
  return lessonPromise;
}

// Phần khung 3D mà hai trò chơi được dùng.
const stage = {
  get viewer() { return modelReady ? viewer : null; },
  isActive: (name) => active && tab === name,
  get sex() { return sex; },
  // Mô phỏng đổi nam nữ: before() chạy trước khi mô hình cũ bị gỡ.
  setSex(next, before) {
    if (next === sex) return;
    before?.();
    sex = next;
    $(`#anatomy-sex-switch [value="${next}"]`).checked = true;
    if (active) loadModel(sessionSeq);
  },
  remember,
  lessonOf: (keys) => resolveLesson?.(keys, (key) => viewer?.info(key)?.groupKey) || null,
  // Gọi khi ca bệnh vừa đổi: chỉ tải lại khi người bệnh khác giới với mô hình đang có hoặc đang tải.
  syncBody() { if (viewer && bodySex() !== requestedSex) loadModel(sessionSeq); },
};

// ---------- Nhớ lượt chơi qua lần tải lại trang ----------

// Điện thoại hay tự tải lại trang khi chuyển qua app khác. Để quá lâu thì mở lại như mới (Sun chọn 15 phút, 29/12/2026).
const NOW_KEY = 'qlv_guess_now';   // { at, tab, parts, cases }, chỉ trên máy này
const KEEP_MS = 15 * 60 * 1000;
let recalled = false;

function remember() {
  if (active && recalled) storage.set(NOW_KEY, { at: Date.now(), tab, parts: partGame.snapshot(), cases: caseGame.snapshot() });
}

function recallOnce() {
  if (recalled) return;
  recalled = true;
  const saved = storage.get(NOW_KEY);
  const age = Date.now() - saved?.at;
  if (!(age >= 0 && age < KEEP_MS)) {
    storage.remove(NOW_KEY);
    return;
  }
  if (saved.tab in TABS) tab = saved.tab;
  partGame.recall(saved.parts);
  caseGame.recall(saved.cases);
}

// ---------- Khởi tạo nhẹ (gọi 1 lần lúc boot, KHÔNG tải mã 3D) ----------

export function init() {
  window.addEventListener('pagehide', remember);
  document.addEventListener('visibilitychange', () => { if (document.hidden) remember(); });
  partGame.init(stage);
  caseGame.init(stage);
  simTab.init(stage);
  registerModelFocus('guessing', {
    frame: '.guessing-layout', main: '.anatomy-stage-panel', stage: '#anatomy-stage', sides: '.anatomy-sidebar',
    title: () => $('#guess-tabs [aria-current]').textContent,
    sideLabel: () => FOCUS_SIDE[tab] || 'Bảng bên',
    sideFirst: () => tab === 'cases' || tab === 'sim',
    viewer: () => viewer,
  });

  $('#guess-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-guess-tab]');
    if (btn && btn.dataset.guessTab !== tab) selectTab(btn.dataset.guessTab);
  });
  $('#anatomy-sex-switch').addEventListener('change', (e) => {
    sex = e.target.value;
    if (active) loadModel(sessionSeq);
  });
  $('#anatomy-quality').addEventListener('change', (e) => {
    setModelQuality(e.target.value);
    if (active) loadModel(sessionSeq);
  });
  $('.anatomy-camera-bar').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-cam]');
    // Mô phỏng và Đoán bệnh có góc nhìn riêng khi đang chạy kịch bản hay đang xem tổn thương.
    if (btn && !TABS[tab]?.look?.(btn.dataset.cam)) stage.viewer?.look(btn.dataset.cam);
  });
  $('#anatomy-retry-btn').addEventListener('click', () => {
    // Trình duyệt có thể nhớ lần import() hỏng, nên lỗi thư viện chỉ tải lại trang mới chắc chắn hết.
    if (libFailed) location.reload();
    else if (active) boot3D(++sessionSeq);
  });

  $('.anatomy-preset-row').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-layer-preset]');
    if (btn) applyLayerPreset(btn.dataset.layerPreset);
  });
  $('#anatomy-layers').addEventListener('change', (e) => {
    const cb = e.target.closest('input[data-layer]');
    if (!cb) return;
    soloSystem = null;
    activePreset = null;
    layerVisible[cb.dataset.layer] = cb.checked;
    if (cb.dataset.layer === 'skin' && cb.checked && skinOpacity <= 0) setSkinOpacity(SKIN_DEFAULT);
    paintExplore();
  });
  $('#anatomy-layers').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-solo]');
    if (!btn) return;
    if (soloSystem === btn.dataset.solo) {
      applyLayerPreset('all');
      return;
    }
    soloSystem = btn.dataset.solo;
    activePreset = null;
    for (const key of Object.keys(layerVisible)) layerVisible[key] = key === soloSystem;
    paintExplore();
  });
  $('#anatomy-skin-opacity').addEventListener('input', (e) => {
    setSkinOpacity(Number(e.target.value) / 100);
    paintExplore();
  });
  $('#anatomy-explode').addEventListener('input', (e) => {
    setExplodeAmount(Number(e.target.value) / 100);
  });
  $('#anatomy-explode-toggle').addEventListener('click', () => {
    // Đang chọn một bộ phận trong bảng thì ghép lại và chỉ luôn chỗ của nó trên cơ thể.
    if (selectedKey && stage.viewer?.inTable) selectAndFocusPart(selectedKey);
    else setExplodeAmount(explodeAmount > 0 ? 0 : 1);
  });
  // Nhãn tên của lần chạm trước đứng yên trong khi hình đã trôi đi.
  $('#anatomy-canvas-host').addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') hideTooltip(); });
  $('#slice-toggle').addEventListener('click', () => (sliceOn ? closeSlice() : openSlice()));
  $('#anatomy-search').addEventListener('input', onSearchInput);
  $('#anatomy-search-results').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-part-key]');
    if (e.target.closest('[data-other-sex]')) {
      const other = $(`#anatomy-sex-switch [value="${sex === 'male' ? 'female' : 'male'}"]`);
      other.checked = true;
      other.dispatchEvent(new Event('change', { bubbles: true }));   // tải xong mô hình thì danh sách kết quả tự vẽ lại
      return;
    }
    if (!btn) return;
    selectAndFocusPart(btn.dataset.partKey);
    revealStage();
  });
  $('#anatomy-focus-btn').addEventListener('click', () => {
    if (selectedKey && sliceOn) sliceView.select(selectedKey, { goTo: true });
    else if (selectedKey && stage.viewer?.inTable) selectAndFocusPart(selectedKey);
    else if (selectedKey) stage.viewer?.focus([selectedKey]);
  });
}

// guessSet: Study mở thẳng một bộ câu hỏi của "Đoán bộ phận". part: khung chat mở một bộ phận trong Khám phá.
export function enter({ guessSet, part } = {}) {
  document.title = PAGE_TITLE;
  active = true;
  loadLessonMap();
  recallOnce();
  if (guessSet) {
    tab = 'parts';
    partGame.requestSet(guessSet);
  }
  if (part) {
    tab = 'explore';
    pendingPart = part;
  }
  renderTab();
  TABS[tab]?.enter();
  boot3D(++sessionSeq);
}

export function leave() {
  closeModelFocus({ instant: true });
  active = false;
  pendingPart = null;
  sessionSeq += 1;
  onSearchInput.cancel();
  closeSlice();
  TABS[tab]?.leave();
  closeCelebration(true);
  dispose3D();
}

// base: khóa không kèm bên trái, phải.
export function openPart(base) {
  if (!active) {
    showScreen('guessing', { part: base });
    return;
  }
  pendingPart = base;
  if (tab !== 'explore') selectTab('explore');
  else showPendingPart();
  revealStage();
}

function showPendingPart() {
  if (!pendingPart || !stage.viewer) return;
  const key = [pendingPart, `${pendingPart}_l`].find((k) => viewer.info(k));
  pendingPart = null;
  if (key) selectAndFocusPart(key);
  else toast('Mô hình đang mở không có bộ phận này.');
}

// Bộ phận đang chọn trong Khám phá, câu hoặc ca vừa làm xong trong trò chơi, để hỏi mèo bác sĩ.
export function chatContext() {
  if (active && TABS[tab]?.chatContext) return TABS[tab].chatContext();
  const info = active && modelReady && tab === 'explore' && selectedKey ? viewer.info(selectedKey) : null;
  return info && { kind: 'part', label: info.viName, topic: info.viName.replace(/ \((trái|phải)\)$/, ''), text: `Bộ phận đang chọn: ${info.viName} (${info.enName}), thuộc ${info.groupVi || info.systemVi}` };
}

// ---------- Tab ----------

function selectTab(next) {
  closeSlice();
  TABS[tab]?.leave();
  closeCelebration(true);
  hideTooltip();
  tab = next;
  remember();
  renderTab();
  TABS[tab]?.enter();
  if (viewer) loadModel(sessionSeq);
}

function renderTab() {
  for (const btn of document.querySelectorAll('#guess-tabs button')) {
    const on = btn.dataset.guessTab === tab;
    btn.classList.toggle('active', on);
    if (on) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  }
  for (const el of document.querySelectorAll('#screen-guessing [data-guess-for]')) {
    el.hidden = !el.dataset.guessFor.split(' ').includes(tab);
  }
  $('#anatomy-hint').textContent = hintText();
}

// ---------- Nạp khung 3D ----------

// Chỉ hỏi khi khung 3D không khởi động được: mở thử một context làm điện thoại đứng hình.
function hasWebGL() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    // Trả context thử ngay để không chiếm một suất của mô hình thật.
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(gl);
  } catch {
    return false;
  }
}

function setLoading(visible, text = 'Đang tải mô hình 3D...', progress = 0.08) {
  $('#anatomy-loading').hidden = !visible;
  $('#anatomy-loading-text').textContent = text;
  $('#anatomy-progress-fill').style.transform = `scaleX(${Math.max(0.06, Math.min(1, progress))})`;
}

function showError(message) {
  setLoading(false);
  $('#anatomy-error-text').textContent = message;
  $('#anatomy-error').hidden = false;
}

async function boot3D(seq) {
  dispose3D();
  $('#anatomy-error').hidden = true;
  setLoading(true, 'Đang nạp thư viện 3D...', 0.1);
  try {
    libs ??= await loadLibrary(Promise.all([import('./bodyViewer3d.js'), import('./anatomyVi.js')]))
      .then(([body, vi]) => ({ body, vi }));
  } catch {
    libFailed = true;
    if (seq === sessionSeq) showError('Không tải được thư viện 3D. Kiểm tra kết nối mạng rồi bấm "Thử lại".');
    return;
  }
  if (seq !== sessionSeq) return;
  try {
    viewer = libs.body.createBodyViewer($('#anatomy-canvas-host'), {
      onPick, onHover,
      onFrame: () => {
        if (tab === 'cases') caseGame.placeMarkers();
        else if (tab === 'sim') simTab.onFrame();
        else if (tab === 'parts') partGame.placePin();
      },
      onProgress: (loaded, total) => {
        const size = total > 0 ? `${(loaded / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB` : `${(loaded / 1048576).toFixed(1)} MB`;
        setLoading(true, `Đang tải mô hình 3D (${size})...`, 0.12 + (total > 0 ? loaded / total : 0.4) * 0.8);
      },
      // Đang có tổn thương hoặc mô phỏng gắn vào lưới thì chưa thay lưới.
      canSwap: () => !(tab === 'sim' || (tab === 'cases' && caseGame.lesionOpen())),
      onLost: () => {
        sessionSeq += 1;
        setModelQuality('lite');
        dispose3D();
        showError('Trình duyệt vừa tạm dừng khung 3D. Bấm "Thử lại" để mở bản mô hình nhẹ hơn.');
      },
    }, {
      waitForTwice: () => tab === 'parts',
      // Màn hẹp: hàng nút góc nhìn nằm ngang ở đáy khung (style.css), nên dời hình lên để không che chân.
      barHeight: () => (sliceOn ? 0 : window.matchMedia('(max-width: 640px)').matches ? CAMERA_BAR_PX : 0) + (!sliceOn && (tab === 'explore' || tab === 'sim') ? EXPLODE_BAR_PX : 0),
    });
  } catch {
    showError(hasWebGL()
      ? 'Không khởi động được khung 3D trên máy này. Bấm "Thử lại" hoặc đổi trình duyệt.'
      : 'Trình duyệt hiện không hỗ trợ WebGL 2 nên chưa hiển thị được mô hình 3D.');
    return;
  }
  await loadModel(seq);
}

// Đoán bộ phận luôn dùng mô hình nam (bản gốc, không co giãn), Đoán bệnh theo giới tính người bệnh, Khám phá và Mô phỏng theo nút chọn.
const bodySex = () => (tab === 'cases' ? caseGame.patientSex() : tab === 'parts' ? 'male' : sex);

async function loadModel(seq) {
  const wanted = bodySex();
  const current = viewer;
  // Chưa có ca bệnh nào thì chưa biết giới tính; caseGame gọi syncBody() khi ca bắt đầu.
  if (!current || !wanted) return;
  requestedSex = wanted;
  const lite = isLiteModel();
  const firstLoad = current.sex !== wanted;
  // Mô phỏng cần lưới đủ chi tiết.
  const detail = tab === 'sim';
  if (firstLoad || current.wantsLite !== lite || (detail && current.rough)) {
    modelReady = false;
    setPoster($('#anatomy-loading'), wanted);
    setLoading(true, 'Đang tải mô hình 3D...', 0.1);
  }
  try {
    if (!await current.load(wanted, { lite, plain: isPlainModel(), detail })) return;
  } catch {
    if (seq === sessionSeq && viewer === current) showError('Không tải được tệp mô hình 3D. Kiểm tra mạng rồi bấm "Thử lại".');
    return;
  }
  if (seq !== sessionSeq || viewer !== current) return;
  modelReady = true;
  setLoading(false);
  current.refit();
  current.setExplode(tab === 'explore' ? explodeAmount : 0, { table: tab === 'explore', wide: true, frame: false });
  $('#anatomy-stage').classList.toggle('is-table', current.inTable);
  current.mark({});
  current.look('front', firstLoad);
  if (tab === 'explore') startExplore();
  else TABS[tab].onModelReady();
}

function dispose3D() {
  modelReady = false;
  requestedSex = null;
  hideTooltip();
  viewer?.dispose();
  viewer = null;
}

// ---------- Chuột và chạm trên mô hình ----------

function onPick(key, x, y, pointerType) {
  if (!modelReady) return;
  if (tab === 'parts') {
    partGame.onPick(key, x, y);
    return;
  }
  if (tab === 'sim') {
    simTab.onPick(key, x, y);
    return;
  }
  if (tab === 'cases') return;
  // Bấm chuột vào một bộ phận trong bảng: ghép cơ thể lại và chỉ ra chỗ của nó. Chạm bằng ngón tay thì chỉ hiện tên, vì
  // lúc lướt bảng rất dễ chạm trúng; nút "Ghép lại" sẽ đưa tới chỗ của nó.
  if (key && viewer.inTable && pointerType !== 'touch') {
    selectAndFocusPart(key);
    return;
  }
  selectedKey = key;
  viewer.mark(key ? { [key]: 'select' } : {});
  sliceView?.select(key);
  updatePartCard(key);
  if (pointerType === 'touch') {
    if (key) showTooltip(viewer.info(key), x, y);
    else hideTooltip();
  }
}

// Trong hai trò chơi không hiện tên khi rê chuột, để không lộ đáp án.
function onHover(info, x, y) {
  if (!modelReady || !(tab === 'explore' || (tab === 'sim' && simTab.showsNames()))) return;
  if (info) showTooltip(info, x, y);
  else hideTooltip();
  if (tab === 'sim') return;
  updatePartCard(info?.key || selectedKey);
}

function showTooltip(info, clientX, clientY) {
  const tip = $('#anatomy-tooltip');
  $('#anatomy-tooltip-vi').textContent = info.viName;
  $('#anatomy-tooltip-meta').textContent = `${info.groupVi || info.systemVi} · ${info.enName}`;
  tip.hidden = false;
  const box = $('#anatomy-stage').getBoundingClientRect();
  let x = clientX - box.left + 14;
  let y = clientY - box.top - tip.offsetHeight - 12;
  if (x + tip.offsetWidth > box.width - 10) x = Math.max(10, clientX - box.left - tip.offsetWidth - 14);
  if (y < 10) y = Math.min(box.height - tip.offsetHeight - 10, clientY - box.top + 18);
  tip.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
}

function hideTooltip() {
  $('#anatomy-tooltip').hidden = true;
}

// ---------- Khám phá ----------

function startExplore() {
  $(`#anatomy-quality [value="${isLiteModel() ? 'lite' : 'full'}"]`).checked = true;
  selectedKey = null;
  const counts = {};
  for (const info of viewer.infos()) counts[info.systemKey] = (counts[info.systemKey] || 0) + 1;
  const { SYSTEM_ORDER, SYSTEM_META } = libs.vi;
  $('#anatomy-layers').innerHTML = SYSTEM_ORDER.filter((key) => counts[key]).map((key) => `
    <div class="anatomy-layer-row">
      <label class="anatomy-layer-toggle">
        <input type="checkbox" data-layer="${key}">
        <span>${escapeHtml(SYSTEM_META[key].label)}</span>
        <span class="anatomy-layer-count">${counts[key]}</span>
      </label>
      <button type="button" class="anatomy-solo-btn" data-solo="${key}" title="Chỉ hiện lớp ${escapeHtml(SYSTEM_META[key].label)}">Chỉ xem</button>
    </div>`).join('');
  updatePartCard(null);
  renderSearchResults($('#anatomy-search').value);
  paintExplore();
  if (sliceOn) {
    sliceView.select(null);
    sliceView.attach(viewer);
  }
  showPendingPart();
}

// ---------- Lát cắt ----------

async function openSlice() {
  if (!stage.viewer || sliceOn) return;
  const seq = sessionSeq;
  const btn = $('#slice-toggle');
  btn.disabled = true;
  try {
    sliceView ??= (await import('./sliceView.js')).createSliceView({
      onHover: (info, x, y) => onHover(info, x, y),
      onPick: (key, x, y, pointerType) => onPick(key, x, y, pointerType),
    });
    await stage.viewer.detailed();
  } catch {
    toast('Không tải được phần lát cắt. Kiểm tra mạng rồi thử lại.', 'error');
    return;
  } finally {
    btn.disabled = false;
  }
  if (seq !== sessionSeq || tab !== 'explore' || !stage.viewer || stage.viewer.rough) return;
  if (explodeAmount) setExplodeAmount(0);
  sliceOn = true;
  renderSliceState();
  viewer.refit();
  sliceView.select(selectedKey);
  // Để nút kịp đổi màu trên màn hình rồi mới tính lát cắt đầu tiên.
  await new Promise((resolve) => { requestAnimationFrame(() => setTimeout(resolve)); });
  if (seq !== sessionSeq || !sliceOn || !stage.viewer || sliceView.isOpen) return;
  sliceView.attach(viewer);
}

function closeSlice() {
  if (!sliceOn) return;
  sliceOn = false;
  sliceView.close();
  renderSliceState();
  hideTooltip();
  if (!stage.viewer) return;
  viewer.refit();
  viewer.look('front');
}

function renderSliceState() {
  $('#slice-toggle').setAttribute('aria-pressed', String(sliceOn));
  $('#anatomy-stage').classList.toggle('is-slice', sliceOn);
  $('#slice-help').hidden = !sliceOn;
}

function applyLayerPreset(preset) {
  soloSystem = null;
  activePreset = preset;
  for (const key of Object.keys(layerVisible)) layerVisible[key] = LAYER_PRESETS[preset].includes(key);
  paintExplore();
}

function hintText() {
  const table = tab === 'explore' && explodeAmount === 1;
  if (touch.matches) return table ? HINTS.touchTable : HINTS.touch;
  return table ? HINTS.mouseTable : HINTS.mouse;
}

// Nửa đầu tách tại chỗ, nửa sau xếp các bộ phận đang hiện thành bảng (bodyViewer3d.js).
function setExplodeAmount(value) {
  explodeAmount = value;
  const percent = Math.round(value * 100);
  $('#anatomy-explode').value = String(percent);
  $('#anatomy-explode-val').textContent = `${percent}%`;
  $('#anatomy-explode-toggle').textContent = percent ? 'Ghép lại' : 'Tách hết';
  hideTooltip();
  if (!stage.viewer) return;
  // Bắt đầu tách thì bỏ dấu chọn, nếu không các lớp đang mờ quanh bộ phận vừa chọn sẽ mờ cả trong bảng.
  if (value && selectedKey) {
    selectedKey = null;
    viewer.mark({});
    paintExplore();
    updatePartCard(null);
  }
  viewer.setExplode(value, { table: true, wide: true });
  $('#anatomy-hint').textContent = hintText();
  $('#anatomy-stage').classList.toggle('is-table', viewer.inTable);
}

function setSkinOpacity(value) {
  skinOpacity = value;
  const percent = Math.round(value * 100);
  $('#anatomy-skin-opacity').value = String(percent);
  $('#anatomy-skin-opacity-val').textContent = `${percent}%`;
}

// reveal: bộ phận nằm sâu vừa được tìm; các lớp khác mờ đi để thấy nó, tới khi đổi lớp hoặc tìm bộ phận khác.
function paintExplore(reveal = null) {
  const shown = Object.keys(layerVisible).filter((key) => layerVisible[key]);
  const skinOn = layerVisible.skin && skinOpacity > 0;
  const skinSolid = skinOn && (skinOpacity > 0.98 || shown.length === 1);
  if (reveal) {
    const inner = shown.filter((key) => key !== 'skin');
    stage.viewer?.show({ ghost: Object.fromEntries(inner.map((key) => [key, REVEAL_GHOST])), extra: [reveal], pickGhost: true, prefer: [reveal] });
  } else {
    stage.viewer?.show({
      solid: shown.filter((key) => key !== 'skin' || skinSolid),
      ghost: skinOn && !skinSolid ? { skin: skinOpacity } : {},
    });
  }
  for (const cb of document.querySelectorAll('#anatomy-layers input[data-layer]')) cb.checked = layerVisible[cb.dataset.layer];
  for (const btn of document.querySelectorAll('#anatomy-layers button[data-solo]')) btn.classList.toggle('is-solo', soloSystem === btn.dataset.solo);
  for (const btn of document.querySelectorAll('.anatomy-preset-row .preset-pill')) btn.classList.toggle('active', activePreset === btn.dataset.layerPreset);
  const count = stage.viewer?.infos().filter((info) => layerVisible[info.systemKey] && (info.systemKey !== 'skin' || skinOn)).length;
  $('#anatomy-visible-count').textContent = count === undefined ? '' : `${count} bộ phận đang hiện`;
}

function updatePartCard(key) {
  const info = key ? viewer?.info(key) : null;
  $('#anatomy-part-vi').textContent = info ? info.viName : 'Chọn một bộ phận';
  $('#anatomy-part-en').textContent = info
    ? `Thuật ngữ quốc tế: ${info.enName}`
    : 'Chạm hoặc rê con trỏ lên bất kỳ bộ phận nào để xem tên tiếng Việt và phân lớp giải phẫu.';
  $('#anatomy-part-tags').innerHTML = info
    ? `<span class="chip">${escapeHtml(info.systemVi)}</span><span class="chip">${escapeHtml(info.groupVi || info.categoryVi)}</span>` : '';
  $('#anatomy-part-tags').hidden = !info;
  $('#anatomy-focus-btn').hidden = !info || !selectedKey;
}

// Ô tìm nằm dưới mô hình trên điện thoại: chọn kết quả xong thì đưa mô hình trở lại tầm mắt.
function revealStage() {
  const box = $('#anatomy-stage').getBoundingClientRect();
  const seen = Math.min(box.bottom, window.innerHeight) - Math.max(box.top, 0);
  if (seen < box.height * 0.8) {
    $('#anatomy-stage').scrollIntoView({ block: 'center', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
  }
}

function selectAndFocusPart(key) {
  const info = stage.viewer?.info(key);
  if (!info) return;
  if (!layerVisible[info.systemKey]) {
    soloSystem = null;
    activePreset = null;
    layerVisible[info.systemKey] = true;
    paintExplore();
  }
  selectedKey = key;
  if (viewer.inTable) setExplodeAmount(0);
  paintExplore();
  // Đang xem lát cắt: dời mặt cắt tới giữa bộ phận thay vì phóng camera tới nó.
  if (sliceOn) {
    viewer.mark({ [key]: 'select' });
    sliceView.select(key, { goTo: true });
    updatePartCard(key);
    return;
  }
  const { view, share } = viewer.bestView(key, FOCUS_MARGIN);
  if (share < MIN_VISIBLE) paintExplore(key);
  viewer.mark({ [key]: 'select' });
  viewer.focus([key], { view, margin: FOCUS_MARGIN });
  updatePartCard(key);
}

const onSearchInput = debounce((e) => {
  renderSearchResults(e.target.value);
  showSearchResults(e.target);
}, 140);

// Màn hẹp: ô tìm nằm sát đáy và bàn phím che thêm, nên kéo ô lên đầu để thấy kết quả ngay bên dưới.
function showSearchResults(input) {
  if (!stacked.matches || !input.value.trim()) return;
  const bottom = window.visualViewport ? window.visualViewport.offsetTop + window.visualViewport.height : window.innerHeight;
  if ($('#anatomy-search-results').getBoundingClientRect().bottom <= bottom) return;
  input.scrollIntoView({ block: 'start', behavior: reduceMotion.matches ? 'auto' : 'smooth' });
}

function renderSearchResults(rawQuery) {
  const box = $('#anatomy-search-results');
  if (!stage.viewer) return;
  const wanted = libs.vi.familiarName(rawQuery);
  const query = libs.vi.normalizeSearchText(wanted);
  if (!query) {
    box.innerHTML = '<p class="hint">Nhập tên tiếng Việt hoặc tiếng Anh để lọc và phóng tới bộ phận.</p>';
    return;
  }
  // Tên bắt đầu bằng từ khóa đứng trước: gõ "gan" thì Gan phải trên Cơ gân kheo, đúng cả dấu thì trên nữa ("thận" trước Thanh quản).
  // Sau đó đến tên có chứa từ khóa, cuối cùng là các cơ chỉ khớp theo tên nhóm.
  // Trọn từ đứng trước nữa: gõ "than" thì Thận trên Thanh quản.
  const typed = wanted.trim().toLowerCase().normalize('NFC');
  const exact = (text) => text.toLowerCase().normalize('NFC').includes(typed);
  const rank = (info) => {
    const name = libs.vi.normalizeSearchText(info.viName);
    const at = name.indexOf(query);
    return (at === 0 ? 0 : at > 0 ? 2 : 4) + (exact(info.viName) ? 0 : 1) + (` ${name} `.includes(` ${query} `) ? 0 : 0.5);
  };
  // Nhóm (Tim, Gan, Cột sống cổ...) cũng tìm được, chọn vào thì chỉ ra cả nhóm.
  // Nhóm trùng tên với bộ phận duy nhất của nó (Bàng quang) thì chỉ hiện nhóm.
  const names = new Set();
  const found = [...viewer.groupInfos(), ...viewer.infos()].filter((info) => {
    if (!info.searchHaystack.includes(query) || names.has(info.viName)) return false;
    names.add(info.viName);
    return true;
  });
  // Gõ có dấu thì "thận" không ra "thanh quản"; không có tên nào đúng dấu thì mới tìm bỏ dấu.
  const marked = typed.normalize('NFD') !== typed || typed.includes('đ');
  const strict = marked ? found.filter((info) => exact([info.viName, info.groupVi, info.systemVi, info.categoryVi].join(' | '))) : [];
  const matches = (strict.length ? strict : found)
    .sort((a, b) => rank(a) - rank(b) || a.viName.localeCompare(b.viName, 'vi')).slice(0, 12);
  const advice = searchAdvice(query, matches.some((info) => exact(info.viName)));
  box.innerHTML = advice + matches.map((info) => `
    <button type="button" class="anatomy-search-item" data-part-key="${escapeHtml(info.key)}">
      <span>${escapeHtml(info.viName)}</span>
      <small>${escapeHtml(info.systemVi)} · ${escapeHtml(info.enName)}</small>
    </button>`).join('') || advice || '<p class="hint">Không tìm thấy bộ phận khớp từ khóa này.</p>';
}

// Tìm bộ phận mà cơ thể đang xem không có: nói rõ lý do thay vì chỉ báo không thấy.
function searchAdvice(query, hasExact) {
  if (hasExact || query.length < 3) return '';
  const { ONLY_IN_SEX, NOT_IN_MODEL, partNames, normalizeSearchText } = libs.vi;
  const has = (name) => query.includes(normalizeSearchText(name));
  // Mới gõ "tuyến" thì chưa đoán là "tuyến vú".
  const hit = (name) => has(name) || (normalizeSearchText(name).startsWith(query) && name.includes(' ') === query.includes(' '));
  const missing = NOT_IN_MODEL.find(has);
  if (missing) return `<p class="hint">Mô hình 3D chưa có ${missing}.</p>`;
  const [other, label] = sex === 'male' ? ['female', 'nữ'] : ['male', 'nam'];
  const key = ONLY_IN_SEX[other].find((part) => partNames(part).some(hit));
  if (!key) return '';
  return `<p class="hint">${escapeHtml(partNames(key)[0])} chỉ có ở cơ thể ${label}.</p>
    <button type="button" class="btn btn-ghost" data-other-sex>Xem cơ thể ${label}</button>`;
}
