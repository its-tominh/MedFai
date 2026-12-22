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
// Thời gian trình duyệt hiện giải thích trước khi sang câu mới; phải khớp NEXT_DELAY_MS trong frontend/js/playQuiz.js.
export const NEXT_QUESTION_DELAY_MS = 1_800;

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
      ? q.sources.map(clean).filter(Boolean).map((s) => s.slice(0, 150)).slice(0, 3)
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
    if (sources.length) result.sources = sources;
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
      message: 'Quiz chưa đến thời gian mở. Vui lòng quay lại sau.',
    };
  }
  if (endsAt && new Date(endsAt).getTime() < nowMs) {
    return {
      state: 'expired',
      playable: false,
      label: 'Đã hết hạn',
      message: 'Quiz này đã kết thúc thời gian tham gia.',
    };
  }
  return {
    state: 'active',
    playable: true,
    label: 'Đang mở',
    message: null,
  };
}

export function normalizePhone(raw) {
  const digits = String(raw || '').replace(/[\s.\-()]/g, '');
  const local = digits.startsWith('+84') ? `0${digits.slice(3)}` : digits.startsWith('84') && digits.length === 11 ? `0${digits.slice(2)}` : digits;
  if (!/^0[35789]\d{8}$/.test(local)) {
    throw new AppError(400, 'Số điện thoại không hợp lệ. Vui lòng nhập số di động Việt Nam 10 chữ số (VD: 0912345678).');
  }
  return local;
}

export function normalizeName(raw) {
  const name = clean(raw);
  if (name.length < 2 || name.length > 100) throw new AppError(400, 'Họ tên phải dài từ 2 đến 100 ký tự.');
  if (/[<>{}$\\]/.test(name) || /\d{3,}/.test(name)) throw new AppError(400, 'Họ tên chứa ký tự không hợp lệ.');
  return name;
}

const PLAY_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function normalizePlayId(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const id = String(raw).trim().toLowerCase();
  if (!PLAY_ID_RE.test(id)) throw new AppError(400, 'Mã lượt chơi không hợp lệ.');
  return id;
}

export function maskPhone(phone) {
  return `${phone.slice(0, 3)}****${phone.slice(-3)}`;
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
