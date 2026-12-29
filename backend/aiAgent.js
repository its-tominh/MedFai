import { GoogleGenAI, Type } from '@google/genai';
import { AppError } from './errors.js';
import { recordTokens } from './aiUsage.js';
import { countKnowledgeChunks, getChunkTexts, searchKnowledgeText } from './db.js';
import { relatedQueries, topicParts } from './clinicalTerms.js';
import { dropMisreadAsides, dropScanNoise, repairFives } from './vietnameseText.js';
import { acupointPassage, findAcupoints } from './acupoints.js';
import { withPrintedPages } from './bookPages.js';
import { cacheKey, compareAnswer, saveAnswer, savedAnswer } from './chatCache.js';
import { askedNames, studyFacts } from './studyFacts.js';
import { chatInstruction, chatPrompt, chatQueries, chatTopic, cleanNext, dropCaptions, focusPassages, isPlainQuestion, smallTalk, tidyAnswer, trimChat, linkSources, moveCites, partialAnswer, splitNext, unescapeJson } from './chatRules.js';
import { fuseRankings, keywordPhrases, isGeneric, passageQuality, rankKeywordHits, takeTurns } from './keywordSearch.js';
import { isPineconeConfigured, pickContexts, searchVectors, textWithSection } from './vectorDb.js';
import {
  validateQuestions, validateTitle, normalizeQuestionType, encodeMultiChoice,
  normalizeQuestionCount, questionTypeMix, missingQuestionTypes, shuffleOptions, DEFAULT_QUESTION_COUNT,
} from './quizRules.js';

const GENERATION_PROVIDER = String(
  process.env.AI_PROVIDER || process.env.GENERATION_PROVIDER || process.env.GENAI_PROVIDER ||
  (process.env.MOTAPIS_API_KEY ? 'motapis' : 'gemini')
).trim().toLowerCase();

const GEMINI_MODELS = [process.env.GEMINI_MODEL || 'gemini-3.6-flash', process.env.GEMINI_FALLBACK_MODEL ?? 'gemini-3.5-flash-lite'];
const MOTAPIS_MODELS = [process.env.MOTAPIS_MODEL || 'claude-sonnet-4-6', process.env.MOTAPIS_FALLBACK_MODEL || ''];
const [MODEL, FALLBACK_MODEL] = GENERATION_PROVIDER === 'motapis' ? MOTAPIS_MODELS : GEMINI_MODELS;
// Model riêng cho trò chuyện (thường rẻ và nhanh hơn); để trống thì dùng model soạn quiz.
const CHAT_PROVIDER = String(process.env.AI_CHAT_PROVIDER || GENERATION_PROVIDER).trim().toLowerCase();
// Trên Gemini, model nhẹ đứng trước: suy nghĩ mức MEDIUM thì chữ đầu hiện sau 6 đến 13 giây, còn model soạn quiz khoảng 40 giây.
const GEMINI_CHAT_MODELS = [...GEMINI_MODELS].reverse();
const CHAT_MODELS = [...new Set([process.env.AI_CHAT_MODEL, ...(CHAT_PROVIDER === 'motapis' ? MOTAPIS_MODELS : GEMINI_CHAT_MODELS)].filter(Boolean))];
const MAX_ATTEMPTS = 2;
const KEYWORD_LIMIT = 30;
const SPARE_CONTEXTS = 2;   // tìm theo nghĩa có thể trả về đoạn trắc nghiệm hoặc danh mục tham khảo, bỏ đi vẫn còn đủ đoạn
const SEARCH_FAILED_WARNING = 'Không tìm được trong tài liệu ôn tập lúc này — AI dùng kiến thức chung, chưa dựa trên tài liệu của bạn.';
const RETRY_DELAYS_MS = [1500, 4000];
// Motapis gói miễn phí chỉ nhận 2 yêu cầu cùng lúc và trả 429 cho yêu cầu thứ ba: xếp hàng chờ, khác với hết hạn mức.
const BUSY_RE = /same time|concurren/i;
const BUSY_DELAYS_MS = [2000, 3000, 4000, 5000, 6000, 8000];
const TRANSIENT_STATUSES = new Set([500, 502, 503, 504]);
const UNSPLASH_CACHE_TTL_MS = 10 * 60 * 1000;
// Kết quả cũ (tối đa 24 giờ) vẫn được trả khi Unsplash hết hạn mức hoặc mất mạng, để admin vẫn chọn được ảnh.
const UNSPLASH_STALE_TTL_MS = 24 * 60 * 60 * 1000;
const UNSPLASH_TIMEOUT_MS = 10_000;
const unsplashCache = new Map();
// Lời gọi treo thì bỏ và chuyển sang model kế tiếp, để người hỏi không phải chờ mãi. Motapis từng mất tới 106 giây cho một câu.
const GEMINI_TIMEOUT_MS = 60_000;
const MOTAPIS_TIMEOUT_MS = 140_000;
const MEANING_TIMEOUT_MS = 20_000;
const timedOut = (err) => ['TimeoutError', 'AbortError'].includes(err?.name);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const withTimeout = (promise, ms) => {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Quá ${ms / 1000} giây không phản hồi.`)), ms); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
};

let client = null;

export function isGeminiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY);
}

export function isMotapisConfigured() {
  return Boolean(process.env.MOTAPIS_API_KEY);
}

export function isUnsplashConfigured() {
  return Boolean(process.env.UNSPLASH_ACCESS_KEY && String(process.env.UNSPLASH_ACCESS_KEY).trim());
}

export async function searchUnsplashPhotos(queryText, { perPage = 6 } = {}) {
  const key = String(process.env.UNSPLASH_ACCESS_KEY || '').trim();
  if (!key) {
    throw new AppError(503, 'Máy chủ chưa cấu hình kho ảnh Unsplash (thiếu UNSPLASH_ACCESS_KEY trong file .env).');
  }
  const q = String(queryText || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!q) return [];

  const limit = Math.min(12, Math.max(1, Number(perPage) || 6));
  const cacheKey = `${q.toLowerCase()}::${limit}`;
  const cached = unsplashCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.items;
  }
  // Lỗi tạm thời (hết hạn mức, mất mạng, Unsplash lỗi) mà còn kết quả cũ thì dùng lại; sai key thì vẫn báo.
  const staleOr = (appError) => {
    if (appError.status !== 503 && cached && cached.staleUntil > Date.now()) {
      console.warn('[unsplash] Dùng lại kết quả đã lưu cho từ khoá vì Unsplash lỗi:', appError.status);
      return cached.items;
    }
    throw appError;
  };

  const url = `https://api.unsplash.com/search/photos?query=${encodeURIComponent(q)}&per_page=${limit}&orientation=landscape&content_filter=high`;
  let res;
  try {
    res = await fetch(url, {
      headers: {
        Authorization: `Client-ID ${key}`,
        'Accept-Version': 'v1',
      },
      signal: AbortSignal.timeout(UNSPLASH_TIMEOUT_MS),
    });
  } catch (err) {
    const timeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    console.warn(`[unsplash] ${timeout ? `Quá ${UNSPLASH_TIMEOUT_MS / 1000} giây không phản hồi` : 'Mất kết nối'}:`, err.message);
    return staleOr(unsplashErrorFor({ timeout, network: !timeout }));
  }

  if (!res.ok) {
    const remaining = res.headers.get('x-ratelimit-remaining');
    const body = await res.text().catch(() => '');
    console.warn('[unsplash] HTTP', res.status, '| lượt còn lại trong giờ:', remaining ?? '?', '|', body.slice(0, 120).replace(/\s+/g, ' '));
    return staleOr(unsplashErrorFor({ status: res.status, remaining, body }));
  }

  const data = await res.json().catch(() => ({}));
  const results = Array.isArray(data?.results) ? data.results : [];
  const defaultUnsplashUrl = 'https://unsplash.com/?utm_source=lazifai&utm_medium=referral';

  const items = results
    .map((item) => {
      const regularUrl = item?.urls?.regular || item?.urls?.small || '';
      const thumbUrl = item?.urls?.small || item?.urls?.thumb || regularUrl;
      if (!regularUrl) return null;
      const rawAuthorHtml = String(item?.user?.links?.html || '').trim();
      const authorUrl = /^https:\/\/.+/i.test(rawAuthorHtml)
        ? `${rawAuthorHtml}${rawAuthorHtml.includes('?') ? '&' : '?'}utm_source=lazifai&utm_medium=referral`
        : defaultUnsplashUrl;
      return {
        id: String(item.id || ''),
        url: regularUrl,
        thumbUrl,
        alt: String(item.alt_description || item.description || q).slice(0, 160),
        credit: {
          name: String(item?.user?.name || item?.user?.username || 'Unsplash Photographer').slice(0, 100),
          authorUrl,
          unsplashUrl: defaultUnsplashUrl,
        },
      };
    })
    .filter(Boolean);

  if (items.length > 0) {
    if (unsplashCache.size >= 100) {
      const oldestKey = unsplashCache.keys().next().value;
      unsplashCache.delete(oldestKey);
    }
    unsplashCache.delete(cacheKey);
    unsplashCache.set(cacheKey, {
      items,
      expiresAt: Date.now() + UNSPLASH_CACHE_TTL_MS,
      staleUntil: Date.now() + UNSPLASH_STALE_TTL_MS,
    });
  }
  return items;
}

// Đổi lỗi Unsplash thành câu tiếng Việt cho admin. Unsplash báo hết hạn mức bằng 429, hoặc 403 kèm
// X-Ratelimit-Remaining: 0 / "Rate Limit Exceeded" — trước đây bị báo nhầm thành "key không hợp lệ".
export function unsplashErrorFor({ status, remaining, body = '', timeout = false, network = false } = {}) {
  if (timeout) return new AppError(502, 'Kho ảnh Unsplash phản hồi quá chậm (quá 10 giây). Vui lòng thử lại.');
  if (network) return new AppError(502, 'Không kết nối được tới kho ảnh Unsplash. Kiểm tra mạng của máy chủ rồi thử lại.');
  const rateLimited = status === 429
    || (status === 403 && (String(remaining) === '0' || /rate limit/i.test(String(body))));
  if (rateLimited) {
    return new AppError(429, 'Kho ảnh Unsplash đã hết lượt tìm trong giờ này (bản thử nghiệm chỉ có 50 lượt/giờ). Vui lòng thử lại sau ít phút hoặc tải ảnh từ máy lên.');
  }
  if (status === 401 || status === 403) {
    return new AppError(503, 'UNSPLASH_ACCESS_KEY không hợp lệ hoặc đã bị thu hồi. Kiểm tra lại "Access Key" trong trang Unsplash Developers.');
  }
  return new AppError(502, `Kho ảnh Unsplash tạm thời lỗi (HTTP ${status}). Vui lòng thử lại.`);
}

export function getGenerationProvider() {
  return GENERATION_PROVIDER;
}

export function getAiGenerationStatus() {
  if (GENERATION_PROVIDER === 'motapis') {
    return isMotapisConfigured() ? { ok: true, provider: 'motapis', model: MODEL, chatModel: CHAT_MODELS[0] } : { ok: false, provider: 'motapis', message: 'Chưa cấu hình MOTAPIS_API_KEY' };
  }
  return isGeminiConfigured() ? { ok: true, provider: 'gemini', model: MODEL, chatModel: CHAT_MODELS[0] } : { ok: false, provider: 'gemini', message: 'Chưa cấu hình GEMINI_API_KEY' };
}

// Người dùng không sửa được cấu hình nên chỉ thấy câu dễ hiểu; tên biến thiếu nằm trong nhật ký máy chủ.
function notConfigured(name) {
  console.error(`[aiAgent] Thiếu ${name} trong file .env.`);
  return new AppError(503, 'Phần AI chưa sẵn sàng. Bạn thử lại sau nhé.');
}

function getClient(provider = GENERATION_PROVIDER) {
  if (provider === 'motapis') {
    if (!isMotapisConfigured()) {
      throw notConfigured('MOTAPIS_API_KEY');
    }
    return null;
  }
  return geminiClient();
}

function geminiClient() {
  if (!isGeminiConfigured()) {
    throw notConfigured('GEMINI_API_KEY');
  }
  if (!client) client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return client;
}

// ---------- Nén ngữ cảnh RAG (giảm token INPUT mà giữ nguyên dữ kiện trong tài liệu) ----------

function tokenizeKeywords(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

// Loại bỏ ký tự trang trí markdown, URL dài, câu trùng lặp và giữ lại các câu giàu thông tin nhất theo chủ đề.
export function compressContextText(text, topic = '', maxChars = 420) {
  const cleaned = String(text || '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[`*_~#>|]+/g, ' ')
    .replace(/[-=]{3,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (cleaned.length <= maxChars) return cleaned;

  const sentences = cleaned
    .split(/(?<=[.!?…;])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12);
  if (sentences.length <= 1) return cleaned.slice(0, maxChars).trim();

  const topicWords = new Set(tokenizeKeywords(topic));
  const scored = sentences.map((sentence, index) => {
    const lower = sentence.toLowerCase();
    let score = 0;
    for (const w of topicWords) {
      if (lower.includes(w)) score += 3;
    }
    // Ưu tiên câu chứa số liệu, phần trăm, đơn vị y khoa hoặc thông tin định lượng.
    if (/\d/.test(sentence)) score += 2;
    if (/%|(?<!\p{L})(?:mcg|µg|mg|kg|g|ml|dl|mmol|mmhg|meq|iu|bpm|giờ|ngày|tuần|tháng|năm)(?!\p{L})/iu.test(sentence)) score += 1.5;
    if (index === 0) score += 1;
    return { sentence, index, score };
  });

  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  const picked = [];
  let totalLen = 0;
  for (const item of scored) {
    const nextLen = totalLen + (picked.length ? 1 : 0) + item.sentence.length;
    if (nextLen > maxChars && picked.length > 0) continue;
    picked.push(item);
    totalLen = nextLen;
    if (totalLen >= maxChars * 0.92) break;
  }

  picked.sort((a, b) => a.index - b.index);
  const joined = picked.map((p) => p.sentence).join(' ').trim();
  return joined.length <= maxChars ? joined : joined.slice(0, maxChars).trim();
}

// Lượng tài liệu AI được đọc tăng theo số câu: khoảng 4.000 ký tự cho 5 câu, 8.000 cho 10 câu.
const CONTEXT_CHARS_PER_QUESTION = 800;
const CONTEXT_CHUNK_CHARS = 900;

export function contextBudget(count) {
  const maxTotalChars = count * CONTEXT_CHARS_PER_QUESTION;
  // Dư một đoạn vì các đoạn liền nhau có phần gối lên nhau sẽ bị bỏ.
  return { maxTotalChars, maxPerChunk: CONTEXT_CHUNK_CHARS, maxContexts: Math.ceil(maxTotalChars / CONTEXT_CHUNK_CHARS) + 1 };
}

export function compressContexts(contexts, topic, { maxPerChunk, maxTotalChars }) {
  if (!Array.isArray(contexts) || contexts.length === 0) return [];
  const seenSentences = new Set();
  const out = [];
  let usedChars = 0;

  for (const ctx of contexts) {
    if (!ctx?.text) continue;
    const rawSentences = String(ctx.text)
      .split(/(?<=[.!?…;])\s+|\n+/)
      .map((s) => s.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const uniqueSentences = rawSentences.filter((s) => {
      const key = s.toLowerCase();
      if (key.length > 20 && seenSentences.has(key)) return false;
      if (key.length > 20) seenSentences.add(key);
      return true;
    });
    const budgetLeft = maxTotalChars - usedChars;
    if (budgetLeft < 80) break;
    const chunkText = compressContextText(uniqueSentences.join(' '), topic, Math.min(maxPerChunk, budgetLeft));
    if (!chunkText) continue;
    out.push({ ...ctx, text: chunkText });
    usedChars += chunkText.length;
  }
  return out;
}

// ---------- Schema & Prompt tối ưu token (chỉ bật trường cần thiết, không lặp đáp án) ----------

function quizSchema(count, { hasContext = false, needImages = false } = {}) {
  const itemProps = {
    questionType: {
      type: Type.STRING,
      format: 'enum',
      enum: ['single', 'boolean', 'multiple'],
      description: 'single (4 đáp án, 1 đúng), boolean (2 đáp án Đúng/Sai), multiple (4 đáp án, 1-3 đúng)',
    },
    question: { type: Type.STRING, description: 'Câu hỏi tiếng Việt, ngắn gọn ≤180 ký tự' },
    options: {
      type: Type.ARRAY,
      minItems: '2',
      maxItems: '4',
      items: { type: Type.STRING, description: 'Đáp án tiếng Việt ≤90 ký tự' },
    },
    correctIndices: {
      type: Type.ARRAY,
      items: { type: Type.INTEGER },
      description: 'Chỉ số đáp án đúng: [0..3] (1 phần tử cho single/boolean, 1-3 phần tử cho multiple)',
    },
    explanation: { type: Type.STRING, description: 'Giải thích trực tiếp 1 câu ngắn gọn ≤140 ký tự, không mở đầu rườm rà' },
  };
  const required = ['questionType', 'question', 'options', 'correctIndices', 'explanation'];
  const ordering = ['questionType', 'question', 'options', 'correctIndices', 'explanation'];

  if (hasContext) {
    itemProps.sourceRefs = {
      type: Type.ARRAY,
      items: { type: Type.INTEGER },
      description: 'Số thứ tự [n] tài liệu đã dùng; [] nếu kiến thức chung',
    };
    itemProps.sourceQuote = {
      type: Type.STRING,
      description: 'Chép nguyên văn 8-20 từ liên tiếp trong tài liệu [n] chứng minh đáp án; "" nếu kiến thức chung',
    };
    ordering.push('sourceRefs', 'sourceQuote');
  }
  if (needImages) {
    itemProps.imageQuery = {
      type: Type.STRING,
      description: '2-3 từ tiếng Anh mô tả ảnh Unsplash',
    };
    ordering.push('imageQuery');
  }

  return {
    type: Type.OBJECT,
    properties: {
      title: { type: Type.STRING, description: 'Tên quiz tiếng Việt hấp dẫn ≤80 ký tự' },
      questions: {
        type: Type.ARRAY,
        minItems: String(count),
        maxItems: String(count),
        items: {
          type: Type.OBJECT,
          properties: itemProps,
          required,
          propertyOrdering: ordering,
        },
      },
    },
    required: ['title', 'questions'],
    propertyOrdering: ['title', 'questions'],
  };
}

// Ít hơn chừng này đoạn thì sách chỉ nhắc thoáng qua chủ đề, ép đủ số câu sẽ thành hỏi lạc đề.
const ENOUGH_CONTEXTS = 3;
const MAX_ASKED_CHARS = 110;

function systemInstruction(count, { contextCount = 0, needImages = false } = {}) {
  const mix = questionTypeMix(count);
  const rules = [
    'Bạn là giảng viên y khoa biên soạn câu hỏi ôn tập cho sinh viên y Việt Nam.',
    `Soạn ĐÚNG ${count} câu tiếng Việt có dấu, ngắn gọn, tự nhiên, xen kẽ đủ 3 dạng ("questionType"):`,
    `- "single" (${mix.single} câu): 4 đáp án khác nhau, correctIndices có 1 chỉ số [0..3].`,
    `- "boolean" (${mix.boolean} câu): options=["Đúng","Sai"], correctIndices=[0] hoặc [1].`,
    `- "multiple" (${mix.multiple} câu): 4 đáp án khác nhau, correctIndices có 2-3 chỉ số đúng (VD [0,2]).`,
    '- "explanation": 1 câu ngắn (≤140 ký tự) nêu thẳng lý do, bỏ cụm "Đáp án đúng là vì...".',
    '- Không dùng "Tất cả đáp án trên"/"Không đáp án nào", không bịa số liệu, liều thuốc hay khuyến cáo điều trị.',
    '- Dùng thuật ngữ y khoa tiếng Việt chuẩn (giải phẫu, sinh lý, bệnh học, dược lý, lâm sàng); chỉ hỏi kiến thức đã được thừa nhận rộng rãi, đáp án không gây tranh cãi, văn phong học thuật.',
  ];
  if (contextCount >= ENOUGH_CONTEXTS) {
    rules.push(`- Ưu tiên tối thiểu ${Math.min(count, Math.max(3, Math.ceil(count * 0.6)))} câu từ TÀI LIỆU THAM KHẢO và gắn "sourceRefs": [n].`);
  } else if (contextCount) {
    rules.push('- TÀI LIỆU THAM KHẢO chỉ dùng cho câu đúng chủ đề và gắn "sourceRefs": [n]; đoạn nào nói chuyện khác thì bỏ qua.');
  }
  if (needImages) {
    rules.push('- Mỗi câu có "imageQuery": 2-3 từ tiếng Anh cụ thể để tìm ảnh Unsplash.');
  }
  rules.push('- Chỉ trả về 1 JSON object hợp lệ, không markdown.');
  return rules.join('\n');
}

function buildCompactJsonShape({ hasContext = false, needImages = false } = {}) {
  const extra = `${hasContext ? ', "sourceRefs": [], "sourceQuote": ""' : ''}${needImages ? ', "imageQuery": "human heart"' : ''}`;
  return `{"title": "Tên quiz", "questions": [
  {"questionType": "single", "question": "...", "options": ["...", "...", "...", "..."], "correctIndices": [2], "explanation": "..."${extra}},
  {"questionType": "boolean", "question": "...", "options": ["Đúng", "Sai"], "correctIndices": [0], "explanation": "..."${extra}},
  {"questionType": "multiple", "question": "...", "options": ["...", "...", "...", "..."], "correctIndices": [0, 3], "explanation": "..."${extra}}
]}`;
}

export function buildPrompt(topic, contexts, count, { needImages = false, asked = [] } = {}) {
  const hasContext = contexts.length > 0;
  const ref = hasContext
    ? `TÀI LIỆU THAM KHẢO:\n${contexts
        .map((c, i) => `[${i + 1}] ${c.title}: ${textWithSection(c)}`)
        .join('\n')}\n\n`
    : '';
  const mix = questionTypeMix(count);
  return `${ref}Chủ đề: "${topic}". Số câu: ${count} (${mix.single} single, ${mix.boolean} boolean, ${mix.multiple} multiple).\n`
    + (hasContext
      ? 'Câu nào dựa trên tài liệu thì "sourceRefs" ghi [n] và "sourceQuote" chép NGUYÊN VĂN 8-20 từ liên tiếp trong tài liệu [n] chứng minh đáp án đúng, không sửa chữ, không dịch. Câu từ kiến thức chung để [] và "".\n'
      : '')
    + (asked.length ? `ĐÃ HỎI ở các bộ trước, hãy hỏi ý khác, không viết lại:\n${asked.map((q) => `- ${q.slice(0, MAX_ASKED_CHARS)}`).join('\n')}\n` : '')
    + 'Các đáp án của một câu dài ngang nhau, đáp án đúng không được dài hơn hẳn. Câu boolean có cả câu Đúng và câu Sai khi có từ 2 câu.\n'
    + `Trả về DUY NHẤT 1 JSON object theo mẫu (mảng "questions" đúng ${count} phần tử):\n`
    + buildCompactJsonShape({ hasContext, needImages });
}

const SUBQUERY_SCHEMA = { type: Type.ARRAY, items: { type: Type.STRING }, maxItems: '2' };

function normalizeAiContent(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) {
    return value.map((entry) => normalizeAiContent(entry)).filter(Boolean).join('\n');
  }
  if (typeof value === 'object') {
    if (typeof value.content !== 'undefined') return normalizeAiContent(value.content);
    if (typeof value.text !== 'undefined') return normalizeAiContent(value.text);
    if (typeof value.message !== 'undefined') return normalizeAiContent(value.message);
    if (typeof value.output_text !== 'undefined') return normalizeAiContent(value.output_text);
    if (Array.isArray(value.parts)) return normalizeAiContent(value.parts);
    if (value.type === 'text' && typeof value.text === 'string') return normalizeAiContent(value.text);
    return JSON.stringify(value);
  }
  return String(value);
}

function findJsonBlock(candidate) {
  if (!candidate || typeof candidate !== 'string') return null;
  const text = candidate.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim();
  for (let start = 0; start < text.length; start += 1) {
    const ch = text[start];
    if (ch !== '{' && ch !== '[') continue;
    const stack = [];
    let inString = false;
    let escaped = false;
    for (let i = start; i < text.length; i += 1) {
      const current = text[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (current === '\\') {
          escaped = true;
        } else if (current === '"') {
          inString = false;
        }
        continue;
      }
      if (current === '"') {
        inString = true;
        continue;
      }
      if (current === '{' || current === '[') {
        stack.push(current);
      } else if (current === '}' || current === ']') {
        const last = stack.pop();
        if (last === '{' && current !== '}') return null;
        if (last === '[' && current !== ']') return null;
        if (stack.length === 0) {
          const maybe = text.slice(start, i + 1);
          try {
            const parsed = JSON.parse(maybe);
            if (parsed && typeof parsed === 'object') return maybe;
          } catch {
            // bỏ qua, thử khối JSON tiếp theo.
          }
          break;
        }
      }
    }
  }
  return null;
}

function extractJsonPayload(rawText) {
  if (!rawText) return null;
  const normalized = normalizeAiContent(rawText);
  const candidates = [
    normalized,
    String(rawText).trim(),
    normalized.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim(),
  ];

  for (const candidate of candidates) {
    if (!candidate) continue;
    const block = findJsonBlock(candidate);
    if (block) {
      try {
        const parsed = JSON.parse(block);
        if (parsed && typeof parsed === 'object') return parsed;
      } catch {
        // tiếp tục
      }
    }
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch {
      // tiếp tục
    }
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        const parsed = JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
        if (parsed && typeof parsed === 'object') return parsed;
      } catch {
        // tiếp tục
      }
    }
  }

  return null;
}

function recordGeminiTokens(model, response) {
  const usage = response.usageMetadata;
  // Token suy nghĩ của Gemini tính tiền như token trả lời nhưng nằm ở trường riêng.
  if (usage) recordTokens(model, usage.promptTokenCount, (usage.candidatesTokenCount ?? 0) + (usage.thoughtsTokenCount ?? 0));
}

export function thinkingLevelFor(model, preferred) {
  if (preferred === 'MINIMAL' && /3\.[78]|2\.5|gemini-4/i.test(String(model || ''))) return 'LOW';
  return preferred;
}

export async function expandQueries(topic, { provider = GENERATION_PROVIDER, models = GEMINI_MODELS } = {}) {
  // Với Motapis hoặc khi không có Gemini client, tránh gọi thừa 1 lượt LLM; truy vấn trực tiếp theo chủ đề.
  if (provider === 'motapis' || !isGeminiConfigured()) {
    return [];
  }
  const subqueryModel = models[1] || models[0];
  if (!subqueryModel) return [];
  try {
    const response = await getClient('gemini').models.generateContent({
      model: subqueryModel,
      contents: `Chủ đề: "${topic}". Tạo tối đa 2 truy vấn tìm kiếm ngắn (<12 từ, tiếng Việt) khai thác khía cạnh khác nhau.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: SUBQUERY_SCHEMA,
        temperature: 0.3,
        thinkingConfig: { thinkingLevel: thinkingLevelFor(subqueryModel, 'MINIMAL') },
      },
    });
    recordGeminiTokens(subqueryModel, response);
    const list = extractJsonPayload(response.text) || [];
    return Array.isArray(list) ? list.filter((q) => typeof q === 'string').map((q) => q.slice(0, 160)).slice(0, 2) : [];
  } catch (err) {
    console.warn('[aiAgent] Không tách được truy vấn con:', err.status || '', err.message);
    return [];
  }
}

// Đo trên kho sách chung (25/12/2026): chủ đề sách không dạy ("Lao phổi", "Cường giáp") vẫn đạt tới 0,694.
const MEANING_ONLY_SCORE = 0.7;

// Tìm bằng hai cách rồi trộn thứ hạng: theo nghĩa (Pinecone) và theo từ khoá (chữ lưu trong PostgreSQL).
// Một cách hỏng thì cách kia vẫn cho AI đoạn sách để dựa vào. Trả về lỗi để chỗ gọi quyết định có báo người dùng không.
// `wholeTopic`: truy vấn là chủ đề quiz, sách chung hầu như không có từ khớp thì đoạn chỉ "gần nghĩa" phải thật gần mới được dùng.
export async function findPassages(documents, queries, budget, { byMeaning = searchVectors, byKeyword = searchKeywords, loadText = getChunkTexts, wholeTopic = false } = {}) {
  const embedded = documents.filter((d) => d.embedded !== false);
  const [meaning, keyword] = await Promise.allSettled([
    isPineconeConfigured() && embedded.length ? withTimeout(byMeaning(embedded, queries, budget), MEANING_TIMEOUT_MS) : [],
    byKeyword(documents, queries),
  ]);
  for (const result of [meaning, keyword]) {
    if (result.status === 'rejected') console.error('[aiAgent] Một cách tìm trong tài liệu bị lỗi:', result.reason?.message);
  }
  const shared = new Set(documents.filter((d) => d.shared).map((d) => d.id));
  if (wholeTopic && meaning.status === 'fulfilled' && keyword.status === 'fulfilled' && keyword.value.length < 2) {
    meaning.value = meaning.value.filter((m) => m.score >= MEANING_ONLY_SCORE || !shared.has(m.metadata.docId));
  }
  const lists = [meaning, keyword].filter((r) => r.status === 'fulfilled').map((r) => r.value);
  const picked = pickContexts(fuseRankings(lists), budget.maxContexts + SPARE_CONTEXTS);
  const contexts = picked.length ? await withStoredText(picked, loadText) : [];
  return {
    contexts: contexts.filter((c) => passageQuality(c.text, c.section) > 0).slice(0, budget.maxContexts)
      .map((c) => (shared.has(c.docId) ? withPrintedPages(c) : c)),
    failed: [meaning, keyword].some((r) => r.status === 'rejected'),
  };
}

// Chữ trong PostgreSQL là bản gốc (có thể đã được sửa sau khi tạo vector); không đọc được thì dùng bản lưu kèm vector.
async function withStoredText(contexts, loadText) {
  try {
    const stored = new Map((await loadText(contexts.map((c) => c.id))).map((row) => [row.id, row]));
    return contexts.map((c) => {
      const passage = { ...c, ...stored.get(c.id) };
      return { ...passage, text: dropMisreadAsides(repairFives(dropScanNoise(passage.text))) };
    });
  } catch (err) {
    console.error('[aiAgent] Không đọc được chữ của đoạn tài liệu:', err.message);
    return contexts;
  }
}

// Thêm cách gọi trong sách ("khớp háng" -> "khớp hông"); tìm theo nghĩa không cần vì mỗi truy vấn tốn một lượt Gemini.
// Mỗi truy vấn được xếp hạng riêng rồi mới trộn, để truy vấn phụ không làm loãng chủ đề chính. Chủ đề nhiều vế thì các vế
// lần lượt góp đoạn đứng đầu của mình, để vế nào cũng có đoạn sách trong số đoạn ít ỏi gửi cho AI.
const SUBJECT_RE = /^\s*(?:bệnh học|dược lý(?: học)?|lâm sàng|điều trị|chẩn đoán)\s+([^:]{3,}):/iu;

async function searchKeywords(documents, queries) {
  const groups = queries.flatMap((query) => [...topicParts(query).filter((part) => !isGeneric(part)), query])
    .map((query) => [...relatedQueries(query), query].map(keywordPhrases).filter((phrases) => phrases.length))
    .filter((group) => group.length);
  if (!groups.length || !documents.length) return [];
  const ids = documents.map((d) => d.id);
  const [hits, total] = await Promise.all([
    searchKnowledgeText(ids, [...new Set(groups.flat(2).map((p) => p.phrase))]),
    countKnowledgeChunks(ids),
  ]);
  const rank = (phrases) => {
    const wanted = new Set(phrases.map((p) => p.phrase));
    return rankKeywordHits(hits.filter((h) => wanted.has(h.phrase)), phrases, total).slice(0, KEYWORD_LIMIT);
  };
  const subjects = queries.map((query) => SUBJECT_RE.exec(query.normalize('NFC'))?.[1]).filter((subject) => subject && !isGeneric(subject));
  // Sách không nhắc tới bệnh hay thuốc đứng đầu chủ đề thì các vế sau ("đề kháng", "biến chứng") cũng là chuyện khác.
  if (subjects.length === queries.length && !subjects.some((subject) => [...relatedQueries(subject), subject].some((q) => rank(keywordPhrases(q)).length))) return [];
  const lists = groups.map((group) => fuseRankings(group.map(rank)));
  const ranked = groups.length > queries.length ? fuseRankings([takeTurns(lists)]) : fuseRankings(lists);
  return ranked.slice(0, KEYWORD_LIMIT).map(({ id, score, documentId, title, text, pageFrom, pageTo, section }) => ({
    id, score, metadata: { docId: documentId, title, text, pageFrom, pageTo, section },
  }));
}

async function retrieveContexts(topic, documents, count, warnings) {
  if (documents.length === 0) {
    warnings.push('Bạn chưa nạp tài liệu nào — AI dùng kiến thức chung. Hãy nạp bài giảng ở tab "Tài liệu ôn tập".');
    return [];
  }
  const budget = contextBudget(count);
  try {
    const { contexts: rawContexts, failed } = await findPassages(documents, [topic, ...(await expandQueries(topic))], budget, { wholeTopic: true });
    if (rawContexts.length === 0) {
      warnings.push(failed ? SEARCH_FAILED_WARNING : 'Tài liệu ôn tập chưa có nội dung liên quan đến chủ đề này — AI dùng kiến thức chung.');
      return [];
    }
    return compressContexts(rawContexts, topic, budget);
  } catch (err) {
    console.error('[aiAgent] Tìm trong tài liệu thất bại:', err.message);
    warnings.push(SEARCH_FAILED_WARNING);
    return [];
  }
}

// Nhãn nguồn: "Tên tài liệu (trang 12)"; nguồn không chia trang thì ghi tên chương/bài. Chưa biết số in trên giấy
// (`printed`) thì trang tính theo file, có thể lệch nên phải nói rõ là trang PDF.
export function sourceLabel({ title, pageFrom, pageTo, section, printed }) {
  if (pageFrom) return `${title} (trang ${printed ? '' : 'PDF '}${pageTo > pageFrom ? `${pageFrom}-${pageTo}` : pageFrom})`;
  if (!section) return title;
  return `${title} (${section.length > 60 ? `${section.slice(0, 57).trim()}...` : section})`;
}

const MIN_QUOTE_WORDS = 5;
const MIN_QUOTE_PART_WORDS = 3;
// Phần trong ngoặc được phép bỏ qua, trừ khi nó làm đổi nghĩa của câu ("trừ ...", "không ...")
const ASIDE_RE = /\((?![^()]*(?<!\p{L})(?:trừ|không|ngoại)(?!\p{L}))[^()]{1,80}\)/giu;

// Chỉ giữ chữ cái không dấu và số: AI thường tự sửa lỗi dấu của sách scan ("đâu tụy" thành "đầu tụy") khi chép lại.
function plainWords(value) {
  return String(value ?? '').normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().replace(/đ/g, 'd')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// Câu trích có nằm nguyên văn trong đoạn tài liệu không. AI được phép lược bằng "...", khi đó mọi vế đều phải có mặt.
export function quoteInText(quote, text) {
  const parts = String(quote ?? '').split(/\.{3,}|…/).map(plainWords).filter(Boolean);
  const wordCounts = parts.map((part) => part.split(' ').length);
  if (wordCounts.reduce((sum, n) => sum + n, 0) < MIN_QUOTE_WORDS) return false;
  if (wordCounts.some((n) => n < MIN_QUOTE_PART_WORDS)) return false;
  const found = (haystack, needles) => needles.every((part) => haystack.includes(` ${part} `));
  if (found(` ${plainWords(text)} `, parts)) return true;
  // Sách kèm tên Latin trong ngoặc ngay giữa câu, AI thường bỏ phần đó khi trích
  const shortParts = String(quote).replace(ASIDE_RE, ' ').split(/\.{3,}|…/).map(plainWords).filter(Boolean);
  if (shortParts.join(' ').split(' ').length < MIN_QUOTE_WORDS) return false;
  return found(` ${plainWords(String(text ?? '').replace(ASIDE_RE, ' '))} `, shortParts);
}

// Nguồn chỉ được ghi khi câu trích của AI có thật trong đoạn đã gửi, và trang lấy theo đoạn chứa câu trích,
// không theo số AI tự khai (AI có thể ghi nhầm số).
export function attachSources(questions, contexts) {
  if (!Array.isArray(questions)) return questions;
  return questions.map((q) => {
    const { sourceRefs, sourceQuote, ...rest } = q || {};
    const refs = Array.isArray(sourceRefs) ? sourceRefs : [];
    const cited = refs.map((n) => contexts[Number(n) - 1]).filter(Boolean);
    const match = [...cited, ...contexts].find((c) => quoteInText(sourceQuote, textWithSection(c)));
    if (!match) return { ...rest, sources: [] };
    return { ...rest, sources: [sourceLabel(match)], sourceQuote: String(sourceQuote).trim() };
  });
}

const NEGATIVE_QUESTION_RE = /(?<!\p{L})(không|ngoại trừ|trừ|sai|chưa)(?!\p{L})/iu;

// Câu trích nhắc nguyên văn một lựa chọn SAI, còn đáp án đúng thì không: nhiều khả năng AI đánh dấu nhầm.
// Chỉ là dấu hiệu nghi ngờ nên bỏ qua câu hỏi phủ định và lựa chọn đã có sẵn trong câu hỏi hoặc trong đáp án đúng.
export function suspectAnswers(questions) {
  const suspects = [];
  for (const [index, q] of questions.entries()) {
    if (!q.sourceQuote) continue;
    const found = q.questionType === 'boolean' ? suspectBoolean(q) : suspectChoice(q);
    if (found) suspects.push({ number: index + 1, ...found });
  }
  return suspects;
}

function suspectChoice(q) {
  if (NEGATIVE_QUESTION_RE.test(q.question)) return null;
  const isMultiple = q.questionType === 'multiple';
  // Câu nhiều đáp án: câu trích thường chỉ nêu một ý, nhưng đã nhắc đích danh lựa chọn bị coi là sai thì đáng ngờ, trừ khi câu trích là câu phủ định.
  if (isMultiple && NEGATIVE_QUESTION_RE.test(q.sourceQuote)) return null;
  const right = isMultiple ? q.correctIndices || [] : [q.correctIndex];
  const quote = plainWords(q.sourceQuote);
  const has = (text, words) => ` ${text} `.includes(` ${words} `);
  const options = q.options.map(plainWords);
  const asked = plainWords(q.question);
  if (!isMultiple) {
    const answerWords = options[q.correctIndex].split(' ').filter((word) => !options.every((option) => has(option, word)));
    if (answerWords.every((word) => has(quote, word))) return null;
  }
  const wrong = options.findIndex((option, i) => option && !right.includes(i)
    && has(quote, option) && !has(asked, option) && !right.some((r) => has(options[r], option)));
  return wrong < 0 ? null : { answer: right.map((i) => q.options[i]).join('; '), quoted: q.options[wrong] };
}

const OPPOSITES = [['trong', 'ngoài'], ['trước', 'sau'], ['trên', 'dưới'], ['trái', 'phải'], ['nông', 'sâu'], ['gần', 'xa'],
  ['gấp', 'duỗi'], ['dạng', 'khép'], ['sấp', 'ngửa'], ['động mạch', 'tĩnh mạch'], ['tăng', 'giảm'], ['nhĩ', 'thất']];
const MIN_SAME_WORDS = 0.8;

// Câu Đúng/Sai: nhận định gần như chép lại câu trích thì chỗ khác nhau quyết định đáp án. Khác một từ trái nghĩa hoặc một con số
// mà vẫn ghi "Đúng", hay trùng từng chữ mà ghi "Sai", là đáng ngờ.
function suspectBoolean(q) {
  if (NEGATIVE_QUESTION_RE.test(q.question) || NEGATIVE_QUESTION_RE.test(q.sourceQuote)) return null;
  const wordsOf = (text) => String(text).normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const said = ` ${wordsOf(q.question).join(' ')} `;
  const quote = ` ${wordsOf(q.sourceQuote).join(' ')} `;
  const answer = q.options[q.correctIndex];
  const saysTrue = plainWords(answer) === 'dung';
  if (!saysTrue && said.includes(quote)) return { answer, quoted: q.sourceQuote };
  if (!saysTrue) return null;
  const words = quote.trim().split(' ');
  if (words.filter((word) => said.includes(` ${word} `)).length < words.length * MIN_SAME_WORDS) return null;
  const only = (text, other, word) => text.includes(` ${word} `) && !other.includes(` ${word} `);
  for (const pair of OPPOSITES) {
    for (const [a, b] of [pair, [...pair].reverse()]) {
      if (only(said, quote, a) && only(quote, said, b)) return { answer, quoted: b };
    }
  }
  const number = words.find((word) => /^\d+$/.test(word) && !said.includes(` ${word} `));
  return number && wordsOf(q.question).some((word) => /^\d+$/.test(word) && !quote.includes(` ${word} `)) ? { answer, quoted: number } : null;
}

// Loại bỏ câu dẫn rườm rà thường gặp của AI ở đầu giải thích để câu súc tích và tự nhiên hơn.
export function cleanExplanation(raw) {
  const text = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  const stripped = text.replace(
    /^(?:(?:giải thích|lý do)\s*:\s*|(?:đáp án|câu trả lời|lựa chọn)\s+(?:đúng|chính xác)\s+(?:là\s+)?(?:vì|bởi vì|do)\s*:?\s*)/i,
    ''
  ).trim();
  if (!stripped) return text;
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
}

// Chuyển đổi linh hoạt cả định dạng rút gọn (t, q, k/type, o/opts, a/ans, e/exp, r/refs, i/img)
// lẫn định dạng đầy đủ của AI sang chuẩn nội bộ của quizRules.
export function normalizeQuizShape(data) {
  if (!data || typeof data !== 'object') return data;
  const wrapped = data.quiz && typeof data.quiz === 'object' ? data.quiz : data;
  const rawTitle = wrapped.title ?? wrapped.quizTitle ?? wrapped.name ?? wrapped.t;
  const rawQuestions = wrapped.questions ?? wrapped.items ?? wrapped.q;
  const quiz = { ...wrapped, title: rawTitle, questions: rawQuestions };
  if (!Array.isArray(quiz.questions)) return quiz;

  const SHORT_TYPE_MAP = { s: 'single', b: 'boolean', m: 'multiple' };

  const questions = quiz.questions.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const rawType = item.questionType ?? item.type ?? item.k;
    const mappedType = SHORT_TYPE_MAP[String(rawType || '').trim().toLowerCase()] || rawType;
    const questionType = normalizeQuestionType(mappedType);

    const questionText = item.question ?? item.text ?? item.q;
    const rawOptions = item.options ?? item.opts ?? item.o ?? item.answers ?? item.choices;
    let options = rawOptions;
    if (rawOptions && typeof rawOptions === 'object' && !Array.isArray(rawOptions)) {
      const keys = questionType === 'boolean' ? ['A', 'B'] : ['A', 'B', 'C', 'D'];
      options = keys.map((key) => rawOptions[key] ?? rawOptions[key.toLowerCase()]).filter(Boolean);
    }
    if (questionType === 'boolean' && (!Array.isArray(options) || options.length !== 2)) {
      options = ['Đúng', 'Sai'];
    }

    const rawAns = item.correctIndices ?? item.ans ?? item.a ?? item.correctIndex ?? item.c;
    let correctIndex = item.correctIndex;
    let correctIndices = Array.isArray(item.correctIndices) ? item.correctIndices : undefined;

    if (questionType === 'multiple') {
      if (!Array.isArray(correctIndices)) {
        if (Array.isArray(rawAns)) correctIndices = rawAns.map(Number);
        else if (Number.isInteger(Number(rawAns)) && Number(rawAns) >= 0 && Number(rawAns) < 4) {
          correctIndices = [Number(rawAns)];
        }
      }
      if (!Array.isArray(correctIndices) || correctIndices.length < 1) {
        correctIndices = [];
        correctIndex = -1;
      } else {
        correctIndex = encodeMultiChoice(correctIndices);
      }
    } else {
      // single hoặc boolean: nhận cả số nguyên lẫn mảng 1 phần tử từ correctIndices/ans
      if (correctIndex === undefined || correctIndex === null) {
        if (Array.isArray(rawAns) && rawAns.length > 0) {
          correctIndex = Number(rawAns[0]);
        } else if (typeof rawAns === 'boolean') {
          correctIndex = rawAns ? 0 : 1;
        } else if (typeof rawAns === 'string' && /^(đúng|true)$/i.test(rawAns.trim())) {
          correctIndex = 0;
        } else if (typeof rawAns === 'string' && /^(sai|false)$/i.test(rawAns.trim())) {
          correctIndex = 1;
        } else if (rawAns !== undefined) {
          correctIndex = Number(rawAns);
        }
      }
      if (Number.isInteger(correctIndex) && correctIndex >= 0) {
        correctIndices = [correctIndex];
      }
    }

    const explanation = cleanExplanation(item.explanation ?? item.exp ?? item.e ?? '');
    const sourceRefs = item.sourceRefs ?? item.refs ?? item.r;
    const sourceQuote = item.sourceQuote ?? item.quote;
    const imageQuery = item.imageQuery ?? item.img ?? item.i;

    return {
      ...item,
      questionType,
      question: questionText,
      options,
      correctIndex,
      correctIndices,
      explanation,
      ...(sourceRefs !== undefined ? { sourceRefs } : {}),
      ...(sourceQuote !== undefined ? { sourceQuote } : {}),
      ...(imageQuery !== undefined ? { imageQuery } : {}),
    };
  });
  return { ...quiz, questions };
}

// Đọc câu trả lời gửi dần (SSE). onText nhận toàn bộ chữ đã có sau mỗi khối; trả về cùng dạng với câu trả lời gửi một lần.
async function readMotapisStream(res, onText) {
  const decoder = new TextDecoder();
  let rest = '';
  let content = '';
  let usage = null;
  let finish = null;
  const take = (line) => {
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    const data = JSON.parse(payload);
    if (data.error) throw Object.assign(new Error(data.error.message || 'Motapis dừng giữa chừng.'), { status: Number(data.error.status) || undefined });
    usage = data.usage || usage;
    const choice = data.choices?.[0];
    finish = choice?.finish_reason || finish;
    if (!choice?.delta?.content) return;
    content += choice.delta.content;
    onText(content);
  };
  for await (const chunk of res.body) {
    const lines = (rest + decoder.decode(chunk, { stream: true })).split(/\r?\n/);
    rest = lines.pop();
    lines.forEach(take);
  }
  take(rest);
  return { choices: [{ message: { content }, finish_reason: finish }], usage };
}

// Ngày 25/12/2026 Motapis có lúc trả mã 200 kèm một câu tiếng Trung "chỉ phục vụ công cụ lập trình" thay cho câu trả lời.
// Mọi yêu cầu của mình đều xin JSON tiếng Việt, nên chữ trơn không có dấu tiếng Việt nào chắc chắn không phải câu trả lời.
export const isProviderNotice = (text) => /\p{L}/u.test(text) && !text.includes('{') && !/[ăâđêôơưạ-ỹ]/i.test(text.normalize('NFC'));

// onText (không bắt buộc): xin Motapis trả lời dần. Gọi lại sau lỗi thì chữ bắt đầu lại từ đầu.
async function generateWithMotapis({ contents, systemInstruction: instruction, temperature, maxTokens = 1800, onText, models = [...new Set([MODEL, FALLBACK_MODEL].filter(Boolean))] }) {
  const baseUrl = (process.env.MOTAPIS_BASE_URL || 'https://motapis.com/v1').replace(/\/$/, '');
  const endpoint = `${baseUrl}/chat/completions`;
  let lastError = null;

  for (const model of models) {
    const payload = {
      model,
      messages: [
        { role: 'system', content: instruction },
        { role: 'user', content: contents },
      ],
      temperature,
      max_tokens: maxTokens,
      response_format: { type: 'json_object' },
      ...(onText && { stream: true, stream_options: { include_usage: true } }),
    };

    let busy = 0;
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.MOTAPIS_API_KEY}`,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(MOTAPIS_TIMEOUT_MS),
        });
        const streamed = res.ok && onText && (res.headers.get('content-type') || '').includes('text/event-stream');
        const raw = streamed ? '' : await res.text();
        let data = null;
        if (streamed) data = await readMotapisStream(res, onText);
        else try { data = raw ? JSON.parse(raw) : null; } catch { data = { raw }; }
        if (!res.ok) {
          const message = data?.error?.message || data?.message || raw || `HTTP ${res.status}`;
          const err = new Error(message);
          err.status = res.status;
          throw err;
        }
        recordTokens(model, data?.usage?.prompt_tokens, data?.usage?.completion_tokens);
        if (data?.choices?.[0]?.finish_reason === 'length') console.warn(`[aiAgent] Motapis ${model} bị cắt vì hết ${maxTokens} token.`);
        const text = normalizeAiContent(data?.choices?.[0]?.message?.content || data?.content || data?.message?.content || raw);
        if (!text) throw new Error('Motapis không trả về nội dung JSON hợp lệ.');
        if (isProviderNotice(text)) throw Object.assign(new Error(text.slice(0, 200)), { status: 403, refused: true });
        return { text };
      } catch (err) {
        lastError = err;
        console.warn(`[aiAgent] Motapis ${model} lỗi (lần ${attempt + 1}):`, err.status || '', err.message);
        if (timedOut(err)) break;
        if ([400, 401, 403].includes(err.status)) throw err;
        if (err.status === 429 && BUSY_RE.test(err.message)) {
          if (busy === BUSY_DELAYS_MS.length) throw Object.assign(err, { busy: true });
          await sleep(BUSY_DELAYS_MS[busy]);
          busy += 1;
          attempt -= 1;
          continue;
        }
        const transient = !err.status || TRANSIENT_STATUSES.has(err.status);
        if (!transient || attempt === RETRY_DELAYS_MS.length) break;
        await sleep(RETRY_DELAYS_MS[attempt]);
      }
    }
  }
  throw lastError;
}

// geminiModels: model Gemini dùng khi Motapis từ chối.
async function generateWithFallback({ provider = GENERATION_PROVIDER, geminiModels = GEMINI_MODELS, ...request }) {
  if (provider !== 'motapis') return generateWithGemini(request);
  try {
    return await generateWithMotapis({
      contents: request.contents,
      systemInstruction: request.config?.systemInstruction || systemInstruction(DEFAULT_QUESTION_COUNT),
      temperature: request.config?.temperature ?? 0.7,
      maxTokens: request.maxTokens,
      models: request.models,
      onText: request.onText,
    });
  } catch (err) {
    // Motapis từ chối phục vụ ứng dụng của mình: gọi lại cũng vô ích, nên nhờ Gemini nếu máy chủ có khoá.
    if (!err.refused || !isGeminiConfigured()) throw err;
    console.warn('[aiAgent] Motapis từ chối phục vụ, chuyển sang Gemini.');
    try {
      return await generateWithGemini({ ...request, models: geminiModels.filter(Boolean) });
    } catch {
      throw err;
    }
  }
}

async function generateWithGemini(request) {
  // maxTokens chỉ dành cho Motapis
  const { maxTokens, onText, models = [...new Set([MODEL, FALLBACK_MODEL].filter(Boolean))], ...geminiRequest } = request;
  let lastError = null;
  for (const model of models) {
    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
      const signal = AbortSignal.timeout(GEMINI_TIMEOUT_MS);
      const call = { ...geminiRequest, model, config: { ...geminiRequest.config, abortSignal: signal } };
      try {
        if (!onText) {
          const response = await geminiClient().models.generateContent(call);
          recordGeminiTokens(model, response);
          return response;
        }
        let text = '';
        let last = {};
        for await (const chunk of await geminiClient().models.generateContentStream(call)) {
          last = chunk;
          if (!chunk.text) continue;
          text += chunk.text;
          onText(text);
        }
        recordGeminiTokens(model, last);
        return { text };
      } catch (err) {
        lastError = err;
        console.warn(`[aiAgent] Gemini ${model} lỗi (lần ${attempt + 1}):`, err.status || '', err.message);
        if (signal.aborted) break;
        if ([400, 401, 403].includes(err.status)) throw err;
        const transient = !err.status || TRANSIENT_STATUSES.has(err.status);
        if (!transient || attempt === RETRY_DELAYS_MS.length) break;
        await sleep(RETRY_DELAYS_MS[attempt]);
      }
    }
  }
  throw lastError;
}

function toGenerationAppError(err) {
  if (err.refused) return new AppError(502, 'Dịch vụ AI đang từ chối yêu cầu từ MedFai. Bạn thử lại sau, hoặc tạo quiz bằng cách tự soạn hay từ hình trong sách.');
  if (err.busy) return new AppError(503, 'Đang có nhiều người dùng AI cùng lúc. Bạn đợi một chút rồi thử lại nhé.');
  if (err.status === 429) return new AppError(429, 'AI đã hết lượt dùng trong lúc này. Bạn thử lại sau ít phút nhé.');
  if ([400, 401, 403, 404].includes(err.status)) {
    const [key, model] = GENERATION_PROVIDER === 'motapis' ? ['MOTAPIS_API_KEY', 'MOTAPIS_MODEL'] : ['GEMINI_API_KEY', 'GEMINI_MODEL'];
    console.error(`[aiAgent] Mã ${err.status}: kiểm tra lại ${key} và ${model} trong .env.`);
    return new AppError(502, 'AI đang tạm ngưng nên chưa trả lời được. Bạn thử lại sau nhé.');
  }
  return new AppError(502, 'AI đang quá tải. Bạn thử lại sau ít phút nhé.');
}

async function attachUnsplashImages(questions, rawQuestions, topic, warnings) {
  if (!isUnsplashConfigured()) return questions;
  const usedUrls = new Set();
  const results = await Promise.allSettled(
    questions.map(async (q, idx) => {
      if (q.imageUrl) return q;
      const rawQ = Array.isArray(rawQuestions) ? rawQuestions[idx] : null;
      const keyword = String(rawQ?.imageQuery || topic || q.question || '').trim();
      if (!keyword) return q;
      const photos = await searchUnsplashPhotos(keyword, { perPage: 5 });
      const picked = photos.find((p) => p.url && !usedUrls.has(p.url)) || photos[0];
      if (!picked?.url) return q;
      usedUrls.add(picked.url);
      return {
        ...q,
        imageUrl: picked.url,
        imageCredit: picked.credit,
      };
    })
  );
  let anyFailed = false;
  let quotaExceeded = false;
  const enriched = results.map((res, idx) => {
    if (res.status === 'fulfilled') return res.value;
    anyFailed = true;
    if (res.reason?.status === 429) quotaExceeded = true;
    return questions[idx];
  });
  if (quotaExceeded) {
    warnings.push('Kho ảnh Unsplash đã hết lượt tìm trong giờ này nên một số câu chưa có ảnh — thử lại sau ít phút hoặc tải ảnh từ máy lên trong khung duyệt nháp.');
  } else if (anyFailed) {
    warnings.push('Không lấy được một số ảnh minh họa tự động từ Unsplash — bạn có thể tìm/chọn lại ảnh trong khung duyệt nháp.');
  }
  return enriched;
}

// `documents`: các tài liệu được phép dùng, [{ id, namespace }] — của tài khoản đang tạo quiz và của kho y khoa chung.
export async function generateQuiz(topic, { documents = [], questionCount, autoImages = true, strictAnswers = false, asked = [] } = {}) {
  const count = normalizeQuestionCount(questionCount);
  const warnings = [];
  const contexts = await retrieveContexts(topic, documents, count, warnings);
  const hasContext = contexts.length > 0;
  const needImages = autoImages !== false && isUnsplashConfigured();

  getClient();
  let lastError = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    let response;
    const correction = attempt > 1 && lastError
      ? `\nLẦN TRƯỚC LỖI: ${lastError.message}. Hãy xuất đúng ${count} câu, đủ cả 3 dạng "single" (4 đáp án), "boolean" (["Đúng","Sai"]), "multiple" (4 đáp án, correctIndices 2-3 chỉ số).`
      : '';
    try {
      response = await generateWithFallback({
        contents: `${buildPrompt(topic, contexts, count, { needImages, asked })}${correction}`,
        config: {
          systemInstruction: systemInstruction(count, { contextCount: contexts.length, needImages }),
          responseMimeType: 'application/json',
          responseSchema: quizSchema(count, { hasContext, needImages }),
          temperature: 0.7,
        },
        maxTokens: Math.max(1500, count * (hasContext ? 450 : 380)),
      });
    } catch (err) {
      console.error('[aiAgent] Gọi AI sinh quiz thất bại:', err.status || '', err.message);
      throw toGenerationAppError(err);
    }

    try {
      const data = normalizeQuizShape(extractJsonPayload(response.text));
      if (!data || typeof data !== 'object' || !Array.isArray(data.questions) || !data.title) {
        throw new Error('AI trả về JSON không đúng định dạng quiz.');
      }
      const validatedQuestions = validateQuestions(attachSources(data.questions, contexts), { count });
      const missing = missingQuestionTypes(validatedQuestions);
      if (missing.length) {
        const names = { single: 'trắc nghiệm 1 đáp án', boolean: 'Đúng/Sai', multiple: 'chọn nhiều đáp án' };
        throw new Error(`Bộ đề thiếu dạng câu hỏi ${missing.map((m) => names[m]).join(', ')}.`);
      }
      const suspects = suspectAnswers(validatedQuestions);
      // Bộ đăng thẳng không ai duyệt thì soạn lại một lần; lần cuối vẫn nhận vì đây chỉ là nghi ngờ.
      if (strictAnswers && suspects.length && attempt < MAX_ATTEMPTS) {
        throw new Error(`Câu ${suspects.map((s) => s.number).join(', ')} có đáp án không khớp câu trích`);
      }
      for (const s of suspects) {
        warnings.push(`Câu ${s.number}: câu trích trong tài liệu nhắc "${s.quoted}" nhưng đáp án đang là "${s.answer}". Hãy kiểm tra lại trước khi đăng.`);
      }
      const shuffledQuestions = shuffleOptions(validatedQuestions);
      const questions = needImages
        ? await attachUnsplashImages(shuffledQuestions, data.questions, topic, warnings)
        : shuffledQuestions;
      // Chỉ tính là có nguồn khi câu hỏi thật sự dẫn tài liệu, không phải khi tài liệu chỉ được gửi kèm.
      const cited = questions.filter((q) => q.sources?.length).length;
      if (hasContext && cited < count) {
        warnings.push(`${cited}/${count} câu có câu trích tìm thấy trong tài liệu. Câu ghi "Chưa có nguồn" hãy đối chiếu giáo trình.`);
      }
      return {
        title: validateTitle(data.title),
        questions,
        ragUsed: cited > 0,
        sources: [...new Set(questions.flatMap((q) => q.sources || []))],
        warnings,
      };
    } catch (err) {
      lastError = err;
      console.warn(`[aiAgent] Kết quả lần ${attempt} không hợp lệ:`, err.message);
    }
  }
  throw new AppError(502, `AI tạo bộ câu hỏi chưa hợp lệ (${lastError?.message || 'lỗi định dạng'}). Vui lòng thử lại hoặc đổi chủ đề.`);
}

// Sinh bộ Daily Quiz công khai hằng ngày: 5 câu chuẩn y khoa, chỉ dùng kho y khoa chung (nếu có), không tốn lượt Unsplash.
export async function generateDailyQuiz(topicObj, dailyNumber, sharedDocuments = [], asked = []) {
  const generated = await generateQuiz(topicObj.topic, {
    documents: sharedDocuments,
    questionCount: DEFAULT_QUESTION_COUNT,
    autoImages: false,
    strictAnswers: true,
    asked,
  });
  const suffix = topicObj.shortTitle ? ` — ${topicObj.shortTitle}` : '';
  return {
    title: validateTitle(`Daily Quiz ${dailyNumber}${suffix}`),
    topic: topicObj.topic,
    category: topicObj.category || 'khac',
    hashtags: '#DailyQuiz',
    questions: generated.questions,
    ragUsed: generated.ragUsed,
  };
}

// ---------- Trò chuyện với mèo bác sĩ ----------

const CHAT_BUDGET = { maxTotalChars: 4500, maxPerChunk: 900, maxContexts: 6 };
const COMPARE_BUDGET = { maxTotalChars: 6000, maxPerChunk: 900, maxContexts: 8 };   // câu nhiều vế cần đủ đoạn cho từng vế
const CHAT_MAX_TOKENS = 8000;   // chỉ là trần: model suy luận tính cả phần nghĩ vào đây (đã đo có câu dùng gần 4000), trần thấp thì câu khó bị cắt trước khi có câu trả lời
const LOOKUP_PASSAGES = 3;
const PARTIAL_EVERY_MS = 400;
const CHAT_SCHEMA = {
  type: Type.OBJECT, required: ['answer'], propertyOrdering: ['answer', 'next'],
  properties: { answer: { type: Type.STRING }, next: { type: Type.ARRAY, items: { type: Type.STRING } } },
};

// `printed`: số trang là số in trên sách; không có thì là số trang của file PDF. Tài liệu không chia trang thì dẫn tên chương, bài.
const toSource = ({ title, pageFrom, pageTo, section, text, printed, url }) => ({
  title, pageFrom: pageFrom || null, pageTo: pageTo || null, printed: Boolean(printed), section: section || null, text, ...(url && { url }),
});

// Chỉ tìm theo từ khoá trong PostgreSQL: không gọi AI nên không tốn tiền và không tính vào lượt hỏi.
export async function lookUpBooks(queryText, documents) {
  const { contexts, failed } = await findPassages(documents, [queryText], { maxContexts: LOOKUP_PASSAGES }, { byMeaning: async () => [] });
  if (failed) throw new AppError(503, 'Chưa tìm được trong sách lúc này. Vui lòng thử lại sau ít phút.');
  return contexts.map(toSource);
}

// chat: kết quả của normalizeChat(). Tìm sách hỏng thì vẫn trả lời, và nói rõ là chưa dựa trên sách.
// onFound (không bắt buộc) nhận các đoạn sách tìm được trước khi gọi AI, để người hỏi đọc trong lúc chờ.
// onText (không bắt buộc) nhận phần câu trả lời đã viết: { text, order }, order = số thứ tự của nguồn [1], [2]... trong các đoạn đã đưa cho onFound.
export async function answerChat(chat, documents, { onFound, onText } = {}) {
  getClient(CHAT_PROVIDER);
  const trimmed = await shortChat(chat);
  const queries = chatQueries(chat);
  const names = await askedNames([chat.question, ...queries].join(' . ')).catch(() => []);
  let passages = [];
  let searchFailed = false;
  if (documents.length) {
    const budget = queries.some((query) => topicParts(query).length > 1) ? COMPARE_BUDGET : CHAT_BUDGET;
    const found = await findPassages(documents, queries, budget);
    // Tài liệu riêng của người học luôn được giữ: có thể viết bằng tiếng Anh hoặc gọi tên theo cách khác.
    const own = new Set(documents.filter((d) => !d.shared).map((d) => d.id));
    const library = found.contexts.filter((c) => !own.has(c.docId));
    const focused = new Set(dropCaptions(focusPassages(library, names, { eachSide: budget === COMPARE_BUDGET })));
    passages = compressContexts(found.contexts.filter((c) => own.has(c.docId) || focused.has(c)), queries.join(' '), budget).map((c) => ({ ...c, prompt: textWithSection(c) }));
    searchFailed = found.failed && !passages.length;
  }
  passages = [...findAcupoints(queries.join(' | ')).map(acupointPassage), ...passages];
  if (passages.length) onFound?.(passages.map(toSource));
  const facts = await studyFacts([chat.question, ...queries].join(' . '), passages).catch((err) => {
    console.error('[aiAgent] Không đọc được kiến thức có sẵn:', err.message);
    return [];
  });
  let sentAt = 0;
  const onRaw = onText && ((raw) => {
    if (Date.now() - sentAt < PARTIAL_EVERY_MS) return;
    const { text, order } = linkSources(moveCites(tidyAnswer(partialAnswer(raw)), passages), passages);
    if (!text) return;
    sentAt = Date.now();
    onText({ text, order });
  });
  let response;
  try {
    response = await generateWithFallback({
      contents: chatPrompt(trimmed, passages, { searchFailed, facts }),
      config: { systemInstruction: chatInstruction(trimmed, passages, facts), responseMimeType: 'application/json', responseSchema: CHAT_SCHEMA, temperature: 0.3, thinkingConfig: { thinkingLevel: isPlainQuestion(trimmed, passages, names) ? 'LOW' : 'MEDIUM' } },
      maxTokens: CHAT_MAX_TOKENS,
      provider: CHAT_PROVIDER,
      models: CHAT_MODELS,
      geminiModels: GEMINI_CHAT_MODELS,
      onText: onRaw,
    });
  } catch (err) {
    console.error('[aiAgent] Gọi AI trò chuyện thất bại:', err.status || '', err.message);
    if (err.busy) throw toGenerationAppError(err);
    // Người học không sửa được khoá hay tên model, nên không nhắc tới như lúc soạn quiz.
    throw new AppError(502, 'Mình chưa gọi được AI lúc này. Bạn thử lại sau ít phút, hoặc dùng "Tra cứu". Lượt này không bị tính.');
  }
  const { answer, next } = readChatAnswer(response.text);
  if (!answer) {
    console.error(`[aiAgent] Không đọc được câu trả lời của mèo (${response.text.length} ký tự).`);
    throw new AppError(502, 'AI trả lời chưa trọn vẹn. Bạn bấm gửi lại giúp mình nhé.');
  }
  const { text, sources } = linkSources(moveCites(tidyAnswer(answer) || answer, passages), passages);
  const reply = { text, sources: sources.map(toSource), searchFailed, next: cleanNext(next, chat.question), topic: chatTopic(chat) };
  saveAnswer(cacheKey(trimmed, documents), reply);
  return reply;
}

const shortChat = async (chat) => trimChat(chat, await askedNames([chat.question, ...chat.terms].join(' . ')).catch(() => []));

// Câu trả lời có ngay mà không gọi AI: lời chào, lời cảm ơn, cặp dễ nhầm trong Study, hoặc câu người khác vừa hỏi giống hệt. Không có thì null.
export async function readyAnswer(chat, documents = []) {
  const text = smallTalk(chat.question);
  if (text) return { text, sources: [], searchFailed: false, next: [], topic: '' };
  const compared = compareAnswer(chat, documents);
  if (compared) return compared;
  return savedAnswer(cacheKey(await shortChat(chat), documents));
}

const LOOSE_ANSWER_RE = /^(?:```(?:json)?\s*)?\{\s*"answer"\s*:\s*"([\s\S]*?)"\s*(?:,\s*"next"\s*:\s*(\[[^\]]*\])\s*)?\}\s*(?:```)?$/i;

// Trả về { answer, next }. Có model trả lời thẳng bằng chữ thay vì JSON, hoặc để nguyên dấu nháy và chỗ xuống dòng trong JSON; JSON bị cắt giữa chừng thì coi như hỏng (answer rỗng).
export function readChatAnswer(raw) {
  const text = String(raw ?? '').replace(/^[\s\u200b\ufeff]+/, '').trim();
  const json = extractJsonPayload(text);
  if (typeof json?.answer === 'string') return { answer: json.answer.trim(), next: json.next };
  const [, loose, next] = text.match(LOOSE_ANSWER_RE) || [];
  if (loose) return { answer: unescapeJson(loose).trim(), next: extractJsonPayload(`{"next":${next || '[]'}}`)?.next };
  return /^(?:```|[{[]\s*")/.test(text) ? { answer: '', next: [] } : splitNext(text);
}
