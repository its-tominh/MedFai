// Thi thử của Study: chia câu cho các khoa, chấm điểm, viết đồng hồ. Chỉ tính toán, không đụng DOM, để npm test kiểm được.

export const MOCK_SIZES = [10, 20, 40, 60];
export const MOCK_SECONDS = 60;                     // thời gian cho mỗi câu
export const MOCK_KEEP = 20;                        // số kết quả gần nhất được giữ lại, khớp với backend/progressRules.js

// Chia đều cho các khoa, trong mỗi khoa lại chia đều cho các bài. Bài chung nhiều khoa chỉ góp câu một lần cho khoa tới lượt trước.
// queues: Map id bài -> hàng câu hỏi đã xáo; hàng cạn thì phần thiếu dồn cho bài và khoa còn câu.
export function pickMock(groups, queues, size) {
  const rest = new Map([...queues].map(([id, list]) => [id, [...list]]));
  const rings = groups.map((group) => ({ id: group.id, lessons: [...group.lessons] }));
  const items = [];
  while (items.length < size && rings.some((ring) => ring.lessons.length)) {
    for (const ring of rings) {
      while (ring.lessons.length && !rest.get(ring.lessons[0])?.length) ring.lessons.shift();
      if (!ring.lessons.length || items.length >= size) continue;
      const id = ring.lessons.shift();
      items.push({ ...rest.get(id).shift(), group: ring.id });
      ring.lessons.push(id);
    }
  }
  return items;
}

export const isRight = (item) => item.choice === item.quiz.answer;

// { right, total, blank, groups: [{ id, right, total }] }, khoa yếu nhất đứng trước.
export function scoreMock(items) {
  const groups = new Map();
  for (const item of items) {
    const row = groups.get(item.group) || { id: item.group, right: 0, total: 0 };
    row.total += 1;
    if (isRight(item)) row.right += 1;
    groups.set(item.group, row);
  }
  return {
    right: items.filter(isRight).length,
    total: items.length,
    blank: items.filter((item) => item.choice === null).length,
    groups: [...groups.values()].sort((a, b) => a.right / a.total - b.right / b.total || b.total - a.total),
  };
}

// Câu đã trả lời, câu sai xếp sau cùng: trả lời đúng một câu khác của cùng bài không được xoá dấu "cần ôn lại".
export const answersToRecord = (items) => items.filter((item) => item.choice !== null).sort((a, b) => isRight(b) - isRight(a));

// Kết quả các lần thi: { [mốc ms]: { right, total } }, cũ trước mới sau.
export const mockList = (results) => Object.entries(results).map(([at, row]) => ({ at: Number(at), ...row })).sort((a, b) => a.at - b.at);

export const addMockResult = (results, at, { right, total }) =>
  Object.fromEntries(mockList({ ...results, [at]: { right, total } }).slice(-MOCK_KEEP).map((row) => [row.at, { right: row.right, total: row.total }]));

export function clockText(ms) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
