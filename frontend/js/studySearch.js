// Tìm bài trong trang Study. Khớp theo từng từ trọn vẹn chứ không theo chuỗi con, để "gan" không ra "gân" hay "gần".
import { familiarName, normalizeSearchText, oldToneMarks } from './anatomyVi.js';

// Mỗi chuỗi có khoảng trắng ở hai đầu, nên tìm " gan " là tìm trọn từ, " ga" là tìm từ bắt đầu bằng "ga".
const wordsOf = (text) => ` ${oldToneMarks(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
const plain = (words) => ` ${normalizeSearchText(words)} `;
const formsOf = (text) => {
  const exact = wordsOf(text);
  return { exact, plain: plain(exact) };
};

// main: tên bài và từ khoá, more: phần còn lại của bài.
export const searchDoc = (main, more = []) => ({ main: formsOf(main.join(' . ')), more: formsOf([...main, ...more].join(' . ')) });

const allWords = (text, words) => words.every((word) => text.includes(` ${word} `));

// Từ chặt tới lỏng: đúng dấu, bỏ dấu, từ cuối đang gõ dở, rồi đủ các từ nhưng không liền nhau.
function rulesOf(query) {
  const exact = wordsOf(familiarName(query)).trim();
  const bare = plain(exact).trim();
  if (!exact) return null;
  const rules = [
    (form) => form.exact.includes(` ${exact} `),
    (form) => form.plain.includes(` ${bare} `),
    (form) => form.exact.includes(` ${exact}`),
    (form) => form.plain.includes(` ${bare}`),
  ];
  if (exact.includes(' ')) rules.push((form) => allWords(form.exact, exact.split(' ')), (form) => allWords(form.plain, bare.split(' ')));
  return { rules, accented: exact !== bare };
}

// docs: Map(id -> searchDoc). Trả về null khi ô tìm trống, còn lại là Map(id -> 'main' | 'more').
export function searchLessons(query, docs) {
  const found = rulesOf(query);
  if (!found) return null;
  let fallback = null;
  for (const rule of found.rules) {
    const hits = new Map();
    for (const [id, doc] of docs) {
      if (rule(doc.main)) hits.set(id, 'main');
      else if (rule(doc.more)) hits.set(id, 'more');
    }
    if (!hits.size) continue;
    // Gõ không dấu: "ho" có thật trong bài nhưng người gõ thường muốn "hô hấp", nên ưu tiên cách khớp ra tên bài.
    if (found.accented || [...hits.values()].includes('main')) return hits;
    fallback ??= hits;
  }
  return fallback ?? new Map();
}
