// Tra cứu nhanh của mèo bác sĩ: tên cơ, xương, khớp, dây thần kinh, huyệt hoặc tên bài -> định nghĩa ngắn có sẵn trong MedFai, không gọi AI. Hàm thuần.
import { DETAIL_VI, MUSCLE_VI, PART_VI, isRestKey, normalizeSearchText } from './anatomyVi.js';
import { searchDoc, searchLessons } from './studySearch.js';

const ROWS = {
  muscle: [['origin', 'Nguyên ủy'], ['insertion', 'Bám tận'], ['nerve', 'Thần kinh'], ['action', 'Động tác']],
  joint: [['place', 'Vị trí, chỗ bám'], ['role', 'Vai trò']],
  nerve: [['place', 'Đường đi'], ['role', 'Chi phối']],
};
const baseOf = (key) => key.replace(/_[lr]$/, '');

function nameOf(base) {
  const [name, latin] = MUSCLE_VI[base] || DETAIL_VI[base] || [PART_VI[base] || PART_VI[`${base}_l`], base.replaceAll('_', ' ')];
  return name && { name: name.replace(/ \((trái|phải)\)$/, ''), latin };
}

// Trả về Map(khóa -> mục), mục = { type: 'part' | 'lesson' | 'point', name, latin, lessonId, base?, rows: [[nhãn, chữ]], source? }
// acupoints: danh sách huyệt từ GET /api/acupoints, có thể thiếu khi máy chủ lỗi.
export function buildLookup({ roadmap, nodes, muscles, joints, acupoints = [], cunNote = '' }) {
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
  return { items, docs };
}

// Đúng tên lên trước, rồi tới tên ngắn hơn. Từ chỉ được nhắc trong phần giải thích thì không tính là tìm thấy.
export function lookUp(query, { items, docs }, limit = 5) {
  const hits = searchLessons(query, docs);
  if (!hits) return [];
  const wanted = normalizeSearchText(query);
  const rank = (item) => {
    const names = [item.name, item.latin].map(normalizeSearchText);
    return names.includes(wanted) ? 0 : names[0].startsWith(wanted) ? 1 : 2;
  };
  // Bài và bộ phận trùng tên ("Tim"): giữ mục có nhiều thông tin hơn.
  const byName = new Map();
  for (const [key, where] of hits) {
    const item = items.get(key);
    const same = byName.get(item.name);
    if (where === 'main' && (!same || item.rows.length > same.rows.length)) byName.set(item.name, item);
  }
  return [...byName.values()].sort((a, b) => rank(a) - rank(b) || a.name.length - b.name.length).slice(0, limit);
}
