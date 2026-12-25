// Kiểm tra và sửa lớp chữ của PDF sách tiếng Việt đã quét (OCR). Hàm thuần, không gọi mạng.

const RHYMES = new Set((
  'a ac ach ai am an ang anh ao ap at au ay ăc ăm ăn ăng ăp ăt âc âm ân âng âp ât âu ây e ec em en eng eo ep et '
  + 'ê êch êm ên ênh êp êt êu i ia ich iêc iêm iên iêng iêp iêt iêu im in inh ip it iu o oa oac oach oai oam oan oang oanh '
  + 'oao oat oay oăc oăm oăn oăng oăt oc oe oen oeo oet oi om on ong op ot ô ôc ôi ôm ôn ông ôp ôt ơ ơi ơm ơn ơp ơt '
  + 'u ua uân uâng uât uây uc uê uêch uênh ui um un ung uơ up ut uy uya uych uyên uyêt uynh uyt uyu uôc uôi uôm uôn uông uôt '
  + 'ư ưa ưc ưi ưm ưn ưng ươc ươi ươm ươn ương ươp ươt ươu ưt ưu y yêm yên yêng yêt yêu'
).split(' '));
const ONSET_RE = /^(?:ngh|ng|nh|gh|gi|kh|ph|qu|th|tr|ch|[bcdđghklmnprstvx])/;
const TONES_RE = /[\u0300\u0301\u0303\u0309\u0323]/g;

export function isSyllable(raw) {
  const decomposed = raw.toLowerCase().normalize('NFD');
  if ((decomposed.match(TONES_RE) || []).length > 1) return false;
  const word = decomposed.replace(TONES_RE, '').normalize('NFC');
  if (RHYMES.has(word)) return true;
  const onset = word.match(ONSET_RE)?.[0];
  if (!onset) return false;
  // "gì", "gìn": chữ i vừa thuộc phụ âm đầu vừa là vần.
  return RHYMES.has(word.slice(onset.length)) || (onset === 'gi' && RHYMES.has(word.slice(1)));
}

const lettersOf = (token) => token.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
const wordsOf = (text) => text.split(/\s+/).map(lettersOf).filter(Boolean);

// ---------- Lớp chữ mất dấu ----------

const UNMARKED_VIETNAMESE = new Set('cua va cac khong duoc nhung phia ngoai tren duoi giua thanh mach dong tinh kinh xuong gom hai mot nay'.split(' '));
const ENGLISH = new Set('the of and is are to in with from that by which for as'.split(' '));

// Sách tiếng Việt quét bằng phần mềm nhận dạng tiếng Anh cho ra chữ mất dấu ("Tit viing canh tay sau"): AI đọc sẽ hiểu sai.
export function looksUnmarkedVietnamese(text) {
  const words = wordsOf(text.toLowerCase());
  if (words.length < 200) return false;
  const share = (test) => words.filter(test).length / words.length;
  const marked = share((w) => /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/.test(w));
  const vietnamese = share((w) => UNMARKED_VIETNAMESE.has(w));
  return marked < 0.1 && vietnamese > 0.04 && vietnamese > share((w) => ENGLISH.has(w));
}

// ---------- Chữ bị tách rời ("g iải p h ẫ u") ----------

const LONE_WORDS = new Set(['y', 'ý', 'ở', 'ổ', 'ô', 'a', 'à', 'ơ', 'ê']);
const MIN_BROKEN_SHARE = 0.04;
const MAX_PIECES = 7;

const isLoneLetter = (token) => /^\p{L}$/u.test(token) && !LONE_WORDS.has(token.toLowerCase());

export function hasBrokenSpacing(text) {
  const tokens = text.split(/\s+/).filter(Boolean);
  return tokens.length > 200 && tokens.filter(isLoneLetter).length / tokens.length > MIN_BROKEN_SHARE;
}

// Chi phí thấp cho tiếng hợp lệ và hay gặp trong chính cuốn sách, để "V I N G H IÊ N" thành "VI NGHIÊN" chứ không phải "VIN GHIÊN".
function makeCost(text) {
  const seen = new Map();
  for (const word of wordsOf(text.toLowerCase())) if (word.length > 1 && isSyllable(word)) seen.set(word, (seen.get(word) || 0) + 1);
  return (word) => 1 + 1 / (1 + Math.log2(1 + (seen.get(word.toLowerCase()) || 0)));
}

function joinLine(line, cost) {
  const tokens = line.split(' ');
  const best = [{ cost: 0, from: 0 }];
  for (let end = 1; end <= tokens.length; end += 1) {
    best[end] = { cost: Infinity, from: end - 1 };
    for (let from = end - 1; from >= Math.max(0, end - MAX_PIECES); from -= 1) {
      const pieces = tokens.slice(from, end);
      let price;
      if (pieces.length === 1) {
        const word = lettersOf(tokens[from]);
        if (!word) price = 1;
        else price = isSyllable(word) ? cost(word) : 3;
      } else {
        // Chỉ nối các mẩu toàn chữ; dấu câu chỉ được đứng ở đầu mẩu đầu và cuối mẩu cuối.
        const joined = pieces.join('');
        const word = lettersOf(joined);
        const clean = /^\p{L}+$/u.test(word) && pieces.every((p) => /\p{L}/u.test(p));
        const broken = pieces.some((p) => lettersOf(p).length === 1 || !isSyllable(lettersOf(p)));
        if (!clean || !broken || !isSyllable(word)) continue;
        price = cost(word);
      }
      const total = best[from].cost + price;
      if (total < best[end].cost) best[end] = { cost: total, from };
    }
  }
  const out = [];
  for (let end = tokens.length; end > 0; end = best[end].from) out.unshift(tokens.slice(best[end].from, end).join(''));
  return out.join(' ');
}

// Nối lại chữ bị tách ở cả cuốn sách. Chỉ gọi khi hasBrokenSpacing() đúng, nên tài liệu bình thường không bị đụng tới.
export function repairSpacing(texts) {
  const cost = makeCost(texts.join('\n'));
  return texts.map((text) => text.split('\n').map((line) => joinLine(line, cost)).join('\n'));
}

// ---------- Câu hỏi trắc nghiệm trong giáo trình ----------

// "©)", "€)", "q)" là chữ c, e, a bị nhận dạng sai.
const OPTION_RE = /^\s*[a-eđq©€]\s?\)/i;
// Kiểu "a. " còn dùng cho đề mục thường, nên phải có câu hỏi trắc nghiệm rõ ràng trong cùng trang mới tính.
const DOT_OPTION_RE = /^\s*[a-eđœ©€]\s?[._]{1,2}(?:\s|_|$)/i;
const DOT_CUE_RE = /nào sau đây|câu\s?:?nào|dùng (?:các )?(?:chi|chỉ) ti[eêế]t|chọn (?:câu|tập hợp)/iu;
const QUIZ_TITLE_RE = /^[^\p{L}]*(?:CÂU H[ỎỒ]I (?:TRẮC NGHIỆM|LƯỢNG GIÁ|TỰ LƯỢNG GIÁ|ÔN TẬP)|Chọn câu (?:trả lời )?đúng)/u;
const QUIZ_CUE_RE = /[Cc]họn câu|[Cc]âu nào|nào sau đây|mệnh đề|đúng hay sai|đánh dấu|chi tiết nào|A (?:đúng|sai), B (?:đúng|sai)|[a-c], ?[b-d](?:, ?[c-e])? (?:đều )?(?:đúng|sai)|[a-d] và [b-e]\.|(?<!\p{L})(?:SAI|ĐÚNG)(?!\p{L})/u;
const QUESTION_LINE_RE = /^\s*\d{1,4}\s?[.)/]|^\s*câu \d+/iu;
// Câu hỏi điền khuyết theo hình ở cuối bài: từ dòng này tới hết trang là phần ôn tập.
const QUIZ_TAIL_RE = /^\s*Dùng (?:các|hình|bảng)\s.*(?:trả l[ờồ]i|bảng trả)|^\s*\S{2,4}[./]\s*Chi tiết (?:số )?\S{0,2}\s*(?:\(\d\)|trên hình)|^\s*Câu \d+ (?:đến|và) \d+\. Chọn/u;
// Kiểu Word phổ biến: "Câu 2: ..." rồi "A. ... B. ...", hoặc bảng đánh dấu Đúng/Sai.
const NUMBERED_QUESTION_RE = /^\s*Câu \d{1,3}\s?[:.]/u;
const TRUE_FALSE_TABLE_RE = /đáp án Đ\s?\/\s?S|đánh dấu x vào/iu;
const MIN_NUMBERED_QUESTIONS = 3;
const MIN_OPTION_LINES = 3;
const MANY_OPTION_LINES = 8;

// Phần trắc nghiệm cuối bài có nhiều phương án SAI. Đưa cho AI đọc thì AI có thể lấy phương án sai làm kiến thức, nên bỏ
// từ tiêu đề phần trắc nghiệm (hoặc câu hỏi đầu tiên) đến hết trang.
export function dropQuizBlock(text) {
  let lines = text.split('\n');
  const tail = lines.findIndex((_, i) => QUIZ_TAIL_RE.test(lines.slice(i, i + 5).join(' ')));   // máy đọc hay ngắt câu dẫn thành nhiều dòng
  if (tail >= 0) lines = lines.slice(0, tail);
  text = lines.join('\n').trim();
  const title = lines.findIndex((line) => QUIZ_TITLE_RE.test(line));
  const linesLike = (re) => lines.map((line, i) => (re.test(line) ? i : -1)).filter((i) => i >= 0);
  let options = linesLike(OPTION_RE);
  if (options.length < MIN_OPTION_LINES && DOT_CUE_RE.test(text)) options = linesLike(DOT_OPTION_RE);
  const questions = linesLike(NUMBERED_QUESTION_RE);
  const upperOptions = linesLike(/^\s*[A-DĐ]\s?\.\s?\S/u);
  const isWordQuiz = questions.length >= MIN_NUMBERED_QUESTIONS || (questions.length > 0 && upperOptions.length >= MIN_OPTION_LINES) || TRUE_FALSE_TABLE_RE.test(text);
  let start = title;
  if (start < 0 && isWordQuiz) start = Math.min(...[questions[0], upperOptions[0], lines.findIndex((line) => TRUE_FALSE_TABLE_RE.test(line))].filter((i) => i >= 0));
  if (start < 0) {
    if (options.length < MIN_OPTION_LINES || (options.length < MANY_OPTION_LINES && !QUIZ_CUE_RE.test(text) && !DOT_CUE_RE.test(text))) return text;
    start = options[0];
    while (start > 0 && !QUESTION_LINE_RE.test(lines[start])) start -= 1;
  }
  return lines.slice(0, start).join('\n').trim();
}

// ---------- Mục lục và mục tiêu bài học ----------

const TOC_LINE_RE = /\.{4,}[ .]*\d[\d ]*$|^[\d ]*\.{4,}$/;
const INDEX_LINE_RE = /^(?:.*\p{L}[^.;:!?]* )?\d{1,3}(?:, ?\d{1,3})*$/u;
const MIN_INDEX_LINES = 12;
const MIN_LIST_LINES = 60;
const GOALS_RE = /^(?:[A-D]\.\s*)?MỤC TIÊU/;
const GOAL_LINE_RE = /^\d{1,2}\s?[.)]\s*(?:Nêu|Vẽ|Mô tả|Kể|Trình bày|Chỉ|Giải thích|Thấy|Nói|Biết|Hiểu|Phân biệt|Liệt kê|Xác định)(?!\p{L})/u;

// Đáp án trắc nghiệm: "1/c 2/d 3/e", "12. a 13. b".
const ANSWER_KEY_RE = /(?:^|\s)\S{1,3}\s?[/.]\s?[a-eđ](?=\s|$)/giu;
const MIN_ANSWERS = 4;
const isAnswerKey = (line) => /^\W*ĐÁP ÁN(?!\p{L})/u.test(line) || (line.match(ANSWER_KEY_RE) || []).length >= MIN_ANSWERS;

// Bảng tra cuối sách ("Cơ căng mạc đùi 159, 161"): phần lớn dòng trong trang kết thúc bằng số trang.
function isIndexPage(lines) {
  const filled = lines.filter((line) => line.trim());
  const hits = filled.filter((line) => INDEX_LINE_RE.test(line.trim())).length;
  if (hits >= MIN_INDEX_LINES && hits / filled.length > 0.5) return true;
  // Bảng tra nhiều cột bị tách tên và số trang ra riêng: rất nhiều dòng ngắn, gần như không có câu nào.
  const sentences = filled.filter((line) => line.length > 60 || /[.;:]$/.test(line.trim())).length;
  return filled.length >= MIN_LIST_LINES && hits > 0 && sentences / filled.length < 0.1;
}

// Mục lục và mục tiêu ("Vẽ được...") trùng từ khoá với chủ đề nhưng không chứa kiến thức, chỉ chiếm chỗ của đoạn có ích.
export function dropOutlineLines(text) {
  const lines = text.split('\n');
  if (isIndexPage(lines)) return '';
  const hasGoals = lines.some((line) => GOALS_RE.test(line.trim()));
  return lines.filter((line) => {
    const t = line.trim();
    return !TOC_LINE_RE.test(t) && !isAnswerKey(t) && !(hasGoals && (GOALS_RE.test(t) || GOAL_LINE_RE.test(t)));
  }).join('\n');
}

// ---------- Nhãn chú thích trong hình ----------

const CAPTION_RE = /^\s*(?:Hình|Ảnh)\s?(?:\d|[IVX]+\s?[:.])/u;
const MIN_LABEL_RUN = 4;
const MAX_LABEL_CHARS = 45;
const isLabel = (line) => line.length <= MAX_LABEL_CHARS && !/[.;:,]$|^[-•–—+]|^\d+(?:\.\d+)*[.)] /.test(line) && !isTitle(line);
const isTitle = (line) => /^[^\p{Ll}]{6,}$/u.test(line) && /\p{Lu}{2}/u.test(line);

// Các nhãn rời trong hình vẽ thành một dãy từ không có câu, làm loãng đoạn văn bên cạnh. Bỏ nhãn, giữ dòng "Hình 4.13: ...".
export function dropFigureLabels(text) {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
  const drop = new Set();
  lines.forEach((line, i) => {
    if (!CAPTION_RE.test(line)) return;
    for (const step of [-1, 1]) {
      const run = [];
      for (let k = i + step; lines[k] !== undefined && !CAPTION_RE.test(lines[k]) && isLabel(lines[k]); k += step) run.push(k);
      if (run.length >= MIN_LABEL_RUN) run.forEach((k) => drop.add(k));
    }
  });
  return lines.filter((_, i) => !drop.has(i)).join('\n');
}

// ---------- Rác do máy quét đọc nét vẽ ----------

// Nét vẽ và chữ xoay dọc trong hình thành chuỗi như "⁄ ` MÀ n Á N\ 7 \", nằm lẫn giữa câu đúng nên không bỏ cả đoạn được.
const NEUTRAL_RE = /^(?:[-+–—•:;,.=/|<>≤≥±×÷%&*→⇒~]+|[\d.,]+[a-z%]?|[\p{L}\d]{1,3}[.):]|[IVX]+|\p{Lu}\d*)$/u;
const SCRIBBLE_RE = /[\\|⁄`_^{}¬»«†‡®~¡¿£§¢ˆ]|—{2}/u;
const MIN_NOISE_RUN = 4;
const MIN_SCRIBBLES = 3;

function tokenKind(token) {
  if (NEUTRAL_RE.test(token)) return 'neutral';
  const core = token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  if (!core) return 'noise';
  if (NEUTRAL_RE.test(core)) return 'neutral';
  if (!core.split(/[-–/.]/).every((part) => !part || isSyllable(part) || NEUTRAL_RE.test(part))) return 'noise';
  return core.length === 1 ? 'neutral' : 'word';
}

// Chỉ cắt dãy có từ 4 mẩu vô nghĩa gần như liền nhau, trong đó từ 3 mẩu mang ký hiệu không có trong văn bản thường,
// để tên Latin, tiếng Anh, liều thuốc và chỉ số xét nghiệm không bị cắt nhầm.
export function dropScanNoise(text) {
  const tokens = [...text.matchAll(/\S+/g)].map((m) => ({ start: m.index, end: m.index + m[0].length, kind: tokenKind(m[0]), scribble: SCRIBBLE_RE.test(m[0]) && m[0] !== '|' }));
  const runs = [];
  let run = null;
  for (const token of tokens) {
    if (token.kind === 'noise') {
      if (!run || run.words > 1) runs.push(run = { start: token.start, noise: 0, scribbles: 0 });
      Object.assign(run, { end: token.end, noise: run.noise + 1, scribbles: run.scribbles + (token.scribble ? 1 : 0), words: 0 });
    } else if (run && token.kind === 'word') run.words += 1;
  }
  let result = '';
  let from = 0;
  for (const { start, end } of runs.filter((r) => r.noise >= MIN_NOISE_RUN && r.scribbles >= MIN_SCRIBBLES)) {
    result += `${text.slice(from, start).trimEnd()} `;
    from = end + text.slice(end).match(/^[^\S\n]*/)[0].length;
  }
  return from ? (result + text.slice(from)).trim() : text;
}

// ---------- Số 5 máy đọc thành "ð" ----------

// Có chỗ đọc cả hai lần: "4,ð5 mm" là 4,5 mm. Để nguyên thì AI phải đoán con số. Số hình không sửa vì "H.ð5.1" có thể là 55.1.
// "ð" đứng một mình chỉ sửa sau vài chữ chắc chắn đi với số, vì trong file Word nó thường là dấu mũi tên.
const MISREAD_FIVE_RE = /(?<!(?:H\.|Hình)\s?[\d.]*)(?:5ð|ð5|(?<=\d[.,]?)ð|(?<!\p{L})ð(?=[.,]?\d)|(?<=(?:ngón|sườn|\d,)\s)ð(?=\s\p{Ll})|(?<=(?:có|làm)\s)ð(?=\s(?:xương|nhánh)))/gu;
export const repairFives = (text) => text.replace(MISREAD_FIVE_RE, '5');

// ---------- Tên Latin máy đọc sai trong ngoặc ----------

const FIGURE_REF_RE = /\s*\((?:xem\s+)?(?:(?:H|Hình)\.?\s*\d+(?:\.\d+)*[A-Z]?[\s,;.và]*)+\)/giu;
const SHORT_ASIDE_RE = /\s*\(([^()]{1,90})\)/gu;
const isLatinWord = (word) => word.length > 2 && !isSyllable(word);
const isMisreadLatin = (word) => /^[ƒ£¡œ¿†ø]|^\p{Ll}/u.test(word) && /[^a-z]/i.test(word) && isLatinWord(word);

// "Có bốn lỗ tĩnh mạch phổi (osfiơ uenơrưm pulmonœlium) (H.32.6)": phần trong ngoặc không giúp gì cho AI mà tốn nhiều token.
// Chỉ bỏ khi đoạn có tên Latin bị đọc sai; tài liệu sạch như "suy tim (heart failure)" giữ nguyên.
export function dropMisreadAsides(text) {
  const wordsIn = (aside) => aside.match(/[\p{L}\p{M}ƒ£¡¿†]+/gu) || [];
  const asides = [...text.matchAll(SHORT_ASIDE_RE)].map((m) => wordsIn(m[1]));
  if (!asides.some((words) => words.some(isMisreadLatin))) return text;
  return text.replace(FIGURE_REF_RE, '').replace(SHORT_ASIDE_RE, (whole, aside) => {
    const words = wordsIn(aside).filter((word) => word.length > 2);
    const isLatin = words.length > 0 && !/^\p{Lu}+$/u.test(words.join('')) && words.filter(isLatinWord).length >= words.length / 2;
    return isLatin ? '' : whole;
  });
}
