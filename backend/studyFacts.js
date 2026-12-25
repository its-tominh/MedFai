// Kiến thức có sẵn trong MedFai (thẻ cơ, dây thần kinh, bài Study, cặp dễ nhầm) gửi kèm câu hỏi cho mèo bác sĩ:
// sách hay chỉ nhắc tên cấu trúc mà không nói động tác hay chi phối, để AI tự nhớ thì dễ sai.
import { readFile } from 'node:fs/promises';
import { ABOUT_MUSCLES_RE } from './chatRules.js';

const MAX_NAMES = 6;
const MAX_ASKED = 4;
const MAX_MUSCLES = 8;
const MAX_CHARS = 2600;

// Chỗ AI trả lời sai khi đo thật mà dữ liệu của Study chưa nói rõ. Cần giảng viên duyệt như mọi nội dung khác.
const CORRECTIONS = [
  [/thần kinh giữa|mô cái|bàn tay khỉ/iu, 'Thần kinh giữa ở bàn tay chi phối tổng cộng năm cơ, gồm ba cơ mô cái (dạng ngón cái ngắn, đối ngón cái, đầu nông cơ gấp ngón cái ngắn) và hai cơ giun 1, 2; không phải năm cơ mô cái. Cơ khép ngón cái do thần kinh trụ chi phối'],
  [/thần kinh trụ|ống cổ tay|bàn tay vuốt/iu, 'Thần kinh trụ không đi qua ống cổ tay: ở cổ tay nó đi nông hơn mạc giữ gân gấp, phía ngoài xương đậu (ống Guyon). Đi trong ống cổ tay là thần kinh giữa cùng các gân gấp'],
  [/(?:mạch|nhánh|động mạch) vành|nhồi máu cơ tim/iu, 'Động mạch vành phải nuôi nhĩ phải, phần lớn thất phải và thường cả mặt hoành thất trái, phần sau vách liên thất. Động mạch vành trái: nhánh gian thất trước nuôi thành trước thất trái, phần trước vách liên thất và một phần nhỏ thất phải; nhánh mũ nuôi nhĩ trái, thành bên và thành sau thất trái'],
  [/thần kinh quay|(?:gãy|vỡ)[^.]*xương cánh tay|bàn tay (?:rơi|rủ)/iu, 'Tổn thương thần kinh quay do gãy thân xương cánh tay: mất duỗi cổ tay và các ngón (bàn tay rủ), giảm cảm giác mu tay phía ngón cái; duỗi khuỷu thường còn vì phần lớn nhánh cho cơ tam đầu tách ra phía trên chỗ gãy'],
  [/(?:thần kinh|dây) sọ/iu, 'Tên 12 dây thần kinh sọ: I khứu giác, II thị giác, III vận nhãn, IV ròng rọc, V sinh ba, VI vận nhãn ngoài, VII mặt, VIII tiền đình ốc tai, IX thiệt hầu, X lang thang, XI phụ, XII hạ thiệt. Cảm giác: I, II, VIII. Vận động: III, IV, VI, XI, XII. Hỗn hợp: V, VII, IX, X. Hai phần ba trước lưỡi: vị giác do dây VII, cảm giác chung do dây V'],
];

const GROUP_RE = /(?<!\p{L})(?:(?:các|những|nhóm|mấy|cùng|khu|lớp) cơ|cơ (?:nào|khác)|nhóm|chóp xoay)(?!\p{L})/iu;

const json = async (url) => JSON.parse(await readFile(url, 'utf8'));
let loading;

// Nạp khi có câu hỏi đầu tiên. Đường dẫn viết liền để Vercel nhận ra và đóng gói kèm các file này.
function load() {
  loading ??= (async () => {
    const [lookup, roadmap, { nodes }, muscles, joints, partLessons, pairs] = await Promise.all([
      import('../frontend/js/companionLookup.js'),
      json(new URL('../frontend/data/study-roadmap.json', import.meta.url)),
      json(new URL('../frontend/data/study-mesh-map.json', import.meta.url)),
      json(new URL('../frontend/data/study-muscles.json', import.meta.url)),
      json(new URL('../frontend/data/study-joints.json', import.meta.url)),
      json(new URL('../frontend/data/part-lessons.json', import.meta.url)),
      json(new URL('../frontend/data/study-compare.json', import.meta.url)),
    ]);
    const lessons = new Map(roadmap.stages.flatMap((stage) => [stage, ...stage.topics]).map((l) => [l.id, l]));
    return { ...lookup, lessons, pairs, data: lookup.buildLookup({ roadmap, nodes, muscles, joints, partLessons }) };
  })().catch((err) => {
    loading = null;
    throw err;
  });
  return loading;
}

// Tên các bộ phận câu hỏi nhắc tới, đúng như người học viết: ['cơ delta'].
export async function askedNames(question) {
  const { data, pairs, placesIn, pairIn } = await load();
  const pair = pairIn(question, pairs);
  return [...new Set([...placesIn({ question, answer: '' }, data, MAX_NAMES).map(({ term }) => term), ...(pair ? [pair.a.name, pair.b.name] : [])])];
}

// question: câu hỏi kèm chủ đề đang nói tới. passages: các đoạn sách tìm được, [{ text }]. Trả về các dòng chữ, có thể rỗng.
// Câu hỏi về cơ thì lấy thêm thẻ của cơ được hỏi; hỏi cả nhóm hoặc không gọi tên cơ nào thì lấy thẻ của các cơ mà đoạn sách nhắc tên.
export async function studyFacts(question, passages) {
  const { data, lessons, pairs, definedIn, partsNamed, pairIn } = await load();
  const pair = pairIn(question, pairs);
  const asked = definedIn(question, data, MAX_ASKED);
  const musclesIn = (text) => partsNamed(text.replace(/cơ delta(?! vai)/giu, 'cơ delta vai'), data).filter((item) => item.rows.some(([label]) => label === 'Động tác'));
  const named = ABOUT_MUSCLES_RE.test(question) ? musclesIn(question) : [];
  const muscles = ABOUT_MUSCLES_RE.test(question) && (!named.length || GROUP_RE.test(question))
    ? musclesIn([question, ...passages.map((p) => p.text)].join(' . ')).slice(0, MAX_MUSCLES) : named;
  const lines = pair ? [`${pair.a.name} và ${pair.b.name}: ${pair.rows.map(({ label, a, b }) => `${label}: ${a} / ${b}`).join('; ')}`] : [];
  lines.push(...CORRECTIONS.filter(([asks]) => asks.test(question)).map(([, fact]) => fact));
  for (const item of new Set([...asked, ...muscles])) {
    const lesson = item.type === 'lesson' && lessons.get(item.lessonId);
    const facts = item.rows.map(([label, text]) => `${label}: ${text}`);
    if (lesson) facts.push(...(lesson.landmarks || []), ...(lesson.clinical ? [`Lâm sàng: ${lesson.clinical}`] : []));
    lines.push(`${item.name}: ${facts.map((fact) => fact.replace(/\.$/, '')).join('; ')}`);
  }
  let room = MAX_CHARS;
  return lines.filter((line) => (room -= line.length) >= 0);
}
