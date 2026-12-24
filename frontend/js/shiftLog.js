// Sổ trực (qlv_shift): chuỗi ngày và chọn ca cho hôm nay. Chỉ tính toán, không đụng DOM hay bộ nhớ trình duyệt.
// Sổ = { last: 'YYYY-MM-DD', streak, days: [7 ngày trực gần nhất], counts: { [ca]: số lần },
//        result: { caseId, right, total, wrong: [id bài] } }

export const emptyLog = () => ({ last: '', streak: 0, days: [], counts: {}, result: null });

// Ngày theo giờ máy của người học, không theo UTC: 1 giờ sáng ở Việt Nam đã là ngày mới.
export const dayKey = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export function dayBefore(day) {
  const [y, m, d] = day.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d - 1));
}

const WEEK = 7;

// 7 ngày tới hôm nay, cũ nhất trước: { day, done }.
export function lastWeek(log, today) {
  const week = [today];
  while (week.length < WEEK) week.unshift(dayBefore(week[0]));
  return week.map((day) => ({ day, done: log.days.includes(day) }));
}

export const isDone = (log, today) => log.last === today;

// Hôm nay chưa trực thì chuỗi tới hôm qua vẫn còn; nghỉ trọn một ngày là về 0.
export const streakOf = (log, today) => (log.last === today || log.last === dayBefore(today) ? log.streak : 0);

// Ca ít gặp nhất theo thứ tự trong tệp, nên phải hết một vòng mới lặp lại.
export function pickCase(cases, log) {
  const count = (c) => log.counts[c.id] || 0;
  return cases.reduce((best, c) => (count(c) < count(best) ? c : best));
}

// Vào ca trước nửa đêm mà làm xong sau nửa đêm thì vẫn tính cho ngày đã vào ca.
export function closeShift(log, startedDay, today, result) {
  const day = startedDay === dayBefore(today) ? startedDay : today;
  if (log.last === day || log.last === today) return log;
  return {
    last: day,
    streak: log.last === dayBefore(day) ? log.streak + 1 : 1,
    days: [...log.days, day].slice(-WEEK),
    counts: { ...log.counts, [result.caseId]: (log.counts[result.caseId] || 0) + 1 },
    result,
  };
}
