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

export function normalizeProgress(body, now = Date.now()) {
  if (!isObject(body)) throw new AppError(400, 'Dữ liệu tiến độ không đúng định dạng.');
  return {
    lessons: Object.fromEntries(entries(body.lessons, MAX_LESSONS).map(([id, item]) => [id, cleanLesson(item, now)])),
    guessBest: Object.fromEntries(entries(body.guessBest, MAX_ITEMS).map(([id, item]) =>
      [id, { score: int(item.score, 1e6), correctCount: int(item.correctCount, 1000), total: int(item.total, 1000) }])),
    guessCases: Object.fromEntries(entries(body.guessCases, MAX_ITEMS).map(([id, item]) =>
      [id, { score: int(item.score, 1e6), stars: int(item.stars, 3) }])),
    shift: cleanShift(body.shift),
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

export function mergeProgress(mine, theirs, { firstTime = false } = {}) {
  return {
    lessons: mergeKeys(mine.lessons, theirs.lessons, (a, b) => mergeLesson(a, b, firstTime)),
    guessBest: mergeKeys(mine.guessBest, theirs.guessBest, (a, b) => (a.score > b.score ? a : b)),
    guessCases: mergeKeys(mine.guessCases, theirs.guessCases, (a, b) => ({ score: Math.max(a.score, b.score), stars: Math.max(a.stars, b.stars) })),
    shift: mergeShift(mine.shift, theirs.shift),
  };
}
