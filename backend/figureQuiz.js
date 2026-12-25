// Câu hỏi "che tên" từ hình trong sách: một tên trên hình thành dấu "?", người chơi chọn tên đúng.
// Hàm thuần, không gọi AI. Hình là PNG 4 mức xám (2 bit/điểm) do scripts/importFigures.js nạp vào bảng book_figures.
import { deflateSync, inflateSync } from 'node:zlib';
import { withPrintedPages } from './bookPages.js';
import { ONE_WORD_ORGANS, relatedQueries } from './clinicalTerms.js';
import { AppError } from './errors.js';
import { MIN_QUESTION_COUNT, OPTION_COUNT } from './quizRules.js';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const WHITE = 3;
const BLACK = 0;
const ERASE_PADDING = 3;
const MARKER_RADIUS = 17;
const QUESTION_MARK = ['01110', '10001', '00001', '00110', '00100', '00000', '00100'];
const GLYPH_SCALE = 3;
const MIN_TOPIC_COVERAGE = 0.5;   // hình phải khớp ít nhất một nửa trọng số của chủ đề
const NEAR_BEST = 0.6;            // và không kém hình khớp nhất quá xa

// Từ quá chung trong tên chủ đề, không giúp tìm đúng hình.
const TOPIC_STOPWORDS = new Set(['giải', 'phẫu', 'học', 'các', 'của', 'và', 'ở', 'trong', 'về', 'hệ', 'vùng', 'nhóm', 'hình', 'thể',
  'cấu', 'tạo', 'ôn', 'tập', 'bài', 'quiz', 'câu', 'hỏi', 'người', 'chức', 'năng', 'những', 'một', 'với', 'theo']);

// Tên vùng hoặc hệ cơ quan ít khi ghi trong chú thích hình, nên đổi thành các bộ phận thuộc vùng đó.
const REGIONS = {
  'chi trên': ['hố nách', 'nách', 'vai', 'cánh tay', 'khuỷu', 'cẳng tay', 'cổ tay', 'bàn tay', 'gan tay', 'mu tay'],
  'chi dưới': ['mông', 'đùi', 'gối', 'khoeo', 'cẳng chân', 'cổ chân', 'bàn chân', 'gan chân'],
  'đầu mặt cổ': ['sọ', 'mặt', 'cổ', 'hàm', 'hầu', 'thanh quản', 'ổ miệng', 'mũi', 'mắt', 'tai'],
  'hô hấp': ['phổi', 'phế quản', 'khí quản', 'thanh quản', 'màng phổi', 'ổ mũi'],
  'tiêu hóa': ['dạ dày', 'tá tràng', 'ruột', 'gan', 'tụy', 'thực quản', 'kết tràng', 'trực tràng', 'túi mật'],
  'tuần hoàn': ['tim', 'tâm nhĩ', 'tâm thất', 'động mạch chủ', 'tĩnh mạch chủ'],
  'tim mạch': ['tim', 'tâm nhĩ', 'tâm thất', 'động mạch chủ', 'tĩnh mạch chủ'],
  tim: ['tim', 'tâm nhĩ', 'tâm thất'],
  'tiết niệu': ['thận', 'niệu quản', 'bàng quang', 'niệu đạo'],
  'tủy sống': ['tủy sống', 'tủy gai'],
  'sinh dục': ['tử cung', 'buồng trứng', 'tinh hoàn', 'tuyến tiền liệt', 'âm đạo'],
};

// Chủ đề gọi khác tên trong sách ("khớp háng" là "khớp hông") hoặc gộp nhiều cơ quan: tìm theo tên cấu trúc, cả trên nhãn hình.
// Danh sách rỗng là kho chưa có hình, để không lấy nhầm hình khác ("tuyến vú" không phải "thể vú" ở não).
const ORGANS = {
  'khớp háng': ['khớp hông', 'dây chằng chỏm đùi'],
  'khớp cổ chân': ['xương bàn chân', 'xương sên', 'xương gót', 'diện khớp mắt cá', 'mắt cá trong'],
  'chóp xoay': ['cơ delta', 'cơ trên gai', 'cơ dưới gai', 'cơ tròn bé', 'cơ dưới vai'],
  'sàn chậu': ['cơ nâng hậu môn', 'hoành chậu hông', 'hoành niệu dục', 'đáy chậu'],
  'sinh dục nam': ['tinh hoàn', 'dương vật', 'tuyến tiền liệt', 'tiền liệt tuyến', 'ống dẫn tinh', 'thừng tinh', 'cơ bìu'],
  'sinh dục nữ': ['tử cung', 'buồng trứng', 'âm đạo', 'âm vật', 'môi lớn'],
  'động mạch chủ': ['động mạch chủ', 'cung động mạch chủ', 'động mạch chủ ngực', 'động mạch chủ bụng'],
  'tĩnh mạch chủ': ['tĩnh mạch chủ', 'tĩnh mạch chủ trên', 'tĩnh mạch chủ dưới', 'tĩnh mạch đơn'],
  'mạch máu phổi': ['động mạch của phổi', 'tĩnh mạch của phổi', 'động mạch phổi', 'tĩnh mạch phổi'],
  'đường mật': ['túi mật', 'ống mật chủ', 'ống gan chung', 'cửa gan', 'mặt hoành của gan', 'phân thùy gan'],
  'ruột non': ['ruột non', 'hỗng tràng', 'hồi tràng'],
  'miệng và thực quản': ['ổ miệng', 'cơ lưỡi', 'thực quản', 'khẩu cái mềm'],
  'nội tiết': ['tuyến yên', 'tuyến giáp', 'tuyến thượng thận', 'tuyến ức', 'tuyến tùng'],
  'giác quan': ['ổ mắt', 'nhãn cầu', 'võng mạc', 'tai ngoài', 'hòm nhĩ', 'ốc tai'],
  'lớp bề mặt': ['thượng bì', 'hạ bì'],
  'tuyến da': ['thượng bì', 'hạ bì'],
  'tuyến vú': [],
};

// Hình in sai ngay trong sách: 7.21 "Mặt hoành của gan" ghi ngược tên thùy trái và thùy phải.
const MISPRINTED = new Set(['Giản yếu giải phẫu người 7.21']);
// Nhãn trên hình không đủ để biết hình nào rõ nhất (có hình chỉ cắt ngang thực quản, có hình chỉ vẽ tai giữa), nên chỉ thẳng trang PDF sau khi đã xem ảnh.
const CHOSEN = {
  'thực quản': 'Bài giảng Giải phẫu học, Tập 2 97',
  'thần kinh lang thang': 'Bài giảng Giải phẫu học, Tập 1 477',
  'tĩnh mạch chủ': 'Bài giảng Giải phẫu học, Tập 2 77',
  tai: 'Bài giảng Giải phẫu học, Tập 1 434',
};
const usable = (figures) => figures.filter(({ book, number }) => !MISPRINTED.has(`${book} ${number}`));

const lower = (value) => String(value ?? '').normalize('NFC').toLowerCase();
const plain = (value) => lower(value).normalize('NFD').replace(/\p{M}+/gu, '').replace(/đ/g, 'd');
const words = (value) => value.match(/[\p{L}\p{M}\d]+/gu) || [];
// "Gan tay", "gan chân" là lòng bàn tay, bàn chân, không phải lá gan: ghép thành một từ để chủ đề "gan" không khớp nhầm.
// "Mang tai" cũng vậy với chủ đề "tai".
const searchText = (value, normalize) => ` ${words(normalize(value)).join(' ')} `
  .replace(/ gan (?=(?:ban |bàn )?(?:tay|chan|chân) )/g, ' gan_')
  .replace(/ mang tai /g, ' mang_tai ');

// ---------- PNG 2 bit ----------

// zlib.crc32 chỉ có từ Node 20.15, dự án hỗ trợ từ Node 20.
const CRC_TABLE = Int32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(bytes) {
  let c = -1;
  for (const byte of bytes) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

export function readFigurePng(png) {
  if (!Buffer.isBuffer(png) || !png.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error('Không phải ảnh PNG.');
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  if (png[24] !== 2 || png[25] !== 0 || png[28] !== 0) throw new Error('Hình phải là PNG xám 2 bit.');
  const data = [];
  for (let at = 8; at + 8 <= png.length;) {
    const length = png.readUInt32BE(at);
    if (png.toString('latin1', at + 4, at + 8) === 'IDAT') data.push(png.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = Math.ceil(width / 4) + 1;
  if (raw.length !== stride * height) throw new Error('Hình PNG bị hỏng.');
  for (let y = 0; y < height; y += 1) if (raw[y * stride] !== 0) throw new Error('Hình PNG dùng bộ lọc chưa hỗ trợ.');
  return { width, height, stride, raw };
}

export function writeFigurePng({ width, height, raw }) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 2;
  return Buffer.concat([PNG_SIGNATURE, chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

function setPixel({ width, height, stride, raw }, x, y, level) {
  if (x < 0 || y < 0 || x >= width || y >= height) return;
  const at = y * stride + 1 + (x >> 2);
  const shift = 6 - (x & 3) * 2;
  raw[at] = (raw[at] & ~(3 << shift)) | (level << shift);
}

function erase(image, [x0, y0, x1, y1]) {
  for (let y = y0 - ERASE_PADDING; y <= y1 + ERASE_PADDING; y += 1) {
    for (let x = x0 - ERASE_PADDING; x <= x1 + ERASE_PADDING; x += 1) setPixel(image, x, y, WHITE);
  }
}

// Dấu "?" đặt ở phía gần hình vẽ của nhãn, nơi đường chỉ dẫn đi vào.
function drawMarker(image, boxes) {
  const x0 = Math.min(...boxes.map((b) => b[0]));
  const x1 = Math.max(...boxes.map((b) => b[2]));
  const top = Math.min(...boxes.map((b) => b[1]));
  const bottom = Math.max(...boxes.map((b) => b[3]));
  const clamp = (value, max) => Math.min(max - MARKER_RADIUS - 1, Math.max(MARKER_RADIUS, Math.round(value)));
  const cx = clamp((x0 + x1) / 2 > image.width / 2 ? x0 + MARKER_RADIUS : x1 - MARKER_RADIUS, image.width);
  const cy = clamp((top + bottom) / 2, image.height);
  for (let dy = -MARKER_RADIUS - 2; dy <= MARKER_RADIUS + 2; dy += 1) {
    for (let dx = -MARKER_RADIUS - 2; dx <= MARKER_RADIUS + 2; dx += 1) {
      const distance = Math.hypot(dx, dy);
      if (distance <= MARKER_RADIUS + 2) setPixel(image, cx + dx, cy + dy, distance <= MARKER_RADIUS ? BLACK : WHITE);
    }
  }
  const left = cx - Math.floor((QUESTION_MARK[0].length * GLYPH_SCALE) / 2);
  const upper = cy - Math.floor((QUESTION_MARK.length * GLYPH_SCALE) / 2);
  QUESTION_MARK.forEach((row, r) => [...row].forEach((dot, c) => {
    if (dot !== '1') return;
    for (let y = 0; y < GLYPH_SCALE; y += 1) {
      for (let x = 0; x < GLYPH_SCALE; x += 1) setPixel(image, left + c * GLYPH_SCALE + x, upper + r * GLYPH_SCALE + y, WHITE);
    }
  }));
}

// Xoá cả tên của các đáp án nhiễu, nếu không người chơi chỉ cần loại những tên còn đọc được trên hình.
export function maskFigure(png, target, hidden = []) {
  const image = readFigurePng(png);
  [target, ...hidden].forEach((label) => label.boxes.forEach((box) => erase(image, box)));
  drawMarker(image, target.boxes);
  return writeFigurePng(image);
}

// ---------- Tìm hình theo chủ đề ----------

// Chỉ xét chú thích và tên bài: nhãn lẻ như "động mạch chủ" có ở rất nhiều hình ngoài vùng.
function findInRegion(figures, places, normalize) {
  const spots = places.map((place) => searchText(place, normalize));
  return figures.map((figure) => {
    const has = (value) => spots.some((spot) => searchText(value, normalize).includes(spot));
    return { figure, score: has(figure.caption) ? 2 : has(figure.context) ? 1 : 0 };
  }).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score).map(({ figure }) => figure);
}

function findOrgan(figures, places, normalize) {
  const spots = places.map((place) => searchText(place, normalize));
  const has = (value) => spots.some((spot) => searchText(value, normalize).includes(spot));
  return figures.map((figure) => {
    const named = figure.labels.filter((label) => has(label.name)).length;
    return { figure, score: (has(figure.caption) ? 3 : 0) + (has(figure.context) ? 1 : 0) + Math.min(named, 3) };
  }).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score).map(({ figure }) => figure);
}

export function findFigures(allFigures, topic) {
  const figures = usable(allFigures);
  const marked = plain(topic) !== lower(topic);   // chủ đề gõ không dấu thì so không dấu
  const normalize = marked ? lower : plain;
  const stopwords = marked ? TOPIC_STOPWORDS : new Set([...TOPIC_STOPWORDS].map(plain));
  const terms = [...new Set(searchText(topic, normalize).trim().split(' '))].filter((w) => w.length > 1 && !stopwords.has(w));
  if (!terms.length) return [];
  const topicText = ` ${words(normalize(topic)).join(' ').replaceAll(normalize('hoá'), normalize('hóa'))} `;
  const phrase = ` ${searchText(topic, normalize).trim().split(' ').filter((w) => !stopwords.has(w)).join(' ')} `;
  // Tên đã có đúng trong sách thì tìm theo tên đó ("động mạch chủ bụng" không mở rộng ra mọi động mạch chủ).
  const inBook = figures.some((figure) => [figure.caption, ...figure.labels.map((label) => label.name)]
    .some((value) => searchText(value, normalize).includes(phrase)));
  const organ = !inBook && Object.keys(ORGANS).find((name) => topicText.includes(` ${normalize(name)} `));
  if (organ) return findOrgan(figures, ORGANS[organ], normalize);
  const region = Object.keys(REGIONS).find((name) => topicText.includes(` ${normalize(name)} `));
  if (region) return findInRegion(figures, REGIONS[region].map(normalize), normalize);
  // "Tá tràng và tụy" là hai chủ đề nên hình chỉ có một trong hai vẫn hợp.
  const severalTopics = /[,;]| và | va /.test(normalize(topic));

  const indexed = figures.map((figure) => {
    const caption = searchText(figure.caption, normalize);
    const context = searchText(figure.context, normalize);
    const names = figure.labels.map((label) => searchText(label.name, normalize));
    return { figure, caption, context, names, all: caption + context + names.join('') };
  });
  const weights = new Map(terms.map((term) => {
    const seen = indexed.filter(({ all }) => all.includes(` ${term} `)).length;
    return [term, Math.log(1 + indexed.length / (1 + seen))];
  }));
  const total = [...weights.values()].reduce((sum, w) => sum + w, 0);

  const matched = indexed.map(({ figure, caption, context, names, all }) => {
    let covered = 0;
    let score = 0;
    for (const [term, weight] of weights) {
      if (!all.includes(` ${term} `)) continue;
      covered += weight;
      score += caption.includes(` ${term} `) ? weight : weight * 0.4;
    }
    if (terms.length > 1) {
      if (caption.includes(phrase)) score += total;
      else if (names.some((name) => name.includes(phrase))) score += total * 0.6;
    }
    // Hình không có chú thích thì tên bài chứa nó cho biết hình nói về gì.
    const inLesson = !figure.caption && context.includes(phrase);
    return { figure, score, inLesson, coverage: covered / total };
  }).filter(({ coverage }) => coverage >= MIN_TOPIC_COVERAGE).sort((a, b) => b.score - a.score);
  // Đã có hình khớp đủ chủ đề thì bỏ hình chỉ khớp một phần ("trung thất" không lấy hình "não thất").
  const complete = matched.filter(({ coverage }) => coverage > 0.999);
  const scored = complete.length && !severalTopics ? complete : matched;
  return scored.filter(({ score, inLesson }) => inLesson || score >= scored[0].score * NEAR_BEST).map(({ figure }) => figure);
}

// Những nhãn giúp nhận ra hình của thứ được hỏi khi trên hình ít khi ghi đúng tên nó, nhất là các cơ quan lớn.
// "Thể thủy tinh" trong sách là khối dịch kính, còn thủy tinh thể được ghi là "Thấu kính".
const EYE = ['giác mạc', 'thấu kính', 'võng mạc', 'mống mắt'];
const LANDMARKS = {
  tim: ['tâm nhĩ phải', 'tâm nhĩ trái', 'tâm thất phải', 'tâm thất trái'],
  gan: ['vùng trần', 'dây chằng liềm', 'dây chằng vành', 'thùy đuôi', 'thùy vuông'],
  mắt: EYE,
  'nhãn cầu': EYE,
  tai: ['ống tai ngoài', 'màng nhĩ', 'hòm nhĩ', 'ốc tai'],
  mũi: ['xoăn mũi trên', 'xoăn mũi dưới', 'ngách mũi giữa', 'vách mũi'],
  da: ['thượng bì', 'hạ bì'],
  'đại tràng': ['kết tràng lên', 'kết tràng ngang', 'kết tràng xuống', 'kết tràng xích ma'],
  'ống cổ tay': ['thần kinh giữa', 'cơ gan tay dài', 'xương đậu'],
  'ống bẹn': ['lỗ bẹn nông', 'lỗ bẹn sâu'],
  'chóp xoay': ['cơ trên gai', 'cơ dưới gai', 'cơ tròn bé', 'cơ dưới vai'],
};
// "Viêm ruột thừa", "sỏi thận": hình cần tìm là hình của bộ phận bị bệnh.
const DISEASE_RE = /^(?:(?:hội chứng|bệnh|viêm|sỏi|loét|ung thư|u|xơ|suy|rách|thủng|vỡ|gãy|trật|đứt|đau|liệt|phì đại|thoát vị|nhồi máu|giãn|phình|tắc|hẹp|hở|sa|đục|lao|tràn khí|tràn dịch) )+/;

// "Động mạch tử cung", "Mạng mạch khớp gối", "Mi mắt" nói về cấu trúc khác, không phải tử cung, khớp gối hay con mắt.
const ABOUT_ANOTHER_RE = / (?:(?:mạch|mạch vành|thần kinh)(?: của)?|dây chằng|mạc|mạc treo|màng|màng ngoài|đám rối|vòi)$/;
const BEFORE_ORGAN_RE = /^$| (?:của|qua|và|các|hai|ở|vùng|đồ|tạo|trước|sau|trong|ngoài|trên|dưới|phải|trái)$/;
const REGION_RE = /^ (?:vùng|thiết đồ|lớp|các lớp|các cơ|khu|hố|rãnh|tam giác|nách|cẳng|cánh|đùi|mông|cổ|trung thất|ổ) /;
const FETAL_RE = / (?:phôi|phoi|hình thành|phát triển) /;   // hình phôi thai không giúp học cơ quan đã trưởng thành
const isLong = (phrase) => phrase.trim().includes(' ');

function isAbout(text, phrase) {
  for (let at = text.indexOf(phrase); at >= 0; at = text.indexOf(phrase, at + 1)) {
    const before = text.slice(0, at);
    if (!ABOUT_ANOTHER_RE.test(before) && (isLong(phrase) || BEFORE_ORGAN_RE.test(before))) return true;
  }
  return false;
}

// { title: tên để ghi trên hình, phrases: [tên được hỏi, ...tên khác trong sách, ...cấu trúc liên quan], landmarks }
function subjectOf(name) {
  const asked = lower(name);
  const organ = asked.replace(DISEASE_RE, '');
  const hasLandmarks = organ in LANDMARKS;
  // Bệnh có cấu trúc làm nền riêng ("nhồi máu cơ tim" -> động mạch vành) thì lấy cấu trúc đó thay cho phần còn lại của tên bệnh.
  const [basis] = organ === asked || hasLandmarks ? [] : relatedQueries(asked);
  const subject = basis || (hasLandmarks || isLong(organ) || ONE_WORD_ORGANS.has(organ) ? organ : asked);
  const title = subject === asked ? name : subject;
  const phrases = [subject, ...relatedQueries(subject), ...relatedQueries(asked)].map((phrase) => searchText(phrase, lower));
  return { title: title[0].toUpperCase() + title.slice(1), phrases: [...new Set(phrases)], landmarks: (LANDMARKS[subject] || []).map((phrase) => searchText(phrase, lower)) };
}

// Hình hợp với một tên tới đâu, và những nhãn cần khoanh.
function rateFigure({ page, caption, headings, labels }, { phrases, landmarks }) {
  const [own] = phrases;
  const isPart = (phrase) => phrase !== own && (landmarks.length || phrase.includes(own));
  const isNamed = (text) => (landmarks.length ? [own] : phrases).some((phrase) => text === phrase || text.replace(/ (?:trái|phải) $/, ' ') === phrase);   // "Thần kinh lang thang trái"
  const exact = labels.filter(({ text }) => isNamed(text) || phrases.includes(text) || landmarks.includes(text));
  const named = exact.filter(({ text }) => isNamed(text));
  const near = labels.filter((label) => !exact.includes(label) && phrases.some((phrase) => isLong(phrase) && isAbout(label.text, phrase)));   // "Gân cơ tứ đầu đùi"
  // Chú thích mở đầu bằng tên đó, ít chữ khác thì hình càng đúng về phần đó. Chú thích chỉ nói tới một phần ("Mạc thận") thì xếp sau.
  const captioned = Math.max(...phrases.map((phrase) => {
    const title = isLong(phrase) && !caption.includes(phrase) ? caption.replaceAll(' của ', ' ') : caption;   // "Động mạch của phổi" cũng là động mạch phổi
    if (!title.includes(phrase)) return 0;
    if (!isAbout(title, phrase)) return 1.5;
    return (isPart(phrase) ? 2 : 3.4) + phrase.length / title.length + (title.startsWith(phrase) ? 0.5 : 0);
  }));
  // Một hình có khi đi kèm vài tên bài liền nhau, nên trên hình phải có nhãn cùng vùng: "Khớp hông" cần một nhãn có chữ "hông".
  const inLesson = !caption.trim() && headings.some((heading) => phrases.some((phrase) => isAbout(heading, phrase)))
    && labels.some(({ text }) => phrases.some((phrase) => text.includes(isLong(phrase) ? phrase.replace(/^ \S+/, '') : phrase)));
  let labelled = near.length && 1 + near.length * 0.3;
  if (exact.length) labelled = !named.length && exact.length === 1 ? 2 : 3 + (exact.length - 1) * 0.3;
  // Chú thích nêu một cấu trúc khác, không phải cả vùng: "Thần kinh hoành trái" khi hỏi thần kinh lang thang.
  // Lát cắt ngang cũng khó nhận ra hơn hình nhìn thẳng.
  const isOther = caption.trim() && !captioned && !REGION_RE.test(caption) && !new RegExp(` các (?:dây )?${own.trim().split(' ')[0]} `).test(caption);
  if (isOther || (!captioned && / thiết đồ (?:cắt )?ngang /.test(caption))) labelled -= 0.25;
  const bonus = captioned || inLesson ? (exact.length ? 0.6 : Math.min(near.length, 3) * 0.35) : 0;
  const score = Math.max(captioned, inLesson ? 3.2 : 0, labelled) + bonus + (phrases.some((phrase) => CHOSEN[phrase.trim()] === page) ? 1 : 0);
  const isFetal = FETAL_RE.test(caption + headings.join('')) && !FETAL_RE.test(own);
  return { score: isFetal ? score * 0.3 : score, marked: named.length ? named : exact.length ? exact : near };
}

// Hình có ghi tên phần người học vừa hỏi, cho mèo bác sĩ. names = tên được hỏi mà hình có, marked = nhãn được khoanh trên hình, boxes = chỗ của các nhãn đó, theo điểm ảnh.
// Hình có nhiều phần được hỏi nhất đứng trước, hình sau ưu tiên phần mà hình trước chưa có.
const CLEAR_SCORE = 2.5;
export function figuresNaming(figures, names, limit = 2) {
  const asked = names.filter((name) => /\p{L}/u.test(name)).map(subjectOf);
  const rest = usable(figures).map((figure) => {
    const texts = {
      page: `${figure.book} ${figure.page}`,
      caption: searchText(figure.caption, lower), headings: String(figure.context ?? '').split(/\s-\s|(?=PHẦN |CHƯƠNG )/).map((heading) => searchText(heading, lower)),
      labels: figure.labels.map(({ name, boxes }) => ({ name, text: searchText(name, lower), boxes })),
    };
    const found = asked.map((subject) => ({ title: subject.title, ...rateFigure(texts, subject) })).filter(({ score }) => score > 0);
    return { figure, found, score: found.reduce((sum, { score }) => sum + score, 0) };
  }).filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || Boolean(b.figure.caption) - Boolean(a.figure.caption) || a.figure.labels.length - b.figure.labels.length);
  const picked = [];
  while (rest.length && picked.length < limit) {
    const shown = new Set(picked.flatMap(({ found }) => found.map(({ title }) => title)));
    const next = rest.findIndex(({ found }) => found.some(({ title }) => !shown.has(title)));
    if (next < 0 && rest[0].score < Math.min(CLEAR_SCORE, picked[0].score)) break;   // đã đủ các tên, hình còn lại kém rõ thì thôi
    picked.push(...rest.splice(Math.max(next, 0), 1));
  }
  return picked.map(({ figure: { id, book, page, number, caption }, found }) => ({
    ...withPrintedPages({ title: book, pageFrom: page }), id, number, caption,
    names: found.map(({ title }) => title), marked: [...new Set(found.flatMap(({ marked }) => marked.map((label) => label.name)))],
    boxes: found.flatMap(({ marked }) => marked.flatMap(({ boxes }) => boxes)),
  }));
}

// ---------- Chọn câu ----------

function shuffle(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Sách gọi cùng một cơ là "cơ ngực lớn" hoặc "cơ ngực to".
const SAME_WORD = { to: 'lon', nho: 'be' };

// "Xương đùi" và "Thân xương đùi" không được cùng là đáp án: cả hai đều có thể coi là đúng.
function overlaps(a, b) {
  const x = new Set(words(plain(a)).map((w) => SAME_WORD[w] || w));
  const y = new Set(words(plain(b)).map((w) => SAME_WORD[w] || w));
  const [small, large] = x.size <= y.size ? [x, y] : [y, x];
  return [...small].every((w) => large.has(w));
}

function pickDistractors(figure, target, random) {
  const kind = words(plain(target.name))[0];
  const others = shuffle(figure.labels.filter((label) => !overlaps(label.name, target.name)), random);
  // Ưu tiên cùng loại (cơ với cơ, động mạch với động mạch) để phương án nhiễu hợp lý.
  others.sort((a, b) => Number(words(plain(b.name))[0] === kind) - Number(words(plain(a.name))[0] === kind));
  const picked = [];
  for (const label of others) {
    if (picked.length === OPTION_COUNT - 1) break;
    if (!picked.some((p) => overlaps(p.name, label.name))) picked.push(label);
  }
  return picked.length === OPTION_COUNT - 1 ? picked : null;
}

// Mỗi hình một câu trước, thiếu mới lấy câu thứ hai của cùng hình.
export function planFigureQuestions(figures, count, random = Math.random) {
  const plans = [];
  const asked = new Set();
  const queue = figures.map((figure) => ({ figure, targets: shuffle(figure.labels, random) }));
  for (let progressed = true; progressed && plans.length < count;) {
    progressed = false;
    for (const { figure, targets } of queue) {
      if (plans.length === count) break;
      while (targets.length) {
        const target = targets.pop();
        const distractors = asked.has(plain(target.name)) ? null : pickDistractors(figure, target, random);
        if (!distractors) continue;
        asked.add(plain(target.name));
        plans.push({ figure, target, distractors, options: shuffle([target, ...distractors], random).map((label) => label.name) });
        progressed = true;
        break;
      }
    }
  }
  return plans;
}

export function toFigureQuestion({ figure, target, distractors, options }, png) {
  const title = figure.caption ? `${figure.number ? `Hình ${figure.number}` : 'Hình'}: ${figure.caption}.` : '';
  const { pageFrom, printed } = withPrintedPages({ title: figure.book, pageFrom: figure.page });   // hình chỉ cắt từ sách trong kho chung
  return {
    questionType: 'single',
    question: 'Dấu "?" trên hình chỉ cấu trúc nào?',
    options,
    correctIndex: options.indexOf(target.name),
    explanation: `Dấu "?" chỉ ${target.name}. ${title}`.trim(),
    imageUrl: `data:image/png;base64,${maskFigure(png, target, distractors).toString('base64')}`,
    sources: [`${figure.book} (trang ${printed ? '' : 'PDF '}${pageFrom})`],
  };
}

// `loadImages(ids)` trả về Map id -> Buffer, chỉ gọi cho các hình được chọn.
export async function buildFigureQuiz(figures, topic, count, loadImages, random = Math.random) {
  if (!figures.length) throw new AppError(503, 'Kho hình trong sách chưa được nạp.');
  const matched = findFigures(figures, topic);
  // Lấy dư vài hình khớp nhất rồi trộn, để tạo lại cùng chủ đề vẫn ra câu khác.
  const pool = shuffle(matched.slice(0, count * 2), random);
  const plans = planFigureQuestions(pool, count, random);
  if (plans.length < MIN_QUESTION_COUNT) {
    throw new AppError(404, 'Chưa có đủ hình trong sách cho chủ đề này. Hãy thử tên một vùng hoặc cơ quan, ví dụ "xương đùi", "tim" hoặc "bàn tay".');
  }
  const images = await loadImages([...new Set(plans.map(({ figure }) => figure.id))]);
  const questions = plans.map((plan) => toFigureQuestion(plan, images.get(plan.figure.id)));
  const warnings = ['Tên trên hình do máy đọc từ sách quét nên có thể sai dấu. Hãy đối chiếu từng câu trước khi công khai.'];
  if (plans.length < count) warnings.unshift(`Chủ đề này chỉ đủ hình cho ${plans.length} câu.`);
  return { questions, warnings, sources: [...new Set(plans.map(({ figure }) => figure.book))] };
}
