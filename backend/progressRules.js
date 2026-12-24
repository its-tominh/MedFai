// Gộp tiến độ học của trình duyệt với bản trên máy chủ. Chỉ tính toán, không đụng CSDL.
// Gộp hai lần cho cùng kết quả, nên gửi lại khi mạng chập chờn không làm sai số liệu.
import { AppError } from './errors.js';

const ID_RE = /^[a-z0-9_-]{1,100}$/i;
const QUESTION_RE = /^[a-z0-9_:.-]{1,100}$/i;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const STATUS_RANK = { none: 0, learning: 1, known: 2 };
const MAX_LESSONS = 500;
const MAX_ITEMS = 200;
const MAX_SEEN = 200;
const MAX_CARDS = 3000;
const MAX_NOTE = 500;
const MAX_EXAM_GROUPS = 50;
const MAX_LOG_DAYS = 60;
const MAX_MOCKS = 20;
const WEEK = 7;
const YEAR_MS = 365 * 86_400_000;
const DAY_MS = 86_400_000;

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const int = (value, max) => (Number.isFinite(value) ? Math.min(max, Math.max(0, Math.round(value))) : 0);
// Đồng hồ máy người học chạy nhanh thì kéo về hiện tại, nếu không bản ghi đó sẽ luôn "mới nhất".
const pastTime = (value, now) => int(value, now);

function entries(value, max) {
  if (value === undefined || value === null) return [];
  if (!isObject(value)) throw new AppError(400, 'Dữ liệu tiến độ không đúng định dạng.');
  const list = Object.entries(value);
  if (list.length > max) throw new AppError(400, 'Dữ liệu tiến độ quá lớn.');
  return list.filter(([id, item]) => ID_RE.test(id) && isObject(item));
}

function cleanLesson(item, now) {
  const last = pastTime(item.last, now);
  return {
    status: Object.hasOwn(STATUS_RANK, item.status) ? item.status : 'none',
    statusAt: pastTime(item.statusAt, now),
    step: int(item.step, 100),
    due: last ? int(item.due, last + YEAR_MS) : 0,
    last,
    seen: Array.isArray(item.seen)
      ? [...new Set(item.seen.map(String).filter((id) => QUESTION_RE.test(id)))].slice(0, MAX_SEEN) : [],
  };
}

function cleanShift(value) {
  if (!isObject(value) || !DAY_RE.test(value.last)) return null;
  const result = isObject(value.result) ? value.result : null;
  return {
    last: value.last,
    streak: Math.max(1, int(value.streak, 10_000)),
    days: Array.isArray(value.days) ? value.days.filter((day) => DAY_RE.test(day)).slice(-WEEK) : [],
    counts: isObject(value.counts)
      ? Object.fromEntries(Object.entries(value.counts).filter(([id]) => ID_RE.test(id)).slice(0, MAX_ITEMS).map(([id, n]) => [id, int(n, 10_000)])) : {},
    result: result && ID_RE.test(result.caseId) ? {
      caseId: result.caseId,
      right: int(result.right, 100),
      total: int(result.total, 100),
      wrong: Array.isArray(result.wrong) ? result.wrong.filter((id) => ID_RE.test(id)).slice(0, 20) : [],
    } : null,
  };
}

// Ngày thi rỗng là đã bỏ lịch: vẫn giữ mốc giờ để máy khác không đưa lịch cũ trở lại.
function cleanExam(value, now) {
  if (!isObject(value) || !pastTime(value.at, now)) return null;
  const date = DAY_RE.test(value.date) ? value.date : '';
  return {
    date,
    from: date && DAY_RE.test(value.from) ? value.from : date,
    groups: date && Array.isArray(value.groups)
      ? [...new Set(value.groups.filter((id) => typeof id === 'string' && ID_RE.test(id)))].slice(0, MAX_EXAM_GROUPS) : [],
    at: pastTime(value.at, now),
  };
}

// { [mã]: mốc ms }, số âm là lần cuối chưa nhớ (thẻ) hoặc đang sai (câu hỏi).
function cleanMarks(value, now) {
  const list = Object.entries(isObject(value) ? value : {});
  if (list.length > MAX_CARDS) throw new AppError(400, 'Dữ liệu tiến độ quá lớn.');
  return Object.fromEntries(list.filter(([id, at]) => QUESTION_RE.test(id) && Number.isFinite(at) && at !== 0)
    .map(([id, at]) => [id, Math.sign(at) * pastTime(Math.abs(at), now)]));
}

const lastLogDays = (list) => Object.fromEntries(list.sort(([a], [b]) => (a < b ? -1 : 1)).slice(-MAX_LOG_DAYS));

const cleanLog = (value) => lastLogDays(Object.entries(isObject(value) ? value : {})
  .filter(([day, item]) => DAY_RE.test(day) && isObject(item) && int(item.n, 10_000))
  .map(([day, item]) => [day, { n: int(item.n, 10_000), right: int(item.right, int(item.n, 10_000)) }]));

// Kết quả thi thử: { [mốc nộp bài, ms]: { right, total } }. Mỗi lần nộp là một mốc riêng nên gộp chỉ là hợp hai bên.
const lastMocks = (list) => Object.fromEntries(list.sort(([a], [b]) => a - b).slice(-MAX_MOCKS));

const cleanMocks = (value, now) => lastMocks(Object.entries(isObject(value) ? value : {})
  .filter(([at, item]) => /^\d{1,15}$/.test(at) && Number(at) <= now + DAY_MS && isObject(item) && int(item.total, 100))
  .map(([at, item]) => [at, { right: int(item.right, int(item.total, 100)), total: int(item.total, 100) }]));

// Ghi chú, dấu bài khó, thẻ đã nhớ, mục tiêu ngày, lịch thi, sổ câu sai, nhật ký ngày và kết quả thi thử của Study.
function cleanStudy(value, now) {
  const { notes, cards, today, exam, wrong, log, mocks } = isObject(value) ? value : {};
  return {
    notes: Object.fromEntries(entries(notes, MAX_LESSONS).map(([id, item]) => [id, {
      hard: item.hard === true, text: typeof item.text === 'string' ? item.text.slice(0, MAX_NOTE) : '', at: pastTime(item.at, now),
    }])),
    cards: cleanMarks(cards, now),
    today: isObject(today) && DAY_RE.test(today.day) ? { day: today.day, count: int(today.count, 10_000) } : null,
    exam: cleanExam(exam, now),
    wrong: cleanMarks(wrong, now),
    log: cleanLog(log),
    mocks: cleanMocks(mocks, now),
  };
}

export function normalizeProgress(body, now = Date.now()) {
  if (!isObject(body)) throw new AppError(400, 'Dữ liệu tiến độ không đúng định dạng.');
  return {
    lessons: Object.fromEntries(entries(body.lessons, MAX_LESSONS).map(([id, item]) => [id, cleanLesson(item, now)])),
    guessBest: Object.fromEntries(entries(body.guessBest, MAX_ITEMS).map(([id, item]) =>
      [id, { score: int(item.score, 1e6), correctCount: int(item.correctCount, 1000), total: int(item.total, 1000) }])),
    guessCases: Object.fromEntries(entries(body.guessCases, MAX_ITEMS).map(([id, item]) =>
      [id, { score: int(item.score, 1e6), stars: int(item.stars, 3) }])),
    shift: cleanShift(body.shift),
    study: cleanStudy(body.study, now),
  };
}

// `firstTime`: dữ liệu học khi chưa đăng nhập được nhập vào tài khoản lần đầu, nên không để bên nào kéo lùi bên kia.
function mergeLesson(mine, theirs, firstTime) {
  if (!mine || !theirs) return mine || theirs;
  const byRank = STATUS_RANK[mine.status] >= STATUS_RANK[theirs.status] ? mine : theirs;
  const byTime = mine.statusAt > theirs.statusAt ? mine : theirs;
  const status = firstTime || mine.statusAt === theirs.statusAt ? byRank : byTime;
  const review = mine.last > theirs.last ? mine : theirs;
  return {
    status: status.status,
    statusAt: Math.max(mine.statusAt, theirs.statusAt),
    step: review.step,
    due: review.due,
    last: review.last,
    // Trả lời sai thì câu bị bỏ khỏi `seen`, nên theo bên trả lời sau; gộp hết thì câu sai sẽ quay lại.
    seen: firstTime || mine.last === theirs.last ? [...new Set([...theirs.seen, ...mine.seen])].slice(0, MAX_SEEN) : review.seen,
  };
}

function mergeKeys(a, b, pick) {
  return Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])]
    .map((id) => [id, a[id] && b[id] ? pick(a[id], b[id]) : a[id] || b[id]]));
}

const dayNumber = (day) => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);

function mergeShift(mine, theirs) {
  if (!mine || !theirs) return mine || theirs;
  const [late, early] = mine.last > theirs.last ? [mine, theirs] : [theirs, mine];
  const start = (log) => dayNumber(log.last) - log.streak + 1;
  // Trực hôm qua trên máy này, hôm nay trên máy kia: hai đoạn nối nhau thành một chuỗi.
  const joined = dayNumber(early.last) >= start(late) - 1;
  const streak = joined ? dayNumber(late.last) - Math.min(start(late), start(early)) + 1 : late.streak;
  return {
    last: late.last,
    streak,
    days: [...new Set([...mine.days, ...theirs.days])].sort().slice(-WEEK),
    counts: mergeKeys(mine.counts, theirs.counts, Math.max),
    result: mine.last === theirs.last && (mine.result?.right ?? -1) > (theirs.result?.right ?? -1) ? mine.result : late.result,
  };
}

// Ghi chú viết trước khi đăng nhập lần đầu được nối vào ghi chú của tài khoản, không bên nào mất chữ.
function mergeNote(mine, theirs, firstTime) {
  const [late, early] = mine.at > theirs.at ? [mine, theirs] : [theirs, mine];
  if (!firstTime) return late;
  const text = late.text.includes(early.text) ? late.text : early.text.includes(late.text) ? early.text
    : `${late.text}\n${early.text}`.slice(0, MAX_NOTE);
  return { hard: late.hard || early.hard, text, at: late.at };
}

function mergeToday(mine, theirs) {
  if (!mine || !theirs) return mine || theirs;
  if (mine.day !== theirs.day) return mine.day > theirs.day ? mine : theirs;
  return mine.count > theirs.count ? mine : theirs;
}

const mergeExam = (mine, theirs) => (mine && theirs ? (mine.at > theirs.at ? mine : theirs) : mine || theirs || null);

const laterMark = (a, b) => (Math.abs(a) > Math.abs(b) ? a : b);

const mergeStudy = (mine, theirs, firstTime) => ({
  notes: mergeKeys(mine.notes, theirs.notes, (a, b) => mergeNote(a, b, firstTime)),
  cards: mergeKeys(mine.cards, theirs.cards, laterMark),
  today: mergeToday(mine.today, theirs.today),
  exam: mergeExam(mine.exam, theirs.exam),
  wrong: mergeKeys(mine.wrong, theirs.wrong, laterMark),
  // Cộng hai máy lại thì gửi lại lần nữa sẽ cộng tiếp, nên lấy bên làm nhiều hơn.
  log: lastLogDays(Object.entries(mergeKeys(mine.log, theirs.log, (a, b) => (a.n > b.n || (a.n === b.n && a.right > b.right) ? a : b)))),
  mocks: lastMocks(Object.entries({ ...theirs.mocks, ...mine.mocks })),
});

export function mergeProgress(mine, theirs, { firstTime = false } = {}) {
  return {
    lessons: mergeKeys(mine.lessons, theirs.lessons, (a, b) => mergeLesson(a, b, firstTime)),
    guessBest: mergeKeys(mine.guessBest, theirs.guessBest, (a, b) => (a.score > b.score ? a : b)),
    guessCases: mergeKeys(mine.guessCases, theirs.guessCases, (a, b) => ({ score: Math.max(a.score, b.score), stars: Math.max(a.stars, b.stars) })),
    shift: mergeShift(mine.shift, theirs.shift),
    study: mergeStudy(mine.study, theirs.study, firstTime),
  };
}
