import { createHash } from 'node:crypto';
import { AppError } from './errors.js';

// Số câu mỗi quiz: admin chọn 3–10 khi tạo bằng AI (mặc định 5); quiz tự soạn vẫn là 5 câu.
export const MIN_QUESTION_COUNT = 3;
export const MAX_QUESTION_COUNT = 10;
export const DEFAULT_QUESTION_COUNT = 5;
export const OPTION_COUNT = 4;
export const QUESTION_TYPES = ['single', 'boolean', 'multiple'];
export const TIME_LIMIT_MS = 30_000;
export const BASE_POINTS = 100;
export const POINTS_PER_SECOND = 10;
// Giảm hệ số thời gian đọc đề không trừ điểm (1–4 giây, 80 ký tự/giây) để tăng độ khó đạt điểm tối đa.
export const MIN_GRACE_MS = 1_000;
export const MAX_GRACE_MS = 4_000;
export const CHARS_PER_GRACE_SECOND = 80;
export const STREAK_MIN_COUNT = 3;
export const STREAK_BONUS_STEP = 30;
// Đồng hồ câu sau chạy từ lúc người chơi bấm "Câu tiếp" (POST /next). Trình duyệt không báo thì tự chạy sau khoảng này,
// để không ai bỏ qua bước đó mà có thêm thời gian.
export const NEXT_QUESTION_DELAY_MS = 1_800;

export const QUIZ_CATEGORIES = {
  'giai-phau': 'Giải phẫu',
  'sinh-ly': 'Sinh lý',
  'benh-hoc': 'Bệnh học',
  'duoc-ly': 'Dược lý',
  'lam-sang': 'Lâm sàng',
  khac: 'Tổng hợp',
};
export const QUIZ_CATEGORY_KEYS = Object.keys(QUIZ_CATEGORIES);

// Daily Quiz: tính số thứ tự từ ngày 24/10/2024, sang ngày mới lúc 06:00 giờ Việt Nam (GMT+7).
export const DAILY_QUIZ_EPOCH = '2024-10-24';
export const DAILY_QUIZ_ROLLOVER_HOUR_VN = 6;
const VN_OFFSET_HOURS = 7;
const DAY_MS = 86_400_000;

// Cứ 3 ngày thì 2 ngày lấy chủ đề có trong sách, 1 ngày lấy cả danh sách để vẫn có sinh lý, bệnh học, dược lý.
export const usesLibraryTopic = (dailyNumber) => dailyNumber % 3 !== 0;

// `inLibrary`: kho y khoa chung (sách giải phẫu, giáo trình cấp cứu, ghi chú First Aid và Oxford) có nội dung cho chủ đề này, câu hỏi có nguồn đối chiếu.
export const DAILY_QUIZ_TOPICS = [
  { category: 'giai-phau', shortTitle: 'Giải phẫu cơ chi trên', topic: 'Giải phẫu các nhóm cơ, đám rối cánh tay và mạch máu chi trên', inLibrary: true },
  { category: 'giai-phau', shortTitle: 'Giải phẫu chi dưới', topic: 'Giải phẫu xương, khớp gối và các nhóm cơ chi dưới', inLibrary: true },
  { category: 'giai-phau', shortTitle: 'Giải phẫu tim & mạch lớn', topic: 'Giải phẫu cấu tạo buồng tim, van tim và hệ mạch vành', inLibrary: true },
  { category: 'giai-phau', shortTitle: 'Giải phẫu đường hô hấp', topic: 'Giải phẫu thanh quản, khí phế quản, phổi và màng phổi', inLibrary: true },
  { category: 'giai-phau', shortTitle: '12 đôi dây thần kinh sọ', topic: 'Giải phẫu chức năng và đường đi 12 đôi dây thần kinh sọ não', inLibrary: true },
  { category: 'giai-phau', shortTitle: 'Giải phẫu hệ tiêu hóa', topic: 'Giải phẫu dạ dày, gan, đường mật và mạch máu ổ bụng', inLibrary: true },
  { category: 'giai-phau', shortTitle: 'Giải phẫu thận & tiết niệu', topic: 'Giải phẫu thận, niệu quản và bàng quang', inLibrary: true },
  { category: 'giai-phau', shortTitle: 'Hố nách', topic: 'Các thành của hố nách và đám rối thần kinh cánh tay', inLibrary: true },
  { category: 'giai-phau', shortTitle: 'Xương sọ mặt', topic: 'Giải phẫu xương sọ, nền sọ và khớp thái dương hàm', inLibrary: true },
  { category: 'giai-phau', shortTitle: 'Cột sống', topic: 'Đặc điểm các đốt sống cổ, ngực, thắt lưng và cột sống', inLibrary: true },
  { category: 'giai-phau', shortTitle: 'Đại não & tiểu não', topic: 'Giải phẫu bán cầu đại não, tiểu não và thân não', inLibrary: true },
  { category: 'giai-phau', shortTitle: 'Mắt & cơ vận nhãn', topic: 'Giải phẫu nhãn cầu, cơ vận nhãn và thần kinh vận nhãn', inLibrary: true },
  { category: 'giai-phau', shortTitle: 'Tai & tiền đình', topic: 'Giải phẫu tai giữa, tai trong và cơ quan tiền đình ốc tai', inLibrary: true },
  { category: 'giai-phau', shortTitle: 'Tử cung & buồng trứng', topic: 'Giải phẫu tử cung, buồng trứng và vòi tử cung', inLibrary: true },
  { category: 'giai-phau', shortTitle: 'Tĩnh mạch cửa', topic: 'Giải phẫu tĩnh mạch cửa, động mạch thân tạng và mạch máu của gan', inLibrary: true },
  { category: 'giai-phau', shortTitle: 'Động mạch chi dưới', topic: 'Giải phẫu động mạch đùi, động mạch kheo và thần kinh ngồi', inLibrary: true },
  { category: 'lam-sang', shortTitle: 'Hồi sinh tim phổi cơ bản', topic: 'Hồi sinh tim phổi cơ bản: ép tim ngoài lồng ngực và thổi ngạt', inLibrary: true },
  { category: 'lam-sang', shortTitle: 'Sơ cứu gãy xương', topic: 'Sơ cứu gãy xương, bong gân và cố định chi gãy', inLibrary: true },
  { category: 'lam-sang', shortTitle: 'Cầm máu vết thương', topic: 'Sơ cứu vết thương, cầm máu và băng ép', inLibrary: true },
  { category: 'sinh-ly', shortTitle: 'Sinh lý chu kỳ tim', topic: 'Sinh lý tuần hoàn: chu kỳ tim, cung lượng tim và điều hòa huyết áp' },
  { category: 'sinh-ly', shortTitle: 'Sinh lý hô hấp', topic: 'Sinh lý thông khí phổi, trao đổi khí và vận chuyển O2/CO2 trong máu', inLibrary: true },
  { category: 'sinh-ly', shortTitle: 'Sinh lý thận & lọc cầu thận', topic: 'Sinh lý lọc cầu thận, tái hấp thu ống thận và điều hòa dịch điện giải', inLibrary: true },
  { category: 'sinh-ly', shortTitle: 'Sinh lý nội tiết', topic: 'Sinh lý trục hạ đồi - tuyến yên - tuyến giáp và tuyến thượng thận' },
  { category: 'sinh-ly', shortTitle: 'Sinh lý máu & đông máu', topic: 'Sinh lý hồng cầu, nhóm máu ABO/Rh và cơ chế đông cầm máu', inLibrary: true },
  { category: 'sinh-ly', shortTitle: 'Sinh lý thần kinh cơ', topic: 'Sinh lý điện thế hoạt động, dẫn truyền synap và cơ chế co cơ vân', inLibrary: true },
  { category: 'benh-hoc', shortTitle: 'Tăng huyết áp', topic: 'Bệnh học tăng huyết áp: cơ chế bệnh sinh, phân độ và biến chứng cơ quan đích' },
  { category: 'benh-hoc', shortTitle: 'Đái tháo đường type 2', topic: 'Bệnh học đái tháo đường: đề kháng insulin, tiêu chuẩn chẩn đoán và biến chứng' },
  { category: 'benh-hoc', shortTitle: 'Suy tim mạn tính', topic: 'Bệnh học suy tim: cơ chế bù trừ, phân loại HFrEF/HFpEF và dấu hiệu lâm sàng', inLibrary: true },
  { category: 'benh-hoc', shortTitle: 'Bệnh phổi tắc nghẽn COPD', topic: 'Bệnh học COPD và hen phế quản: cơ chế tắc nghẽn đường thở và phân biệt', inLibrary: true },
  { category: 'benh-hoc', shortTitle: 'Loét dạ dày tá tràng', topic: 'Bệnh học viêm loét dạ dày tá tràng: vai trò H. pylori, NSAIDs và biến chứng', inLibrary: true },
  { category: 'benh-hoc', shortTitle: 'Viêm gan & xơ gan', topic: 'Bệnh học viêm gan virus B/C, tăng áp lực tĩnh mạch cửa và biến chứng xơ gan' },
  { category: 'duoc-ly', shortTitle: 'Thuốc hạ huyết áp', topic: 'Dược lý các nhóm thuốc hạ huyết áp: ACEi, ARB, CCB, lợi tiểu và chẹn beta' },
  { category: 'duoc-ly', shortTitle: 'Kháng sinh Beta-lactam', topic: 'Dược lý kháng sinh nhóm Beta-lactam: cơ chế tác dụng, phổ kháng khuẩn và đề kháng' },
  { category: 'duoc-ly', shortTitle: 'Thuốc giảm đau NSAIDs', topic: 'Dược lý NSAIDs và Paracetamol: ức chế COX, chỉ định và tác dụng không mong muốn' },
  { category: 'duoc-ly', shortTitle: 'Corticoid lâm sàng', topic: 'Dược lý Glucocorticoid: cơ chế kháng viêm, tác dụng phụ và nguyên tắc giảm liều' },
  { category: 'duoc-ly', shortTitle: 'Thuốc chống đông & kháng kết tập', topic: 'Dược lý Aspirin, Clopidogrel, Heparin và thuốc chống đông đường uống DOAC' },
  { category: 'lam-sang', shortTitle: 'Đọc ECG cơ bản', topic: 'Lâm sàng điện tâm đồ cơ bản: nhịp xoang, rung nhĩ, block nhĩ thất và dấu hiệu thiếu máu cơ tim', inLibrary: true },
  { category: 'lam-sang', shortTitle: 'Tiếp cận đau ngực cấp', topic: 'Lâm sàng tiếp cận bệnh nhân đau ngực cấp: hội chứng vành cấp, thuyên tắc phổi và bóc tách động mạch chủ' },
  { category: 'lam-sang', shortTitle: 'Rối loạn thăng bằng kiềm toan', topic: 'Lâm sàng phân tích khí máu động mạch và rối loạn toan kiềm chuyển hóa/hô hấp' },
  { category: 'lam-sang', shortTitle: 'Cấp cứu sốc phản vệ', topic: 'Lâm sàng nhận biết phân độ sốc phản vệ và xử trí Adrenalin ban đầu' },
];

const CATEGORY_KEYWORDS = [
  ['duoc-ly', /dược\s*lý|thuốc|kháng\s*sinh|nsaid|corticoid|liều\s*dùng|tác\s*dụng\s*phụ|acei|arb|heparin|aspirin|paracetamol/i],
  ['lam-sang', /lâm\s*sàng|cấp\s*cứu|chẩn\s*đoán|xử\s*trí|điện\s*tâm\s*đồ|ecg|khí\s*máu|tiếp\s*cận\s*bệnh\s*nhân|sốc\s*phản\s*vệ/i],
  ['benh-hoc', /bệnh\s*học|tăng\s*huyết\s*áp|đái\s*tháo\s*đường|suy\s*tim|copd|hen\s*phế\s*quản|viêm\s*gan|xơ\s*gan|loét\s*dạ\s*dày|ung\s*thư|biến\s*chứng|bệnh\s*sinh/i],
  ['sinh-ly', /sinh\s*lý|chu\s*kỳ\s*tim|cung\s*lượng|thông\s*khí|lọc\s*cầu\s*thận|nội\s*tiết|đông\s*máu|điện\s*thế|synap|huyết\s*áp/i],
  ['giai-phau', /giải\s*phẫu|nhóm\s*cơ|xương|khớp|thần\s*kinh\s*sọ|đám\s*rối|buồng\s*tim|van\s*tim|mạch\s*vành|nội\s*tạng|ổ\s*bụng|chi\s*trên|chi\s*dưới/i],
];

export function normalizeQuizCategory(raw, { topic = '', title = '' } = {}) {
  const key = String(raw || '').trim().toLowerCase();
  if (key && Object.prototype.hasOwnProperty.call(QUIZ_CATEGORIES, key)) return key;
  for (const [k, label] of Object.entries(QUIZ_CATEGORIES)) {
    if (key && key === label.toLowerCase()) return k;
  }
  const haystack = `${topic || ''} ${title || ''}`.trim();
  if (haystack) {
    for (const [k, re] of CATEGORY_KEYWORDS) {
      if (re.test(haystack)) return k;
    }
  }
  return 'khac';
}

function parseIsoDateUtcMs(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || '').trim());
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

// Tính ngày Daily Quiz hiện hành và số thứ tự từ epoch (mặc định 24/10/2024), chuyển ngày lúc 06:00 GMT+7.
export function dailyQuizWindow(now = new Date(), { epoch = DAILY_QUIZ_EPOCH, rolloverHourVn = DAILY_QUIZ_ROLLOVER_HOUR_VN } = {}) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const hour = Number.isFinite(Number(rolloverHourVn)) ? Math.min(23, Math.max(0, Math.floor(Number(rolloverHourVn)))) : DAILY_QUIZ_ROLLOVER_HOUR_VN;
  const shiftMs = (VN_OFFSET_HOURS - hour) * 3_600_000;
  const shifted = new Date(nowMs + shiftMs);
  const y = shifted.getUTCFullYear();
  const m = shifted.getUTCMonth();
  const d = shifted.getUTCDate();
  const dailyDate = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  const currentMidnightUtc = Date.UTC(y, m, d);
  const epochUtc = parseIsoDateUtcMs(epoch) ?? parseIsoDateUtcMs(DAILY_QUIZ_EPOCH);
  const dailyNumber = Math.max(1, Math.floor((currentMidnightUtc - epochUtc) / DAY_MS) + 1);

  const windowStartUtcMs = currentMidnightUtc - shiftMs;
  const nextRolloverMs = windowStartUtcMs + DAY_MS;
  return {
    dailyDate,
    dailyNumber,
    nextRolloverAt: new Date(nextRolloverMs),
    msUntilNextRollover: Math.max(1_000, nextRolloverMs - nowMs),
  };
}

// Chọn 1 chủ đề Daily Quiz chưa xuất hiện gần đây; trộn ngẫu nhiên trong danh sách ứng viên.
// Daily Quiz được công khai mà không qua người duyệt, nên khi có kho chung (`libraryOnly`) thì chọn chủ đề mà sách có nội dung.
export function pickDailyTopic(recentTopics = [], randomFn = Math.random, { libraryOnly = false } = {}) {
  const recentSet = new Set(
    (Array.isArray(recentTopics) ? recentTopics : [])
      .map((t) => String(t || '').trim().toLowerCase())
      .filter(Boolean)
  );
  const candidates = libraryOnly ? DAILY_QUIZ_TOPICS.filter((item) => item.inLibrary) : DAILY_QUIZ_TOPICS;
  const fresh = candidates.filter((item) => !recentSet.has(item.topic.toLowerCase()));
  const pool = fresh.length ? fresh : candidates;
  const idx = Math.floor(Math.max(0, Math.min(0.999999, Number(randomFn()) || 0)) * pool.length);
  return pool[idx];
}

const clean = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;
const MAX_IMAGE_DATA_LENGTH = 550_000;

// Số câu AI cần soạn. Thiếu hoặc không hợp lệ (ngoài 3–10, không phải số nguyên) thì dùng mặc định 5.
export function normalizeQuestionCount(raw) {
  const n = typeof raw === 'number' || (typeof raw === 'string' && raw.trim() !== '') ? Number(raw) : NaN;
  return Number.isInteger(n) && n >= MIN_QUESTION_COUNT && n <= MAX_QUESTION_COUNT ? n : DEFAULT_QUESTION_COUNT;
}

// Cơ cấu dạng câu cho N câu: mỗi dạng ít nhất 1 câu, Đúng/Sai và Chọn nhiều mỗi loại ~20%, còn lại là chọn 1.
// 3 → 1/1/1 · 5 → 3/1/1 · 8 → 4/2/2 · 10 → 6/2/2.
export function questionTypeMix(count) {
  const n = normalizeQuestionCount(count);
  const boolean = Math.max(1, Math.round(n * 0.2));
  const multiple = Math.max(1, Math.round(n * 0.2));
  return { single: n - boolean - multiple, boolean, multiple };
}

// Các dạng câu chưa có trong bộ đề (rỗng = đủ cả 3 dạng).
export function missingQuestionTypes(questions) {
  const present = new Set((Array.isArray(questions) ? questions : []).map((q) => inferQuestionType(q)));
  return QUESTION_TYPES.filter((type) => !present.has(type));
}

export function normalizeQuestionType(rawType) {
  const t = String(rawType || '').trim().toLowerCase();
  if (t === 'boolean' || t === 'true_false' || t === 'true-false' || t === 'tf') return 'boolean';
  if (t === 'multiple' || t === 'multi' || t === 'checkbox') return 'multiple';
  return 'single';
}

// Tự động suy luận loại câu hỏi nếu dữ liệu gửi lên hoặc AI trả về thiếu/lệch questionType
export function inferQuestionType(q) {
  if (!q || typeof q !== 'object') return 'single';
  const explicit = String(q.questionType || '').trim().toLowerCase();
  if (explicit === 'boolean' || explicit === 'true_false' || explicit === 'true-false') return 'boolean';
  if (explicit === 'multiple' || explicit === 'multi') return 'multiple';
  // Admin đã chọn rõ "single" thì không tự đổi sang Đúng/Sai khi lỡ để trống 2 đáp án.
  if (explicit === 'single') return 'single';

  // Nếu có mảng nhiều đáp án đúng hoặc mã hóa bitmask >= 100 -> chắc chắn là multiple
  if (Array.isArray(q.correctIndices) && q.correctIndices.length >= 2) return 'multiple';
  if (Number(q.correctIndex) >= 100) return 'multiple';
  if (/chọn nhiều|những .* nào sau đây/i.test(String(q.question || '')) && Array.isArray(q.correctIndices) && q.correctIndices.length > 1) {
    return 'multiple';
  }

  // Nếu chỉ có đúng 2 đáp án không rỗng (VD: Đúng / Sai, bỏ trống C và D) -> tự hiểu là boolean
  if (Array.isArray(q.options)) {
    const nonEmpty = q.options.map(clean).filter(Boolean);
    if (nonEmpty.length === 2) return 'boolean';
  }

  return 'single';
}

export function encodeMultiChoice(indices) {
  if (!Array.isArray(indices)) return -1;
  const cleanIdx = [...new Set(indices.map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x < OPTION_COUNT))].sort((a, b) => a - b);
  if (cleanIdx.length === 0) return -1;
  const mask = cleanIdx.reduce((acc, idx) => acc | (1 << idx), 0);
  return 100 + mask;
}

export function decodeMultiChoice(encodedOrArray) {
  if (Array.isArray(encodedOrArray)) {
    return [...new Set(encodedOrArray.map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x < OPTION_COUNT))].sort((a, b) => a - b);
  }
  const num = Number(encodedOrArray);
  if (!Number.isInteger(num) || num < 100) return [];
  const mask = num - 100;
  const res = [];
  for (let i = 0; i < OPTION_COUNT; i += 1) {
    if (mask & (1 << i)) res.push(i);
  }
  return res;
}

// Danh sách đáp án đúng của một câu, luôn là mảng (kể cả câu "chọn nhiều" chỉ có 1 đáp án đúng).
export function correctIndicesOf(question) {
  if (inferQuestionType(question) === 'multiple') {
    if (Array.isArray(question.correctIndices) && question.correctIndices.length) {
      return decodeMultiChoice(question.correctIndices);
    }
    const n = Number(question.correctIndex);
    return n >= 100 ? decodeMultiChoice(n) : decodeMultiChoice([n]);
  }
  return [Number(question.correctIndex)];
}

// Kiểm tra và chuẩn hoá đáp án người chơi gửi theo đúng dạng câu hỏi.
// single: 0–3 · boolean: 0–1 · multiple: mảng chỉ số hoặc mã 100 + bitmask (101–115), lưu dạng mã.
export function normalizeChoice(question, raw) {
  if (raw === null || raw === undefined) return null;
  const invalid = () => new AppError(400, 'Đáp án không hợp lệ.');
  if (inferQuestionType(question) === 'multiple') {
    let picked;
    if (Array.isArray(raw)) {
      if (!raw.length || raw.some((x) => !Number.isInteger(Number(x)) || Number(x) < 0 || Number(x) >= OPTION_COUNT)) throw invalid();
      picked = decodeMultiChoice(raw);
    } else {
      const n = typeof raw === 'number' || typeof raw === 'string' ? Number(raw) : NaN;
      if (Number.isInteger(n) && n >= 0 && n < OPTION_COUNT) picked = [n];
      else if (Number.isInteger(n) && n >= 101 && n <= 100 + (2 ** OPTION_COUNT - 1)) picked = decodeMultiChoice(n);
      else throw invalid();
    }
    return encodeMultiChoice(picked);
  }
  const max = inferQuestionType(question) === 'boolean' ? 1 : OPTION_COUNT - 1;
  const n = typeof raw === 'number' || typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isInteger(n) || n < 0 || n > max) throw invalid();
  return n;
}

// Kết quả chấm một câu trả về cho người chơi (sau khi đã trả lời).
export function answerResult(question, choice) {
  return {
    correct: isAnswerCorrect(question, choice),
    correctIndex: question.correctIndex,
    correctIndices: correctIndicesOf(question),
    explanation: question.explanation,
  };
}

export function isAnswerCorrect(question, choice) {
  if (!question || choice === null || choice === undefined) return false;
  const qType = inferQuestionType(question);

  if (qType === 'multiple') {
    const expected = correctIndicesOf(question);
    const actual = Array.isArray(choice)
      ? [...new Set(choice.map(Number))].sort((a, b) => a - b)
      : decodeMultiChoice(choice);
    if (expected.length === 0 || expected.length !== actual.length) return false;
    return expected.every((val, idx) => val === actual[idx]);
  }

  return Number(choice) === Number(question.correctIndex);
}

// Chọn 2 đáp án sai cho quyền trợ giúp 50/50 (chỉ áp dụng cho câu hỏi trắc nghiệm 1 đáp án đúng).
export function pickFiftyFiftyWrongIndices(question, seed = '') {
  const qType = inferQuestionType(question);
  if (qType !== 'single') {
    throw new AppError(400, 'Trợ giúp loại 50% đáp án sai không áp dụng cho câu hỏi Đúng/Sai hoặc Chọn nhiều đáp án.');
  }
  const correctIdx = Number(question?.correctIndex);
  const wrongIndices = [0, 1, 2, 3].filter((idx) => idx !== correctIdx);
  if (wrongIndices.length < 2) {
    throw new AppError(400, 'Không đủ đáp án sai để loại trừ.');
  }
  // Xáo trộn xác định theo seed (attemptId + questionIndex) để gọi lại cùng câu vẫn trả về đúng 2 đáp án sai đó.
  const str = String(seed || 'fifty');
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const keepWrongPos = Math.abs(hash) % wrongIndices.length;
  return wrongIndices.filter((_, pos) => pos !== keepWrongPos).slice(0, 2);
}

export function validateQuestionImage(rawUrl, questionNumber = 1) {
  if (rawUrl === undefined || rawUrl === null || rawUrl === '') return null;
  const trimmed = String(rawUrl).trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('data:image/')) {
    const compact = trimmed.replace(/\s+/g, '');
    if (compact.length > MAX_IMAGE_DATA_LENGTH || !DATA_IMAGE_RE.test(compact)) {
      throw new AppError(400, `Câu ${questionNumber}: ảnh tải lên không hợp lệ hoặc quá lớn (chỉ hỗ trợ PNG, JPG, WEBP, GIF).`);
    }
    return compact;
  }

  if (trimmed.length > 2_000 || /[<>"'\s]/.test(trimmed) || !/^https?:\/\/.+/i.test(trimmed)) {
    throw new AppError(400, `Câu ${questionNumber}: đường dẫn ảnh phải bắt đầu bằng http:// hoặc https://.`);
  }
  return trimmed;
}

export function validateImageCredit(rawCredit) {
  if (!rawCredit || typeof rawCredit !== 'object') return null;
  const name = clean(rawCredit.name || rawCredit.authorName || '').replace(/[<>"']/g, '').slice(0, 100);
  if (!name) return null;
  const defaultUnsplashUrl = 'https://unsplash.com/?utm_source=lazifai&utm_medium=referral';
  const cleanSafeUrl = (raw, fallback) => {
    const u = String(raw || '').trim();
    if (!u || u.length > 500 || /[<>"'\s]/.test(u) || !/^https:\/\/.+/i.test(u)) return fallback;
    return u;
  };
  return {
    name,
    authorUrl: cleanSafeUrl(rawCredit.authorUrl || rawCredit.userUrl, defaultUnsplashUrl),
    unsplashUrl: cleanSafeUrl(rawCredit.unsplashUrl || rawCredit.sourceUrl, defaultUnsplashUrl),
  };
}

export function normalizeHashtags(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const text = Array.isArray(raw) ? raw.join(' ') : String(raw);
  const tokens = text
    .split(/[\s,;]+/)
    .map((item) => item.replace(/^#+/, '').replace(/[<>"'`$\\{}()[\];:!?.~^&*%+=|/]/g, '').trim())
    .filter((item) => item.length >= 1 && item.length <= 50);
  if (tokens.length === 0) return null;
  const seen = new Set();
  const tags = [];
  for (const token of tokens) {
    const key = token.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const formatted = `#${token}`;
    if (tags.join(' ').length + formatted.length + 1 > 200) break;
    tags.push(formatted);
    if (tags.length >= 10) break;
  }
  return tags.length > 0 ? tags.join(' ') : null;
}

// Đáp án tự nhắc tới vị trí ("Cả A và B", "Đáp án C sai vì...") hoặc là dãy số tăng dần thì giữ nguyên thứ tự
const LETTER_REF_RE = /(?<!\p{L})(?:[Cc]ả|[Đđ]áp án|[Pp]hương án|[Ll]ựa chọn|[Ýý]|[Cc]âu)\s+[A-D](?![\p{L}\p{N}])/u;
const LEADING_NUMBER_RE = /^\D{0,12}(\d+(?:[.,]\d+)?)/;

function hasFixedOrder({ options, explanation }) {
  if ([...options, explanation].some((text) => LETTER_REF_RE.test(text ?? ''))) return true;
  const numbers = options.map((option) => Number(LEADING_NUMBER_RE.exec(option)?.[1]?.replace(',', '.') ?? NaN));
  return numbers.every((n, i) => Number.isFinite(n) && (i === 0 || n > numbers[i - 1]));
}

// AI hay đặt đáp án đúng ở A và gần như không bao giờ ở D, nên máy chủ tự xáo vị trí.
export function shuffleOptions(questions, random = Math.random) {
  return questions.map((q) => {
    if (q.questionType === 'boolean' || hasFixedOrder(q)) return q;
    const order = q.options.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const correct = (q.correctIndices ?? [q.correctIndex]).map((index) => order.indexOf(index)).sort((a, b) => a - b);
    return {
      ...q,
      options: order.map((index) => q.options[index]),
      correctIndex: correct.length >= 2 ? encodeMultiChoice(correct) : correct[0],
      ...(q.correctIndices ? { correctIndices: correct } : {}),
    };
  });
}

// Chuẩn hoá và kiểm tra bộ câu hỏi; ném AppError(400) với thông báo tiếng Việt nếu sai.
// `count` (khi AI soạn) buộc đúng số câu đã chọn; không truyền thì chấp nhận 3–10 câu.
export function validateQuestions(raw, { count } = {}) {
  const sizeOk = Array.isArray(raw) && (count
    ? raw.length === count
    : raw.length >= MIN_QUESTION_COUNT && raw.length <= MAX_QUESTION_COUNT);
  if (!sizeOk) {
    throw new AppError(400, count
      ? `Quiz phải có đúng ${count} câu hỏi.`
      : `Quiz phải có từ ${MIN_QUESTION_COUNT} đến ${MAX_QUESTION_COUNT} câu hỏi.`);
  }
  return raw.map((q, i) => {
    const n = i + 1;
    const questionType = inferQuestionType(q);
    const question = clean(q?.question);
    if (question.length < 5 || question.length > 300) {
      throw new AppError(400, `Câu ${n}: nội dung câu hỏi phải dài từ 5 đến 300 ký tự.`);
    }

    const expectedOptionCount = questionType === 'boolean' ? 2 : OPTION_COUNT;
    let rawOptions = Array.isArray(q?.options) ? q.options.map(clean).filter(Boolean) : [];
    if (questionType === 'boolean') {
      if (rawOptions.length === 0) rawOptions = ['Đúng', 'Sai'];
      else if (rawOptions.length > 2) rawOptions = rawOptions.slice(0, 2);
    }

    if (rawOptions.length !== expectedOptionCount) {
      throw new AppError(400, `Câu ${n}: dạng ${questionType === 'boolean' ? 'Đúng/Sai phải có 2' : 'trắc nghiệm phải có 4'} đáp án.`);
    }

    rawOptions.forEach((o, j) => {
      if (!o || o.length > 150) {
        throw new AppError(400, `Câu ${n}, đáp án ${'ABCD'[j]}: không được trống và tối đa 150 ký tự.`);
      }
    });
    if (new Set(rawOptions.map((o) => o.toLowerCase())).size !== expectedOptionCount) {
      throw new AppError(400, `Câu ${n}: các đáp án không được trùng nhau.`);
    }

    let correctIndex = Number(q?.correctIndex);
    let correctIndices = null;

    if (questionType === 'multiple') {
      let rawMulti = [];
      if (Array.isArray(q?.correctIndices) && q.correctIndices.length) {
        rawMulti = q.correctIndices;
      } else if (Array.isArray(q?.correctIndex)) {
        rawMulti = q.correctIndex;
      } else if (Number(q?.correctIndex) >= 100) {
        rawMulti = decodeMultiChoice(q.correctIndex);
      } else if (Number.isInteger(correctIndex) && correctIndex >= 0 && correctIndex < OPTION_COUNT) {
        rawMulti = [correctIndex];
      }
      const validMulti = [...new Set(rawMulti.map(Number).filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < OPTION_COUNT))].sort((a, b) => a - b);
      if (validMulti.length < 1) {
        throw new AppError(400, `Câu ${n} (Chọn nhiều đáp án): chưa chọn đáp án đúng.`);
      }
      correctIndices = validMulti;
      correctIndex = validMulti.length >= 2 ? encodeMultiChoice(validMulti) : validMulti[0];
    } else {
      if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= expectedOptionCount) {
        throw new AppError(400, `Câu ${n}: chưa chọn đáp án đúng.`);
      }
    }

    const explanation = clean(q?.explanation).slice(0, 400);
    const imageUrl = validateQuestionImage(q?.imageUrl, n);
    const imageCredit = imageUrl ? validateImageCredit(q?.imageCredit) : null;
    const sources = Array.isArray(q?.sources)
      ? q.sources.map(clean).filter(Boolean).map((s) => s.slice(0, 250)).slice(0, 3)
      : [];

    const result = {
      questionType,
      question,
      options: rawOptions,
      correctIndex,
      explanation,
    };
    if (correctIndices) result.correctIndices = correctIndices;
    if (imageUrl) {
      result.imageUrl = imageUrl;
      if (imageCredit) result.imageCredit = imageCredit;
    }
    if (sources.length) {
      result.sources = sources;
      const sourceQuote = clean(q?.sourceQuote).slice(0, 300);
      if (sourceQuote) result.sourceQuote = sourceQuote;
    }
    return result;
  });
}

export function validateTitle(raw) {
  const title = clean(raw);
  if (title.length < 3 || title.length > 200) throw new AppError(400, 'Tên quiz phải dài từ 3 đến 200 ký tự.');
  return title;
}

export function gracePeriodMs(question) {
  if (!question) return MIN_GRACE_MS;
  const qText = typeof question === 'string' ? question : String(question?.question || '');
  const optLen = Array.isArray(question?.options)
    ? question.options.reduce((sum, o) => sum + String(o || '').length, 0)
    : 0;
  const totalChars = qText.length + optLen;
  const seconds = Math.ceil(totalChars / CHARS_PER_GRACE_SECOND);
  return Math.min(MAX_GRACE_MS, Math.max(MIN_GRACE_MS, seconds * 1_000));
}

export function pointsFor(isCorrect, elapsedMs, question) {
  if (!isCorrect) return 0;
  const clampedMs = Math.min(TIME_LIMIT_MS, Math.max(0, Number(elapsedMs) || 0));
  const graceMs = gracePeriodMs(question);
  const effectiveMs = clampedMs <= graceMs
    ? 1_000
    : 1_000 + ((clampedMs - graceMs) / (TIME_LIMIT_MS - graceMs)) * (TIME_LIMIT_MS - 1_000);
  const remainingSeconds = Math.floor(Math.max(0, TIME_LIMIT_MS - effectiveMs) / 1000);
  return BASE_POINTS + remainingSeconds * POINTS_PER_SECOND;
}

// Điểm thưởng trả lời đúng liên tiếp từ chuỗi 3 trở lên: +30 ở chuỗi 3, +60 ở chuỗi 4, +90 ở chuỗi 5, cứ thế +30 mỗi câu.
export function streakBonusFor(streak, enabled = true) {
  if (!enabled || !Number.isInteger(streak) || streak < STREAK_MIN_COUNT) return 0;
  return (streak - STREAK_MIN_COUNT + 1) * STREAK_BONUS_STEP;
}

export function computeScore(questions, answers, options = {}) {
  if (!Array.isArray(answers) || answers.length !== questions.length) {
    throw new AppError(400, 'Dữ liệu bài làm không hợp lệ.');
  }
  const streakBonusEnabled = Boolean(options?.streakBonus);
  const boostsEnabled = options?.boostsEnabled !== false;
  let score = 0;
  let correctCount = 0;
  let totalMs = 0;
  let streak = 0;
  let shieldActive = false;
  let usedFreeze = false;
  let usedShield = false;

  answers.forEach((a, i) => {
    const elapsedMs = Math.min(TIME_LIMIT_MS, Math.max(0, Number(a?.elapsedMs) || 0));
    const rawChoice = a?.choice;
    const isTimeout = rawChoice === null || rawChoice === undefined || (Array.isArray(rawChoice) && rawChoice.length === 0);
    const isCorrect = !isTimeout && isAnswerCorrect(questions[i], rawChoice);

    const applyFreeze = boostsEnabled && Boolean(a?.freeze) && !usedFreeze;
    if (applyFreeze) usedFreeze = true;

    if (boostsEnabled && Boolean(a?.shield) && !usedShield) {
      usedShield = true;
      shieldActive = true;
    }

    const baseAndTimePts = pointsFor(isCorrect, applyFreeze ? 0 : elapsedMs, questions[i]);
    let bonusPts = 0;

    if (isCorrect) {
      streak += 1;
      correctCount += 1;
      bonusPts = streakBonusFor(streak, streakBonusEnabled);
    } else if (shieldActive) {
      shieldActive = false;
    } else {
      streak = 0;
    }

    score += baseAndTimePts + bonusPts;
    totalMs += isTimeout ? TIME_LIMIT_MS : elapsedMs;
  });
  return { score, correctCount, completionTime: Math.round(totalMs / 10) / 100 };
}

function parseOptionalDate(raw, fieldLabel) {
  if (raw === undefined || raw === null || raw === '') return null;
  const d = raw instanceof Date ? raw : new Date(String(raw).trim());
  if (Number.isNaN(d.getTime())) {
    throw new AppError(400, `${fieldLabel} không hợp lệ.`);
  }
  return d.toISOString();
}

export function validateSchedule({ startsAt, endsAt } = {}) {
  const startIso = parseOptionalDate(startsAt, 'Thời gian bắt đầu');
  const endIso = parseOptionalDate(endsAt, 'Thời gian kết thúc');
  if (startIso && endIso && new Date(endIso).getTime() <= new Date(startIso).getTime()) {
    throw new AppError(400, 'Thời gian kết thúc phải sau thời gian bắt đầu.');
  }
  return { startsAt: startIso, endsAt: endIso };
}

export function validateQuizStatus(raw, fallback = 'draft') {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const s = String(raw).trim().toLowerCase();
  if (s !== 'draft' && s !== 'published') {
    throw new AppError(400, 'Trạng thái quiz không hợp lệ (chỉ nhận bản nháp hoặc công khai).');
  }
  return s;
}

// VD "08:00 ngày 30/12/2026", luôn theo giờ Việt Nam vì máy chủ chạy giờ UTC.
function vietnamTime(value) {
  const at = new Date(value);
  const options = { timeZone: 'Asia/Ho_Chi_Minh' };
  return `${at.toLocaleTimeString('vi-VN', { ...options, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })} ngày ${at.toLocaleDateString('vi-VN', { ...options, day: '2-digit', month: '2-digit', year: 'numeric' })}`;
}

// "29/12/2026 15:33" cho file CSV.
export function vietnamStamp(value) {
  const [time, , date] = vietnamTime(value).split(' ');
  return `${date} ${time}`;
}

// Công khai một quiz đã qua giờ đóng thì gửi link cho lớp cũng không ai vào được.
export function assertNotEnded(status, endsAt, now = Date.now()) {
  if (status === 'published' && endsAt && new Date(endsAt).getTime() <= now) {
    throw new AppError(400, 'Giờ đóng của quiz đã qua. Bạn sửa hoặc xoá giờ đóng rồi công khai lại nhé.');
  }
}

export function getQuizAvailability(quiz, now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const status = quiz?.status || 'published';
  const startsAt = quiz?.starts_at ?? quiz?.startsAt ?? null;
  const endsAt = quiz?.ends_at ?? quiz?.endsAt ?? null;
  if (status === 'draft') {
    return {
      state: 'draft',
      playable: false,
      label: 'Bản nháp',
      message: 'Quiz này đang ở chế độ nháp, chưa mở cho người chơi.',
    };
  }
  if (startsAt && new Date(startsAt).getTime() > nowMs) {
    return {
      state: 'scheduled',
      playable: false,
      label: 'Chưa tới giờ',
      message: `Quiz chưa đến thời gian mở. Quiz mở lúc ${vietnamTime(startsAt)}.`,
    };
  }
  if (endsAt && new Date(endsAt).getTime() < nowMs) {
    return {
      state: 'expired',
      playable: false,
      label: 'Đã hết hạn',
      message: `Quiz này đã kết thúc lúc ${vietnamTime(endsAt)}.`,
    };
  }
  return {
    state: 'active',
    playable: true,
    label: 'Đang mở',
    message: null,
  };
}

export function normalizeName(raw) {
  const name = clean(raw);
  if (name.length < 2 || name.length > 100) throw new AppError(400, 'Họ tên phải dài từ 2 đến 100 ký tự.');
  if (/[<>{}$\\]/.test(name)) throw new AppError(400, 'Họ tên không được có các ký tự < > { } $ \\.');
  if (/\d{3,}/.test(name)) throw new AppError(400, 'Họ tên không được có từ 3 chữ số liền nhau.');
  return name;
}

const PLAY_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function normalizePlayId(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const id = String(raw).trim().toLowerCase();
  if (!PLAY_ID_RE.test(id)) throw new AppError(400, 'Mã lượt chơi không hợp lệ.');
  return id;
}

// Mã người chơi do trình duyệt sinh ngẫu nhiên, thay cho số điện thoại. Chỉ lưu bản băm theo từng quiz, vừa cột 15 ký tự.
export function playerKey(quizId, rawPlayerId) {
  const id = String(rawPlayerId || '').trim().toLowerCase();
  if (!PLAY_ID_RE.test(id)) throw new AppError(400, 'Trang đang mở là bản cũ. Hãy tải lại trang rồi lưu điểm lần nữa.');
  return `p${createHash('sha256').update(`${quizId}:${id}`).digest('base64url').slice(0, 14)}`;
}

// Quiz không có chủ (Daily Quiz, quiz cũ) không thuộc về ai, nên không tài khoản nào được xem đáp án hay sửa.
export function isQuizOwner(quiz, accountId) {
  return Boolean(quiz?.owner_id && accountId && quiz.owner_id === accountId);
}

export function toPublicQuiz(quiz) {
  const pub = {
    id: quiz.id,
    title: quiz.title,
    topic: quiz.topic,
    timeLimitSeconds: TIME_LIMIT_MS / 1000,
    questions: quiz.questions.map((q) => {
      const item = {
        questionType: inferQuestionType(q),
        question: q.question,
        options: q.options,
      };
      if (q.imageUrl) {
        item.imageUrl = q.imageUrl;
        const credit = validateImageCredit(q.imageCredit);
        if (credit) item.imageCredit = credit;
      }
      return item;
    }),
  };
  const hashtags = normalizeHashtags(quiz.hashtags);
  if (hashtags) pub.hashtags = hashtags;
  if (quiz.streak_bonus !== undefined || quiz.streakBonus !== undefined) {
    pub.streakBonus = Boolean(quiz.streakBonus ?? quiz.streak_bonus);
  }
  if (quiz.boosts_enabled !== undefined || quiz.boostsEnabled !== undefined) {
    pub.boostsEnabled = Boolean(quiz.boostsEnabled ?? quiz.boosts_enabled);
  }
  return pub;
}
