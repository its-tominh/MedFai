// Câu hỏi ôn cho Study: câu soạn sẵn của mỗi bài và câu tạo từ bảng nguyên ủy, bám tận, thần kinh của từng cơ.
// Phương án sai lấy từ cơ khác, nhưng bỏ những cơ có chung một mốc giải phẫu với đáp án để câu hỏi luôn chỉ có một đáp án đúng.
import { MUSCLE_VI, PART_VI } from './anatomyVi.js';

const FIELDS = {
  origin: (name) => `Nguyên ủy của ${name} ở đâu?`,
  insertion: (name) => `${name[0].toUpperCase()}${name.slice(1)} bám tận vào đâu?`,
  nerve: (name) => `${name[0].toUpperCase()}${name.slice(1)} do thần kinh nào chi phối?`,
};

const REGIONS = [
  ['upper_arm_muscles', 'forearm_muscles', 'hand_muscles', 'rotator_cuff', 'shoulder_muscles', 'trapezius', 'deltoid', 'chest_muscles'],
  ['gluteal', 'iliopsoas', 'quadriceps', 'hamstrings', 'adductors', 'calf', 'shin_muscles', 'foot_muscles', 'pelvic_floor'],
  ['neck_muscles', 'head_muscles', 'back_muscles', 'intercostals', 'abdominal_muscles', 'diaphragm'],
];
const regionOf = (group) => REGIONS.findIndex((groups) => groups.includes(group));

// Mục gộp nhiều cơ nhỏ: câu trả lời phải nêu tên từng cơ nên không hỏi dạng trắc nghiệm được.
const COMPOSITE = ['gemelli', 'suboccipital_muscles', 'rectus_capitis_anterior_lateral', 'splenius', 'rotatores', 'small_cervical_muscles', 'interspinales'];
// Đáp án nhắc gần đúng tên cơ, đọc lên là đoán được.
const GIVEAWAY = ['gluteus_maximus:origin', 'gluteus_maximus:insertion', 'gluteus_maximus:nerve', 'gluteus_medius:origin', 'gluteus_medius:nerve',
  'gluteus_minimus:origin', 'gluteus_minimus:nerve', 'deltoid:insertion', 'quadratus_femoris:insertion', 'lumbricals_hand:nerve', 'lumbricals_foot:nerve',
  'depressor_septi_nasi:insertion', 'levator_nasolabialis:insertion', 'levator_labii_superioris:insertion', 'levator_anguli_oris:insertion',
  'depressor_anguli_oris:insertion', 'depressor_labii_inferioris:insertion', 'zygomaticus_minor:insertion', 'zygomaticus_minor:origin',
  'medial_pterygoid:origin', 'lateral_pterygoid:origin', 'lateral_pterygoid:insertion', 'orbicularis_oculi:origin', 'orbicularis_oculi:insertion',
  'orbicularis_oris:origin', 'orbicularis_oris:insertion', 'digastric:origin', 'digastric:nerve', 'omohyoid:origin', 'adductor_magnus:insertion', 'thyrohyoid:origin', 'teres_major:origin',
  'extensor_digitorum_brevis:insertion',
  // Tài liệu còn ghi khác nhau (nhánh sau thần kinh gai sống hay thần kinh liên sườn).
  'levatores_costarum:nerve',
  // Cơ thứ nhất có thể nhận thêm nhánh của thần kinh mác sâu.
  'dorsal_interossei_foot:nerve'];

// Hầu hết cơ mặt cùng do dây VII chi phối: chỉ hỏi ở vài cơ tiêu biểu để không lặp một câu hơn hai mươi lần.
const ASK_FACE_NERVE = ['masseter', 'temporalis', 'lateral_pterygoid', 'orbicularis_oculi', 'orbicularis_oris', 'buccinator', 'platysma'];

const LANDMARKS = ['ổ chảo', 'mỏm quạ', 'lồi cầu ngoài', 'lồi cầu trong', 'lồi củ xương quay', 'mỏm trâm', 'màng gian cốt', 'mạc giữ gân gấp',
  'xương thuyền', 'xương thang', 'xương thê', 'xương cả', 'xương đậu', 'xương móc', 'mũ gân|gân cơ duỗi', 'cân gan', 'gân cơ gấp', 'đốt giữa',
  'xương ức|cán ức|mũi kiếm', 'xương đòn', 'mỏm chũm', 'đường gáy|xương chẩm|ụ chẩm', 'xương hàm dưới', 'xương thái dương', 'xương móng', 'sụn giáp',
  'mỏm ngang', 'mỏm gai', 'thân (các )?đốt|thân, đĩa|thân C', 'dây chằng gáy', 'sườn', 'xương cùng', 'xương cụt|hậu môn cụt', 'mào chậu|gai chậu',
  'cánh chậu|diện mông', 'gai ngồi', 'ụ ngồi|xương ngồi', 'xương mu|củ mu', 'đường trắng', 'trung tâm gân đáy chậu', 'ống hậu môn|hậu môn trực tràng',
  'mấu chuyển lớn|hố mấu chuyển', 'mấu chuyển bé', 'dải chậu chày', 'đường ráp|củ cơ khép|đường lược|lồi củ cơ mông', 'mào gian mấu', 'lỗ bịt', 'hố chậu', 'ổ cối',
  'xương bánh chè|lồi củ chày', 'gân chân ngỗng', 'xương gót|củ gót', 'xương ghe', 'xương chêm', 'xương hộp', 'xương sên', 'bờ trong xương vai',
  'hố (trên|dưới) gai', 'hố dưới vai', 'bờ ngoài xương vai', 'góc dưới xương vai', 'bờ trên xương vai', 'gai vai|mỏm cùng vai', 'củ lớn', 'củ bé', 'rãnh gian củ',
  'xương trụ|mỏm khuỷu|mỏm vẹt', 'trung tâm gân cơ hoành', 'khớp bàn đốt', 'xương vừng', 'dây chằng cung',
  'mạc ngực thắt lưng', 'dây chằng bẹn', 'góc miệng', 'môi', 'gò má', 'xương hàm trên', 'ổ mắt|lông mày|cung mày|da trán|dưới trán', 'sụn mí', 'cân trên sọ',
  'mũi(?! kiếm)', 'chân bướm|xương bướm', 'khẩu cái', 'hố thái dương|mạc thái dương|thái dương hàm', 'da cằm', 'mang tai|da vùng má|phần dưới mặt', 'mô dưới da']
  .map((source, i) => [`m${i}`, new RegExp(source, 'i')]);
// Thân xương dài: chỉ xét khi câu không nêu mốc cụ thể hơn trên chính xương đó.
const SHAFTS = [['xương cánh tay', /(?:mặt|nửa)[^;:]*xương cánh tay/i], ['xương quay', /(?:mặt|bờ|phần)[^;]*xương quay/i],
  ['xương đùi', /(?:mặt|đường|mép|phần)[^;]*xương đùi/i], ['xương chày', /(?:mặt|cơ dép)[^;]*xương chày/i], ['xương mác', /xương mác/i]];

const NERVES = [['quay', /quay/], ['giữa', /giữa/], ['trụ', /trụ/], ['cơ bì', /cơ bì/], ['nách', /nách/], ['trên vai', /trên vai/], ['dưới vai', /dưới vai/],
  ['ngực', /ngực (trong|ngoài)/], ['ngực dài', /ngực dài/], ['ngực lưng', /ngực lưng/], ['dưới đòn', /dưới đòn/], ['phụ', /dây xi/], ['v3', /v3/], ['vii', /vii|thần kinh mặt/],
  ['cổ', /quai cổ|hạ thiệt|nhánh trước (c|thần kinh gai sống cổ)|lưng vai|hoành|c3/], ['nhánh sau', /nhánh sau/], ['liên sườn', /liên sườn|dưới sườn|ngực bụng/],
  ['cùng', /thẹn|s\d/], ['mông trên', /mông trên/], ['mông dưới', /mông dưới/], ['thắt lưng', /(?:^.{0,5}|(?!vuông ).{6})đùi|l1/], ['vuông đùi', /vuông đùi/],
  ['bịt trong', /bịt trong/], ['bịt', /bịt(?! trong)/], ['gan chân trong', /chày|gan chân trong/], ['gan chân ngoài', /chày|gan chân ngoài/],
  ['mác sâu', /mác (sâu|chung)/], ['mác nông', /mác (nông|chung)/]];

// Các mốc có trong một câu trả lời; rỗng nghĩa là chưa nhận ra mốc nào.
export function marksOf(field, text) {
  if (field === 'nerve') return NERVES.filter(([, re]) => re.test(text.toLowerCase())).map(([name]) => name);
  const marks = [...LANDMARKS, ...SHAFTS].filter(([, re]) => re.test(text)).map(([name]) => name);
  if (/đốt bàn/i.test(text)) marks.push(...metaBones(text));
  for (const part of ['gần', 'xa']) {
    if (new RegExp(`đốt ${part}`, 'i').test(text)) marks.push(`đốt ${part} ${/ngón (chân )?cái/.test(text) ? 'ngón cái' : 'các ngón'}`);
  }
  return marks;
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V'];
function metaBones(text) {
  const found = new Set();
  for (const [, from, to] of text.matchAll(/(?:^|[^\p{L}])(IV|V|I{1,3})(?:–(IV|V|I{1,3}))?(?!\p{L})/gu)) {
    const start = ROMAN.indexOf(from);
    for (let i = start; i <= (to ? ROMAN.indexOf(to) : start); i += 1) found.add(`đốt bàn ${i + 1}`);
  }
  return found.size ? [...found] : ROMAN.map((_, i) => `đốt bàn ${i + 1}`);
}

export const muscleName = (key) => MUSCLE_VI[key]?.[0] || (PART_VI[key] || PART_VI[`${key}_l`]).replace(/ \((trái|phải)\)$/, '');

const lowerFirst = (text) => text[0].toLowerCase() + text.slice(1);
// Thần kinh: bỏ phần chú thích trong ngoặc (nhánh của dây nào, đoạn tủy nào) để không gợi ý đáp án.
function answerText(field, text) {
  if (field !== 'nerve') return text;
  const short = text.replace(/ \([^)]*\)/g, '');
  return /^(Nhánh|Các|Thần kinh|Nửa|Đầu|Bụng|Phần|Quai|[CS]\d)/.test(short) ? short : `Thần kinh ${lowerFirst(short)}`;
}

function canAsk(facts, key, field) {
  if (COMPOSITE.includes(key) || GIVEAWAY.includes(`${key}:${field}`)) return false;
  if (field === 'nerve' && facts[key].group === 'head_muscles' && !ASK_FACE_NERVE.includes(key)) return false;
  return !facts[key][field].toLowerCase().includes(muscleName(key).toLowerCase().replace(/^cơ /, ''));
}

export function shuffle(list) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// Ba phương án sai: ưu tiên cơ cùng nhóm, cùng vùng, rồi độ dài gần với đáp án để độ dài không làm lộ đáp án.
function wrongAnswers(facts, key, field) {
  const right = facts[key][field];
  const { group } = facts[key];
  const length = (k) => answerText(field, facts[k][field]).length;
  const far = (k) => (facts[k].group === group ? 0 : regionOf(facts[k].group) === regionOf(group) ? 20 : 1000) + Math.abs(length(k) - length(key));
  const pool = shuffle(Object.keys(facts).filter((k) => k !== key && !COMPOSITE.includes(k))).sort((a, b) => far(a) - far(b));
  // Xáo trong nhóm phù hợp nhất để mỗi lần hỏi có phương án khác nhau.
  const order = [...shuffle(pool.slice(0, 14)), ...pool.slice(14)];
  const used = [marksOf(field, right)];
  const wrong = [];
  for (const k of order) {
    const marks = marksOf(field, facts[k][field]);
    if (!marks.length || used.some((list) => list.some((mark) => marks.includes(mark)))) continue;
    used.push(marks);
    wrong.push(facts[k][field]);
    if (wrong.length === 3) break;
  }
  return wrong;
}

// { question, options, answer, explain, muscle } hoặc null khi mục này không hỏi được.
export function muscleQuiz(facts, key, field) {
  if (!canAsk(facts, key, field)) return null;
  const wrong = wrongAnswers(facts, key, field);
  if (wrong.length < 3) return null;
  const name = muscleName(key);
  const { origin, insertion, nerve, action } = facts[key];
  return {
    question: FIELDS[field](lowerFirst(name)),
    options: [facts[key][field], ...wrong].map((text) => answerText(field, text)),
    answer: 0,
    explain: `${name}: nguyên ủy: ${lowerFirst(origin)}. Bám tận: ${lowerFirst(insertion)}. Thần kinh chi phối: ${lowerFirst(nerve)}. Động tác: ${lowerFirst(action)}.`,
    muscle: key,
  };
}

export const lessonQuizzes = (lesson) => [lesson.quiz, lesson.clinicalQuiz, ...lesson.moreQuiz];

// Mã các câu hỏi được về cơ, ví dụ "brachialis:nerve".
export const muscleQuizIds = (facts, keys) =>
  keys.flatMap((key) => Object.keys(FIELDS).filter((field) => canAsk(facts, key, field)).map((field) => `${key}:${field}`));

// Lấy câu theo mã: số là câu soạn sẵn thứ mấy của bài, còn lại là câu về cơ.
export function quizById(lesson, facts, id) {
  if (!id.includes(':')) return lessonQuizzes(lesson)[id];
  return muscleQuiz(facts, ...id.split(':'));
}

// Câu hỏi về những chỗ vừa nói tới trong khung chat, places = [{ name, lessonId, base }]. Trả về [{ id, title, qid, quiz, order, choice: null }].
// Câu nhắc thẳng tới bộ phận đó trước, rồi mới tới câu khác cùng bài; trong mỗi nhóm, câu chưa từng trả lời đúng trước. Các chỗ được chia đều.
export function questionsAbout(places, { lessons, muscles }, { count, seen = {}, skip = [] }) {
  const ranked = places.filter((place) => lessons.has(place.lessonId)).flatMap(({ name, lessonId, base }) => {
    const lesson = lessons.get(lessonId);
    const label = name.replace(/\s*\([^)]*\)/g, '').toLowerCase();
    const isNear = (quiz) => !base || `${quiz.question} ${quiz.options[quiz.answer]} ${quiz.explain}`.toLowerCase().includes(label);
    const ids = [...lessonQuizzes(lesson).map((quiz, i) => ({ qid: String(i), near: isNear(quiz) })),
      ...(muscles[base] ? muscleQuizIds(muscles, [base]).map((qid) => ({ qid, near: true })) : [])];
    const turns = [0, 0, 0, 0];
    return shuffle(ids).map(({ qid, near }) => {
      const rank = (near ? 0 : 2) + (seen[lessonId]?.includes(qid) ? 1 : 0);
      return { id: lessonId, title: lesson.title, qid, rank, turn: (turns[rank] += 1) };
    });
  }).sort((a, b) => a.rank - b.rank || a.turn - b.turn);
  const used = new Set(skip);
  const items = [];
  for (const { id, title, qid } of ranked) {
    const quiz = !used.has(`${id}:${qid}`) && quizById(lessons.get(id), muscles, qid);
    if (!quiz) continue;
    used.add(`${id}:${qid}`);
    items.push({ id, title, qid, quiz, order: shuffle(quiz.options.map((_, i) => i)), choice: null });
    if (items.length === count) break;
  }
  return items;
}
