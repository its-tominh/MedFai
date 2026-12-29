// Trang Study: lộ trình học giải phẫu dạng sơ đồ nhánh, liên kết hai chiều với mô hình cơ thể 3D.
// Nội dung: /data/study-roadmap.json. Bài thuộc khoa nào: /data/study-departments.json. Ánh xạ node <-> mesh: /data/study-mesh-map.json. Nguyên ủy, bám tận, thần kinh và động tác từng cơ: /data/study-muscles.json. Chỗ bám và vai trò của dây chằng, sụn, bao khớp, dây thần kinh lớn: /data/study-joints.json. Các cặp dễ nhầm: /data/study-compare.json.
import { $, api, debounce, escapeHtml, showScreen, state, storage, toast, toastError } from './app.js';
import * as fx from './fx.js';
import { confirmDialog, dismissConfirm } from './createQuiz.js';
import { closeModelFocus, openModelFocus, refreshModelFocus, registerModelFocus, showModelFocusSide } from './modelFocus.js';
import { setPoster } from './modelFiles.js';
import { isLiteModel, loadLibrary, setModelQuality } from './modelQuality.js';
import { SYSTEM_META, SYSTEM_ORDER, isRestKey } from './anatomyVi.js';
import { searchDoc, searchLessons } from './studySearch.js';
import { PASS_SHARE, buildDeck, deckPassed, firstTry, isDeckDone, rateCard } from './studyCards.js';
import { setNameMask } from './studyLabels.js';
import { closeExamForm, examLessons, initExamCard, renderExamCard, startExamReview } from './studyExamCard.js';
import { QUESTIONS_PER_REVIEW } from './studyExam.js';
import { initMockCard, isMockRunning, leaveMock, pauseMock, resumeMock } from './studyMockCard.js';
import { MOCK_SIZES } from './studyMock.js';
import { closeStats, initStatsCard, renderStats } from './studyStatsCard.js';
import { addToLog, markWrong } from './studyStats.js';
import { isSoundOn, playSound, toggleSound } from './studySound.js';
import { dayText, lastReviewOf, memoryLabel, memoryOf, nextReview, regionOwners } from './studyMemory.js';
import { lessonQuizzes, muscleName, muscleQuizIds, quizById, shuffle } from './studyQuestions.js';
import { openWithTopic } from './createQuiz.js';

const PAGE_TITLE = 'Study — Lộ trình giải phẫu | MedFai';
const PROGRESS_KEY = 'qlv_study_progress';   // { [nodeId]: 'learning' | 'known' }; không có = chưa học
const LABELS_KEY = 'qlv_study_labels';       // true | false, mặc định bật
const STATUS_AT_KEY = 'qlv_study_status_at'; // { [nodeId]: thời điểm (ms) đổi trạng thái }, để đồng bộ hai máy biết lần nào sau
const REVIEW_KEY = 'qlv_study_review';       // { [nodeId]: { step, due, last } }: due = thời điểm (ms) cần ôn lại, last = lần trả lời gần nhất
const SEEN_KEY = 'qlv_study_seen';           // { [nodeId]: [mã câu đã trả lời đúng] }: lượt ôn sau hỏi câu khác trước
const LAST_KEY = 'qlv_study_last';           // id bài mở gần nhất
const MEMORY_KEY = 'qlv_study_memory';       // true khi đã mở hoặc đã bỏ qua gợi ý bản đồ trí nhớ
const GROUP_KEY = 'qlv_study_group';         // 'ward' | 'system' | 'map': xem theo khoa (mặc định), theo hệ cơ quan hay sơ đồ lộ trình
const NOTES_KEY = 'qlv_study_notes';         // { [nodeId]: { hard, text, at } }: đánh dấu bài khó và ghi chú riêng
const CARDS_KEY = 'qlv_study_cards';         // { ['names:' | 'facts:' + bộ phận]: mốc ms, âm là chưa nhớ }, lượt sau hỏi thẻ khác trước
const TODAY_KEY = 'qlv_study_today';         // { day: 'YYYY-MM-DD', count }: số câu và thẻ đã làm hôm nay
const WRONG_KEY = 'qlv_study_wrong';         // { ['bài:câu']: mốc ms }, âm là đang sai, dương là đã làm đúng lại
const LOG_KEY = 'qlv_study_log';             // { ['YYYY-MM-DD']: { n, right } }: số câu và thẻ mỗi ngày
const DAILY_GOAL = 10;
const RUN_MARKS = [3, 5, 10];                // đúng liên tiếp chừng này câu thì hiện lời khen
const GUIDE_CARDS = 5;
const GUIDE_QUESTIONS = 3;
const NOTE_MAX = 500;
const WARD_TEST_SIZE = 10;                   // số câu của một lượt "Kiểm tra khoa", "Kiểm tra hệ"
const MEMORY_HINT_FROM = 3;                  // có lịch ôn của chừng này bài mới gợi ý, để bản đồ không toàn màu xám
const LESSON_MINUTES = 5;
const REVIEW_SIZE = 10;
const ZONE_SIZE = 5;                         // số câu của một lượt "Ôn vùng này"
const REVIEW_ALL_MAX = 20;                   // "Ôn hết" hỏi nhiều nhất chừng này bài một lượt
const PER_LESSON = 5;                        // số câu nhiều nhất cho một bài trong một lượt ôn chung
const PARTS_OPEN = 8;                        // bài có nhiều bộ phận hơn thì danh sách thu gọn sẵn
const PART_HITS = 8;
const STATUS = { none: 'Chưa học', learning: 'Đang học', known: 'Đã nắm' };
const narrow = window.matchMedia('(max-width: 920px)');    // panel chi tiết thành ngăn kéo từ dưới lên
const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
const singleColumn = window.matchMedia('(max-width: 640px)');

const noFilter = () => ({ query: '', level: 'all', stage: 'all', status: 'all' });

let roadmap = null;            // { levels, stages } sau lần tải đầu
let meshMap = null;            // { [nodeId]: { layers, meshes, view, sex? } }
// Hai cách xếp dạng danh sách, cùng cấu trúc khối -> nhóm (khoa hoặc hệ) -> id bài. Một bài có thể thuộc nhiều khoa, tiến độ dùng chung.
let lists = {};                // { ward: { unit, blocks, groups }, system: ... }; groups: id nhóm -> nhóm
let groupBy = 'ward';
let wardId = null;             // khoa hoặc hệ đang mở, null = danh sách
let lessons = new Map();       // id -> { ...bài học, stage }
const searchDocs = new Map();    // id -> chữ để tìm bài
let nodeByMesh = new Map();    // khóa mesh -> id bài cụ thể nhất
let muscles = {};              // { [cơ, không kèm bên]: { group, origin, insertion, nerve, action } }
let joints = {};               // { [dây chằng, sụn, bao khớp hoặc dây thần kinh, không kèm bên]: { place, role?, source } }
let progress = {};
let reviews = {};
let seen = {};
// Lượt ôn: { items: [{ id, qid, quiz, order, choice, again? }], at, lesson?, zone?, repeat?, memory? }
// lesson: làm thêm câu hỏi của một bài; zone: ôn một vùng trên bản đồ; repeat: câu sai được hỏi lại cuối lượt tới khi đúng.
let review = null;
let paused = null;             // lượt ôn đang dở khi mở một bài từ lượt đó, để quay lại làm tiếp
let tab = 'summary';           // tab đang mở trong bài học
let cards = null;              // lượt thẻ ghi nhớ đang làm (studyCards.js), của bài selectedId
let pairs = [];                // các cặp dễ nhầm (/data/study-compare.json)
let compare = null;            // đang so sánh: { pair, side: 'a' | 'b' | null, quiz: { items, at, choice } | null }
let guide = null;              // học có dẫn dắt: { steps, at }, của bài selectedId
let run = 0;                   // số câu đúng liên tiếp
let notes = {};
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
let wanted = null;             // thứ mèo bác sĩ yêu cầu mở: { id, base?, pair?, model? }, chờ nội dung và mô hình 3D tải xong
let answered = null;           // câu tự kiểm tra vừa trả lời trong bài: { id, quiz, choice }, để hỏi mèo bác sĩ

// ---------- Nút Quay lại của điện thoại ----------

// Quay lại phải đóng thứ đang mở (bài, khoa, bài thi) chứ không rời Study ngay.
// Màn hẹp: bài học là ngăn kéo che gần hết trang nên cũng là một lớp. Mỗi lớp đang mở (khoa, bài, rồi thẻ nhớ, học từng bước hay so sánh trong bài) là một bước lịch sử mang studyOpen = 1, 2.
// Bước phải được thêm ngay lúc chạm: Chrome bỏ qua bước thêm vào khi người dùng chưa chạm gì.
const FOCUS_SETTLE_MS = 400;
let backDepth = 0;         // số lớp mà lịch sử đang giữ
let goingBack = false;     // đang chờ popstate do chính history.go() ở đây

function lessonDepth() {
  if (!narrow.matches || $('#study-detail').hidden) return 0;
  return cards || guide || compare || review?.lesson ? 2 : 1;
}

// Dưới cùng là khoa hoặc hệ đang mở (màn rộng cũng vậy), rồi tới bài học, trên cùng là bài thi thử đang làm.
const openDepth = () => (openedWard() ? 1 : 0) + lessonDepth() + (isMockRunning() ? 1 : 0);

// Đang thi mà lỡ chạm Quay lại: hỏi trước, chưa trả lời thì vẫn ở trong bài thi.
let askingLeave = false;
async function askLeaveMock() {
  askingLeave = true;
  const ok = await confirmDialog({
    title: 'Rời bài thi thử?',
    body: 'Các câu đã làm được giữ lại nhưng đồng hồ vẫn chạy. Muốn làm tiếp, bạn bấm "Thi thử".',
    confirmLabel: 'Rời bài thi',
  });
  askingLeave = false;
  if (ok && active) pauseMock();
}

function closeTopLayer() {
  if (askingLeave) dismissConfirm();
  else if (isMockRunning()) askLeaveMock();
  else if (lessonDepth()) closeLesson();
  else if (isFiltering()) clearFilter();   // đang tìm hay lọc trong một khoa: bỏ lọc trước, chưa rời khoa
  else closeWard();
  syncBackEntry();
}

function syncBackEntry() {
  // Đang phóng to mô hình thì bước trên cùng thuộc về modelFocus.js, chờ nó đóng.
  // Khung chat đang mở cũng vậy.
  if (!active || goingBack || history.state?.modelFocus || history.state?.chatOpen) return;
  const depth = openDepth();
  let marked = history.state?.studyOpen || 0;
  while (marked < depth) {
    marked += 1;
    history.pushState({ ...history.state, studyOpen: marked }, '', location.href);
  }
  if (marked > depth) {
    goingBack = true;
    history.go(depth - marked);
  }
  backDepth = depth;
}

function onPopState(e) {
  if (goingBack) {
    goingBack = false;
    e.stopImmediatePropagation();
    syncBackEntry();
    return;
  }
  const depth = e.state?.studyOpen || 0;
  const closing = active && depth < backDepth && !e.state?.modelFocus && e.state?.screen === 'study' && openDepth() > depth;
  backDepth = depth;
  if (!closing) return;
  e.stopImmediatePropagation();
  closeTopLayer();
}

export function init() {
  window.addEventListener('popstate', onPopState);
  document.addEventListener('qlv:chat-closed', syncBackEntry);
  document.addEventListener('qlv:model-focus', (e) => { if (!e.detail.open) setTimeout(syncBackEntry, FOCUS_SETTLE_MS); });
  // Tiến độ từ tài khoản vừa về: nạp lại, nếu không lần lưu sau sẽ ghi đè bằng bản cũ trong bộ nhớ.
  document.addEventListener('qlv:progress-synced', () => {
    if (!active) return;
    loadProgress();
    syncProgress();
    const note = $('#study-note');
    if (note && note !== document.activeElement) note.value = notes[selectedId]?.text || '';
    $('#study-detail [data-hard-toggle]')?.setAttribute('aria-pressed', String(Boolean(notes[selectedId]?.hard)));
    if (mode === 'memory' && !review) showOnBody({ keepCamera: true });
  });
  initExamCard({
    today, statusOf, learnedToday: (ids) => learnedToday().filter((id) => ids.includes(id)).length,
    ward: () => lists.ward, lessons: () => lessons, reviewOf: (id) => reviews[id],
    openLesson: (id) => openLesson(id, { scrollToNode: true }),
    startReview: (ids) => openReview({ items: roundOf(ids, ids.length * QUESTIONS_PER_REVIEW), at: 0, repeat: true, exam: true }),
    onChange: renderProgress,
  });
  const reviewItems = (items) => {
    openReview({ items: items.map((it) => ({ id: it.id, qid: it.qid, quiz: it.quiz, order: shuffledOrder(it.quiz), choice: null })), at: 0, repeat: true });
    $('#study-side').scrollIntoView({ block: 'start' });
  };
  const quizOf = (id, qid) => quizById(lessons.get(id), muscles, qid);
  const source = (quiz) => sourceText(quiz.source, 'Nguồn');
  initStatsCard({
    today, isDue, quizOf, source, review: reviewItems,
    log: () => storage.get(LOG_KEY) || {}, wrong: () => storage.get(WRONG_KEY) || {},
    ward: () => lists.ward, lessons: () => lessons,
    firmCount: () => [...lessons.keys()].filter((id) => memoryOf(reviews[id]).startsWith('good')).length,
    openWard: (id) => {
      groupBy = 'ward';
      wardId = null;   // có thể đang mở một hệ, vốn không có trong danh sách khoa
      storage.set(GROUP_KEY, groupBy);
      clearFilter();
      openWard(id);
    },
  });
  initMockCard({
    ward: () => lists.ward, lessons: () => lessons,
    scope: () => { const exam = storage.get('qlv_study_exam'); return exam?.date >= today() ? exam.groups : []; },
    count: countQuestions, pick: (id) => pickIds(id, Math.max(...MOCK_SIZES)).map((qid) => ({ id, qid })), toItem, quizOf, source, review: reviewItems,
    record: (items) => {
      items.forEach((it) => recordAnswer(it.id, it.choice === it.quiz.answer, it.qid));
      countToday(items.length, items.filter((it) => it.choice === it.quiz.answer).length);
    },
    openLesson: (id) => openLesson(id, { scrollToNode: true }),
    onClose: () => showOnBody(),
    onView: syncBackEntry,
  });
  $('#study-search').addEventListener('input', onSearch);
  $('#study-levels').addEventListener('click', (e) => pickFilter(e, 'level'));
  $('#study-stages').addEventListener('click', (e) => pickFilter(e, 'stage'));
  $('#study-groups').addEventListener('change', (e) => {
    storage.set(GROUP_KEY, e.target.value);
    groupBy = e.target.value;
    wardId = null;
    clearFilter();
    openFilters(groupBy === 'map');
  });
  $('#study-filter-btn').addEventListener('click', () => openFilters($('#study-filters').hidden));
  $('#study-continue').addEventListener('click', () => {
    const next = nextLesson();
    if (!next) return;
    // Mở luôn khoa chứa bài để thấy các bài kế tiếp, trừ khi người học đang xem một khoa hay đang lọc.
    if (!openedWard() && !isFiltering()) {
      const home = [...(lists[groupBy]?.groups.values() ?? [])].find((group) => group.lessons.includes(next));
      if (home) {
        wardId = home.id;
        renderMap();
      }
    }
    openLesson(next, { scrollToNode: true });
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
  $('#study-tool-box').addEventListener('click', closeTools);
  singleColumn.addEventListener('change', placeTools);
  placeTools();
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
  $('#study-sound').addEventListener('click', () => { toggleSound(); syncSound(); });
  $('#study-detail').addEventListener('input', (e) => {
    if (e.target.id === 'study-note') saveNote(selectedId, { text: e.target.value.trim() });
  });
  $('#study-detail').addEventListener('keydown', onTabKey);
  registerModelFocus('study', {
    frame: '#study-side', main: '.study-stage-panel', stage: '#study-stage', sides: '#study-detail',
    title: () => lessons.get(selectedId)?.title || (review ? 'Lượt ôn tập' : mode === 'memory' ? 'Bản đồ trí nhớ' : 'Cơ thể người'),
    sideLabel: () => (review ? 'Câu hỏi' : cards ? 'Thẻ' : compare ? 'So sánh' : 'Bài học'),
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
  notes = storage.get(NOTES_KEY) || {};
}

export function enter(opts = {}) {
  document.title = PAGE_TITLE;
  if (opts.sameScreen && active) return;
  active = true;
  session += 1;
  run = 0;
  syncSound();
  pendingLesson = opts.lesson || null;
  groupBy = ['system', 'map'].includes(storage.get(GROUP_KEY)) ? storage.get(GROUP_KEY) : 'ward';
  openFilters(groupBy === 'map');   // các nút lọc trạng thái cũng là chú giải màu của sơ đồ
  loadProgress();
  if (opts.memory) {
    leaveReview();
    selectedId = null;
    storage.set(MEMORY_KEY, true);
  }
  mode = opts.memory || (review && mode === 'memory') ? 'memory' : 'body';
  apart = 0;
  apartOpen = false;
  escListener = (e) => {
    if (e.key !== 'Escape' || !(selectedId || review)) return;
    closeLesson();
    if (!selectedId) document.activeElement?.scrollIntoView({ block: 'nearest' });
  };
  document.addEventListener('keydown', escListener);
  mapObserver = new ResizeObserver(scheduleLines);
  mapObserver.observe($('#study-map'));
  start();
}

export function leave() {
  closeModelFocus({ instant: true });
  fx.clearFx();
  closeExamForm();
  if (askingLeave) dismissConfirm();
  active = false;   // trước khi dọn các lớp đang mở, để chúng không đụng vào lịch sử của màn sắp mở
  leaveMock();
  closeStats();
  dropCards();
  guide = null;
  compare = null;
  wanted = null;
  backDepth = 0;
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
      const [content, mapping, muscleFacts, hospital, compares, jointFacts] = await Promise.all(
        ['study-roadmap', 'study-mesh-map', 'study-muscles', 'study-departments', 'study-compare', 'study-joints'].map((name) => api(`/data/${name}.json`)));
      muscles = muscleFacts;
      pairs = compares;
      joints = jointFacts;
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
  if (wanted) openWanted();
  else if (pendingLesson) openLesson(pendingLesson, { scrollToNode: true });
  else resumeMock();
  pendingLesson = null;
  startViewer();
}

// ---------- Mèo bác sĩ (companionChat.js) ----------

// Mở bài từ khung chat, dù đang ở màn nào. base: bộ phận (khóa không kèm bên). pair: cặp dễ nhầm. model: màn hẹp thì đưa cả mô hình lên cạnh bài.
export function openFromChat(id, { base, pair, model } = {}) {
  wanted = { id, base, pair, model };
  if (active && roadmap) openWanted();
  else if (state.current !== 'study') showScreen('study', { lesson: id });   // đang ở Study mà nội dung chưa tải xong thì start() mở
}

function openWanted() {
  const { id, pair } = wanted;
  openLesson(id, { scrollToNode: true });
  if (pair) startCompare(pair);
}

// Phần cần mô hình 3D, gọi mỗi khi mô hình vừa hiện xong.
function showWanted() {
  if (!wanted || !viewerReady) return;
  const { id, base, model } = wanted;
  wanted = null;
  if (selectedId !== id) return;
  if (base && part?.base !== base && partsOf(meshMap[id].meshes).some((p) => p.base === base)) {
    pickTab('parts');
    selectPart(base);
    showPartCard();
  }
  if (model) showBesideModel();
}

const quizText = ({ quiz, choice }) => [`Câu hỏi: ${quiz.question}`, `Lựa chọn: ${quiz.options.join('; ')}`, `Đáp án đúng: ${quiz.options[quiz.answer]}`,
  `Người học chọn: ${quiz.options[choice]}`, `Giải thích: ${quiz.explain}`].join('\n');

// Thứ người học đang xem. Câu chưa trả lời hoặc thẻ còn úp thì không gửi, để mèo không thành chỗ xem đáp án.
export function chatContext() {
  if (!active || cards || compare?.quiz) return null;
  if (review) {
    const item = review.items[review.at];
    return item && item.choice !== null
      ? { kind: 'question', wrong: item.choice !== item.quiz.answer, label: 'câu vừa làm', topic: lessons.get(item.id).title, text: quizText(item) }
      : null;
  }
  const lesson = lessons.get(selectedId);
  if (!lesson || mode === 'memory') return null;
  if (answered?.id === selectedId) {
    return { kind: 'question', wrong: answered.choice !== answered.quiz.answer, label: 'câu vừa làm', topic: lesson.title, text: `${quizText(answered)}\n\nBài: ${lesson.title}\n${lesson.overview}` };
  }
  const chosen = part && partsOf().find((p) => p.base === part.base);
  const facts = chosen && (muscles[chosen.base] || joints[chosen.base]);
  const text = [`Bài: ${lesson.title}`, lesson.overview, lesson.location, lesson.function, `Lâm sàng: ${lesson.clinical}`];
  if (chosen) text.unshift(`Bộ phận đang chọn: ${chosen.name}`, ...(facts ? [...FACT_ROWS, ...JOINT_ROWS].filter(([f]) => facts[f]).map(([f, label]) => `${label}: ${facts[f]}`) : []));
  return { kind: 'lesson', label: chosen?.name || lesson.title, topic: chosen?.name || lesson.title, text: text.join('\n') };
}

function indexData(content, nodes) {
  roadmap = content;
  meshMap = nodes;
  lessons = new Map();
  searchDocs.clear();
  nodeByMesh = new Map();
  for (const stage of content.stages) {
    for (const lesson of [stage, ...stage.topics]) {
      lessons.set(lesson.id, { ...lesson, stage });
      searchDocs.set(lesson.id, searchDoc([lesson.title, lesson.latin, ...lesson.keywords],
        [stage.short, lesson.overview, lesson.location, lesson.function, lesson.clinical, ...lesson.landmarks]));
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
  const isNew = status === 'known' && statusOf(id) !== 'known';
  if (status === 'none') delete progress[id];
  else progress[id] = status;
  storage.set(STATUS_AT_KEY, { ...storage.get(STATUS_AT_KEY), [id]: Date.now() });
  storage.set(PROGRESS_KEY, progress);
  syncProgress();
  if (isNew && active) cheerKnown(id);
}

// Vừa nắm một bài: chấm trạng thái nảy lên; nắm hết một khoa hoặc hệ thì có kim tuyến.
function cheerKnown(id) {
  const mark = $('.study-node-mark', nodeEl(id) || document.createElement('i'));
  mark?.animate(calm.matches ? [] : [{ transform: 'scale(0.4)' }, { transform: 'scale(1.7)' }, { transform: 'none' }], { duration: 520, easing: 'ease-out' });
  const full = ['ward', 'system'].flatMap((name) => [...lists[name].groups.values()].map((g) => ({ ...g, unit: lists[name].unit })))
    .find((g) => g.lessons.includes(id) && g.lessons.every((l) => statusOf(l) === 'known'));
  playSound(full ? 'done' : 'right');
  if (!full) return;
  fx.confettiRain();
  toast(`Bạn đã nắm hết các bài trong ${full.unit === 'khoa' ? 'khoa ' : ''}${full.title}.`);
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
  const exam = examLessons().find((id) => statusOf(id) !== 'known');
  if (exam) return exam;
  const ids = [...lessons.keys()];
  const from = Math.max(0, ids.indexOf(storage.get(LAST_KEY)));
  return [...ids.slice(from), ...ids.slice(0, from)].find((id) => statusOf(id) !== 'known') || ids[from];
}

const isDue = (id) => reviews[id]?.due <= Date.now();

// ---------- Mục tiêu hôm nay, chuỗi câu đúng, ghi chú ----------

const today = () => new Date().toLocaleDateString('sv');
const doneToday = () => { const t = storage.get(TODAY_KEY); return t?.day === today() ? t.count : 0; };

// Mỗi câu trả lời hoặc thẻ đã tự chấm tính một lần, đúng hay sai đều tính: mục tiêu là đều đặn, không phải điểm.
function countToday(added, right) {
  if (!added) return;
  storage.set(LOG_KEY, addToLog(storage.get(LOG_KEY) || {}, today(), added, right));
  renderStats();
  const before = doneToday();
  const count = before + added;
  storage.set(TODAY_KEY, { day: today(), count });
  renderToday(count);
  if (before >= DAILY_GOAL || count < DAILY_GOAL) return;
  toast(`Xong mục tiêu hôm nay: ${DAILY_GOAL} câu.`);
  fx.confettiRain({ durationMs: 1600 });
}

function renderToday(fresh = 0) {
  const count = doneToday();
  $('#study-today-text').textContent = count >= DAILY_GOAL ? `Hôm nay: xong ${count} câu, đạt mục tiêu` : `Hôm nay: ${count}/${DAILY_GOAL} câu`;
  $('#study-today-dots').innerHTML = Array.from({ length: DAILY_GOAL }, (_, i) =>
    `<i class="${i < count ? 'is-on' : ''}${i + 1 === fresh ? ' is-new' : ''}"></i>`).join('');
}

function learnedToday() {
  const startOfDay = new Date().setHours(0, 0, 0, 0);
  return Object.entries(storage.get(STATUS_AT_KEY) || {}).filter(([id, at]) => at >= startOfDay && lessons.has(id) && statusOf(id) === 'known').map(([id]) => id);
}

// Kế hoạch hôm nay suy ra từ dữ liệu đang có, nên không bao giờ lệch với tiến độ thật.
function renderPlan(due) {
  const learned = learnedToday().length;
  const minutes = Math.max(1, Math.round(Math.max(due, REVIEW_SIZE) / 3));
  const plan = [
    [!due, due ? `Ôn ${due} bài đến hạn, khoảng ${minutes} phút` : 'Đã ôn hết bài đến hạn', Object.keys(reviews).length > 0],
    [learned > 0, learned ? `Đã nắm ${learned} bài hôm nay` : `Học bài ${lessons.get(nextLesson()).title}, khoảng ${LESSON_MINUTES} phút`, true],
    [storage.get('qlv_shift')?.last === today(), 'Trực một ca, khoảng 5 phút', true],
  ].filter(([, , wanted]) => wanted);
  $('#study-review-hint').innerHTML = plan.map(([done, text]) =>
    `<li class="${done ? 'is-done' : ''}">${escapeHtml(text)}${done ? '<span class="visually-hidden"> (xong)</span>' : ''}</li>`).join('');
}

// Phản hồi tức thì cho mọi câu trả lời ở Study.
function cheerAnswer(correct, originEl) {
  run = correct ? run + 1 : 0;
  playSound(correct ? 'right' : 'wrong', run);
  if (originEl && RUN_MARKS.includes(run)) fx.floatText(`${run} câu đúng liên tiếp!`, originEl);
  countToday(1, Number(correct));
}

function saveNote(id, change) {
  // Xoá trắng vẫn giữ dòng kèm mốc giờ, để máy khác biết là đã xoá.
  notes[id] = { hard: false, text: '', ...notes[id], ...change, at: Date.now() };
  storage.set(NOTES_KEY, notes);
}

function syncSound() {
  const on = isSoundOn();
  const btn = $('#study-sound');
  btn.setAttribute('aria-pressed', String(on));
  btn.textContent = on ? 'Âm thanh: bật' : 'Âm thanh: tắt';
}

// again: hỏi lại ngay trong cùng lượt, trả lời đúng lúc này chưa đủ để xoá khỏi sổ câu sai.
function recordAnswer(id, correct, qid, again = false) {
  if (qid !== undefined) markSeen(id, qid, correct);
  if (qid !== undefined && !(again && correct)) storage.set(WRONG_KEY, markWrong(storage.get(WRONG_KEY) || {}, id, qid, correct));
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

// Câu kiểm tra nhanh trong khung chat của mèo bác sĩ tính như câu làm trong Study: lịch ôn, sổ câu sai, số câu hôm nay.
export function recordChatAnswer(id, correct, qid, originEl) {
  loadProgress();
  recordAnswer(id, correct, qid);
  cheerAnswer(correct, originEl);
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
  // Có bài đến hạn thì ôn trước rồi mới học bài mới: nút nên bấm là nút đỏ.
  button.classList.toggle('btn-primary', due > 0);
  button.classList.toggle('btn-ghost', !due);
  $('#study-continue').classList.toggle('btn-primary', !due);
  $('#study-continue').classList.toggle('btn-ghost', due > 0);
  $('.study-hero').classList.toggle('is-started', known + learning > 0);
  // Đang học dở mà nút hiện ra thì hàng nút xuống dòng, đẩy bài đang đọc đi: đợi đóng bài rồi mới hiện.
  const stats = $('#study-stats-open');
  stats.hidden = (stats.hidden && Boolean(selectedId || review)) || !Object.keys(reviews).length && !storage.get(LOG_KEY);
  renderPlan(due);
  renderToday();
  renderExamCard();
  renderStats();
  renderMemoryBar();
}

function renderFilters() {
  for (const input of document.querySelectorAll('#study-groups input')) input.checked = input.value === groupBy;
  $('#study-stages').hidden = groupBy !== 'map';
  const pills = (name, items) => items.map(([value, label]) =>
    `<button type="button" class="preset-pill" data-value="${escapeHtml(value)}" aria-pressed="${filter[name] === value}">${escapeHtml(label)}</button>`).join('');
  $('#study-levels').innerHTML = pills('level', [['all', 'Mọi mức độ'], ...Object.entries(roadmap.levels)]);
  const states = [['all', 'Mọi trạng thái'], ...Object.entries(STATUS), ['due', 'Cần ôn'], ['hard', 'Bài khó']];
  $('#study-statuses').innerHTML = states.map(([value, label]) =>
    `<button type="button" class="preset-pill" data-value="${value}" aria-pressed="${filter.status === value}">${value === 'all' ? '' : `<span data-status="${value}" aria-hidden="true"></span>`}${label}</button>`).join('');
  $('#study-stages').innerHTML = pills('stage', [['all', 'Tất cả chủ đề'], ...roadmap.stages.map((s) => [s.id, s.short])]);
}

function openFilters(open) {
  $('#study-filters').hidden = !open;
  $('#study-filter-btn').setAttribute('aria-expanded', String(open));
}

// Bộ lọc đang ẩn vẫn phải cho biết có mục nào đang lọc; số bài chỉ cần khi danh sách bị thu hẹp.
function showCount(shown) {
  const active = ['level', 'stage', 'status'].filter((name) => filter[name] !== 'all').length;
  $('#study-filter-btn').textContent = active ? `Bộ lọc (${active})` : 'Bộ lọc';
  $('#study-result-count').textContent = active || filter.query ? `${shown} bài khớp` : '';
}

function pickFilter(e, name) {
  const btn = e.target.closest('[data-value]');
  if (!btn) return;
  filter[name] = btn.dataset.value;
  for (const pill of e.currentTarget.children) pill.setAttribute('aria-pressed', String(pill === btn));
  renderMap();
}

const onSearch = debounce(() => {
  filter.query = $('#study-search').value.trim();
  if (roadmap) renderMap();
}, 150);

function clearFilter() {
  filter = noFilter();
  $('#study-search').value = '';
  renderFilters();
  renderMap();
}

const matches = ({ id }, hits) => {
  const lesson = lessons.get(id);
  return (filter.level === 'all' || lesson.level === filter.level)
    && (filter.stage === 'all' || lesson.stage.id === filter.stage)
    && (filter.status === 'all' || (filter.status === 'due' ? isDue(id) : filter.status === 'hard' ? Boolean(notes[id]?.hard) : statusOf(id) === filter.status))
    && (!hits || hits.has(id));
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
  playSound('open');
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
function wardListHtml(hits) {
  if (!isFiltering()) {
    return { shown: lessons.size, html: lists[groupBy].blocks.map((block) => `<section class="study-ward-block" aria-labelledby="study-block-${block.id}">
      <h2 id="study-block-${block.id}">${escapeHtml(block.title)}</h2>
      <div class="study-ward-grid">${block.departments.map((ward) => `<button type="button" class="study-ward" data-ward="${escapeHtml(ward.id)}">
        <b>${escapeHtml(ward.title)}</b><span class="study-ward-about">${escapeHtml(ward.about)}</span>${wardProgressHtml(ward)}</button>`).join('')}</div>
    </section>`).join('') };
  }
  // Tìm theo chữ thì bài đúng tên lên trước, bài chỉ nhắc tới xuống dưới.
  if (hits) {
    const found = [...lessons.keys()].filter((id) => matches({ id }, hits));
    const main = found.filter((id) => hits.get(id) === 'main');
    const more = found.filter((id) => hits.get(id) === 'more');
    const block = (title, ids) => (ids.length ? `<section class="study-ward-block"><h2>${title}</h2>${wardNodes(ids)}</section>` : '');
    return { shown: found.length, html: block('Đúng chủ đề', main) + block(main.length ? 'Có nhắc tới' : 'Bài có nhắc tới', more) };
  }
  const listed = new Set();
  const html = [...lists[groupBy].groups.values()].map((ward) => {
    const ids = ward.lessons.filter((id) => !listed.has(id) && matches({ id }, hits));
    ids.forEach((id) => listed.add(id));
    return ids.length ? `<section class="study-ward-block"><h2>${escapeHtml(ward.title)}</h2>${wardNodes(ids)}</section>` : '';
  }).join('');
  return { shown: listed.size, html };
}

function wardHtml(ward, hits) {
  const { unit } = lists[groupBy];
  const ids = ward.lessons.filter((id) => matches({ id }, hits));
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
  const hits = searchLessons(filter.query, searchDocs);
  // Đang mở một khoa mà gõ tìm thì vẫn tìm trong mọi khoa, xoá ô tìm là quay lại khoa đó.
  const { shown, html } = wardId && !hits ? wardHtml(openedWard(), hits) : wardListHtml(hits);
  $('#study-map').innerHTML = html || NO_MATCH;
  showCount(shown);
  document.querySelectorAll('#study-map [data-node]').forEach(syncNode);
  document.querySelectorAll('#study-map [data-ward-progress]').forEach(syncWard);
  renderPartHits();
}

// ---------- Xem theo sơ đồ lộ trình ----------

function renderMap() {
  syncBackEntry();
  if (groupBy !== 'map') {
    renderWards();
    return;
  }
  let shown = 0;
  const hits = searchLessons(filter.query, searchDocs);
  const html = roadmap.stages.map((stage, i) => {
    const topics = stage.topics.filter((t) => matches(t, hits));
    const stageMatches = matches(stage, hits);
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
  showCount(shown);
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
  el.toggleAttribute('data-hard', Boolean(notes[el.dataset.node]?.hard));
  const memory = shownMemory(el.dataset.node);
  el.dataset.mem = memory;
  $('[data-mem-text]', el).textContent = memory === 'none' ? '' : memoryLabel(memory);
  $('[data-status-text]', el).textContent = STATUS[status] + (isDue(el.dataset.node) ? ', cần ôn lại' : '') + (notes[el.dataset.node]?.hard ? ', bài khó' : '');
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
  const byKeyboard = usingKeyboard();
  leaveReview();
  selectedId = id;
  answered = null;
  if (wanted?.id !== id) wanted = null;
  setMode('body');
  tab = pickedPart ? 'parts' : 'summary';
  part = pickedPart;
  storage.set(LAST_KEY, id);
  renderDetail();
  document.querySelectorAll('#study-map [data-node]').forEach(syncNode);
  if (scrollToNode && !narrow.matches) nodeEl(id)?.scrollIntoView({ block: 'center' });
  bringDetailIntoView();
  if (narrow.matches || byKeyboard) $('#study-detail-title').focus({ preventScroll: true });
  showOnBody({ keepCamera: Boolean(part && !part.isolate) });
  showPartCard();
}

// Vừa chọn một bộ phận cụ thể: đưa phần thông tin của nó vào tầm mắt trong khung bài học.
function showPartCard() {
  if (!part || !$('#study-parts .study-part-card:not([hidden])')) return;
  const box = $('#study-detail');
  box.scrollTop += $('#study-parts').getBoundingClientRect().top - box.getBoundingClientRect().top - 8;
}

// Bấm "Bắt đầu học", "Ôn tập" ở đầu trang: bài mở bên dưới mép màn hình, không cuộn tới thì như chưa có gì xảy ra.
function bringDetailIntoView() {
  if (narrow.matches) return;   // ngăn kéo luôn nằm trong màn hình
  if ($('#study-detail').getBoundingClientRect().top < innerHeight * 0.75) return;
  $('.study-layout').scrollIntoView({ block: 'start', behavior: calm.matches ? 'auto' : 'smooth' });
}

// Mở bài bằng bàn phím thì đưa tiêu điểm vào bài, không phải Tab qua hết danh sách. Bấm chuột thì để yên.
const usingKeyboard = () => Boolean(document.activeElement?.matches('#study-map :focus-visible, #study-search:focus-visible'));

// Lượt ôn chung đang dở thì cất lại để làm tiếp sau.
function leaveReview() {
  dropCards();
  dropGuide();
  compare = null;
  if (review && !review.lesson && review.at < review.items.length) paused = review;
  review = null;
  held = null;
}

function closeLesson() {
  if (cards || guide || compare) {
    // Về đúng tab có nút vừa bấm.
    const back = guide ? 'summary' : compare ? 'parts' : 'test';
    openLesson(selectedId);
    pickTab(back);
    $(`#study-tab-${back}`).focus({ preventScroll: true });
    return;
  }
  // Đang làm thêm câu hỏi của một bài thì quay về bài đó.
  if (review?.lesson) {
    openLesson(review.lesson);
    pickTab('test');
    $('#study-tab-test').focus({ preventScroll: true });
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
  // Ngăn kéo trên màn hình hẹp che trang phía sau, nên đóng lại thì luôn về đúng bài vừa mở.
  const hadFocus = narrow.matches || $('#study-detail').contains(document.activeElement);
  selectedId = null;
  part = null;
  review = null;
  held = null;
  renderDetail();
  renderProgress();
  // Đang lọc theo trạng thái thì bài vừa đổi trạng thái có thể không còn khớp bộ lọc.
  if (filter.status === 'all') document.querySelectorAll('#study-map [data-node]').forEach(syncNode);
  else renderMap();
  if (hadFocus) (nodeEl(id) || $('#study-review')).focus({ preventScroll: true });
  showOnBody();
}

const nodeEl = (id) => $(`#study-map [data-node="${id}"]`);

// "Bài trước", "Bài tiếp" đi theo khoa hoặc hệ đang mở, rồi tới phạm vi thi, không thì theo cả lộ trình.
const orderAround = (id) => [openedWard()?.lessons || [], examLessons()].find((ids) => ids.includes(id)) || [...lessons.keys()];

function renderDetail() {
  const box = $('#study-detail');
  const lesson = lessons.get(selectedId);
  $('#study-side').classList.toggle('has-detail', Boolean(lesson || review));
  box.hidden = !lesson && !review;
  box.classList.remove('is-short');
  renderMemoryBar();
  renderApart();
  refreshModelFocus();
  syncBackEntry();
  if (review) {
    renderReview();
    return;
  }
  if (cards) {
    renderCards();
    return;
  }
  if (compare) {
    renderCompare();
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
  if (guide) {
    renderGuide(lesson);
    return;
  }
  const order = orderAround(lesson.id);
  const at = order.indexOf(lesson.id);
  const step = (id, label) => (id ? `<button type="button" class="btn btn-ghost btn-small" data-open="${escapeHtml(id)}">${label}</button>` : '');
  const status = statusOf(lesson.id);
  box.innerHTML = `
    <div class="study-detail-head">
      <div class="study-detail-tags"><span class="chip">${escapeHtml(lesson.stage.short)}</span><span class="chip">${escapeHtml(roadmap.levels[lesson.level])}</span>${lesson.review ? '<span class="chip">Chờ giảng viên duyệt</span>' : ''}</div>
      <button type="button" class="preset-pill study-hard" data-hard-toggle aria-pressed="${Boolean(notes[lesson.id]?.hard)}">Bài khó</button>
      <button type="button" class="btn btn-ghost btn-small study-close" data-close>Đóng</button>
    </div>
    <h2 class="panel-title" id="study-detail-title" tabindex="-1">${escapeHtml(lesson.title)}</h2>
    <p class="hint study-latin">(${escapeHtml(lesson.latin)})</p>
    <div class="kb-modes study-status" role="radiogroup" aria-label="Trạng thái học">
      ${Object.entries(STATUS).map(([value, label]) => `<label class="kb-mode"><input type="radio" name="study-status" value="${value}"${value === status ? ' checked' : ''}> ${label}</label>`).join('')}
    </div>
    ${resumeHtml()}
    <button type="button" class="btn btn-ghost btn-small study-to-model" data-to-model>Xem trên mô hình 3D</button>
    <div class="study-tabs" role="tablist" aria-label="Nội dung bài học">${Object.entries(TABS).map(([name, label]) =>
    `<button type="button" role="tab" id="study-tab-${name}" data-tab="${name}" aria-controls="study-panel-${name}"${name === 'parts' && !meshMap[lesson.id].meshes.length ? ' hidden' : ''}>${label}</button>`).join('')}</div>
    ${tabPanel('summary', `
      <button type="button" class="btn btn-primary btn-small study-guide-start" data-guide>Học từng bước (${LESSON_MINUTES} phút)</button>
      ${summaryHtml(lesson)}
      <label class="study-note"><span>Ghi chú của bạn</span>
        <textarea id="study-note" rows="3" maxlength="${NOTE_MAX}" placeholder="Mẹo nhớ, chỗ hay nhầm...">${escapeHtml(notes[lesson.id]?.text || '')}</textarea></label>`)}
    ${tabPanel('parts', `<div id="study-parts"></div>${pairsHtml(lesson.id)}`)}
    ${tabPanel('clinical', `<h3>Liên hệ lâm sàng</h3><p class="study-clinical">${escapeHtml(lesson.clinical)}</p>
      ${lessonQuiz(lesson.clinicalQuiz, 1, 'Câu hỏi lâm sàng')}`)}
    ${tabPanel('test', `${lessonQuiz(lesson.quiz, 0, 'Tự kiểm tra nhanh')}
      <h3>Luyện thêm</h3>
      <div class="study-drills">
        <button type="button" data-practice><b>Trắc nghiệm</b><span>Câu chưa làm đúng được hỏi trước</span></button>
        <button type="button" data-cards="names" hidden><b>Tự nhớ tên</b><span>Che tên trên mô hình 3D rồi tự gọi tên</span></button>
        ${lesson.muscles ? '<button type="button" data-cards="facts"><b>Thẻ ghi nhớ cơ</b><span>Nguyên ủy, bám tận, thần kinh, động tác</span></button>' : ''}
        <button type="button" data-guessing><b>${practiceOf(lesson) ? 'Đoán trên mô hình' : 'Mở Guessing'}</b><span>Trả lời bằng cách bấm vào cơ thể</span></button>
        <button type="button" data-make-quiz><b>Tạo quiz</b><span>Nhờ AI soạn quiz về chủ đề này</span></button>
      </div>`)}
    <div class="study-detail-links">${step(order[at - 1], 'Bài trước')}${step(order[at + 1], 'Bài tiếp')}
      <button type="button" class="btn btn-ghost btn-small" data-ask-cat>Hỏi mèo bác sĩ</button></div>`;
  box.scrollTop = 0;
  syncTab();
  renderParts();
}

// ---------- Tab trong bài học ----------

const TABS = { summary: 'Tóm tắt', parts: 'Bộ phận', clinical: 'Lâm sàng', test: 'Kiểm tra' };

const tabPanel = (name, html) => `<div class="study-tab-panel" role="tabpanel" id="study-panel-${name}" aria-labelledby="study-tab-${name}" hidden>${html}</div>`;

const summaryHtml = (lesson) => `<h3>Tổng quan</h3><p>${escapeHtml(lesson.overview)}</p>
  <h3>Vị trí</h3><p>${escapeHtml(lesson.location)}</p>
  <h3>Chức năng</h3><p>${escapeHtml(lesson.function)}</p>
  <h3>Mốc cần nhớ</h3><ul>${lesson.landmarks.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>${lesson.noteDiff ? `
  <p class="hint"><b>Khác biệt giáo trình:</b> ${escapeHtml(lesson.noteDiff)}</p>` : ''}${lesson.source ? `
  <p class="hint">${escapeHtml(sourceText(lesson.source, 'Soạn theo'))}</p>` : ''}`;

const sourceText = ({ book, page }, lead) => `${lead}: ${roadmap.books[book]}, trang ${page}.`;

const lessonQuiz = (quiz, i, title) => `<div class="study-quiz" data-quiz="${i}">
  <h3 id="study-quiz-title-${i}">${title}</h3>
  ${quizHtml(quiz, shuffledOrder(quiz), `study-quiz-title-${i}`)}
</div>`;

// Các tab được vẽ sẵn, chỉ ẩn hiện, nên câu đang trả lời dở không mất khi qua lại.
function syncTab() {
  for (const btn of document.querySelectorAll('#study-detail [data-tab]')) {
    const on = btn.dataset.tab === tab;
    btn.setAttribute('aria-selected', String(on));
    btn.tabIndex = on ? 0 : -1;
    $(`#study-panel-${btn.dataset.tab}`).hidden = !on;
  }
}

function pickTab(name) {
  tab = name;
  syncTab();
}

function onTabKey(e) {
  if (!e.target.dataset.tab || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  const names = Object.keys(TABS).filter((name) => !$(`#study-tab-${name}`).hidden);
  pickTab(names[(names.indexOf(tab) + (e.key === 'ArrowRight' ? 1 : names.length - 1)) % names.length]);
  $(`#study-tab-${tab}`).focus();
  e.preventDefault();
}

// ---------- Học từng bước ----------

const GUIDE_STEPS = { look: 'Xem', parts: 'Tách rời', recall: 'Tự nhớ', answer: 'Trả lời' };

const namedParts = (id) => partsOf(meshMap[id].meshes).filter((p) => !isRestKey(p.info.key));

function startGuide() {
  // Bài không có bộ phận riêng hoặc 3D chưa chạy thì đi thẳng từ xem sang trả lời.
  const steps = namedParts(selectedId).length > 1 ? ['look', 'parts', 'recall', 'answer'] : ['look', 'answer'];
  guide = { id: selectedId, steps, at: 0 };
  part = null;
  playSound('open');
  renderDetail();
  $('#study-detail-title').focus({ preventScroll: true });
  showOnBody();
}

function dropGuide() {
  if (guide && apartOpen) openApart(false);
  guide = null;
}

const guideBar = ({ steps, at }) => `<ol class="study-steps" aria-label="Các bước">${steps.map((name, i) =>
  `<li class="${i < at ? 'is-done' : i === at ? 'is-now' : ''}"${i === at ? ' aria-current="step"' : ''}>${GUIDE_STEPS[name]}</li>`).join('')}</ol>`;

function nextGuideStep() {
  const { id, steps } = guide;
  const at = guide.at + 1;
  if (apartOpen) openApart(false);
  guide = { ...guide, at };
  part = null;
  if (steps[at] === 'parts') {
    renderDetail();
    showBesideModel();
    openApart(true);
    playSound('flip');
  } else if (steps[at] === 'recall') {
    startCards('names', GUIDE_CARDS);
    return;
  } else {
    const kept = guide;
    openReview({ items: pickQuestions(id, GUIDE_QUESTIONS), at: 0, lesson: id, guide: kept, repeat: true });
    return;
  }
  $('#study-detail-title').focus({ preventScroll: true });
}

function renderGuide(lesson) {
  const box = $('#study-detail');
  const step = guide.steps[guide.at];
  box.innerHTML = `
    <div class="study-detail-head"><span class="chip">Học từng bước</span><button type="button" class="btn btn-ghost btn-small study-close" data-close>Đóng</button></div>
    ${guideBar(guide)}
    <h2 class="panel-title" id="study-detail-title" tabindex="-1">${escapeHtml(lesson.title)}</h2>
    <div class="study-tab-panel">${step === 'look' ? summaryHtml(lesson)
    : '<p>Kéo thanh trên mô hình để tách các bộ phận, bấm từng bộ phận để xem tên. Bước sau tên sẽ bị che.</p><div id="study-parts"></div>'}</div>
    <div class="study-detail-links study-guide-next"><button type="button" class="btn btn-primary btn-small" data-guide-next>Tiếp: ${GUIDE_STEPS[guide.steps[guide.at + 1]]}</button></div>`;
  box.scrollTop = 0;
  if (step === 'parts') renderParts();
}

// ---------- Thẻ ghi nhớ ----------

// names: các tên khác trên mô hình cũng bị che, nhớ được thẻ nào thì tên của thẻ đó hiện ra.
const nameMask = {
  hides: (id) => !cards.done.includes(id) && !(cards.shown && cards.items[cards.at]?.base === id),
  onLaid(ids) {
    const card = cards?.items[cards.at];
    if (!card || part?.isolate || ids.includes(card.base)) return;
    part = { ...card, isolate: true };   // bộ phận đang hỏi bị lớp khác che: tách riêng nó ra
    showOnBody();
  },
};

function cardParts(kind, id) {
  if (kind === 'names') return namedParts(id);
  const onBody = new Map(partsOf().map((p) => [p.base, p]));
  return (lessons.get(id).muscles || []).map((base) => onBody.get(base) || { base, name: capital(muscleName(base)), keys: [] });
}

const capital = (text) => text[0].toUpperCase() + text.slice(1);

function startCards(kind, size) {
  const parts = cardParts(kind, selectedId);
  if (!parts.length) return;
  cards = buildDeck(kind, parts, storage.get(CARDS_KEY) || {}, { size, shuffle });
  run = 0;
  if (kind === 'names' && viewerReady) {
    setNameMask(nameMask);
    viewer.setLabels(true);
  }
  if (apartOpen) openApart(false);
  showBesideModel();
  showCard({ first: true });
}

// Màn hẹp: ngăn kéo che mô hình, nên đưa cả hai vào khung phóng to.
function showBesideModel() {
  syncBackEntry();   // trước khi phóng to, để bước lịch sử của lớp vừa mở nằm dưới bước phóng to
  if (!narrow.matches || !viewerReady) return;
  openModelFocus('study');
  showModelFocusSide({ force: true });
}

function dropCards() {
  if (!cards) return;
  cards = null;
  part = null;
  setNameMask(null);
  if (viewer) syncLabels();
}

function showCard({ first = false } = {}) {
  const card = cards.items[cards.at];
  const wasAlone = part?.isolate;
  part = card?.keys.length ? { base: card.base, keys: card.keys, isolate: cards.kind === 'facts' } : null;
  renderDetail();
  $('#study-detail-title').focus({ preventScroll: true });
  showOnBody({ keepCamera: cards.kind === 'names' && !first && !wasAlone && Boolean(card) });
}

const roundBar = (at, total) => `<div class="anatomy-progress-track study-round-bar" aria-hidden="true"><div class="anatomy-progress-fill" style="transform: scaleX(${at / total})"></div></div>`;

function renderCards() {
  reviewShownAt = performance.now();
  const box = $('#study-detail');
  if (isDeckDone(cards)) {
    renderCardsDone(box);
    return;
  }
  const card = cards.items[cards.at];
  const names = cards.kind === 'names';
  box.innerHTML = `
    <div class="study-detail-head"><span class="chip">${names ? 'Tự nhớ tên' : 'Thẻ ghi nhớ cơ'} · nhớ ${cards.done.length}/${cards.total}</span>
      <button type="button" class="btn btn-ghost btn-small study-close" data-close>Đóng</button></div>
    ${guide ? guideBar(guide) : roundBar(cards.done.length, cards.total)}
    <div class="study-card"><div class="study-card-turn">
      <div class="study-card-face"><h2 class="panel-title" id="study-detail-title" tabindex="-1">${names ? 'Bộ phận có dấu ? đỏ tên là gì?' : escapeHtml(card.name)}</h2>
        <p>${names ? 'Tự gọi tên trong đầu rồi lật thẻ.' : 'Nhớ lại nguyên ủy, bám tận, thần kinh và động tác rồi lật thẻ.'}</p></div>
      <div class="study-card-face is-back" id="study-card-back" tabindex="-1" hidden></div>
    </div></div>
    <div class="study-detail-links" id="study-card-actions"><button type="button" class="btn btn-primary btn-small" data-flip>Lật thẻ</button></div>`;
  box.scrollTop = 0;
}

function flipCard() {
  reviewShownAt = performance.now();
  cards = { ...cards, shown: true };
  const card = cards.items[cards.at];
  const back = $('#study-card-back');
  back.innerHTML = `<h2 class="panel-title">${escapeHtml(card.name)}</h2>
    ${card.info ? `<p class="hint">(${escapeHtml(card.info.enName)})</p>` : ''}
    ${factsHtml(card.base, cards.kind === 'names')}`;
  back.hidden = false;
  back.previousElementSibling.setAttribute('aria-hidden', 'true');
  $('.study-card').classList.add('is-flipped');
  $('#study-card-actions').innerHTML = '<button type="button" class="btn btn-ghost btn-small" data-rate="0">Chưa nhớ</button><button type="button" class="btn btn-primary btn-small" data-rate="1">Nhớ rồi</button>';
  back.focus({ preventScroll: true });
  playSound('flip');
  if (cards.kind === 'names' && viewerReady) viewer.setLabels(true);
}

function rate(remembered, btn) {
  const card = cards.items[cards.at];
  storage.set(CARDS_KEY, { ...storage.get(CARDS_KEY), [`${cards.kind}:${card.base}`]: remembered ? Date.now() : -Date.now() });
  cheerAnswer(remembered, btn);
  cards = rateCard(cards, remembered);
  if (isDeckDone(cards)) {
    recordAnswer(selectedId, deckPassed(cards));
    playSound('done');
    if (deckPassed(cards)) fx.confettiRain({ durationMs: 1400 });
  }
  showCard();
}

const CAT = '<img class="study-cat" src="/mascot-doctor.svg" alt="" width="84" height="84">';

function renderCardsDone(box) {
  const missed = cards.missed.map((base) => cards.items.find((c) => c.base === base).name);
  box.innerHTML = `
    <div class="study-detail-head"><span class="chip">Xong lượt thẻ</span><button type="button" class="btn btn-ghost btn-small study-close" data-close>Đóng</button></div>
    ${guide ? guideBar(guide) : ''}
    <div class="study-result">${CAT}<div><h2 class="panel-title" id="study-detail-title" tabindex="-1">Nhớ ngay ${firstTry(cards)}/${cards.total} thẻ</h2>
      <p>${missed.length ? 'Các thẻ quên đã được hỏi lại tới khi bạn nhớ.' : 'Bạn nhớ hết ngay lần đầu.'}</p></div></div>
    ${missed.length ? `<h3>Hay quên</h3><ul>${missed.map((name) => `<li>${escapeHtml(name)}</li>`).join('')}</ul>` : ''}
    <div class="study-detail-links">${guide ? '<button type="button" class="btn btn-primary btn-small" data-guide-next>Tiếp: Trả lời</button>'
    : `<button type="button" class="btn btn-primary btn-small" data-cards="${cards.kind}">Lượt nữa</button><button type="button" class="btn btn-ghost btn-small" data-close>Về bài học</button>`}</div>`;
  box.scrollTop = 0;
}

// ---------- So sánh hai cấu trúc dễ nhầm ----------

const pairsHtml = (id) => {
  const found = pairs.filter((pair) => pair.lessons.includes(id));
  return found.length ? `<h3>Dễ nhầm</h3><div class="study-drills">${found.map((pair) =>
    `<button type="button" data-compare="${escapeHtml(pair.id)}"><b>${escapeHtml(pair.a.name)} và ${escapeHtml(lowerFirst(pair.b.name))}</b><span>Đặt cạnh nhau rồi tự phân biệt</span></button>`).join('')}</div>` : '';
};

const lowerFirst = (text) => text[0].toLowerCase() + text.slice(1);
// Dữ liệu ghi tên không kèm bên trái, phải; riêng cặp hai bên (phổi, thận) ghi rõ _l, _r.
const isInPair = (info, side) => side.meshes.some((name) => [info.key, info.groupKey, baseOf(info.key), info.groupKey && baseOf(info.groupKey)].includes(name));
const keysOfSide = (side) => (viewerReady ? viewer.infos().filter((info) => isInPair(info, side)).map((info) => info.key) : []);

function startCompare(id) {
  if (apartOpen) openApart(false);
  compare = { pair: pairs.find((pair) => pair.id === id), side: null, quiz: null };
  part = null;
  playSound('open');
  showBesideModel();
  showCompare();
}

function showCompare(options) {
  renderDetail();
  $('#study-detail-title').focus({ preventScroll: true });
  showOnBody(options);
}

// Bấm một bên: bên đó sáng lên trên mô hình; bấm lại thì hiện cả hai như nhau.
function showSide(side) {
  compare = { ...compare, side: side === compare.side ? null : side };
  part = compare.side ? { base: compare.side, keys: keysOfSide(compare.pair[side]), isolate: false } : null;
  const at = $('#study-detail').scrollTop;
  renderDetail();
  $('#study-detail').scrollTop = at;
  $(`#study-detail [data-side="${side}"]`).focus({ preventScroll: true });
  showOnBody({ keepCamera: true });
}

function startCompareQuiz() {
  const items = shuffle(compare.pair.rows).map((row) => ({ row, side: Math.random() < 0.5 ? 'a' : 'b', choice: null }));
  // Tránh lượt mà mọi đáp án đều cùng một bên.
  if (items.every((it) => it.side === items[0].side)) items[1].side = items[0].side === 'a' ? 'b' : 'a';
  compare = { ...compare, side: null, quiz: { items, at: 0 } };
  part = null;
  run = 0;
  showCompare({ keepCamera: true });
}

function answerCompare(side) {
  const { quiz, pair } = compare;
  const item = quiz.items[quiz.at];
  if (item.choice) return;
  item.choice = side;
  part = { base: item.side, keys: keysOfSide(pair[item.side]), isolate: false };
  showCompare({ keepCamera: true });
  cheerAnswer(side === item.side, $('#study-detail .is-right'));
}

function nextCompare() {
  const { quiz } = compare;
  compare = { ...compare, quiz: { ...quiz, at: quiz.at + 1 } };
  part = null;
  if (quiz.at + 1 === quiz.items.length) {
    const right = quiz.items.filter((it) => it.choice === it.side).length;
    recordAnswer(selectedId, right / quiz.items.length >= PASS_SHARE);
    playSound('done');
    if (right === quiz.items.length) fx.confettiRain({ durationMs: 1400 });
  }
  showCompare({ keepCamera: true });
}

function renderCompare() {
  const { pair, side, quiz } = compare;
  const box = $('#study-detail');
  const head = (chip) => `<div class="study-detail-head"><span class="chip">${chip}</span><button type="button" class="btn btn-ghost btn-small study-close" data-close>Đóng</button></div>`;
  const title = (text) => `<h2 class="panel-title" id="study-detail-title" tabindex="-1">${escapeHtml(text)}</h2>`;
  const item = quiz?.items[quiz.at];
  if (item) {
    reviewShownAt = performance.now();
    const done = Boolean(item.choice);
    const state = (name) => (!done ? '' : name === item.side ? ' class="is-right"' : name === item.choice ? ' class="is-wrong"' : '');
    box.innerHTML = `${head(`Phân biệt ${quiz.at + 1}/${quiz.items.length}`)}${roundBar(quiz.at + (done ? 1 : 0), quiz.items.length)}
      <p class="hint">${escapeHtml(item.row.label)}</p>${title(item.row[item.side])}
      <div class="study-quiz-options study-which">${['a', 'b'].map((name) =>
    `<button type="button" data-which="${name}"${state(name)}${done ? ' disabled' : ''}>${escapeHtml(pair[name].name)}</button>`).join('')}</div>
      <p role="status">${done ? `${item.choice === item.side ? 'Đúng.' : 'Chưa đúng.'} ${escapeHtml(pair[item.side === 'a' ? 'b' : 'a'].name)}: ${escapeHtml(lowerFirst(item.row[item.side === 'a' ? 'b' : 'a']))}.` : 'Đặc điểm này của cấu trúc nào?'}</p>
      ${done ? `<div class="study-detail-links"><button type="button" class="btn btn-primary btn-small" data-compare-next>${quiz.at + 1 < quiz.items.length ? 'Câu tiếp' : 'Xem kết quả'}</button></div>` : ''}`;
  } else {
    const right = quiz?.items.filter((it) => it.choice === it.side).length;
    box.innerHTML = `${head('Dễ nhầm')}
      ${quiz ? `<div class="study-result">${CAT}${title(`Phân biệt đúng ${right}/${quiz.items.length}`)}</div>` : title(`${pair.a.name} và ${lowerFirst(pair.b.name)}`)}
      <table class="study-versus">
        <thead><tr>${['a', 'b'].map((name) => `<th scope="col"><button type="button" data-side="${name}" aria-pressed="${side === name}">${escapeHtml(pair[name].name)}</button></th>`).join('')}</tr></thead>
        ${pair.rows.map((row) => `<tbody><tr><th colspan="2" scope="rowgroup">${escapeHtml(row.label)}</th></tr>
          <tr>${['a', 'b'].map((name) => `<td${side === name ? ' class="is-on"' : ''}>${escapeHtml(row[name])}</td>`).join('')}</tr></tbody>`).join('')}
      </table>
      <p class="study-clinical"><b>Mẹo nhớ:</b> ${escapeHtml(pair.tip)}</p>${pair.noteDiff ? `
      <p class="hint"><b>Khác biệt giáo trình:</b> ${escapeHtml(pair.noteDiff)}</p>` : ''}${pair.source ? `
      <p class="hint">${escapeHtml(sourceText(pair.source, 'Nguồn'))}</p>` : ''}
      <div class="study-detail-links"><button type="button" class="btn btn-primary btn-small" data-compare-quiz>${quiz ? 'Làm lại' : 'Tự phân biệt'}</button></div>`;
  }
  box.scrollTop = 0;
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
    <p class="study-quiz-result" role="status" tabindex="-1">${choice === null ? '' : escapeHtml(verdict(quiz, choice))}</p>`;
}

const verdict = (quiz, choice) =>
  `${choice === quiz.answer ? 'Chính xác.' : `Chưa đúng. Đáp án: ${quiz.options[quiz.answer]}.`} ${quiz.explain}${quiz.noteDiff ? ` Khác biệt giáo trình: ${quiz.noteDiff}` : ''}${quiz.source ? ` ${sourceText(quiz.source, 'Nguồn')}` : ''}`;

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
const JOINT_ROWS = [['place', 'Vị trí, chỗ bám'], ['role', 'Vai trò']];
const NERVE_ROWS = [['place', 'Đường đi'], ['role', 'Chi phối']];

// brief: chỉ hiện dòng nói bộ phận dùng để làm gì (mặt sau của thẻ nhớ tên).
function factsHtml(base, brief = false) {
  const facts = muscles[base] || joints[base];
  if (!facts) return '';
  const all = muscles[base] ? FACT_ROWS : base.endsWith('_nerve') ? NERVE_ROWS : JOINT_ROWS;
  const rows = (brief ? all.slice(-1) : all).filter(([field]) => facts[field]);
  return rows.map(([field, label]) => `<p><b>${label}:</b> ${escapeHtml(facts[field])}</p>`).join('')
    + (!brief && facts.noteDiff ? `<p class="hint"><b>Khác biệt giáo trình:</b> ${escapeHtml(facts.noteDiff)}</p>` : '')
    + (rows.length && facts.source ? `<p class="hint">${escapeHtml(sourceText(facts.source, 'Nguồn'))}</p>` : '');
}

function renderParts() {
  const box = $('#study-parts');
  if (!box || !selectedId) return;
  const parts = partsOf(meshMap[selectedId].meshes);
  const recall = $('#study-panel-test [data-cards="names"]');
  if (recall) recall.hidden = namedParts(selectedId).length < 2;
  // Bài chỉ có một cơ (cơ hoành): hiện luôn thẻ của cơ đó, không cần danh sách để chọn.
  const single = parts.length === 1;
  const chosen = single ? parts[0] : part && parts.find((p) => p.base === part.base);
  const facts = chosen ? factsHtml(chosen.base) : '';
  if (!parts.length || (single && !facts)) {
    box.innerHTML = `<p class="hint study-no-parts">${viewerReady ? 'Bài này không có bộ phận riêng trên mô hình.' : 'Danh sách bộ phận hiện ra khi mô hình 3D tải xong.'}</p>`;
    return;
  }
  const wasOpen = $('details', box)?.open;
  const list = single ? '' : `
    <details${wasOpen ?? parts.length <= PARTS_OPEN ? ' open' : ''}><summary>Từng bộ phận trong bài (${parts.length})</summary>
      <div class="study-pills">${parts.map(partButton).join('')}</div></details>
    ${guide || namedParts(selectedId).length < 2 ? '' : '<button type="button" class="btn btn-ghost btn-small" data-cards="names">Che tên, tự nhớ</button>'}`;
  box.innerHTML = `${list}
    <div class="study-part-card" role="status"${chosen ? '' : ' hidden'}>${chosen ? `
      <p><b>${escapeHtml(chosen.name)}</b> <i>(${escapeHtml(chosen.info.enName)})</i></p>
      ${facts}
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
  const parts = filter.query.length < 2 ? [] : partsOf().filter((p) => lessonOfPart(p.info));
  const found = searchLessons(filter.query, new Map(parts.map((p) => [p, searchDoc([p.name, p.info.enName])])));
  const hits = parts.filter((p) => found?.has(p)).slice(0, PART_HITS);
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

// Khung hẹp không đủ chỗ cho bốn nút một hàng mà không đè lên đầu mô hình, nên hai nút này nằm trong nút "Công cụ".
function placeTools() {
  const tools = [$('#study-labels-btn'), $('#study-apart-btn')];
  if (singleColumn.matches) $('#study-tool-box').append(...tools);
  else $('#study-apart-bar').before(...tools);
  $('#study-tools-label').textContent = singleColumn.matches ? 'Công cụ' : 'Các lớp';
}

function closeTools() {
  $('.study-layer-menu').open = false;
  $('#study-tools-label').focus({ preventScroll: true });
}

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
  const off = mode === 'memory' || Boolean(review) || Boolean(cards) || Boolean(compare);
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
  dropCards();
  dropGuide();
  compare = null;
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
  const byKeyboard = usingKeyboard();
  leaveReview();
  selectedId = id;
  part = null;
  renderDetail();
  document.querySelectorAll('#study-map [data-node]').forEach(syncNode);
  if (scrollToNode && !narrow.matches) nodeEl(id)?.scrollIntoView({ block: 'nearest' });
  bringDetailIntoView();
  if (narrow.matches || byKeyboard) $('#study-detail-title').focus({ preventScroll: true });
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

// Tìm phương án nhiễu cho từng cơ khá tốn, nên danh sách câu về cơ của mỗi bài chỉ tính một lần.
const muscleIds = new Map();
function muscleIdsOf(id) {
  if (!muscleIds.has(id)) muscleIds.set(id, muscleQuizIds(muscles, lessons.get(id).muscles || []));
  return muscleIds.get(id);
}
const countQuestions = (id) => lessonQuizzes(lessons.get(id)).length + muscleIdsOf(id).length;

function toItem(id, qid) {
  const quiz = quizById(lessons.get(id), muscles, qid);
  return { id, qid, quiz, order: shuffledOrder(quiz), choice: null };
}

const pickQuestions = (id, count) => pickIds(id, count).map((qid) => toItem(id, qid));

// Câu chưa trả lời đúng lên trước; bài về cơ xen kẽ câu của bài với câu về từng cơ.
function pickIds(id, count) {
  const lesson = lessons.get(id);
  const done = seen[id] || [];
  const fresh = (ids) => {
    const mixed = shuffle(ids);
    return [...mixed.filter((qid) => !done.includes(qid)), ...mixed.filter((qid) => done.includes(qid))];
  };
  const own = fresh(lessonQuizzes(lesson).map((_, i) => String(i)));
  const byMuscle = fresh(muscleIdsOf(id));
  const queue = byMuscle.length && Math.random() < 0.5 ? [byMuscle, own] : [own, byMuscle];
  const picked = [];
  for (let turn = 0; picked.length < count && (own.length || byMuscle.length); turn += 1) {
    const qid = queue[turn % 2].shift();
    if (qid) picked.push(qid);
  }
  return picked;
}

function openReview(next) {
  dropCards();
  dropGuide();
  compare = null;
  run = 0;
  review = { ...next, memory: mode === 'memory' };
  held = structuredClone(reviews);
  paused = null;
  selectedId = null;
  part = null;
  renderDetail();
  document.querySelectorAll('#study-map [data-node]').forEach(syncNode);
  bringDetailIntoView();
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
    const asked = items.filter((it) => !it.again);
    const right = asked.filter((it) => it.choice === it.quiz.answer).length;
    const onMap = review.memory && mode === 'memory';
    box.classList.toggle('is-short', onMap);
    box.innerHTML = `
      <div class="study-detail-head"><span class="chip">${review.guide ? 'Xong bài học' : 'Xong lượt ôn'}</span>${close}</div>
      ${review.guide ? guideBar({ ...review.guide, at: review.guide.steps.length }) : ''}
      <div class="study-result">${onMap ? '' : CAT}<h2 class="panel-title" id="study-detail-title" tabindex="-1">Đúng ${right}/${asked.length} câu${review.repeat && wrong.length ? ' ngay lần đầu' : ''}</h2></div>
      ${onMap ? `<p>${escapeHtml(roundText([...new Set(items.map((it) => it.id))]))}</p>` : ''}
      ${review.guide ? `<p>${statusOf(review.lesson) === 'known' ? 'Bài đã được đánh dấu "Đã nắm" và sẽ quay lại để ôn sau vài ngày.' : 'Câu sai đã được hỏi lại. Bài ở mức "Đang học", bạn nên xem lại một lần nữa.'}</p>`
    : wrong.length ? `<h3>Bài nên xem lại</h3><div class="study-review-list">${wrong.map((id) =>
    `<button type="button" class="btn btn-ghost btn-small" data-open="${escapeHtml(id)}">${escapeHtml(lessons.get(id).title)}</button>`).join('')}</div>`
    : onMap ? '' : '<p>Bạn đã trả lời đúng tất cả. Các bài này sẽ quay lại sau vài ngày để bạn nhớ lâu hơn.</p>'}
      <div class="study-detail-links">${onMap ? mapButtons() : review.guide ? guideEndButtons(review.lesson) : '<button type="button" class="btn btn-primary btn-small" data-review-again>Ôn lượt nữa</button>'}</div>`;
  } else {
    const item = items[at];
    const lesson = lessons.get(item.id);
    const done = item.choice !== null;
    // Tên bài chỉ hiện sau khi trả lời để không gợi ý đáp án.
    box.innerHTML = `
      <div class="study-detail-head"><span class="chip">Câu ${at + 1}/${items.length}${item.again ? ' · hỏi lại' : ''}</span>${close}</div>
      ${review.guide ? guideBar(review.guide) : roundBar(at + (done ? 1 : 0), items.length)}
      <h2 class="panel-title" id="study-detail-title" tabindex="-1">${done ? escapeHtml(item.quiz.muscle ? muscleName(item.quiz.muscle) : lesson.title) : review.guide ? escapeHtml(lesson.title) : 'Ôn tập'}</h2>
      <div class="study-quiz">${quizHtml(item.quiz, item.order, 'study-detail-title', item.choice)}</div>
      ${done ? `<div class="study-detail-links">
        <button type="button" class="btn btn-primary btn-small" data-review-next>${at + 1 < items.length ? 'Câu tiếp theo' : 'Xem kết quả'}</button>
        <button type="button" class="btn btn-ghost btn-small" data-open="${escapeHtml(item.id)}">Mở bài này</button>
        <button type="button" class="btn btn-ghost btn-small" data-ask-cat>Hỏi mèo bác sĩ</button></div>` : ''}`;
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

// Học xong từng bước: đúng quá nửa số câu thì bài được đánh dấu "Đã nắm", người học vẫn đổi lại được.
function guideEndButtons(id) {
  const order = orderAround(id);
  const next = order[order.indexOf(id) + 1];
  return `${next ? `<button type="button" class="btn btn-primary btn-small" data-open="${escapeHtml(next)}">Bài tiếp: ${escapeHtml(lessons.get(next).title)}</button>` : ''}
    <button type="button" class="btn btn-ghost btn-small" data-close>Về bài học</button>`;
}

function mapButtons() {
  const left = dueLessons().length;
  return left ? `<button type="button" class="btn btn-primary btn-small" data-review-due>Ôn tiếp ${left} bài còn lại</button><button type="button" class="btn btn-ghost btn-small" data-close>Xem bản đồ</button>`
    : '<button type="button" class="btn btn-primary btn-small" data-close>Xem bản đồ</button>';
}

function onDetailClick(e) {
  const btn = e.target.closest('button');
  if (!btn || ((review || cards || compare?.quiz) && e.detail > 0 && performance.now() - reviewShownAt < STRAY_CLICK_MS)) return;
  if ('close' in btn.dataset) closeLesson();
  else if (btn.dataset.open) openLesson(btn.dataset.open, { scrollToNode: true });
  else if (btn.dataset.tab) pickTab(btn.dataset.tab);
  else if ('hardToggle' in btn.dataset) toggleHard(btn);
  else if ('guide' in btn.dataset) startGuide();
  else if ('guideNext' in btn.dataset) nextGuideStep();
  else if (btn.dataset.cards) startCards(btn.dataset.cards);
  else if (btn.dataset.compare) startCompare(btn.dataset.compare);
  else if (btn.dataset.side) showSide(btn.dataset.side);
  else if ('compareQuiz' in btn.dataset) startCompareQuiz();
  else if (btn.dataset.which) answerCompare(btn.dataset.which);
  else if ('compareNext' in btn.dataset) nextCompare();
  else if ('flip' in btn.dataset) flipCard();
  else if (btn.dataset.rate) rate(btn.dataset.rate === '1', btn);
  else if (btn.dataset.part) selectPart(btn.dataset.part);
  else if ('whole' in btn.dataset) selectPart(part.base);
  else if (btn.dataset.answer) answerQuiz(btn);
  else if ('resume' in btn.dataset) resumeReview();
  else if ('practice' in btn.dataset) startPractice(selectedId);
  else if ('zoneReview' in btn.dataset) startZoneReview(selectedId);
  else if ('reviewDue' in btn.dataset) reviewDue();
  else if ('reviewAgain' in btn.dataset) (review.lesson ? startPractice(review.lesson) : review.ward ? startWardTest(review.ward) : review.exam && startExamReview() || startReview());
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

function toggleHard(btn) {
  const hard = !notes[selectedId]?.hard;
  saveNote(selectedId, { hard });
  btn.setAttribute('aria-pressed', String(hard));
  const node = nodeEl(selectedId);
  if (node) syncNode(node);
}

function finishRound() {
  const asked = review.items.filter((it) => !it.again);
  const share = asked.filter((it) => it.choice === it.quiz.answer).length / asked.length;
  playSound('done');
  if (share >= 0.8) fx.confettiRain({ durationMs: 1400 });
  if (review.guide && share > 0.5) setStatus(review.lesson, 'known');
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
    recordAnswer(item.id, correct, item.qid, item.again);
    renderReview();
    cheerAnswer(correct, $('#study-detail .is-right'));
    const next = $('[data-review-next]');
    next.scrollIntoView({ block: 'nearest' });
    next.focus({ preventScroll: true });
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
  answered = { id: lesson.id, quiz, choice };
  const result = $('.study-quiz-result', box);
  result.textContent = verdict(quiz, choice);
  result.scrollIntoView({ block: 'nearest' });
  result.focus({ preventScroll: true });   // nút vừa bấm đã khoá, không chuyển thì bàn phím mất chỗ đang đứng
  recordAnswer(lesson.id, choice === quiz.answer, box.dataset.quiz);
  cheerAnswer(choice === quiz.answer, $('.is-right', box));
  $(`#study-detail [name="study-status"][value="${statusOf(lesson.id)}"]`).checked = true;
}

const makeQuiz = () => openWithTopic(`Giải phẫu: ${lessons.get(selectedId).title}`);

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
    lib = await loadLibrary(import('./studyBody3d.js'));
  } catch {
    libFailed = true;
    if (seq === session) show3dError('Không tải được thư viện 3D. Kiểm tra mạng rồi bấm "Thử lại". Lộ trình bên cạnh vẫn dùng bình thường.');
    return;
  }
  if (seq !== session || viewer) return;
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
  if (compare) {
    const { pair } = compare;
    const sides = ['a', 'b'].map((name) => ({ id: `side-${name}`, name: pair[name].name, keys: keysOfSide(pair[name]) }));
    return { ...pair, meshes: sides.flatMap((side) => side.keys), sides, veiled: pair.veil ? keysOfSide(pair[pair.veil]) : [] };
  }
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
    setPoster($('#study-3d-loading'), sex);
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
  showWanted();
}

function renderLayers() {
  const on = viewer.layers;
  $('#study-layers').innerHTML = SYSTEM_ORDER.map((key) =>
    `<label><input type="checkbox" value="${key}"${on.has(key) ? ' checked' : ''}> ${escapeHtml(SYSTEM_META[key].label)}</label>`).join('');
}

function pickOnBody(key) {
  if (review || cards) return;
  // Bài học gắn với cả nhóm cơ, còn người dùng bấm vào một cơ trong nhóm.
  const info = viewer.info(key);
  if (compare) {
    const side = ['a', 'b'].find((name) => isInPair(info, compare.pair[name]));
    if (side && !compare.quiz) showSide(side);
    return;
  }
  if (mode === 'memory') {
    openZone(memoryMap().lessonAt(info), { keepCamera: true, scrollToNode: true });
    return;
  }
  const { groupKey = key } = info;
  const { meshes = [] } = meshMap[selectedId] || {};
  const keep = meshes.includes(key) || meshes.includes(groupKey);
  if (guide) {
    // Đang học từng bước thì chỉ đánh dấu bộ phận của bài; mở bài khác sẽ làm mất các bước đang học.
    if (!keep) return;
    part = { base: baseOf(key), keys: [key], isolate: false };
    showOnBody({ keepCamera: true });
    showPartCard();
    return;
  }
  openLesson(keep ? selectedId : nodeByMesh.get(key) || nodeByMesh.get(groupKey), { part: { base: baseOf(key), keys: [key], isolate: false } });
  if (!narrow.matches) nodeEl(selectedId)?.scrollIntoView({ block: 'nearest' });
}

function hoverTip(info, x, y) {
  const tip = $('#study-tooltip');
  tip.hidden = !info || cards?.kind === 'names';
  if (tip.hidden) return;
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
