// Giữ câu trả lời của mèo cho những câu hỏi giống hệt nhau (câu gợi ý ai cũng bấm được), để không gọi AI lại.
// Nằm trong bộ nhớ của từng máy chủ: máy chủ khởi động lại thì mất, lần hỏi sau gọi AI như thường.
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 300;

const answers = new Map();   // key -> { at, reply }

// chat: kết quả của trimChat(). Trả về null khi câu trả lời phụ thuộc vào người hỏi: đoạn trò chuyện trước, phần đang xem hoặc tài liệu riêng.
export function cacheKey({ question, history, context, terms }, documents) {
  if (history.length || context || documents.some((d) => !d.shared)) return null;
  const words = question.normalize('NFC').toLowerCase().replace(/[\s?!.,:;"“”]+/gu, ' ').trim();
  return JSON.stringify([words, terms, documents.map((d) => d.id).sort()]);
}

export function savedAnswer(key, now = Date.now()) {
  const saved = key && answers.get(key);
  if (!saved) return null;
  if (now - saved.at > MAX_AGE_MS) {
    answers.delete(key);
    return null;
  }
  return structuredClone(saved.reply);
}

// Lời từ chối, lời khuyên đi khám (không có câu hỏi tiếp) và câu trả lời lúc tìm sách bị lỗi thì không giữ.
export function saveAnswer(key, reply, now = Date.now()) {
  if (!key || reply.searchFailed || !reply.sources.length || !reply.next.length) return;
  answers.delete(key);
  answers.set(key, { at: now, reply: structuredClone(reply) });
  if (answers.size > MAX_ENTRIES) answers.delete(answers.keys().next().value);
}
