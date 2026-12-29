// Tra cứu nhanh của mèo bác sĩ: tên cơ, xương, khớp, dây thần kinh, huyệt hoặc tên bài -> định nghĩa ngắn có sẵn trong MedFai, không gọi AI. Hàm thuần.
import { DETAIL_VI, MUSCLE_VI, PART_VI, familiarName, familiarNamesOf, isRestKey, normalizeSearchText } from './anatomyVi.js';
import { searchDoc, searchLessons } from './studySearch.js';

const ROWS = {
  muscle: [['origin', 'Nguyên ủy'], ['insertion', 'Bám tận'], ['nerve', 'Thần kinh'], ['action', 'Động tác']],
  joint: [['place', 'Vị trí, chỗ bám'], ['role', 'Vai trò']],
  nerve: [['place', 'Đường đi'], ['role', 'Chi phối']],
};
const baseOf = (key) => key.replace(/_[lr]$/, '');

// Cách gõ tắt hay gặp trên điện thoại.
const SHORT_WORDS = {
  đm: 'động mạch', tm: 'tĩnh mạch', tk: 'thần kinh',
  acl: 'dây chằng chéo trước', pcl: 'dây chằng chéo sau', mcl: 'dây chằng bên chày', lcl: 'dây chằng bên mác',
};
const SHORT_RE = new RegExp(`(^|[^\\p{L}\\p{N}])(${Object.keys(SHORT_WORDS).join('|')})(?![\\p{L}\\p{N}])`, 'giu');
const spellOut = (text) => String(text ?? '').normalize('NFC').replace(SHORT_RE, (_, before, word) => before + SHORT_WORDS[word.toLowerCase()]);

function nameOf(base) {
  const [name, latin] = MUSCLE_VI[base] || DETAIL_VI[base] || [PART_VI[base] || PART_VI[`${base}_l`], base.replaceAll('_', ' ')];
  return name && { name: name.replace(/ \((trái|phải)\)$/, ''), latin };
}

// Trả về { items, docs, names }. items: Map(khóa -> mục), mục = { type: 'part' | 'lesson' | 'point', name, latin, lessonId, base?, rows: [[nhãn, chữ]], source?, flat? }, flat: bài không có gì để xem trên mô hình.
// partLessons: { [bài]: [bộ phận chỉ nằm trong bài đó qua nhóm của mô hình 3D] }, vì bài thường ghi tên cả nhóm ("nerves_arm") chứ không ghi từng dây thần kinh.
// acupoints: danh sách huyệt từ GET /api/acupoints, có thể thiếu khi máy chủ lỗi.
export function buildLookup({ roadmap, nodes, muscles, joints, partLessons = {}, acupoints = [], cunNote = '' }) {
  const items = new Map();
  const lessons = new Map(roadmap.stages.flatMap((stage) => [stage, ...stage.topics]).map((l) => [l.id, l]));
  // Bộ phận có trong nhiều bài thì mở bài ít bộ phận nhất, giống khi bấm trên mô hình.
  const owner = new Map();
  for (const id of lessons.keys()) {
    for (const key of nodes[id]?.meshes || []) {
      const prev = owner.get(baseOf(key));
      if (!prev || nodes[id].meshes.length < nodes[prev].meshes.length) owner.set(baseOf(key), id);
    }
  }
  for (const [id, bases] of Object.entries(partLessons)) {
    for (const base of bases) if (!owner.has(base)) owner.set(base, id);
  }
  const addPart = (base, facts, kind, lessonId) => {
    const named = nameOf(base);
    if (!named || isRestKey(base) || items.has(base)) return;
    const lesson = lessons.get(lessonId);
    const rows = facts ? ROWS[kind].filter(([field]) => facts[field]).map(([field, label]) => [label, facts[field]])
      : lesson ? [[`Trong bài ${lesson.title}`, lesson.overview]] : [];
    items.set(base, { type: 'part', ...named, base, lessonId: lesson?.id || null, rows, source: facts?.source });
  };
  for (const [base, facts] of Object.entries(muscles)) addPart(base, facts, 'muscle', owner.get(base) || owner.get(facts.group));
  for (const [base, facts] of Object.entries(joints)) addPart(base, facts, base.endsWith('_nerve') ? 'nerve' : 'joint', owner.get(base));
  for (const [base, id] of owner) addPart(base, null, null, id);
  // Mạch máu, thần kinh, đốt sống... chưa có định nghĩa riêng: vẫn cho tên và chỗ xem, phần nghĩa lấy từ đoạn sách.
  for (const base of Object.keys(DETAIL_VI)) addPart(base, null, null, owner.get(base));
  for (const lesson of lessons.values()) {
    items.set(`bai:${lesson.id}`, {
      type: 'lesson', name: lesson.title, latin: lesson.latin, lessonId: lesson.id, source: lesson.source, keywords: lesson.keywords,
      flat: !nodes[lesson.id]?.meshes?.length,
      rows: [['Tổng quan', lesson.overview], ['Vị trí', lesson.location], ['Chức năng', lesson.function]].filter(([, text]) => text),
    });
  }
  for (const { code, name, pinyin, region, place, aliases, source } of acupoints) {
    items.set(`huyet:${code}`, {
      type: 'point', name: `Huyệt ${name}`, latin: `${code}, ${pinyin}`, lessonId: null, source,
      keywords: [name, code.replace(/(\d+)$/, ' $1'), `huyệt vùng ${region}`, `huyệt ở ${region}`, ...aliases.flatMap((a) => [a, `Huyệt ${a}`])],
      rows: [['Vị trí', place], ...(place.includes('thốn') ? [['Đơn vị', cunNote]] : [])],
    });
  }
  const docs = new Map([...items].map(([key, item]) => [key, searchDoc([item.name, item.latin, ...(item.keywords || [])], item.rows.map(([, text]) => text))]));
  return { items, docs, names: nameIndex(items) };
}

// Đúng tên lên trước, rồi tới tên ngắn hơn. Từ chỉ được nhắc trong phần giải thích thì không tính là tìm thấy.
export function lookUp(typed, { items, docs }, limit = 5) {
  const query = familiarName(spellOut(typed));
  const hits = searchLessons(query, docs);
  if (!hits) return [];
  const wanted = normalizeSearchText(query);
  const rank = (item) => {
    const names = [item.name, item.latin].map(normalizeSearchText);
    return names.includes(wanted) ? 0 : names[0].startsWith(wanted) ? 1 : 2;
  };
  // Đủ chữ nhưng nằm rải ở nhiều từ khoá ("cơ ... tam giác đùi") thì không phải thứ được hỏi: thà báo không thấy còn hơn chỉ sai.
  const words = wanted.split(/\s+/);
  const names = (item) => [item.name, item.latin, ...(item.keywords || [])]
    .some((label) => { const text = ` ${normalizeSearchText(label).replace(/[^\p{L}\p{N}]+/gu, ' ')}`; return words.every((word) => text.includes(` ${word}`)); });
  // Bài và bộ phận trùng tên ("Tim"): giữ mục có nhiều thông tin hơn.
  const byName = new Map();
  for (const [key, where] of hits) {
    const item = items.get(key);
    const same = byName.get(item.name);
    if (where === 'main' && names(item) && (!same || item.rows.length > same.rows.length)) byName.set(item.name, item);
  }
  return [...byName.values()].sort((a, b) => rank(a) - rank(b) || a.name.length - b.name.length).slice(0, limit);
}

// ---------- Nhận ra tên bộ phận trong câu chữ ----------

const TONE_RE = /[\u0300\u0301\u0303\u0309\u0323]/g;
const lower = (text) => String(text ?? '').normalize('NFC').toLowerCase();
const wordsOf = (text) => text.match(/[\p{L}\p{N}]+/gu) || [];
// "hoà" và "hòa", "uỷ" và "ủy" là một: đưa dấu thanh về cuối tiếng.
const accented = (word) => {
  const nfd = word.normalize('NFD');
  return nfd.replace(TONE_RE, '') + (nfd.match(TONE_RE)?.join('') || '');
};
const bare = (word) => word.normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd');
const isTypedBare = (text) => !/[\p{M}đ]/u.test(text.normalize('NFD'));

// Tên một chữ dễ trùng với chữ khác: "gan tay", "gan chân" không phải lá gan, "mắt cá" không phải con mắt.
const NOT_ORGAN_RE = /^(?:gan (?:bàn|tay|chân|ngón)|mắt cá|tai (?:biến|nạn|vòi)|lưỡi (?:dao|gà))/;

// real: tên thật của mục, khác với từ khoá tìm bài ("ống cổ tay" -> bài cơ cẳng tay).
function nameIndex(items) {
  const names = [];
  const add = (label, item, real) => {
    const text = label.replace(/\s*\([^)]*\)/g, '');
    const words = wordsOf(lower(text));
    if (words.length > (real ? 0 : 1)) names.push({ text, words: words.map(accented), plain: words.map(bare), item, real });
  };
  for (const item of items.values()) {
    if (item.type === 'point' || item.flat) continue;
    add(item.name, item, true);
    familiarNamesOf(item.name).forEach((k) => add(k, item, false));
    if (item.type === 'lesson') [item.name.split(' và ')[0], ...item.keywords].forEach((k) => add(k, item, false));
  }
  // Tên dài trước: "cơ cánh tay quay" không bị nhận thành "cơ cánh tay". Trùng tên thì lấy mục nhiều thông tin hơn.
  names.sort((a, b) => b.words.length - a.words.length || b.real - a.real || b.item.rows.length - a.item.rows.length);
  const by = (field) => {
    const map = new Map();
    for (const name of names) map.set(name[field][0], [...(map.get(name[field][0]) || []), name]);
    return map;
  };
  return { words: by('words'), plain: by('plain') };
}

// Các mục được gọi tên trong đoạn chữ, theo thứ tự xuất hiện: [{ item, text, count }], text = tên đã khớp.
// asked: đoạn chữ là câu của người học, nên nhận cả tên một chữ ("tim"), từ khoá của bài, cách gõ tắt và câu gõ không dấu.
function findNames(text, { names }, asked = false) {
  const source = lower(asked ? spellOut(text) : text);
  const field = asked && isTypedBare(source) ? 'plain' : 'words';
  const fits = (name, words, raw, i) => name[field].every((word, k) => words[i + k] === word) && (asked || name.real)
    && (name.words.length > 1 || (asked && field === 'words' && !NOT_ORGAN_RE.test(`${raw[i]} ${raw[i + 1]}`)));
  const found = new Map();
  // Không ghép chữ ở hai bên dấu câu thành một tên.
  for (const part of source.split(/[^\p{L}\p{N}\s]+/u)) {
    const raw = wordsOf(part);
    const words = raw.map(field === 'plain' ? bare : accented);
    for (let i = 0; i < words.length; i += 1) {
      const hit = names[field].get(words[i])?.find((name) => fits(name, words, raw, i));
      if (!hit) continue;
      found.set(hit.item, { item: hit.item, text: hit.text, count: (found.get(hit.item)?.count || 0) + 1 });
      i += hit.words.length - 1;
    }
  }
  return [...found.values()];
}

// Tên đầy đủ của các bộ phận mà câu hỏi gõ tắt hoặc gõ không dấu, để máy chủ tìm được trong sách.
export const fullNames = (question, data) => findNames(question, data, true).map(({ text }) => text)
  .filter((text) => !lower(question).includes(lower(text))).slice(0, 3);

// Những chỗ nên mở từ một câu trả lời: thứ được hỏi trước, rồi tới thứ câu trả lời nhắc nhiều nhất. [{ name, lessonId, base, term }], term = chữ đã nhận ra ("ruột thừa" -> bài "Đại tràng và ruột thừa").
export function placesIn({ question, topic = '', answer }, data, limit = 3) {
  const asked = findNames(`${question} . ${topic}`, data, true);
  const told = findNames(answer, data).filter(({ count }) => count > 1 || !asked.length).sort((a, b) => b.count - a.count);
  const places = new Map([...asked, ...told].map(({ item, text }) => [item.name, { name: item.name, lessonId: item.lessonId, base: item.base || null, term: text }]));
  return [...places.values()].slice(0, limit);
}

// ---------- Phần trả lời được ngay, không đợi AI ----------

// Cặp dễ nhầm (/data/study-compare.json) mà câu hỏi muốn so sánh. Một vế hay được gọi tắt: "van hai lá khác ba lá", "dây chằng chéo trước và sau", "cơ nhị đầu và cơ cánh tay".
const COMPARE_RE = /(?:^|[^\p{L}])(?:khac|phan biet|so sanh|giong|nham)(?!\p{L})/u;
const JOINING = ['va', 'voi', 'hay', 'hoac', 'khac', 'gi', 'vs'];
const ENDING = [undefined, ...JOINING, 'the', 'cho', 'diem', 'nhu', 'ra'];
export function pairIn(question, pairs) {
  const words = wordsOf(lower(spellOut(question))).map(bare);
  if (!COMPARE_RE.test(words.join(' '))) return null;
  const at = (part) => words.findIndex((_, i) => part.length && part.every((word, k) => words[i + k] === word));
  return pairs.find(({ a, b }) => {
    const [x, y] = [a, b].map(({ name }) => wordsOf(lower(name)).map(bare));
    let same = 0;
    while (x[same] === y[same]) same += 1;
    let tail = 0;
    while (tail < Math.min(x.length, y.length) - same && x.at(-1 - tail) === y.at(-1 - tail)) tail += 1;
    return [[x, y], [y, x]].some(([full, other]) => {
      if (at(full) < 0) return false;
      const end = at(other.slice(same));
      const start = other.slice(0, other.length - tail);
      return at(other) >= 0 || (end > 0 && JOINING.includes(words[end - 1]))
        || (start.length > same && at(start) >= 0 && ENDING.includes(words[at(start) + start.length]));
    });
  }) || null;
}

// Mục có định nghĩa riêng trong MedFai mà câu hỏi gọi tên. Bộ phận chỉ có câu "Trong bài..." thì chưa phải định nghĩa.
export const definedIn = (question, data, limit = 2) => findNames(question, data, true).map(({ item }) => item)
  .filter((item) => item.rows.length > 1 || item.source).slice(0, limit);

// Các bộ phận được gọi đúng tên trong một đoạn sách.
export const partsNamed = (text, data) => findNames(text, data).map(({ item }) => item).filter((item) => item.type === 'part');

const WHO = '(?:mình|em|tôi|tớ|con|cháu|bé|mẹ|má|bố|ba|ông|bà|vợ|chồng|anh|chị|người nhà)';
const URGENT = Object.entries({
  body: `(?:^|[^\\p{L}])${WHO}(?: \\p{L}+){0,2} (?:bị|thấy|hay|tự nhiên|đột nhiên|lên cơn|đang(?! (?:học|ôn|đọc|làm|tìm|xem|cần|hỏi|viết)))(?!\\p{L}).*[^\\p{L}](?:đau (?:thắt )?ngực|tức ngực|khó thở|ngất|co giật|méo miệng|nói ngọng|liệt|yếu (?:nửa người|một bên|tay|chân)|tê nửa người|(?:nôn|ho|đi ngoài) ra máu|chảy máu|đau đầu dữ dội|tím tái|hôn mê|bất tỉnh|quá liều|ngộ độc|sốc phản vệ)(?!\\p{L})`,
  mind: `(?:^|[^\\p{L}])${WHO}(?!\\p{L}).{0,24}[^\\p{L}](?:muốn chết|tự tử|tự sát|không muốn sống|chán sống|tự hại|làm hại (?:bản thân|chính mình)|kết thúc (?:cuộc đời|cuộc sống|mọi thứ))(?!\\p{L})`,
}).map(([kind, source]) => [kind, new RegExp(source, 'u'), new RegExp(bare(source), 'u')]);

// Người hỏi kể chuyện nguy hiểm đang xảy ra với mình hoặc người thân: 'body' | 'mind' | null. Lời khuyên hiện ngay, không đợi AI.
export function urgentIn(question) {
  const text = lower(question).replace(/\s+/g, ' ');
  return URGENT.find(([, accents, plain]) => (isTypedBare(text) ? plain : accents).test(text))?.[0] || null;
}
