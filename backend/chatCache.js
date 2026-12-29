// Giữ câu trả lời của mèo cho những câu hỏi giống hệt nhau (câu gợi ý ai cũng bấm được), để không gọi AI lại.
// Nằm trong bộ nhớ của từng máy chủ: máy chủ khởi động lại thì mất, lần hỏi sau gọi AI như thường.
import { readFileSync } from 'node:fs';
import { compares } from './chatRules.js';

const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 300;

const answers = new Map();   // key -> { at, reply }

const comparePairs = JSON.parse(readFileSync(new URL('../frontend/data/study-compare.json', import.meta.url), 'utf8'));
const roadmapBooks = JSON.parse(readFileSync(new URL('../frontend/data/study-roadmap.json', import.meta.url), 'utf8')).books || {};

const ABBR_RULES = [
  [/\bdm\b/g, 'dong mach'],
  [/\btm\b/g, 'tinh mach'],
  [/\btk\b/g, 'than kinh'],
  [/\bdc\b/g, 'day chang'],
  [/\b2 la\b/g, 'hai la'],
  [/\b3 la\b/g, 'ba la'],
  [/\bacl\b/g, 'day chang cheo truoc'],
  [/\bpcl\b/g, 'day chang cheo sau'],
  [/\bmcl\b/g, 'day chang ben chay'],
  [/\blcl\b/g, 'day chang ben mac'],
];

// Phần tên sau "cơ " quá chung chung, nếu đứng riêng không đủ nhận diện một cơ cụ thể.
const GENERIC_MUSCLE_REST = new Set(['canh tay', 'cang tay', 'thai duong', 'cang chan']);

function toPlain(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function expandAbbr(plain) {
  let out = plain;
  for (const [pattern, replacement] of ABBR_RULES) out = out.replace(pattern, replacement);
  return out.replace(/\s+/g, ' ').trim();
}

function hasBareCompareCue(bare) {
  if (/(?:^| )(?:so sanh|phan biet|khac nhau|khac biet|khac gi|so voi|vs|giong va khac)(?:$| )/.test(bare)) return true;
  if (!/(?:^| )khac(?:$| )/.test(bare)) return false;
  return !/(?:^| )(?:cac|nhung|nhieu|mot so|may|gi|nao)(?: [a-z0-9]+){0,4} khac(?! (?:nhau|biet|gi|voi|so)(?:$| ))/.test(bare);
}

function variantsFor(rawName) {
  const variants = new Set();
  const full = toPlain(rawName);
  if (full) variants.add(full);

  const parenMatch = String(rawName ?? '').match(/^(.+?)\s*\(([^)]+)\)\s*$/);
  if (parenMatch) {
    const base = toPlain(parenMatch[1]);
    const code = toPlain(parenMatch[2]);
    if (base) variants.add(base);
    if (code) variants.add(code);
  }

  for (const v of [...variants]) {
    if (v.startsWith('co ')) {
      const rest = v.slice(3).trim();
      if (rest.split(' ').length >= 2 && !GENERIC_MUSCLE_REST.has(rest)) variants.add(rest);
    }
  }
  return [...variants].map((v) => v.split(' ').filter(Boolean)).filter((w) => w.length > 0)
    .sort((x, y) => y.length - x.length);
}

function findTokenSpan(words, variants, blockedStart = -1, blockedEnd = -1) {
  for (const vWords of variants) {
    const len = vWords.length;
    for (let i = 0; i <= words.length - len; i += 1) {
      const end = i + len;
      if (blockedStart >= 0 && !(end <= blockedStart || i >= blockedEnd)) continue;
      if (vWords.every((w, k) => words[i + k] === w)) return { start: i, end };
    }
  }
  return null;
}

function matchesBothSides(words, variantsA, variantsB) {
  const tryOrder = (first, second) => {
    const span = findTokenSpan(words, first);
    if (!span) return false;
    return Boolean(findTokenSpan(words, second, span.start, span.end));
  };
  return tryOrder(variantsA, variantsB) || tryOrder(variantsB, variantsA);
}

function buildSources(source, books) {
  if (!source?.book) return [];
  const title = books[source.book] || source.book;
  const pages = String(source.page ?? '')
    .split(',')
    .map((s) => Number.parseInt(s.trim(), 10))
    .filter(Number.isInteger);
  if (!pages.length) return [{ title, pageFrom: null, pageTo: null, printed: true, section: null, text: '' }];
  if (pages.length === 1) return [{ title, pageFrom: pages[0], pageTo: null, printed: true, section: null, text: '' }];
  const sorted = [...pages].sort((a, b) => a - b);
  if (sorted.at(-1) - sorted[0] === sorted.length - 1) {
    return [{ title, pageFrom: sorted[0], pageTo: sorted.at(-1), printed: true, section: null, text: '' }];
  }
  return pages.map((pageFrom) => ({ title, pageFrom, pageTo: null, printed: true, section: null, text: '' }));
}

function buildNextQuestions(pair) {
  const aLower = pair.a.name.charAt(0).toLowerCase() + pair.a.name.slice(1);
  const bLower = pair.b.name.charAt(0).toLowerCase() + pair.b.name.slice(1);
  const isMuscle = Array.isArray(pair.layers) && pair.layers.includes('muscles');
  const candidates = isMuscle
    ? [
        `Thần kinh nào chi phối ${aLower} và ${bLower}?`,
        `Tổn thương ${aLower} gây yếu động tác nào?`,
        `Cách khám và lưu ý lâm sàng của ${bLower}?`,
      ]
    : [
        `Liên quan giải phẫu quan trọng của ${aLower}?`,
        `Tổn thương ${aLower} gây dấu hiệu gì?`,
        `Ứng dụng lâm sàng khi thăm khám ${bLower}?`,
      ];
  return candidates.filter((q) => q.length > 5 && q.length <= 90).slice(0, 3);
}

function buildCompareEntry(pair) {
  const sources = buildSources(pair.source, roadmapBooks);
  const citeMarks = sources.map((_, i) => `[${i + 1}]`).join('');
  const tableHeader = `| Điểm so sánh | ${pair.a.name} | ${pair.b.name} |\n|---|---|---|`;
  const tableRows = (pair.rows || []).map((r) => `| ${r.label} | ${r.a} | ${r.b} |`).join('\n');
  const tipLine = citeMarks ? `**Mẹo nhớ:** ${pair.tip} ${citeMarks}` : `**Mẹo nhớ:** ${pair.tip}`;
  const noteDiffLine = pair.noteDiff ? `\n\n**Khác biệt giáo trình:** ${pair.noteDiff}` : '';
  return {
    id: pair.id,
    variantsA: variantsFor(pair.a.name),
    variantsB: variantsFor(pair.b.name),
    reply: {
      text: `${tableHeader}\n${tableRows}\n\n${tipLine}${noteDiffLine}`,
      sources,
      searchFailed: false,
      prepared: true,
      next: buildNextQuestions(pair),
      topic: `${pair.a.name} và ${pair.b.name}`,
    },
  };
}

export const COMPARE_CACHE = comparePairs.map(buildCompareEntry);

// Trả về câu trả lời soạn sẵn cho 29 cặp dễ nhầm khi câu hỏi nhắc ĐỦ CẢ HAI vế và có ý so sánh.
// Bỏ qua khi có lịch sử trò chuyện, ngữ cảnh bài đang xem hoặc tài liệu riêng của người học.
export function compareAnswer(chat, documents = []) {
  if (!chat?.question || (chat.history?.length || 0) > 0 || chat.context) return null;
  if (Array.isArray(documents) && documents.some((d) => !d.shared)) return null;
  const bare = expandAbbr(toPlain(chat.question));
  if (!bare) return null;
  if (!compares(chat.question) && !hasBareCompareCue(bare)) return null;
  const words = bare.split(' ').filter(Boolean);
  for (const entry of COMPARE_CACHE) {
    if (matchesBothSides(words, entry.variantsA, entry.variantsB)) {
      return structuredClone(entry.reply);
    }
  }
  return null;
}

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
