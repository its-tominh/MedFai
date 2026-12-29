import { Pinecone } from '@pinecone-database/pinecone';
import { GoogleGenAI } from '@google/genai';
import { AppError } from './errors.js';
import { recordTokens } from './aiUsage.js';
import { isSyllable } from './vietnameseText.js';

// Vector được tạo bằng Gemini embedding rồi lưu vào một Pinecone index dạng dense (cosine).
export const EMBEDDING_MODEL = process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001';
export const EMBEDDING_DIMENSION = Number(process.env.EMBEDDING_DIMENSION || 768);
const NAMESPACE = process.env.PINECONE_NAMESPACE || 'fanpage-knowledge';
const MIN_SCORE = Number(process.env.RAG_MIN_SCORE || 0.55);
const CHUNK_SIZE = 900;
const CHUNK_OVERLAP = 150;
const EMBED_BATCH = 50;
const MIN_QUERY_TOP_K = 8;      // số đoạn tối thiểu lấy cho mỗi câu truy vấn

let pinecone = null;
let genai = null;

function notConfigured(name) {
  console.error(`[vectorDb] Thiếu ${name} trong file .env.`);
  return new AppError(503, 'Kho tài liệu chưa sẵn sàng. Bạn thử lại sau nhé.');
}

export function isPineconeConfigured() {
  return Boolean(process.env.PINECONE_API_KEY && process.env.PINECONE_INDEX);
}

export function getPinecone() {
  if (!process.env.PINECONE_API_KEY) {
    throw notConfigured('PINECONE_API_KEY');
  }
  if (!pinecone) pinecone = new Pinecone({ apiKey: process.env.PINECONE_API_KEY });
  return pinecone;
}

// Mỗi tài khoản có namespace riêng để AI chỉ dùng tài liệu của chính tài khoản đó; kho y khoa chung nằm ở namespace riêng.
export function namespaceFor(ownerId) {
  return `${NAMESPACE}--${ownerId}`;
}

export const SHARED_NAMESPACE = `${NAMESPACE}--shared`;

// Báo thiếu cấu hình ngay từ đầu, trước khi nhận và đọc một file lớn.
export function assertIngestReady() {
  if (!isPineconeConfigured()) {
    throw notConfigured('PINECONE_API_KEY hoặc PINECONE_INDEX');
  }
  getGenAI();
}

function getIndex(namespace) {
  if (!isPineconeConfigured()) {
    throw notConfigured('PINECONE_API_KEY hoặc PINECONE_INDEX');
  }
  if (!namespace) throw new AppError(500, 'Thiếu ngăn lưu của kho tri thức.');
  return getPinecone().index({ name: process.env.PINECONE_INDEX, namespace });
}

function getGenAI() {
  if (!process.env.GEMINI_API_KEY) {
    throw notConfigured('GEMINI_API_KEY');
  }
  if (!genai) genai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return genai;
}

function toEmbedError(err) {
  if (err instanceof AppError) return err;
  console.error('[vectorDb] Tạo embedding thất bại:', err.status || '', err.message);
  if (err.status === 429) return new AppError(429, 'AI đã hết lượt đọc tài liệu trong lúc này. Vui lòng đợi khoảng 1 phút rồi thử lại.');
  if ([400, 401, 403, 404].includes(err.status)) {
    console.error('[vectorDb] Kiểm tra lại GEMINI_API_KEY và GEMINI_EMBEDDING_MODEL trong .env.');
    return new AppError(502, 'AI đang tạm ngưng nên chưa đọc được tài liệu. Bạn thử lại sau nhé.');
  }
  return new AppError(502, 'AI đang quá tải nên chưa đọc được tài liệu. Vui lòng thử lại sau ít phút.');
}

export function l2Normalize(vector) {
  if (!Array.isArray(vector)) return [];
  const nums = vector.map((v) => (Number.isFinite(v) ? Number(v) : 0));
  let sumSq = 0;
  for (const v of nums) sumSq += v * v;
  const norm = Math.sqrt(sumSq);
  if (norm > 0 && Number.isFinite(norm)) return nums.map((v) => v / norm);
  return nums;
}

export async function embed(texts, taskType) {
  const vectors = [];
  for (let i = 0; i < texts.length; i += EMBED_BATCH) {
    const batch = texts.slice(i, i + EMBED_BATCH);
    let res;
    try {
      res = await getGenAI().models.embedContent({
        model: EMBEDDING_MODEL,
        contents: batch,
        config: { taskType, outputDimensionality: EMBEDDING_DIMENSION },
      });
    } catch (err) {
      throw toEmbedError(err);
    }
    if (!res.embeddings || res.embeddings.length !== batch.length) {
      throw new AppError(502, 'AI chưa đọc hết tài liệu. Bạn thử lại nhé.');
    }
    const totalChars = batch.reduce((sum, item) => sum + String(item ?? '').length, 0);
    const billableChars = res.metadata?.billableCharacterCount;
    const chars = Number.isFinite(billableChars) && billableChars > 0 ? billableChars : totalChars;
    const inputTokens = Math.max(1, Math.ceil(chars / 3));
    recordTokens(EMBEDDING_MODEL, inputTokens, 0);
    vectors.push(...res.embeddings.map((e) => l2Normalize(e.values)));
  }
  return vectors;
}

// ---------- Cắt đoạn ----------

// Dòng tiêu đề, từ lớn đến nhỏ:
// 1. "Chương 3: ...", "Bài IV. ...", "Phần 2 ..." hoặc tiêu đề Markdown;
// 2. dòng viết hoa đứng riêng: "KHỚP QUAY CỔ TAY";
// 3. mục đánh số viết hoa: "2. CÁC CƠ CỦA VAI: (Hình 4.15) ...".
// Dòng mục lục (kết thúc bằng số trang) không tính.
const HEADING_RE = /^(?:#{1,3} +\S.{0,110}|(?:chương|bài|phần) +(?:\d{1,3}|[ivxlc]{1,7})(?![\p{L}\d]).{0,110})$/iu;
const BARE_HEADING_RE = /^(?:chương|bài|phần) +(?:\d{1,3}|[ivxlc]{1,7})[.:]?$/iu;
const NUMBERED_RE = /^\d{1,2}(?:\.\d{1,2}){0,2}\.? +(\p{Lu}[\p{Lu} ,–-]{4,}\p{Lu})(?=$|[ .:)])/u;
// Đầu mục chung chung, không nói lên chủ đề: chỉ dùng để kết thúc phần trước.
const EMPTY_TITLE_RE = /^(?:CÂU HỎI|ĐÁP ÁN|MỤC TIÊU|TÀI LIỆU THAM KHẢO|NỘI DUNG|BIÊN SOẠN|NHÀ XUẤT BẢN)/u;
const NOT_HEADING_RE = /(?:\.{3,}|…|[.,;]$| \d{1,4}$)/;
const MIN_SECTION_CHARS = 200;
const MAX_SECTION_NAME = 120;

function isTitleLine(line) {
  if (line.length < 6 || line.length > 80 || !/^[\p{Lu} ,–-]+$/u.test(line)) return false;
  const words = line.split(/[^\p{L}]+/u).filter(Boolean);
  return words.length >= 2 && words.every(isSyllable);
}

function findSections(text, paged) {
  const sections = [{ start: 0, name: null }];
  const names = [null, null, null];
  let offset = 0;
  let bareName = '';
  let previous = '';     // loại tiêu đề của dòng liền trước, để nhận ra tiêu đề bị ngắt thành hai dòng
  for (const rawLine of text.split('\n')) {
    const start = offset;
    offset += rawLine.length + 1;
    const line = rawLine.trim();
    if (!line) continue;
    let level = -1;
    let name = null;
    // Dấu # trong sách quét là lỗi nhận dạng, không phải tiêu đề Markdown.
    if (HEADING_RE.test(line) && !(paged && line.startsWith('#')) && !NOT_HEADING_RE.test(line)) [level, name] = [0, line.replace(/^#+ */, '')];
    else if (previous === 'bare' && isTitleLine(line)) [level, name] = [0, `${bareName.replace(/[.:]$/, '')}: ${line}`];
    else if (NUMBERED_RE.test(line)) [level, name] = [2, line.match(NUMBERED_RE)[1].trim()];
    else if (!previous && isTitleLine(line)) [level, name] = [1, line];
    if (level < 0) { previous = ''; continue; }
    const bare = BARE_HEADING_RE.test(line);
    previous = bare ? 'bare' : 'heading';
    if (bare) bareName = line;
    names[level] = EMPTY_TITLE_RE.test(name) ? null : name;
    names.fill(null, level + 1);
    // "CHƯƠNG II" không kèm tên thì không giúp gì cho việc tìm kiếm khi đã có tên mục.
    const specific = names.filter((n) => n && !BARE_HEADING_RE.test(n));
    const kept = specific.length ? specific : names.filter(Boolean);
    const full = kept.join(' - ');
    // Tên quá dài thì giữ phần cụ thể nhất ở cuối.
    const label = full.length > MAX_SECTION_NAME ? kept.at(-1).slice(0, MAX_SECTION_NAME) : (full || null);
    const last = sections.at(-1);
    // Tiêu đề liền nhau (Chương rồi Bài) thuộc cùng một phần, giữ tên cụ thể nhất.
    if (start - last.start < MIN_SECTION_CHARS && (last.name || start === 0)) last.name = label;
    else sections.push({ start, name: label });
  }
  return sections.map((s, i) => ({ ...s, end: sections[i + 1]?.start ?? text.length }));
}

// Cắt tài liệu thành các đoạn ~900 ký tự, không vắt qua hai chương/bài, ưu tiên cắt ở ranh giới câu.
// Mỗi đoạn nhớ trang đầu, trang cuối (nếu nguồn chia trang) và tên chương/bài để trích dẫn.
export function buildChunks(pages) {
  const starts = [];
  let text = '';
  for (const p of pages) {
    if (text) text += '\n';
    starts.push({ offset: text.length, page: p.page ?? null });
    text += p.text;
  }
  const pageAt = (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (starts[mid].offset <= offset) lo = mid;
      else hi = mid - 1;
    }
    return starts[lo]?.page ?? null;
  };

  const chunks = [];
  for (const section of findSections(text, starts.some((s) => s.page))) {
    let start = section.start;
    while (start < section.end) {
      let end = Math.min(start + CHUNK_SIZE, section.end);
      if (end < section.end) {
        const window = text.slice(start, end);
        const cut = Math.max(...['\n', '. ', '! ', '? '].map((mark) => window.lastIndexOf(mark)));
        if (cut > CHUNK_SIZE * 0.5) end = start + cut + 1;
      }
      const raw = text.slice(start, end);
      const body = raw.trim();
      if (body) {
        const first = start + raw.indexOf(body);
        chunks.push({ text: body, pageFrom: pageAt(first), pageTo: pageAt(first + body.length - 1), section: section.name });
      }
      if (end >= section.end) break;
      // Đoạn sau gối lên tối đa ~150 ký tự của đoạn trước, bắt đầu ở đầu câu; câu quá dài thì ở đầu một từ.
      const tail = text.slice(end - CHUNK_OVERLAP, end);
      const boundary = tail.match(/[.!?]\s|\n/) || tail.match(/\s/);
      start = boundary ? end - CHUNK_OVERLAP + boundary.index + boundary[0].length : end;
    }
  }
  return chunks;
}

// Đoạn mở đầu chương đã có sẵn dòng tiêu đề nên không ghi lặp.
export const textWithSection = ({ section, text }) => (section && !text.startsWith(section) ? `${section}\n${text}` : text);

// ---------- Nạp, xoá, tìm ----------

// Nạp một loạt đoạn liên tiếp, bắt đầu từ đoạn số `startIndex`. Gọi lại cùng loạt thì ghi đè, không tạo bản trùng.
export async function ingestChunks({ namespace, docId, title, sourceType, startIndex, chunks }) {
  // Kèm tên chương/bài khi tạo vector để đoạn nằm giữa chương vẫn tìm được theo chủ đề của chương.
  const vectors = await embed(chunks.map(textWithSection), 'RETRIEVAL_DOCUMENT');
  const records = chunks.map((c, i) => ({
    id: `${docId}#${startIndex + i}`,
    values: vectors[i],
    // Pinecone không nhận giá trị null trong metadata nên chỉ ghi trường có thật.
    metadata: {
      docId, title, sourceType, chunkIndex: startIndex + i, text: c.text, createdAt: new Date().toISOString(),
      ...(c.pageFrom ? { pageFrom: c.pageFrom, pageTo: c.pageTo } : {}),
      ...(c.section ? { section: c.section } : {}),
    },
  }));
  try {
    for (let i = 0; i < records.length; i += 100) {
      await getIndex(namespace).upsert({ records: records.slice(i, i + 100) });
    }
  } catch (err) {
    if (err instanceof AppError) throw err;
    console.error('[vectorDb] Ghi Pinecone thất bại:', err.message);
    throw new AppError(502, 'Chưa lưu được tài liệu. Vui lòng thử lại sau ít phút.');
  }
}

export async function deleteDocumentVectors({ namespace, docId, chunkCount }) {
  const ids = Array.from({ length: chunkCount }, (_, i) => `${docId}#${i}`);
  const index = getIndex(namespace);
  try {
    for (let i = 0; i < ids.length; i += 1000) {
      await index.deleteMany({ ids: ids.slice(i, i + 1000) });
    }
  } catch (err) {
    // Ngăn lưu chưa từng có vector nào thì không có gì để xoá.
    if (err.name !== 'PineconeNotFoundError') throw err;
  }
}

// Chọn đoạn đưa vào prompt: vòng đầu chia đều cho các tài liệu để ngữ cảnh đa dạng, vòng sau lấp chỗ còn trống
// theo điểm, nên kho chỉ có một giáo trình vẫn dùng đủ số đoạn.
export function pickContexts(matches, maxContexts) {
  const sorted = [...matches].sort((a, b) => b.score - a.score);
  const perDocLimit = Math.max(2, Math.ceil(maxContexts / 2));
  const perDoc = new Map();
  const picked = new Set();
  for (const m of sorted) {
    if (picked.size >= maxContexts) break;
    const used = perDoc.get(m.metadata.docId) || 0;
    if (used >= perDocLimit) continue;
    perDoc.set(m.metadata.docId, used + 1);
    picked.add(m);
  }
  for (const m of sorted) {
    if (picked.size >= maxContexts) break;
    picked.add(m);
  }
  return sorted.filter((m) => picked.has(m)).map((m) => ({
    id: m.id,
    docId: m.metadata.docId,
    title: m.metadata.title,
    text: m.metadata.text,
    pageFrom: m.metadata.pageFrom ?? null,
    pageTo: m.metadata.pageTo ?? null,
    section: m.metadata.section ?? null,
    score: Number(m.score.toFixed(3)),
  }));
}

// Tìm bằng nhiều câu truy vấn trong đúng các tài liệu được phép (`documents`: [{ id, namespace }]), mỗi tài liệu ở ngăn
// lưu đã ghi lúc nạp, nên đổi PINECONE_NAMESPACE không làm mất tài liệu cũ. Mảng rỗng nếu không có đoạn nào đủ gần.
export async function searchVectors(documents, queries, { maxContexts }) {
  const unique = [...new Set(queries.map((q) => q.trim()).filter(Boolean))];
  if (unique.length === 0 || documents.length === 0) return [];
  const byNamespace = new Map();
  for (const d of documents) byNamespace.set(d.namespace, [...(byNamespace.get(d.namespace) || []), d.id]);

  const vectors = await embed(unique, 'RETRIEVAL_QUERY');
  const topK = Math.max(MIN_QUERY_TOP_K, maxContexts * 2);
  const results = await Promise.all([...byNamespace].flatMap(([namespace, ids]) => vectors.map((vector) => (
    getIndex(namespace).query({ vector, topK, includeMetadata: true, filter: { docId: { $in: ids } } })
  ))));

  const best = new Map();
  for (const res of results) {
    for (const m of res.matches || []) {
      if (typeof m.score !== 'number' || m.score < MIN_SCORE || !m.metadata?.text) continue;
      if (!best.has(m.id) || best.get(m.id).score < m.score) best.set(m.id, m);
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score);
}

export async function checkPinecone() {
  if (!isPineconeConfigured()) return { ok: false, message: 'Chưa cấu hình PINECONE_API_KEY / PINECONE_INDEX' };
  try {
    await getPinecone().describeIndex(process.env.PINECONE_INDEX);
    return { ok: true };
  } catch (err) {
    return { ok: false, message: `Không truy cập được index "${process.env.PINECONE_INDEX}": ${err.message}` };
  }
}
