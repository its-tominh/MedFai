import { randomUUID } from 'node:crypto';
import { Pinecone } from '@pinecone-database/pinecone';
import { GoogleGenAI } from '@google/genai';
import { AppError } from './errors.js';

// Vector được tạo bằng Gemini embedding rồi lưu vào một Pinecone index dạng dense (cosine).
export const EMBEDDING_MODEL = process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001';
export const EMBEDDING_DIMENSION = Number(process.env.EMBEDDING_DIMENSION || 768);
const NAMESPACE = process.env.PINECONE_NAMESPACE || 'fanpage-knowledge';
const MIN_SCORE = Number(process.env.RAG_MIN_SCORE || 0.55);
const CHUNK_SIZE = 900;
const CHUNK_OVERLAP = 150;
const EMBED_BATCH = 50;
const QUERY_TOP_K = 8;          // số đoạn lấy cho mỗi câu truy vấn con
const MAX_CONTEXTS = 6;         // số đoạn tối đa đưa vào prompt
const MAX_CHUNKS_PER_DOC = 2;   // tránh một tài liệu chiếm hết ngữ cảnh

let pinecone = null;
let genai = null;

export function isPineconeConfigured() {
  return Boolean(process.env.PINECONE_API_KEY && process.env.PINECONE_INDEX);
}

export function getPinecone() {
  if (!process.env.PINECONE_API_KEY) {
    throw new AppError(503, 'Máy chủ chưa cấu hình Pinecone (thiếu PINECONE_API_KEY trong file .env).');
  }
  if (!pinecone) pinecone = new Pinecone({ apiKey: process.env.PINECONE_API_KEY });
  return pinecone;
}

// Mỗi tài khoản admin (mỗi fanpage) có namespace riêng để AI chỉ dùng tài liệu của chính fanpage đó.
export function namespaceFor(ownerId) {
  return `${NAMESPACE}--${ownerId}`;
}

function getIndex(ownerId) {
  if (!isPineconeConfigured()) {
    throw new AppError(503, 'Máy chủ chưa cấu hình Pinecone (thiếu PINECONE_API_KEY hoặc PINECONE_INDEX).');
  }
  if (!ownerId) throw new AppError(500, 'Thiếu tài khoản sở hữu kho tri thức.');
  return getPinecone().index({ name: process.env.PINECONE_INDEX, namespace: namespaceFor(ownerId) });
}

function getGenAI() {
  if (!process.env.GEMINI_API_KEY) {
    throw new AppError(503, 'Máy chủ chưa cấu hình Gemini (thiếu GEMINI_API_KEY trong file .env).');
  }
  if (!genai) genai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
  return genai;
}

async function embed(texts, taskType) {
  const vectors = [];
  for (let i = 0; i < texts.length; i += EMBED_BATCH) {
    const batch = texts.slice(i, i + EMBED_BATCH);
    const res = await getGenAI().models.embedContent({
      model: EMBEDDING_MODEL,
      contents: batch,
      config: { taskType, outputDimensionality: EMBEDDING_DIMENSION },
    });
    if (!res.embeddings || res.embeddings.length !== batch.length) {
      throw new AppError(502, 'Gemini trả về số lượng vector không khớp khi tạo embedding.');
    }
    vectors.push(...res.embeddings.map((e) => e.values));
  }
  return vectors;
}

// Cắt văn bản thành các đoạn ~900 ký tự, ưu tiên cắt ở ranh giới câu/đoạn.
export function chunkText(text) {
  const clean = text.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
  if (clean.length <= CHUNK_SIZE) return clean ? [clean] : [];
  const chunks = [];
  let start = 0;
  while (start < clean.length) {
    let end = Math.min(start + CHUNK_SIZE, clean.length);
    if (end < clean.length) {
      const window = clean.slice(start, end);
      const cut = Math.max(window.lastIndexOf('\n'), window.lastIndexOf('. '), window.lastIndexOf('! '), window.lastIndexOf('? '));
      if (cut > CHUNK_SIZE * 0.5) end = start + cut + 1;
    }
    chunks.push(clean.slice(start, end).trim());
    if (end >= clean.length) break;
    start = end - CHUNK_OVERLAP;
  }
  return chunks.filter(Boolean);
}

export async function ingestDocument({ ownerId, title, text, sourceType }) {
  const chunks = chunkText(text);
  if (chunks.length === 0) throw new AppError(400, 'Nội dung tài liệu đang trống.');
  const vectors = await embed(chunks, 'RETRIEVAL_DOCUMENT');
  const docId = randomUUID();
  const createdAt = new Date().toISOString();
  const records = chunks.map((chunk, i) => ({
    id: `${docId}#${i}`,
    values: vectors[i],
    metadata: { docId, title, sourceType, chunkIndex: i, text: chunk, createdAt },
  }));
  const index = getIndex(ownerId);
  try {
    for (let i = 0; i < records.length; i += 100) {
      await index.upsert({ records: records.slice(i, i + 100) });
    }
  } catch (err) {
    // Nạp dở dang thì dọn phần đã ghi để không còn vector "mồ côi" không có trong danh mục.
    await deleteDocumentVectors({ ownerId, docId, chunkCount: records.length }).catch(() => {});
    throw err;
  }
  return { docId, chunkCount: records.length };
}

export async function deleteDocumentVectors({ ownerId, docId, chunkCount }) {
  const ids = Array.from({ length: chunkCount }, (_, i) => `${docId}#${i}`);
  const index = getIndex(ownerId);
  for (let i = 0; i < ids.length; i += 1000) {
    await index.deleteMany({ ids: ids.slice(i, i + 1000) });
  }
}

// Truy vấn bằng nhiều câu hỏi con, gộp kết quả theo điểm cao nhất, giữ tối đa MAX_CHUNKS_PER_DOC đoạn
// mỗi tài liệu để ngữ cảnh đa dạng; mảng rỗng nếu không có đoạn nào đủ gần.
export async function searchContext(ownerId, queries) {
  const unique = [...new Set(queries.map((q) => q.trim()).filter(Boolean))];
  if (unique.length === 0) return [];
  const vectors = await embed(unique, 'RETRIEVAL_QUERY');
  const index = getIndex(ownerId);
  const results = await Promise.all(vectors.map((vector) => index.query({ vector, topK: QUERY_TOP_K, includeMetadata: true })));

  const best = new Map();
  for (const res of results) {
    for (const m of res.matches || []) {
      if (typeof m.score !== 'number' || m.score < MIN_SCORE || !m.metadata?.text) continue;
      if (!best.has(m.id) || best.get(m.id).score < m.score) best.set(m.id, m);
    }
  }

  const perDoc = new Map();
  const picked = [];
  for (const m of [...best.values()].sort((a, b) => b.score - a.score)) {
    const docId = m.metadata.docId;
    if ((perDoc.get(docId) || 0) >= MAX_CHUNKS_PER_DOC) continue;
    perDoc.set(docId, (perDoc.get(docId) || 0) + 1);
    picked.push({ docId, title: m.metadata.title, text: m.metadata.text, score: Number(m.score.toFixed(3)) });
    if (picked.length >= MAX_CONTEXTS) break;
  }
  return picked;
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
