// Kiểm thử phần tài liệu ôn tập (RAG): làm sạch trang, cắt đoạn, chọn ngữ cảnh, nhãn nguồn. Chạy: npm test (không gọi mạng).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { preparePages, checkFile, MAX_TEXT_CHARS, MAX_FILE_BYTES } from '../knowledgeSources.js';
import { buildChunks, pickContexts } from '../vectorDb.js';
import { attachSources, compressContexts, contextBudget, normalizeQuizShape, quoteInText, sourceLabel } from '../aiAgent.js';

const sentence = (n) => `Câu số ${n} mô tả cấu trúc và chức năng của tim người.`;
const paragraph = (from, count) => Array.from({ length: count }, (_, i) => sentence(from + i)).join(' ');

describe('preparePages — làm sạch văn bản theo trang', () => {
  test('bỏ tên sách và số trang lặp lại, nối dòng bị ngắt giữa câu, giữ số trang gốc', () => {
    const pages = Array.from({ length: 6 }, (_, i) => ({
      page: i + 1, text: `GIÁO TRÌNH SINH LÝ HỌC\nNội dung riêng ${'abcdef'[i]} của trang\nnày viết tiếp dòng dưới.\nÝ chính ${'abcdef'[i]}: tim có bốn buồng.\n${i + 1}`,
    }));
    const out = preparePages(pages);
    assert.deepEqual(out.pages.map((p) => p.page), [1, 2, 3, 4, 5, 6]);
    assert.equal(out.pages[1].text, 'Nội dung riêng b của trang này viết tiếp dòng dưới.\nÝ chính b: tim có bốn buồng.');
    assert.equal(out.pageCount, 6);
    assert.equal(out.emptyPages, 0);
  });

  test('đếm trang không có chữ và không làm lệch số trang phía sau', () => {
    const out = preparePages([{ page: 1, text: paragraph(1, 3) }, { page: 2, text: '  ' }, { page: 3, text: paragraph(9, 3) }]);
    assert.equal(out.emptyPages, 1);
    assert.deepEqual(out.pages.map((p) => p.page), [1, 3]);
  });

  test('văn bản không chia trang giữ nguyên xuống dòng; chữ tổ hợp được đưa về dạng dựng sẵn', () => {
    const out = preparePages([{ text: 'Dòng một\ndòng hai\r\nGiải phẫu'.normalize('NFD') }]);
    assert.equal(out.pages[0].text, 'Dòng một\ndòng hai\nGiải phẫu');
    assert.equal(out.pageCount, null);
    assert.equal(out.emptyPages, 0);
  });

  test('cắt ở giới hạn tổng số ký tự và báo đã cắt', () => {
    const out = preparePages([{ text: 'a'.repeat(MAX_TEXT_CHARS - 10) }, { text: 'b'.repeat(50) }, { text: 'c'.repeat(50) }]);
    assert.equal(out.charCount, MAX_TEXT_CHARS);
    assert.equal(out.truncated, true);
    assert.equal(preparePages([{ text: 'a'.repeat(60) }]).truncated, false);
  });

  test('từ chối font cũ TCVN3 nhưng chấp nhận đơn vị µg', () => {
    assert.throws(() => preparePages([{ text: 'Gi¶i phÉu ng­êi vµ sinh lý häc ®¹i c­¬ng. '.repeat(20) }]), /font chữ cũ/);
    assert.doesNotThrow(() => preparePages([{ text: 'Liều dùng tính theo µg cho mỗi kg cân nặng của người bệnh. '.repeat(20) }]));
  });

  test('checkFile chặn sai loại, file trống và file quá lớn', () => {
    assert.equal(checkFile('Bai giang.PDF', 10).ext, 'pdf');
    assert.throws(() => checkFile('a.exe', 10), /Chỉ hỗ trợ/);
    assert.throws(() => checkFile('a.pdf', 0), /trống/);
    assert.throws(() => checkFile('a.pdf', MAX_FILE_BYTES + 1), /quá lớn/);
  });
});

describe('buildChunks — cắt đoạn theo chương và nhớ số trang', () => {
  test('đoạn không quá 900 ký tự, không mất chữ, bắt đầu ở đầu một từ', () => {
    const text = paragraph(1, 200);
    const chunks = buildChunks([{ text }]);
    assert.ok(chunks.length > 10);
    for (const c of chunks) {
      assert.ok(c.text.length <= 900);
      const at = text.indexOf(c.text);
      assert.ok(at === 0 || text[at - 1] === ' ');
    }
    for (let n = 1; n <= 200; n += 1) assert.ok(chunks.some((c) => c.text.includes(sentence(n))), `thiếu câu ${n}`);
  });

  test('ghi trang đầu và trang cuối của từng đoạn', () => {
    const chunks = buildChunks([{ page: 4, text: paragraph(1, 10) }, { page: 6, text: paragraph(11, 40) }]);
    assert.deepEqual([chunks[0].pageFrom, chunks[0].pageTo], [4, 6]);
    assert.deepEqual([chunks.at(-1).pageFrom, chunks.at(-1).pageTo], [6, 6]);
  });

  test('không vắt qua hai chương, bỏ qua dòng mục lục và câu văn bắt đầu bằng "Bài"', () => {
    const chunks = buildChunks([{
      text: `Chương 1: Tim ........ 5\nChương 2: Phổi 90\n${paragraph(1, 8)}\nChương 1: Hệ tuần hoàn\nBài 1. Buồng tim\n${paragraph(20, 20)}\nBài 2 trình bày về mạch máu.\n${paragraph(50, 8)}\nChương 2: Hệ hô hấp\n${paragraph(70, 8)}`,
    }]);
    assert.deepEqual([...new Set(chunks.map((c) => c.section))], [null, 'Bài 1. Buồng tim', 'Chương 2: Hệ hô hấp']);
    const lungs = chunks.filter((c) => c.section === 'Chương 2: Hệ hô hấp');
    assert.ok(lungs[0].text.startsWith('Chương 2: Hệ hô hấp'));
    assert.ok(!lungs.some((c) => c.text.includes(sentence(57))));
  });

  test('văn bản trống không tạo đoạn nào', () => assert.deepEqual(buildChunks([]), []));
});

describe('pickContexts & contextBudget — lượng tài liệu AI được đọc', () => {
  const match = (docId, i, score) => ({ id: `${docId}#${i}`, score, metadata: { docId, title: docId, text: `${docId} ${i} ${paragraph(i * 50, 14)}`.slice(0, 890) } });

  test('khoảng 4.000 ký tự cho 5 câu và 8.000 cho 10 câu, kể cả khi kho chỉ có một giáo trình', () => {
    for (const [count, chars] of [[5, 4000], [10, 8000]]) {
      const budget = contextBudget(count);
      const matches = Array.from({ length: 30 }, (_, i) => match('giao-trinh', i, 0.9 - i / 100));
      const contexts = compressContexts(pickContexts(matches, budget.maxContexts), 'tim', budget);
      const used = contexts.reduce((sum, c) => sum + c.text.length, 0);
      assert.ok(used > chars * 0.85 && used <= chars, `${count} câu: ${used} ký tự`);
    }
  });

  test('nhiều tài liệu thì chia chỗ, không để một tài liệu chiếm hết', () => {
    const matches = [...Array.from({ length: 10 }, (_, i) => match('a', i, 0.9)), match('b', 0, 0.7), match('c', 0, 0.6)];
    const picked = pickContexts(matches, 6);
    assert.equal(picked.length, 6);
    assert.deepEqual([...new Set(picked.map((c) => c.docId))], ['a', 'b', 'c']);
  });
});

describe('sourceLabel & attachSources — trích dẫn nguồn', () => {
  test('ghi trang PDF, khoảng trang, tên chương hoặc chỉ tên tài liệu', () => {
    assert.equal(sourceLabel({ title: 'Sinh lý', pageFrom: 12, pageTo: 12, section: 'Chương 1' }), 'Sinh lý (trang PDF 12)');
    assert.equal(sourceLabel({ title: 'Sinh lý', pageFrom: 12, pageTo: 13 }), 'Sinh lý (trang PDF 12-13)');
    assert.equal(sourceLabel({ title: 'Ghi chú', section: 'Chương 1: Tim' }), 'Ghi chú (Chương 1: Tim)');
    assert.equal(sourceLabel({ title: 'Ghi chú' }), 'Ghi chú');
  });

  const contexts = [
    { title: 'A', pageFrom: 1, pageTo: 1, text: 'Van hai lá nằm giữa tâm nhĩ trái và tâm thất trái, gồm hai lá van.' },
    { title: 'B', pageFrom: 7, pageTo: 7, section: 'Chương 2: Phổi', text: 'Phổi phải có ba thùy: trên, giữa và dưới.' },
  ];

  test('câu trích phải có nguyên văn trong đoạn, không kể dấu câu, hoa thường, xuống dòng và dạng Unicode', () => {
    const { text } = contexts[0];
    assert.ok(quoteInText('van hai lá nằm giữa\nTÂM NHĨ TRÁI và tâm thất trái', text));
    assert.ok(quoteInText('Van hai lá nằm giữa tâm nhĩ trái'.normalize('NFD'), text));
    assert.ok(quoteInText('Van hai lá nằm giữa... gồm hai lá van', text));
    assert.equal(quoteInText('Van hai lá nằm giữa tâm nhĩ phải và tâm thất phải', text), false);
    assert.equal(quoteInText('Van hai lá nằm giữa... gồm ba lá van', text), false);
    assert.equal(quoteInText('an hai lá nằm giữa tâm nhĩ', text), false, 'không khớp giữa một từ');
    assert.equal(quoteInText('hai lá van', text), false, 'quá ngắn thì không chứng minh được gì');
    assert.equal(quoteInText(undefined, text), false);
  });

  test('chỉ ghi nguồn khi câu trích có thật; AI ghi nhầm số thì lấy trang của đoạn chứa câu trích', () => {
    const quote = 'Van hai lá nằm giữa tâm nhĩ trái';
    const [ok, wrongRef, invented, noQuote, general] = attachSources([
      { question: 'a', sourceRefs: [1], sourceQuote: quote },
      { question: 'b', sourceRefs: [2, 9], sourceQuote: quote },
      { question: 'c', sourceRefs: [1], sourceQuote: 'Van hai lá có đúng bốn lá van' },
      { question: 'd', sourceRefs: [1] },
      { question: 'e' },
    ], contexts);
    assert.deepEqual(ok, { question: 'a', sources: ['A (trang PDF 1)'], sourceQuote: quote });
    assert.deepEqual(wrongRef.sources, ['A (trang PDF 1)']);
    for (const q of [invented, noQuote, general]) {
      assert.deepEqual(q.sources, []);
      assert.equal('sourceQuote' in q, false);
    }
  });

  test('normalizeQuizShape giữ câu trích của AI', () => {
    const { questions } = normalizeQuizShape({ title: 'T', questions: [{ questionType: 'boolean', question: 'x', correctIndices: [0], sourceQuote: 'abc' }] });
    assert.equal(questions[0].sourceQuote, 'abc');
  });
});
