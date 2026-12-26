// Lấy văn bản thô từ file (PDF, DOCX, TXT, MD) hoặc từ link trang web để nạp vào kho tri thức.
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';
import net from 'node:net';
import { extractText, getDocumentProxy } from 'unpdf';
import mammoth from 'mammoth';
import { AppError } from './errors.js';
import { hasScanTypos, repairMedicalText } from './medicalSpelling.js';
import { dropFigureLabels, dropOutlineLines, dropQuizBlock, hasBrokenSpacing, looksUnmarkedVietnamese, repairSpacing } from './vietnameseText.js';

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_TEXT_CHARS = 1_500_000;   // khoảng một giáo trình 600-700 trang
const MAX_PAGE_BYTES = 8 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const FETCH_TIMEOUT_MS = 15_000;
const FILE_TYPES = ['pdf', 'docx', 'txt', 'md'];
const LOGIN_WALLED_HOSTS = ['facebook.com', 'fb.com', 'fb.me', 'instagram.com', 'tiktok.com'];

// Dòng đầu/cuối trang lặp lại ở nhiều trang (tên sách, số trang): bỏ đi để không lẫn vào nội dung.
const EDGE_LINES = 2;
const MIN_REPEAT_PAGES = 4;
const MIN_REPEAT_RATIO = 0.3;
const edgeKey = (line) => line.toLowerCase().replace(/\d+/g, '#').trim();

function dropRunningLines(pages) {
  const edgesOf = (lines) => {
    const filled = lines.map((line, i) => (line.trim() ? i : -1)).filter((i) => i >= 0);
    return [...new Set([...filled.slice(0, EDGE_LINES), ...filled.slice(-EDGE_LINES)])];
  };
  const split = pages.map((p) => p.text.split('\n'));
  const seen = new Map();
  for (const lines of split) {
    for (const key of new Set(edgesOf(lines).map((i) => edgeKey(lines[i])))) seen.set(key, (seen.get(key) || 0) + 1);
  }
  const limit = Math.max(MIN_REPEAT_PAGES, Math.ceil(pages.length * MIN_REPEAT_RATIO));
  return pages.map((page, p) => {
    const lines = split[p];
    const drop = new Set(edgesOf(lines).filter((i) => /^[\s\d.\-–|/]+$/.test(lines[i]) || seen.get(edgeKey(lines[i])) >= limit));
    return { ...page, text: lines.filter((_, i) => !drop.has(i)).join('\n') };
  });
}

const cleanText = (raw) => String(raw || '')
  .normalize('NFC')
  .replace(/^\uFEFF/, '')
  .replace(/\u0000/g, '')
  .replace(/\r\n?/g, '\n')
  .replace(/[ \t\u00A0]+/g, ' ')
  .replace(/ *\n */g, '\n')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

// PDF ngắt dòng theo khổ giấy: nối lại dòng bị ngắt giữa câu (dòng sau bắt đầu bằng chữ thường, trừ mục liệt kê "a) ").
const joinWrappedLines = (text) => text.replace(/([^\n.!?:;])\n(?=\p{Ll})(?!\p{Ll}\s?\))/gu, '$1 ');

// Font cũ TCVN3 (.VnTime) cho ra chữ kiểu "Gi¶i phÉu": nạp vào thì AI không đọc được.
function looksLikeLegacyFont(text) {
  const letters = text.match(/\p{L}|[¸¶·¹¨»¾¼½®]/gu)?.length || 0;
  const odd = text.match(/[¸¶·¹¨»¾¼½®]/g)?.length || 0;
  return letters > 200 && odd / letters > 0.02;
}

// Làm sạch từng trang và cắt ở MAX_TEXT_CHARS. `page` là số trang trong file (null nếu nguồn không chia trang).
export function preparePages(rawPages) {
  const paged = rawPages.some((p) => p.page);
  let pages = rawPages.map((p) => ({ page: p.page ?? null, text: cleanText(p.text) }));
  const emptyPages = paged ? pages.filter((p) => p.text.replace(/\s/g, '').length < 10).length : 0;
  if (paged) pages = dropRunningLines(pages);
  const sample = pages.map((p) => p.text).join('\n').slice(0, 200_000);
  if (looksLikeLegacyFont(sample)) {
    throw new AppError(400, 'Tài liệu dùng font chữ cũ (TCVN3/.VnTime) nên không đọc được tiếng Việt. Hãy chuyển sang Unicode rồi nạp lại.');
  }
  if (looksUnmarkedVietnamese(sample)) {
    throw new AppError(400, 'Chữ trong tài liệu bị mất dấu tiếng Việt nên AI sẽ hiểu sai (thường gặp ở sách scan nhận dạng bằng phần mềm tiếng Anh). Hãy nhận dạng lại bằng tiếng Việt rồi nạp lại.');
  }
  let quizPages = 0;
  if (paged) {
    if (hasBrokenSpacing(sample)) {
      const repaired = repairSpacing(pages.map((p) => p.text));
      pages = pages.map((p, i) => ({ ...p, text: repaired[i] }));
    }
    pages = pages.map((p) => {
      const text = dropQuizBlock(p.text);
      if (text !== p.text) quizPages += 1;
      return { ...p, text: joinWrappedLines(dropFigureLabels(dropOutlineLines(text))) };
    });
  }
  if (paged && hasScanTypos(sample)) pages = pages.map((p) => ({ ...p, text: repairMedicalText(p.text) }));
  pages = pages.filter((p) => p.text);

  const kept = [];
  let charCount = 0;
  let truncated = false;
  for (const p of pages) {
    const text = p.text.slice(0, MAX_TEXT_CHARS - charCount);
    truncated ||= text.length < p.text.length;
    if (!text) break;
    kept.push({ ...p, text });
    charCount += text.length;
  }
  return { pages: kept, charCount, truncated, emptyPages, quizPages, pageCount: paged ? rawPages.length : null };
}

// ---------- File ----------

async function pdfToPages(buffer) {
  try {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf, { mergePages: false });
    return text.map((page, i) => ({ page: i + 1, text: page }));
  } catch (err) {
    console.error('[knowledgeSources] Đọc PDF thất bại:', err.message);
    throw new AppError(400, 'Không đọc được file PDF. File có thể bị hỏng hoặc có mật khẩu.');
  }
}

async function docxToText(buffer) {
  try {
    const { value } = await mammoth.extractRawText({ buffer });
    return value;
  } catch (err) {
    console.error('[knowledgeSources] Đọc DOCX thất bại:', err.message);
    throw new AppError(400, 'Không đọc được file DOCX. Hãy lưu lại file bằng Word rồi thử lại.');
  }
}

// Kiểm tra tên và dung lượng trước khi nhận file, dùng cả khi bắt đầu tải lên theo từng phần.
export function checkFile(rawName, size) {
  const name = String(rawName || '').trim().slice(0, 255);
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (!FILE_TYPES.includes(ext)) throw new AppError(400, 'Chỉ hỗ trợ file PDF, DOCX, TXT hoặc MD.');
  if (!Number.isInteger(size) || size <= 0) throw new AppError(400, 'File đang trống.');
  if (size > MAX_FILE_BYTES) throw new AppError(413, `File quá lớn (tối đa ${MAX_FILE_BYTES / 1024 / 1024} MB).`);
  return { name, ext };
}

export function decodeBase64(raw) {
  const encoded = String(raw || '');
  if (!encoded || !/^[A-Za-z0-9+/=\s]+$/.test(encoded)) throw new AppError(400, 'Dữ liệu file không hợp lệ.');
  return Buffer.from(encoded, 'base64');
}

export async function extractFromFile(rawName, buffer) {
  const { name, ext } = checkFile(rawName, buffer.length);
  let pages;
  if (ext === 'pdf') {
    if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw new AppError(400, 'File không phải PDF hợp lệ.');
    pages = await pdfToPages(buffer);
    if (pages.reduce((sum, p) => sum + p.text.replace(/\s/g, '').length, 0) < 50) {
      throw new AppError(400, 'File PDF gần như không có chữ (có thể là ảnh scan). Hãy dùng PDF có chữ chọn được hoặc dán nội dung.');
    }
  } else if (ext === 'docx') {
    if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) throw new AppError(400, 'File không phải DOCX hợp lệ.');
    pages = [{ text: await docxToText(buffer) }];
  } else {
    pages = [{ text: buffer.toString('utf8') }];
  }
  return { title: name.replace(/\.[^.]+$/, ''), pages, sourceName: name };
}

// ---------- Link (chặn SSRF: chỉ cho phép địa chỉ công khai, kiểm tra cả sau khi phân giải DNS) ----------

const blocked = new net.BlockList();
[
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
].forEach(([addr, prefix]) => blocked.addSubnet(addr, prefix, 'ipv4'));
[
  ['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['2001:db8::', 32], ['64:ff9b::', 96],
].forEach(([addr, prefix]) => blocked.addSubnet(addr, prefix, 'ipv6'));

export function isPublicAddress(address) {
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return !blocked.check(mapped[1], 'ipv4');
  const family = net.isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  if (family === 6) return !blocked.check(address, 'ipv6');
  return false;
}

function safeLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address))) {
      return callback(new AppError(400, 'Link trỏ tới địa chỉ nội bộ, không được phép nạp.'));
    }
    if (options.all) return callback(null, addresses);
    return callback(null, addresses[0].address, addresses[0].family);
  });
}

function checkUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { throw new AppError(400, 'Link không hợp lệ.'); }
  if (!['http:', 'https:'].includes(url.protocol)) throw new AppError(400, 'Chỉ hỗ trợ link http hoặc https.');
  if (url.username || url.password) throw new AppError(400, 'Link không được chứa tên đăng nhập hoặc mật khẩu.');
  if (url.port && !['80', '443'].includes(url.port)) throw new AppError(400, 'Link chỉ được dùng cổng mặc định (80/443).');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new AppError(400, 'Link trỏ tới địa chỉ nội bộ, không được phép nạp.');
  }
  if (net.isIP(host) && !isPublicAddress(host)) throw new AppError(400, 'Link trỏ tới địa chỉ nội bộ, không được phép nạp.');
  if (LOGIN_WALLED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
    throw new AppError(400, 'Trang này yêu cầu đăng nhập nên máy chủ không đọc được. Hãy sao chép nội dung bài viết và dán vào mục "Dán văn bản".');
  }
  return url;
}

function getOnce(url) {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const req = client.get(url, {
      lookup: safeLookup,
      timeout: FETCH_TIMEOUT_MS,
      headers: {
        'User-Agent': 'MedFai-KnowledgeImporter/1.0',
        Accept: 'text/html,application/xhtml+xml,text/plain,application/pdf;q=0.9',
        'Accept-Encoding': 'identity',
      },
    }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode)) {
        res.resume();
        return resolve({ redirect: res.headers.location });
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new AppError(400, `Trang trả về lỗi HTTP ${res.statusCode}, không lấy được nội dung.`));
      }
      const chunks = [];
      let size = 0;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_PAGE_BYTES) {
          req.destroy(new AppError(413, 'Trang quá lớn (tối đa 8 MB).'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => resolve({ body: Buffer.concat(chunks), contentType: String(res.headers['content-type'] || '') }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new AppError(400, 'Trang phản hồi quá chậm, vui lòng thử lại.')));
    req.on('error', (err) => reject(err instanceof AppError ? err : new AppError(400, 'Không truy cập được link này.')));
  });
}

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…',
  laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', copy: '©', reg: '®', deg: '°',
};

function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return NAMED_ENTITIES[e.toLowerCase()] ?? m;
  });
}

export function htmlToText(html) {
  const title = decodeEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/\s+/g, ' ').trim();
  // Ưu tiên phần nội dung chính để bỏ menu, thanh bên của trang.
  const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] || html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1];
  const text = decodeEntities(
    (main && main.length > 500 ? main : html)
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|svg|template|iframe|head|nav|footer|form|button)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<li\b[^>]*>/gi, '\n- ')
      .replace(/<\/(p|div|section|article|main|header|h[1-6]|li|tr|blockquote|pre|table|ul|ol)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  );
  return { title, text };
}

function decodeBody(body, contentType) {
  const charset = contentType.match(/charset=([\w-]+)/i)?.[1]?.toLowerCase() || 'utf-8';
  try { return new TextDecoder(charset).decode(body); } catch { return body.toString('utf8'); }
}

export async function extractFromUrl(raw) {
  let url = checkUrl(String(raw || '').trim());
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const res = await getOnce(url);
    if (res.redirect) {
      if (hop === MAX_REDIRECTS) throw new AppError(400, 'Link chuyển hướng quá nhiều lần.');
      url = checkUrl(new URL(res.redirect, url).toString());
      continue;
    }
    const type = res.contentType.toLowerCase();
    const sourceName = url.toString().slice(0, 500);
    if (type.includes('application/pdf')) {
      const rawName = url.pathname.split('/').pop() || url.hostname;
      let decodedName = rawName;
      try { decodedName = decodeURIComponent(rawName); } catch { /* giữ tên gốc nếu chuỗi % trong URL hỏng */ }
      return { title: decodedName.replace(/\.pdf$/i, ''), pages: await pdfToPages(res.body), sourceName };
    }
    if (type.includes('text/plain')) {
      return { title: url.hostname, pages: [{ text: decodeBody(res.body, type) }], sourceName };
    }
    if (type.includes('text/html') || type.includes('application/xhtml')) {
      const { title, text } = htmlToText(decodeBody(res.body, type));
      return { title: title || url.hostname, pages: [{ text }], sourceName };
    }
    throw new AppError(400, 'Link không phải trang web, văn bản hay PDF nên không nạp được.');
  }
  throw new AppError(400, 'Không lấy được nội dung từ link.');
}
