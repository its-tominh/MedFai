// Bản đồ trí nhớ của Study: đổi lịch ôn (qlv_study_review) thành trạng thái nhớ của từng bài và từng vùng trên mô hình.
// Chỉ tính toán, không đụng DOM hay bộ nhớ trình duyệt, để npm test kiểm được.

export const DAY_MS = 86400000;
export const REVIEW_DAYS = [1, 3, 7, 14, 30];       // đúng liên tiếp thì khoảng cách giữa hai lần ôn dài dần
const SOON_MS = 2 * DAY_MS;

export const MEMORY_LABEL = { none: 'Chưa học', due: 'Cần ôn', soon: 'Sắp đến hạn', good: 'Còn nhớ tốt' };

// Lịch ôn sau một câu trả lời. Sai thì bài cần ôn lại ngay. Đúng khi đến hạn hoặc sắp đến hạn thì sang mức kế tiếp;
// đúng khi còn nhớ tốt không đẩy lịch đi xa hơn, nên làm liền nhiều câu không làm bài "vững" giả.
export function nextReview(record, correct, now = Date.now()) {
  if (!correct) return { step: 0, due: now, last: now };
  if (memoryOf(record, now).startsWith('good')) return { ...record, last: now };
  const step = record?.step || 0;
  const days = REVIEW_DAYS[Math.min(step, REVIEW_DAYS.length - 1)];
  return { step: Math.min(step + 1, REVIEW_DAYS.length), due: now + days * DAY_MS, last: now };
}

// Khoảng cách giữa lần ôn này và lần ôn sau của một bài đang nhớ.
const spanOf = (record) => REVIEW_DAYS[Math.max(1, Math.min(record.step, REVIEW_DAYS.length)) - 1] * DAY_MS;

// 'none' | 'due' | 'soon' | 'good-1'..'good-5'. Lần ôn đầu chỉ cách 1 ngày, nên "sắp đến hạn" còn phải qua nửa
// khoảng chờ: bài vừa ôn xong luôn xanh, không thành vàng ngay.
export function memoryOf(record, now = Date.now()) {
  if (!record) return 'none';
  const left = record.due - now;
  if (left <= 0) return 'due';
  if (left <= Math.min(SOON_MS, spanOf(record) / 2)) return 'soon';
  return `good-${Math.max(1, Math.min(record.step, REVIEW_DAYS.length))}`;
}

export const memoryLabel = (memory) => MEMORY_LABEL[memory.split('-')[0]];

// Bản ghi cũ chưa có "last": suy ra từ hạn ôn.
export const lastReviewOf = (record) => record.last ?? (record.step ? record.due - spanOf(record) : record.due);

// Bài chịu trách nhiệm tô màu cho từng khóa mô hình. Một khóa có thể thuộc cả bài tổng quan lẫn bài riêng: lấy bài ít
// bộ phận nhất trong số bài đã có lịch ôn, chưa bài nào có thì lấy bài ít bộ phận nhất.
export function regionOwners(nodes, reviews) {
  const owners = new Map();
  const better = (id, prev) => {
    const known = Boolean(reviews[id]) - Boolean(reviews[prev]);
    return known > 0 || (known === 0 && nodes[id].meshes.length < nodes[prev].meshes.length);
  };
  for (const id of Object.keys(nodes)) {
    for (const key of nodes[id].meshes) {
      if (key === 'skin') continue;   // tô da là cả người đổi màu, nên bài về da không có vùng riêng
      if (!owners.has(key) || better(id, owners.get(key))) owners.set(key, id);
    }
  }
  return owners;
}

const startOfDay = (ms) => new Date(ms).setHours(0, 0, 0, 0);

// Số ngày theo lịch từ hôm nay tới thời điểm ms (âm là đã qua).
export const daysFrom = (ms, now = Date.now()) => Math.round((startOfDay(ms) - startOfDay(now)) / DAY_MS);

export function dayText(ms, now = Date.now()) {
  const days = daysFrom(ms, now);
  if (days === 0) return 'hôm nay';
  if (days === -1) return 'hôm qua';
  if (days === 1) return 'ngày mai';
  const date = new Date(ms);
  return `${days < 0 ? `${-days} ngày trước` : `sau ${days} ngày`} (${date.getDate()}/${date.getMonth() + 1})`;
}
