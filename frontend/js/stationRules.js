// Phần tính toán thuần của trò Đoán bộ phận và chế độ thi chạy trạm (kiểm tra trong guessData.test.js).

const NEAR_NAMES = 6;

// Đáp án có cả hai bên thì đọc tên chung, bỏ phần "(trái)". Câu hỏi về cả nhóm hoặc mốc xương ghi sẵn tên trong "answer".
export const answerName = ({ keys, answer }, nameOf) =>
  answer || nameOf(keys[0]).replace(/ \((trái|phải)\)$/, keys.length > 1 ? '' : '$&');

export function shuffled(list, random = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Bốn tên để chọn: tên đúng và ba tên khác nhau của cùng bộ câu, lấy trong những cấu trúc nằm gần nhất để khó loại trừ.
// Câu có chung bộ phận với đáp án thì không dùng làm tên sai, vì tên đó cũng đúng.
export function stationChoices(question, set, nameOf, distance = () => 0, random = Math.random) {
  const right = answerName(question, nameOf);
  const shares = (q) => !question.spot && q.keys.some((key) => question.keys.includes(key));
  const near = set.questions.filter((q) => !shares(q)).map((q) => ({ name: answerName(q, nameOf), far: distance(q, question) }))
    .sort((a, b) => a.far - b.far).map(({ name }) => name);
  const others = [...new Set(near)].filter((name) => name && name !== right).slice(0, NEAR_NAMES);
  return shuffled([right, ...shuffled(others, random).slice(0, 3)], random);
}

// Đáp án có hai bên thì camera chỉ tới bên trái.
export function stationSide(keys) {
  const left = keys.filter((key) => key.endsWith('_l'));
  return left.length ? left : keys;
}

// Bấm trúng mốc xương: đúng xương và cách điểm mốc của một bên không quá bán kính, tính bằng mm.
export const hitsSpot = (spot, point) => spot.at.some((at) => Math.hypot(...at.map((v, i) => v - point[i])) <= spot.radius);

// Mốc ở đầu nhọn của xương: lệch một điểm ảnh là chạm sang xương bên cạnh. Vẫn tính đúng khi ngón tay
// ở sát mốc trên màn hình và chỗ chạm thật sự gần mốc trong không gian (mốc ở mặt kia thì không được tính).
const NEAR_FACTOR = 1.5;
export const nearSpot = (spot, point, offsetPx, slopPx) => offsetPx <= slopPx && hitsSpot({ ...spot, radius: spot.radius * NEAR_FACTOR }, point);

const MAX_ASKED = 5;
// Các câu đã trả lời xong, để hỏi mèo bác sĩ (companionChat.js): [{ question, answer, picked, explain, right }].
export function askedAbout(items) {
  const some = items.slice(0, MAX_ASKED);
  return {
    kind: 'question', wrong: !some[0].right, many: some.length > 1, label: some.length > 1 ? 'các câu sai' : 'câu vừa làm',
    topic: some.slice(0, 3).map(({ answer }) => answer.replace(/ \((trái|phải)\)$/, '')).join(', '),
    text: some.map(({ question, answer, picked, explain, right }) =>
      `Câu hỏi: ${question}\nĐáp án đúng: ${answer}\n${right ? 'Người học trả lời đúng' : `Người học chọn: ${picked || 'chưa chọn gì'}`}\nGiải thích: ${explain}`).join('\n\n'),
  };
}
