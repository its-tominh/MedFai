// Lịch ôn trước kỳ thi của Study: chia bài mới và lượt ôn cho từng ngày tới hôm thi.
// Chỉ tính toán, không đụng DOM hay bộ nhớ trình duyệt, để npm test kiểm được.
// Kỳ thi (qlv_study_exam) = { date, from, groups: [id khoa], at }; date rỗng = đã bỏ lịch, giữ `at` để máy khác biết là đã bỏ.
import { DAY_MS, REVIEW_DAYS } from './studyMemory.js';

export const EXAM_MAX_DAYS = 365;
const LEARN_MINUTES = 5;
export const QUESTIONS_PER_REVIEW = 2;
const QUESTIONS_PER_MINUTE = 3;

export const dayNumber = (day) => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
export const dayString = (number) => new Date(number * DAY_MS).toISOString().slice(0, 10);
export const addDays = (day, count) => dayString(dayNumber(day) + count);

// Mốc ms theo giờ máy người học, đổi ra số ngày để so được với ngày thi.
function dayOf(ms) {
  const date = new Date(ms);
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS);
}

// Mấy ngày cuối không học bài mới, chỉ ôn lại toàn bộ phạm vi.
function finalDays(total) {
  if (total >= 14) return 3;
  if (total >= 5) return 2;
  return total >= 3 ? 1 : 0;
}

export const planMinutes = ({ learn, review }) =>
  learn.length * LEARN_MINUTES + Math.ceil((review.length * QUESTIONS_PER_REVIEW) / QUESTIONS_PER_MINUTE);

// Bài cần ôn trong ngày `day`. Vừa trả lời đúng hôm nay thì thôi, kể cả khi hạn ôn chưa kịp dời.
const needsReview = (item, day) => item.step === 0 || (item.due <= day && item.last < day);

function tasksOf(day, state, { end, finalStart, learned }) {
  const isFinal = day >= finalStart;
  const items = [...state.entries()];
  const fresh = items.filter(([, item]) => !item.known).map(([id]) => id);
  const learnDays = Math.max(1, (isFinal ? end : finalStart) - day);
  // Tính cả bài đã học hôm nay, nên học xong một bài thì phần còn lại của hôm nay giảm đi đúng một.
  const quota = Math.max(0, Math.ceil((fresh.length + learned) / learnDays) - learned);
  const known = items.filter(([, item]) => item.known);
  const due = known.filter(([, item]) => needsReview(item, day));
  let review = due;
  if (isFinal) {
    const doneToday = known.filter(([, item]) => item.last === day && !needsReview(item, day)).length;
    const waiting = known.filter(([, item]) => needsReview(item, day) || item.last < finalStart)
      .sort(([, a], [, b]) => needsReview(b, day) - needsReview(a, day) || a.step - b.step || a.last - b.last);
    const share = Math.max(0, Math.ceil((waiting.length + doneToday) / (end - day)) - doneToday);
    review = waiting.slice(0, Math.max(share, due.length));
  }
  return { day: dayString(day), isFinal, learn: fresh.slice(0, quota), review: review.map(([id]) => id) };
}

// lessons: [{ id, known, record }] theo thứ tự muốn học, record = lịch ôn của bài hoặc undefined.
// learnedToday: số bài trong phạm vi đã nắm hôm nay. Trả về các ngày từ hôm nay tới trước hôm thi, giả định làm đúng lịch.
export function planExam({ exam, today, lessons, learnedToday = 0 }) {
  const start = dayNumber(today);
  const end = dayNumber(exam.date);
  const from = Math.min(start, dayNumber(exam.from || today));
  const finalStart = end - finalDays(end - from);
  const state = new Map(lessons.map(({ id, known, record }) => [id, {
    known, step: record ? record.step : 1,
    // Tự đánh dấu "Đã nắm" mà chưa trả lời câu nào: chưa có hạn, đợi tới đợt ôn tổng.
    due: record ? dayOf(record.due) : Infinity,
    last: record ? dayOf(record.last ?? 0) : 0,
  }]));
  const days = [];
  for (let day = start; day < end; day += 1) {
    const tasks = tasksOf(day, state, { end, finalStart, learned: day === start ? learnedToday : 0 });
    days.push(tasks);
    for (const id of tasks.learn) state.set(id, { known: true, step: 1, due: day + REVIEW_DAYS[0], last: day });
    for (const id of tasks.review) {
      const { step } = state.get(id);
      state.set(id, { known: true, step: Math.min(step + 1, REVIEW_DAYS.length), due: day + REVIEW_DAYS[Math.min(step, REVIEW_DAYS.length - 1)], last: day });
    }
  }
  return days;
}
