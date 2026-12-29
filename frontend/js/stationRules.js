// Phần tính toán thuần của trò Đoán bộ phận và chế độ thi chạy trạm (kiểm tra trong guessData.test.js).
import { familiarName, normalizeSearchText, oldToneMarks } from './anatomyVi.js';

const NEAR_NAMES = 6;
const baseOf = (key) => String(key || '').replace(/_[lr]$/, '');
const FALLBACK_GROUPS = {
  linea_alba: 'abdominal_muscles',
  rectus_sheath: 'abdominal_muscles',
  iliotibial_tract: 'gluteal',
  calcaneal_tendon: 'calf',
  long_plantar_ligament: 'foot_muscles',
  epicranial_aponeurosis: 'head_muscles',
};

export function buildLessonResolver({ nodes = {}, partLessons = {}, muscles = {} } = {}) {
  const nodeByMesh = new Map();
  for (const [id, node] of Object.entries(nodes || {})) {
    const meshes = node?.meshes || [];
    for (const mesh of meshes) {
      for (const candidate of [mesh, baseOf(mesh)]) {
        if (!candidate) continue;
        const prev = nodeByMesh.get(candidate);
        if (!prev || meshes.length < (nodes[prev]?.meshes?.length ?? Infinity)) nodeByMesh.set(candidate, id);
      }
    }
  }
  const partByBase = new Map();
  for (const [id, bases] of Object.entries(partLessons || {})) {
    for (const base of bases || []) {
      if (base && !partByBase.has(base)) partByBase.set(base, id);
    }
  }
  const fromNodes = (key) => (key ? (nodeByMesh.get(key) || nodeByMesh.get(baseOf(key)) || null) : null);
  const fromParts = (key) => (key ? (partByBase.get(key) || partByBase.get(baseOf(key)) || null) : null);
  return (keys, groupKeyFn) => {
    const list = Array.isArray(keys) ? keys : [keys];
    for (const key of list) {
      if (!key) continue;
      const base = baseOf(key);
      const groupKey = typeof groupKeyFn === 'function' ? groupKeyFn(key) : null;
      const muscleGroup = muscles?.[base]?.group || FALLBACK_GROUPS[base];
      const hit = fromNodes(key)
        || fromParts(key)
        || fromNodes(groupKey)
        || fromParts(groupKey)
        || (muscleGroup && (fromNodes(muscleGroup) || fromNodes(`${muscleGroup}_l`) || fromParts(muscleGroup)));
      if (hit) return hit;
    }
    return null;
  };
}

const SIDE_RE = /(?:\s+\(?(?:bên\s+|ben\s+)?(trái|phải|trai|phai)\)?|\((?:bên\s+|ben\s+)?(trái|phải|trai|phai)\))\s*$/i;
const ABBREV = {
  dm: 'dong mach',
  tm: 'tinh mach',
  tk: 'than kinh',
  dc: 'day chang',
  acl: 'day chang cheo truoc',
  pcl: 'day chang cheo sau',
  mcl: 'day chang ben chay',
  lcl: 'day chang ben mac',
};
const GENERIC_WORDS = new Set(['co', 'xuong', 'mach', 'dong mach', 'tinh mach', 'than kinh', 'day chang', 'khop', 'sun', 'nhom co']);
const GENERIC_MUSCLE_REST = new Set([
  'canh tay', 'cang tay', 'thai duong', 'cang chan', 'thanh bung', 'san chau',
  'ban tay', 'ban chan', 'dau mat', 'dau', 'mat', 'co', 'vai', 'nguc', 'lung', 'bung', 'mong', 'dui',
]);

function extractSide(raw) {
  const cleaned = oldToneMarks(String(raw ?? '')).replace(/\s+/g, ' ').trim();
  const match = SIDE_RE.exec(cleaned);
  if (!match) return { text: cleaned, side: '' };
  const sideRaw = normalizeSearchText(match[1] || match[2]);
  return {
    text: cleaned.slice(0, match.index).trim(),
    side: sideRaw === 'trai' ? 'trai' : sideRaw === 'phai' ? 'phai' : '',
  };
}

export function normalizeStationAnswer(raw) {
  const { text } = extractSide(raw);
  if (!text) return '';
  const familiar = familiarName(text);
  let s = normalizeSearchText(familiar)
    .replace(/\b([dt])\.([mkc])\.?/g, '$1$2')
    .replace(/&/g, ' va ')
    .replace(/[.,;:!?()[\]{}"'\/\-–—]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  s = s
    .replace(/(^|\s)2 la(?=\s|$)/g, '$1hai la')
    .replace(/(^|\s)3 la(?=\s|$)/g, '$1ba la');
  if (!/(?:^|\s)dot\s+(?:doi|truc)(?=\s|$)/.test(s)) {
    s = s
      .replace(/(^|\s)c1(?=\s|$)/g, '$1dot doi')
      .replace(/(^|\s)c2(?=\s|$)/g, '$1dot truc');
  }
  return s.split(' ').map((word) => ABBREV[word] || word).join(' ').replace(/\s+/g, ' ').trim();
}

function candidateForms(name) {
  const raw = String(name || '').trim();
  if (!raw) return [];
  const forms = new Set([raw]);
  const noParens = raw.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (noParens) forms.add(noParens);
  const noBranches = noParens.replace(/\s+và\s+các\s+nhánh$/i, '').replace(/\s+and\s+(?:branches|tributaries)$/i, '').trim();
  if (noBranches) forms.add(noBranches);
  if (noBranches.includes(' / ')) {
    for (const part of noBranches.split(' / ')) {
      if (part.trim()) forms.add(part.trim());
    }
  }
  return [...forms];
}

export function matchStationTyped(typed, expectedName, { extraNames = [] } = {}) {
  const { side: typedSide } = extractSide(typed);
  const { side: expectedSide } = extractSide(expectedName);
  if (typedSide && expectedSide && typedSide !== expectedSide) return false;

  const typedNorm = normalizeStationAnswer(typed);
  if (!typedNorm || GENERIC_WORDS.has(typedNorm)) return false;

  const allNames = [expectedName, ...extraNames].flatMap(candidateForms);
  const targets = new Set(allNames.map(normalizeStationAnswer).filter(Boolean));
  if (targets.has(typedNorm)) return true;

  // Cho phép bỏ tiền tố "cơ " khi phần còn lại có ít nhất 2 từ và không phải tên vùng giải phẫu chung.
  const typedWords = typedNorm.split(' ').filter(Boolean);
  if (typedWords.length >= 2 && !typedNorm.startsWith('co ') && !GENERIC_MUSCLE_REST.has(typedNorm) && targets.has(`co ${typedNorm}`)) {
    return true;
  }
  return false;
}

// Đáp án có cả hai bên thì đọc tên chung, bỏ phần "(trái)". Câu hỏi về cả nhóm hoặc mốc xương ghi sẵn tên trong "answer".
export const answerName = ({ keys, answer }, nameOf) =>
  answer || nameOf(keys[0]).replace(/ \((trái|phải)\)$/, keys.length > 1 ? '' : '$&');

export function shuffled(list, random = Math.random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Bốn tên để chọn: tên đúng và ba tên khác nhau của cùng bộ câu, lấy trong những cấu trúc nằm gần nhất để khó loại trừ.
// Câu có chung bộ phận với đáp án thì không dùng làm tên sai, vì tên đó cũng đúng.
export function stationChoices(question, set, nameOf, distance = () => 0, random = Math.random) {
  const right = answerName(question, nameOf);
  const shares = (q) => !question.spot && q.keys.some((key) => question.keys.includes(key));
  const near = set.questions.filter((q) => !shares(q)).map((q) => ({ name: answerName(q, nameOf), far: distance(q, question) }))
    .sort((a, b) => a.far - b.far).map(({ name }) => name);
  const others = [...new Set(near)].filter((name) => name && name !== right).slice(0, NEAR_NAMES);
  return shuffled([right, ...shuffled(others, random).slice(0, 3)], random);
}

// Đáp án có hai bên thì camera chỉ tới bên trái.
export function stationSide(keys) {
  const left = keys.filter((key) => key.endsWith('_l'));
  return left.length ? left : keys;
}

// Bấm trúng mốc xương: đúng xương và cách điểm mốc của một bên không quá bán kính, tính bằng mm.
export const hitsSpot = (spot, point) => spot.at.some((at) => Math.hypot(...at.map((v, i) => v - point[i])) <= spot.radius);

// Mốc ở đầu nhọn của xương: lệch một điểm ảnh là chạm sang xương bên cạnh. Vẫn tính đúng khi ngón tay
// ở sát mốc trên màn hình và chỗ chạm thật sự gần mốc trong không gian (mốc ở mặt kia thì không được tính).
const NEAR_FACTOR = 1.5;
export const nearSpot = (spot, point, offsetPx, slopPx) => offsetPx <= slopPx && hitsSpot({ ...spot, radius: spot.radius * NEAR_FACTOR }, point);

const MAX_ASKED = 5;
// Các câu đã trả lời xong, để hỏi mèo bác sĩ (companionChat.js): [{ question, answer, picked, explain, right }].
export function askedAbout(items) {
  const some = items.slice(0, MAX_ASKED);
  return {
    kind: 'question', wrong: !some[0].right, many: some.length > 1, label: some.length > 1 ? 'các câu sai' : 'câu vừa làm',
    topic: some.slice(0, 3).map(({ answer }) => answer.replace(/ \((trái|phải)\)$/, '')).join(', '),
    text: some.map(({ question, answer, picked, explain, right }) =>
      `Câu hỏi: ${question}\nĐáp án đúng: ${answer}\n${right ? 'Người học trả lời đúng' : `Người học chọn: ${picked || 'chưa chọn gì'}`}\nGiải thích: ${explain}`).join('\n\n'),
  };
}
