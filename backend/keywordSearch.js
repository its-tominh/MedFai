// Tìm theo từ khoá trong phần chữ của tài liệu (bảng knowledge_chunks), chạy cùng tìm theo nghĩa bằng Pinecone.
// Vẫn dùng được khi khoá Gemini hoặc Pinecone lỗi. Hàm thuần; câu SQL nằm ở db.searchKnowledgeText().

// Từ chỉ dạng nội dung, không phải nội dung: bỏ đi để "Giải phẫu tim" tìm "tim" chứ không tìm mọi trang có chữ "giải phẫu".
const FILLER_PHRASES = ['giải phẫu học', 'giải phẫu', 'sinh lý học', 'sinh lý', 'bệnh học', 'bệnh lý', 'dược lý', 'lâm sàng', 'cơ chế',
  'ôn tập', 'câu hỏi', 'đề kiểm tra', 'bài kiểm tra', 'trắc nghiệm', 'tổng quan', 'đại cương', 'cấu tạo', 'chức năng', 'đặc điểm', 'phân loại', 'hình thể',
  'biến chứng', 'triệu chứng', 'dấu hiệu', 'tiêu chuẩn', 'chẩn đoán', 'điều trị', 'nguyên nhân', 'nguyên tắc', 'phân độ', 'phân biệt', 'nhận biết',
  'bệnh sinh', 'vai trò', 'chống chỉ định', 'chỉ định', 'tác dụng phụ', 'tác dụng không mong muốn', 'tác dụng', 'xử trí', 'ban đầu', 'cơ bản',
  'cơ quan xung quanh', 'xung quanh', 'ra sao', 'như thế nào', 'thế nào', 'ở đâu'];
const STOPWORDS = new Set(['các', 'của', 'và', 'ở', 'trong', 'về', 'những', 'một', 'với', 'theo', 'cho', 'là', 'có', 'khi', 'do', 'từ',
  'đến', 'tại', 'hoặc', 'hay', 'được', 'bị', 'nào', 'gì', 'mấy', 'gồm', 'nhóm', 'hệ', 'vùng', 'bài', 'quiz', 'số']);
const FILLER_RE = new RegExp(`(?<![\\p{L}\\p{M}])(?:${[...FILLER_PHRASES].sort((a, b) => b.length - a.length).join('|')})(?![\\p{L}\\p{M}])`, 'gu');
const NUMERAL_RE = /^(?:\d+|[ivx]+)$/;
const MAX_WORDS = 24;
const WORD_WEIGHT = 0.2;      // từ đơn lẻ trong chủ đề nhiều từ ("thành", "ngoài")
const PAIR_WEIGHT = 1;
const TRIPLE_WEIGHT = 1.5;
const MIN_COVERAGE = 0.22;    // phần của chủ đề (tính theo cụm 2 từ) phải có trong đoạn
const MIN_WORDS = 0.7;        // phần số từ của chủ đề phải có trong đoạn: "chu kỳ kinh nguyệt" không được trả lời cho "chu kỳ tim"
const WINDOW_WORDS = 25;       // các từ của chủ đề phải nằm gần nhau trong khoảng này (chủ đề dài thì nới theo số từ)
const MIN_FREQUENCY = 5;      // không để cụm chỉ gặp một hai lần lấn át mọi cụm khác
const RRF_K = 20;

// Vế chỉ gồm từ chung ("biến chứng", "tiêu chuẩn chẩn đoán") thì sách nào cũng có, tìm riêng chỉ ra đoạn lạc đề.
export function isGeneric(text) {
  const rest = ` ${String(text ?? '').normalize('NFC').toLowerCase()} `.replaceAll(FILLER_RE, ' ');
  return (rest.match(/[\p{L}\p{M}\d]+/gu) || []).every((word) => STOPWORDS.has(word));
}

// "Giải phẫu động mạch cánh tay" -> cụm 2 và 3 từ liền nhau kèm trọng số. Từ đơn tiếng Việt rất mơ hồ ("cơ", "mạch") nên chỉ dùng khi đứng một mình.
export function keywordPhrases(text) {
  let clean = ` ${String(text ?? '').normalize('NFC').toLowerCase()} `;
  const full = clean;
  clean = clean.replaceAll(FILLER_RE, ' | ');
  if (!/[\p{L}\d]/u.test(clean.replace(/[^\p{L}\d]+/gu, (gap) => (gap.includes('|') ? '|' : ' ')))) clean = full;   // chủ đề chỉ gồm từ chung
  const runs = [[]];
  let used = 0;
  for (const token of clean.match(/[\p{L}\p{M}\d]+|[^\s\p{L}\p{M}\d]/gu) || []) {
    if (!/[\p{L}\d]/u.test(token) || STOPWORDS.has(token)) {
      if (runs.at(-1).length) runs.push([]);
    } else if (used < MAX_WORDS) {
      runs.at(-1).push(token);
      used += 1;
    }
  }
  const phrases = new Map();
  for (const run of runs) {
    const sizes = run.length === 1 ? [[1, used === 1 ? PAIR_WEIGHT : WORD_WEIGHT]] : [[2, PAIR_WEIGHT], [3, TRIPLE_WEIGHT]];
    for (const [size, weight] of sizes) {
      for (let i = 0; i + size <= run.length; i += 1) {
        const phrase = run.slice(i, i + size).join(' ');
        phrases.set(phrase, Math.max(weight, phrases.get(phrase) || 0));
      }
    }
  }
  return [...phrases].map(([phrase, weight]) => ({ phrase, weight }));
}

// Danh mục tài liệu tham khảo, bảng mục tiêu bài học và câu trắc nghiệm còn sót có nhiều từ khoá nhưng không có kiến thức.
const REFERENCES_RE = /^\s*(?:\d+\.? *)?tài liệu tham khảo/iu;
const CITATION_RE = /\bet al\b|\bdoi\b|https?:|\b10\.\d{4,}\//giu;
// Câu trắc nghiệm có cả ý sai: đưa vào prompt thì AI có thể chép ý sai làm kiến thức.
const QUIZ_RE = /^\s*phần câu hỏi ôn tập của sách đã được bỏ|mệnh đề \([ab]\)|chọn câu (?:sai|đúng|trả lời)|(?<!\p{L})nào (?:dưới|sau) đây[^.?]{0,120}[:?]|đúng hay sai \?/iu;
// Câu hỏi của sách liệt kê mệnh đề để chọn, có cả mệnh đề sai ("64. Thần kinh giữa : 1. ... 2. ... 3. ..."). Danh sách thường hiếm khi mang số từ 20 trở lên.
const STATEMENTS_RE = /(?:^|\s)(?:[2-9]\d|\d{3})\s?\.\s[^.:\n]{3,110}:\s+1\s?\.\s[\s\S]{4,400}?\s2\s?\.\s[\s\S]{4,400}?\s3\s?\.\s/u;
const GOAL_RE = /(?<!\p{L})(?:(?:thực hiện|ý thức) được|(?:trình bày|mô tả|nhận biết|nêu|kể|vẽ|liệt kê|xác định|nhận định|biết|phân biệt|lược tả|chỉ|chú thích)(?: tên)?(?: đúng)?(?: được| các| sơ đồ| tên| vị trí))(?!\p{L})/giu;
const CLOSING_RE = /^\s*(?:\d+\.? *)?(?:kết luận|ghi hồ sơ)(?!\p{L})/iu;
const MIN_GOALS = 3;
const NUMBERED_GOAL_RE = /\d\s*[).]\s*(?:trình bày|mô tả|nêu|kể|vẽ|liệt kê|xác định|phân biệt|nhận định|chỉ đúng)(?!\p{L})/giu;
const GOALS_SECTION_RE = /mục ti[êểề]u/iu;
const WEAK_FACTOR = 0.4;
// Chữ rơi ra từ hình vẽ chỉ có tên bộ phận nối nhau, gần như không có hư từ; câu văn luôn có.
const FUNCTION_WORDS = new Set(['của', 'và', 'là', 'ở', 'có', 'được', 'vào', 'từ', 'với', 'các', 'do', 'cho', 'đến', 'để', 'này', 'bởi', 'nằm', 'khi',
  'theo', 'gồm', 'một', 'hai', 'ra', 'về', 'không', 'những', 'đi', 'bị', 'tới', 'phải', 'nhau', 'nên', 'như', 'thì', 'mà', 'cần', 'sau', 'trên', 'dưới', 'trong', 'ngoài', 'trước']);
const MIN_FUNCTION_WORDS = 0.08;
const MIN_WORDS_TO_JUDGE = 15;
const CAPTION_FACTOR = 0.6;
export function passageQuality(text, section) {
  const value = String(text ?? '').normalize('NFC');
  if (REFERENCES_RE.test(value) || QUIZ_RE.test(value) || STATEMENTS_RE.test(value) || (value.match(CITATION_RE) || []).length >= 3) return 0;
  const goals = Math.max((value.match(GOAL_RE) || []).length, (value.match(NUMBERED_GOAL_RE) || []).length);
  if (CLOSING_RE.test(value) || goals >= MIN_GOALS || GOALS_SECTION_RE.test(section || '')) return WEAK_FACTOR;
  const words = value.toLowerCase().match(/[\p{L}\p{M}]+/gu) || [];
  const isCaption = words.length >= MIN_WORDS_TO_JUDGE && words.filter((w) => FUNCTION_WORDS.has(w)).length < words.length * MIN_FUNCTION_WORDS;
  return isCaption ? CAPTION_FACTOR : 1;
}

const normalizedWords = (text) => String(text ?? '').normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\d]+/gu) || [];

// `hits`: [{ phrase, rank, documentId, chunkIndex, ... }] mỗi cụm khớp một dòng. Cụm càng hiếm trong kho càng có giá trị.
export function rankKeywordHits(hits, phrases, totalChunks) {
  const words = new Set(phrases.flatMap(({ phrase }) => phrase.split(' ')).filter((w) => !NUMERAL_RE.test(w)));
  const needed = Math.ceil(words.size * MIN_WORDS);
  const reach = Math.max(WINDOW_WORDS, needed * 4);
  // Đủ từ nhưng nằm rải rác thì là đoạn về chuyện khác: "thuốc ... hạ sốt ... huyết áp" không nói về thuốc hạ huyết áp.
  const hasWords = (chunk) => {
    const section = normalizedWords(chunk.section);
    const inSection = new Set(section.filter((w) => words.has(w)));
    if (inSection.size >= needed) return true;
    const last = new Map([...inSection].map((w) => [w, Infinity]));
    return normalizedWords(chunk.text).some((word, i) => {
      if (!words.has(word)) return false;
      if (last.get(word) !== Infinity) last.set(word, i);
      return [...last.values()].filter((at) => i - at < reach).length >= needed;
    });
  };
  const frequency = new Map();
  for (const { phrase } of hits) frequency.set(phrase, (frequency.get(phrase) || 0) + 1);
  const value = new Map(phrases.map(({ phrase, weight }) => [phrase, weight * Math.log(1 + totalChunks / Math.max(MIN_FREQUENCY, frequency.get(phrase) || 0))]));
  const isTriple = (phrase) => phrase.split(' ').length === 3;   // cụm 3 từ chỉ để cộng điểm
  const total = phrases.reduce((sum, { phrase }) => sum + (isTriple(phrase) ? 0 : value.get(phrase)), 0);
  const chunks = new Map();
  for (const { phrase, rank, inSection, ...chunk } of hits) {
    const id = `${chunk.documentId}#${chunk.chunkIndex}`;
    const entry = chunks.get(id) || { ...chunk, id, covered: 0, score: 0 };
    if (!isTriple(phrase)) entry.covered += value.get(phrase);
    entry.score += value.get(phrase) * (1 + rank + (inSection ? 0.5 : 0));
    chunks.set(id, entry);
  }
  return [...chunks.values()]
    .filter(({ covered }) => covered >= total * MIN_COVERAGE)
    .filter(hasWords)
    .map((chunk) => ({ ...chunk, score: chunk.score * passageQuality(chunk.text, chunk.section) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ covered, ...chunk }) => chunk);
}

// Trộn nhiều danh sách theo thứ hạng (reciprocal rank fusion): đoạn được cả hai cách tìm thấy sẽ lên đầu.
export function fuseRankings(lists) {
  const best = new Map();
  for (const list of lists) {
    list.forEach((match, i) => {
      const entry = best.get(match.id) || { ...match, score: 0 };
      entry.score += RRF_K / (RRF_K + i + 1);
      best.set(match.id, entry);
    });
  }
  return [...best.values()].sort((a, b) => b.score - a.score);
}

// Lấy xen kẽ: mỗi danh sách lần lượt góp đoạn tốt nhất chưa có.
export function takeTurns(lists) {
  const queues = lists.map((list) => [...list]);
  const taken = new Map();
  while (queues.some((queue) => queue.length)) {
    for (const queue of queues) {
      while (queue.length && taken.has(queue[0].id)) queue.shift();
      if (queue.length) taken.set(queue[0].id, queue.shift());
    }
  }
  return [...taken.values()];
}
