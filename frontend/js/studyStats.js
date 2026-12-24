// Kết quả học của Study: nhật ký trả lời theo ngày và sổ câu sai. Chỉ tính toán, không đụng DOM, để npm test kiểm được.
import { addDays } from './studyExam.js';

const LOG_DAYS = 60;           // nhật ký chỉ giữ chừng này ngày gần nhất

// Nhật ký: { [ngày YYYY-MM-DD]: { n: số câu và thẻ đã làm, right: số lần đúng } }.
export function addToLog(log, day, total, right) {
  const old = log[day] || { n: 0, right: 0 };
  const next = { ...log, [day]: { n: old.n + total, right: old.right + right } };
  return Object.fromEntries(Object.entries(next).sort(([a], [b]) => (a < b ? -1 : 1)).slice(-LOG_DAYS));
}

// Các ngày tới hôm nay, cũ nhất trước; ngày không học có n = 0.
export const lastDays = (log, today, count) => Array.from({ length: count }, (_, i) => {
  const day = addDays(today, i - count + 1);
  return { day, n: 0, right: 0, ...log[day] };
});

// Số ngày học liên tiếp. Hôm nay chưa học thì chuỗi tới hôm qua vẫn còn.
export function studyStreak(log, today) {
  let day = log[today]?.n ? today : addDays(today, -1);
  let streak = 0;
  while (log[day]?.n) {
    streak += 1;
    day = addDays(day, -1);
  }
  return streak;
}

// Sổ câu sai: { ['bài:câu']: mốc ms }, số âm là đang sai, số dương là đã làm đúng lại (giữ để máy khác biết là đã xoá).
export function markWrong(wrong, id, qid, correct, now = Date.now()) {
  const key = `${id}:${qid}`;
  if (correct && !(wrong[key] < 0)) return wrong;
  return { ...wrong, [key]: correct ? now : -now };
}

// Các câu đang sai, mới sai đứng trước. Mã câu về cơ có dấu hai chấm nên chỉ tách ở dấu đầu tiên.
export const wrongList = (wrong) => Object.entries(wrong).filter(([, at]) => at < 0).sort(([, a], [, b]) => a - b).map(([key]) => {
  const cut = key.indexOf(':');
  return { id: key.slice(0, cut), qid: key.slice(cut + 1) };
});

// Khoa cần ôn thêm: nhiều câu sai và bài đến hạn đứng trước, khoa không còn gì để ôn thì bỏ.
export const weakGroups = (groups, wrongItems, isDue) => groups.map((group) => ({
  id: group.id, title: group.title,
  wrong: wrongItems.filter((item) => group.lessons.includes(item.id)).length,
  due: group.lessons.filter(isDue).length,
})).filter((row) => row.wrong || row.due).sort((a, b) => b.wrong + b.due - a.wrong - a.due);
