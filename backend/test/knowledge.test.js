// Kiểm thử phần tài liệu ôn tập (RAG): làm sạch trang, cắt đoạn, chọn ngữ cảnh, nhãn nguồn. Chạy: npm test (không gọi mạng).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import {
  preparePages, checkFile, extractFromFile, isPublicAddress, assertSafeDocxZip,
  MAX_TEXT_CHARS, MAX_FILE_BYTES, MAX_DOCX_UNCOMPRESSED_BYTES, MAX_DOCX_ENTRIES,
} from '../knowledgeSources.js';
import { AppError } from '../errors.js';
import { buildChunks, pickContexts } from '../vectorDb.js';
import {
  dropFigureLabels, dropOutlineLines, dropMisreadAsides, dropQuizBlock, dropScanNoise, hasBrokenSpacing, isSyllable, looksUnmarkedVietnamese, repairFives, repairSpacing,
} from '../vietnameseText.js';
import { attachSources, buildPrompt, compressContexts, contextBudget, normalizeQuizShape, quoteInText, sourceLabel, suspectAnswers } from '../aiAgent.js';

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
    assert.ok(quoteInText('Van hai lá nằm giữa tâm nhĩ trái', 'Van hai lá năm giữa tâm nhi trái.'), 'sách scan sai dấu');
    assert.equal(quoteInText('an hai lá nằm giữa tâm nhĩ', text), false, 'không khớp giữa một từ');
    assert.equal(quoteInText('hai lá van', text), false, 'quá ngắn thì không chứng minh được gì');
    const latin = 'Có bốn lỗ tĩnh mạch phổi (ostia venarum pulmonalium) đổ vào tâm nhĩ trái. Các cơ vùng này (trừ cơ dưới đòn) đều gập cánh tay.';
    assert.ok(quoteInText('Có bốn lỗ tĩnh mạch phổi đổ vào tâm nhĩ trái', latin), 'bỏ tên Latin trong ngoặc');
    assert.equal(quoteInText('Các cơ vùng này đều gập cánh tay', latin), false, 'phần trong ngoặc làm đổi nghĩa thì không được bỏ');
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

  test('nghi ngờ đáp án khi câu trích nhắc lựa chọn sai mà không nhắc đáp án đúng', () => {
    const q = {
      questionType: 'single',
      question: 'Dây thần kinh nào chi phối cơ khép ngón cái?',
      options: ['Thần kinh giữa', 'Thần kinh trụ', 'Thần kinh quay', 'Thần kinh nách'],
      correctIndex: 0,
      sourceQuote: 'Cơ khép ngón cái do nhánh sâu của thần kinh trụ chi phối',
    };
    assert.deepEqual(suspectAnswers([{ ...q, correctIndex: 1 }]), []);
    assert.deepEqual(suspectAnswers([q]), [{ number: 1, answer: 'Thần kinh giữa', quoted: 'Thần kinh trụ' }]);
    const skipped = [
      { ...q, question: 'Dây nào KHÔNG chi phối cơ khép ngón cái?' },
      { ...q, question: 'Ngoài thần kinh trụ, dây nào chi phối bàn tay?' },
      { ...q, options: ['Nhánh sâu của thần kinh trụ và thần kinh giữa', ...q.options.slice(1)] },
      { ...q, sourceQuote: undefined },
      { ...q, questionType: 'multiple', correctIndex: 102, correctIndices: [1] },
    ];
    assert.deepEqual(suspectAnswers(skipped), []);
  });

  test('nghi ngờ câu nhiều đáp án bỏ sót lựa chọn mà câu trích nhắc tới', () => {
    const q = {
      questionType: 'multiple', question: 'Thần kinh nách chi phối những cơ nào?', options: ['Cơ delta', 'Cơ tròn bé', 'Cơ nhị đầu', 'Cơ quạ cánh tay'],
      correctIndex: 101, correctIndices: [0], sourceQuote: 'Thần kinh nách vận động cơ delta và cơ tròn bé',
    };
    assert.deepEqual(suspectAnswers([q]), [{ number: 1, answer: 'Cơ delta', quoted: 'Cơ tròn bé' }]);
    assert.deepEqual(suspectAnswers([{ ...q, correctIndices: [0, 1] }]), []);
    assert.deepEqual(suspectAnswers([{ ...q, sourceQuote: 'Thần kinh nách vận động cơ delta, không vận động cơ nhị đầu' }]), []);
  });

  test('nghi ngờ câu Đúng/Sai trái với câu trích', () => {
    const q = (question, sourceQuote, correctIndex) => ({ questionType: 'boolean', question, options: ['Đúng', 'Sai'], correctIndex, sourceQuote });
    const quote = 'Động mạch vành phải tách từ xoang động mạch chủ trước';
    assert.equal(suspectAnswers([q('Động mạch vành trái tách từ xoang động mạch chủ trước.', quote, 0)]).length, 1);
    assert.equal(suspectAnswers([q('Động mạch vành trái tách từ xoang động mạch chủ trước.', quote, 1)]).length, 0);
    assert.equal(suspectAnswers([q(`${quote}.`, quote, 1)]).length, 1);
    assert.equal(suspectAnswers([q(`${quote}.`, quote, 0)]).length, 0);
    assert.equal(suspectAnswers([q('Cột sống người có 32 đốt sống ngực và cùng.', 'Cột sống người có 33 đốt sống ngực và cùng', 0)]).length, 1);
    assert.equal(suspectAnswers([q('Tim nằm trong lồng ngực, phía sau xương ức.', 'Tim nằm ở trung thất giữa, trước thực quản', 0)]).length, 0);
  });

  test('normalizeQuizShape giữ câu trích của AI', () => {
    const { questions } = normalizeQuizShape({ title: 'T', questions: [{ questionType: 'boolean', question: 'x', correctIndices: [0], sourceQuote: 'abc' }] });
    assert.equal(questions[0].sourceQuote, 'abc');
  });
});

describe('sách tiếng Việt đã quét', () => {
  const prose = 'Giải phẫu học là môn học nghiên cứu các hình thể và cấu trúc của cơ thể, mối liên quan giữa các bộ phận. ';

  test('nhận ra tiếng Việt', () => {
    for (const word of ['nghiêng', 'giải', 'quyển', 'xương', 'gì', 'khuỷu', 'uốn', 'Ở']) assert.ok(isSyllable(word), word);
    for (const word of ['ph', 'hoc1', 'ẫu2', 'đốtsống', 'viing', 'the' + 's']) assert.equal(isSyllable(word), false, word);
  });

  test('nối chữ bị tách và không đụng tài liệu bình thường', () => {
    const broken = prose.repeat(8) + 'G iải p h ẫ u h ọ c là một m ô n h ọ c n g h iê n c ứ u c á c h ìn h t h ể. '.repeat(12);
    assert.equal(hasBrokenSpacing(prose.repeat(20)), false);
    assert.equal(hasBrokenSpacing(broken), true);
    const [out] = repairSpacing([broken]);
    assert.ok(out.endsWith('Giải phẫu học là một môn học nghiên cứu các hình thể. '), out.slice(-90));
    assert.ok(out.startsWith(prose));
    const { pages } = preparePages([{ page: 1, text: broken }]);
    assert.ok(pages[0].text.includes('Giải phẫu học là một môn học nghiên cứu'));
  });

  test('từ chối sách mất dấu, vẫn nhận sách tiếng Anh', () => {
    const lost = 'Dong mach canh tay di cung voi than kinh giua va nam o phia trong cua canh tay, cho cac nhanh ben. '.repeat(20);
    const english = 'The brachial artery runs with the median nerve and lies in the medial part of the arm. '.repeat(20);
    assert.ok(looksUnmarkedVietnamese(lost));
    assert.equal(looksUnmarkedVietnamese(english), false);
    assert.equal(looksUnmarkedVietnamese(prose.repeat(20)), false);
    assert.throws(() => preparePages([{ page: 1, text: lost }]), /mất dấu/);
  });

  test('bỏ phần trắc nghiệm, giữ phần bài học và danh sách a) b) trong bài', () => {
    const lesson = 'Cơ delta dạng cánh tay.';
    const quiz = '32. Câu nào sau đây SAI:\na) Cơ delta khép cánh tay.\nb) Cơ delta bám vào xương đòn.\nc) a, b đúng.';
    assert.equal(dropQuizBlock(`${lesson}\n${quiz}`), lesson);
    assert.equal(dropQuizBlock(`${lesson}\nCÂU HỎI TRẮC NGHIỆM\n1. Xương nào dài nhất?`), lesson);
    const list = 'Dạ dày gồm:\na) tâm vị\nb) đáy vị\nc) thân vị';
    assert.equal(dropQuizBlock(list), list);
    assert.equal(dropQuizBlock(`${lesson}\n756. Câu nào sau đây KHÔNG ĐÚNG:\na. Cơ delta khép tay.\nb. Cơ delta ở lưng.\nc. Cơ delta ở đùi.`), lesson);
    const headings = 'a. Nguyên nhân\nDo ngã.\nb. Triệu chứng\nĐau.\nc. Xử trí\nBất động.';
    assert.equal(dropQuizBlock(headings), headings);
    const { pages, quizPages } = preparePages([{ page: 1, text: `${lesson}\n${quiz}` }, { page: 2, text: list }]);
    assert.equal(quizPages, 1);
    assert.equal(pages[0].text, lesson);
    assert.equal(pages[1].text, list);
  });

  test('bỏ mục lục, mục tiêu và nhãn rời trong hình', () => {
    assert.equal(dropOutlineLines('MỤC TIÊU BÀI GIẢNG\n1. Vẽ được thiết đồ cắt ngang.\nDạ dày ........ 278\nDạ dày nằm dưới vòm hoành.'), 'Dạ dày nằm dưới vòm hoành.');
    assert.equal(dropOutlineLines(Array.from({ length: 15 }, (_, i) => `Cơ căng mạc đùi ${150 + i}, 161`).join('\n')), '');
    assert.equal(dropOutlineLines('ĐÁP ÁN CÂU HỎI TRẮC NGHIỆM\n1/c 2/d 3/e 4/d 5/c\nDạ dày có 5 lớp: a) thanh mạc; b) cơ; c) niêm mạc.'), 'Dạ dày có 5 lớp: a) thanh mạc; b) cơ; c) niêm mạc.');
    assert.equal(dropFigureLabels('Dạ dày có hai đầu.\nTâm vị\nMôn vị\nĐáy vị\nThân vị\nHình 7.7: Dạ dày'), 'Dạ dày có hai đầu.\nHình 7.7: Dạ dày');
  });

  test('tên mục viết hoa và đánh số đi kèm đoạn; số chương không tên được bỏ', () => {
    const body = 'Dạ dày là chỗ phình của ống tiêu hoá, nằm dưới vòm hoành trái. '.repeat(6);
    const chunks = buildChunks([{ page: 1, text: `CHƯƠNG VII\n${body}\nDẠ DÀY\n${body}\n1. HÌNH THỂ NGOÀI: (Hình 7.7)\n${body}\n# ón sâu\n${body}` }]);
    assert.deepEqual([...new Set(chunks.map((c) => c.section))], ['CHƯƠNG VII', 'DẠ DÀY', 'DẠ DÀY - HÌNH THỂ NGOÀI']);
    const named = buildChunks([{ page: 1, text: `CHƯƠNG VIII\nHỆ TIM MẠCH\n${body}` }]);
    assert.equal(named[0].section, 'CHƯƠNG VIII: HỆ TIM MẠCH');
  });
});

test('buildPrompt nhắc AI không hỏi lại câu của các bộ trước cùng chủ đề', () => {
  const prompt = buildPrompt('Cơ hoành', [], 5, { asked: ['Thần kinh nào vận động cơ hoành?', 'x'.repeat(300)] });
  assert.match(prompt, /ĐÃ HỎI[^\n]*\n- Thần kinh nào vận động cơ hoành\?\n- x{110}\n/u);
  assert.doesNotMatch(buildPrompt('Cơ hoành', [], 5), /ĐÃ HỎI/u);
});

test('dropMisreadAsides bỏ tên Latin đọc sai và số hình, giữ phần trong ngoặc có nghĩa', () => {
  assert.equal(dropMisreadAsides('Có bốn lỗ tĩnh mạch phổi (osfiơ uenơrưm pulmonœlium) đổ vào tâm nhĩ trái (H.32.6), cạnh tiểu nhĩ (auricula).'),
    'Có bốn lỗ tĩnh mạch phổi đổ vào tâm nhĩ trái, cạnh tiểu nhĩ.');
  const kept = 'Cơ khép (trừ cơ thon) do thần kinh bịt (rơmus œnterior) chi phối, ép tim (CPR) sâu (khoảng 5 cm).';
  assert.equal(dropMisreadAsides(kept), 'Cơ khép (trừ cơ thon) do thần kinh bịt chi phối, ép tim (CPR) sâu (khoảng 5 cm).');
  const clean = 'Suy tim (heart failure) và hội chứng Ménière (Ménière) xem thêm (H.3.6).';
  assert.equal(dropMisreadAsides(clean), clean);
});

test('dropScanNoise cắt chuỗi rác do đọc nét vẽ, giữ câu, bảng, chỉ số và tên nước ngoài', () => {
  assert.equal(dropScanNoise('Cơ trâm móng bám vào xương móng. ⁄ ` MÀ n Á N\\ 7 \\ "|| Thần kinh hạ thiệt vận động lưỡi.'),
    'Cơ trâm móng bám vào xương móng. Thần kinh hạ thiệt vận động lưỡi.');
  for (const text of [
    'PaO2 ≥ 60, PaCO2 ≤ 45, HCO3- ≥ 22 mmol/L, SaO2 > 94%, khoảng ~ 30% ~ 40% ~ 50% ~ 60%',
    '| Thuốc | Liều |\n|---|---|\n| Adrenalin | 0,5 mg |\n| Atropin | 1 mg |',
    'Paracetamol 10-15 mg/ kg/ lần x 4 lần; European Resuscitation Council Guidelines: Basic Life Support',
    '(n. pÏantaris medioiis, ƒascia digphragmatis, rœmi cơlcơnei laterdlis)',
  ]) assert.equal(dropScanNoise(text), text);
});

test('repairFives sửa số 5 bị đọc thành "ð", không đụng vào chữ và số hình', () => {
  assert.equal(repairFives('đường kính là 4,0 - 4,ð5mm; dày ð,7 mm; tạo nên (7ð%); có ð4 trường hợp; ngón 4 và 5ð; dài khoảng ð00 m'),
    'đường kính là 4,0 - 4,5mm; dày 5,7 mm; tạo nên (75%); có 54 trường hợp; ngón 4 và 5; dài khoảng 500 m');
  assert.equal(repairFives('ð.2.5. Khe phụ'), '5.2.5. Khe phụ');
  assert.equal(repairFives('dạng ngón ð và; xương sườn ð đến 6; thần kinh thắt lưng\n4, ð và; có ð xương đốt bàn; chia làm ð nhánh'),
    'dạng ngón 5 và; xương sườn 5 đến 6; thần kinh thắt lưng\n4, 5 và; có 5 xương đốt bàn; chia làm 5 nhánh');
  for (const text of ['Tð đến 1/3 giữa', 'ðộng mạch 5 nhánh', '(H.ð5.1), (H.5ð2.1), Hình ð1.2 : Sơ đồ', 'dài 5 cm, rộng 1,5 cm', 'rắn độc cắn… ð Tuy nhiên', 'giảm tưới máu ð thiếu oxy']) assert.equal(repairFives(text), text);
});

test('dropQuizBlock bỏ câu hỏi kiểu Word và bảng Đúng/Sai, giữ đề mục A, B, C của bài', () => {
  const lesson = 'Nạn nhân rắn cắn cần được bất động chi và đưa tới cơ sở y tế gần nhất.';
  assert.equal(dropQuizBlock(`${lesson}\nD. Hỗ trợ tuần hoàn\nCâu 2: Khi bị rắn cắn cần:\nA. Đắp thuốc nam\nB. Garo thật chặt\nC. Rạch da`), lesson);
  assert.equal(dropQuizBlock(`${lesson}\nCâu 5: Lựa chọn đáp án Đ/S\nKhi bị rắn cắn nên garo phía trên vết thương`), lesson);
  const headings = `A. Đại cương\n${lesson}\nB. Xử trí\n${lesson}\nC. Theo dõi\n${lesson}\nXem lại câu 2 của bài trước.`;
  assert.equal(dropQuizBlock(headings), headings);
});

test('dropQuizBlock bỏ câu hỏi điền khuyết theo hình ở cuối bài', () => {
  const lesson = 'Cơ hoành là cơ quan trọng nhất của sự hô hấp.\nCơ khép lớn bám vào đường ráp.';
  assert.equal(dropQuizBlock(`${lesson}\nDùng hình vẽ sau để trả lời các câu 109 - 113.\nCơ bán gân\n109. Chi tiết số (1) là :`), lesson);
  assert.equal(dropQuizBlock(`${lesson}\n390. Chi tiết số (1) là :\n391. Chi tiết số (2) là :`), lesson);
  const plain = `${lesson}\nDùng các ngón tay ép chặt mép vết thương.\nDùng hình vẽ để mô tả đường đi của động mạch.`;
  assert.equal(dropQuizBlock(plain), plain);
});

describe('isPublicAddress — chặn SSRF IPv6 chuyển tiếp và dải đặc biệt', () => {
  test('chặn IPv4 nội bộ, loopback, ULA, link-local, multicast, site-local, zone ID và IPv6 đặc biệt', () => {
    for (const addr of [
      '127.0.0.1', '10.0.0.1', '169.254.169.254', '192.168.1.1',
      '::1', '::', 'fc00::1', 'fd12:3456:789a::1', 'fe80::1', 'ff02::1',
      '2001:db8::1', 'fec0::1', '100::1', '2001:2::1', '2001:10::1',
      'fe80::1%eth0', '2606:4700:4700::1111%eth0',
    ]) {
      assert.equal(isPublicAddress(addr), false, addr);
    }
  });

  test('chặn IPv4-mapped dạng hex, IPv4-compatible, 6to4, Teredo và NAT64', () => {
    for (const addr of [
      '::ffff:7f00:1',
      '0:0:0:0:0:ffff:7f00:0001',
      '::ffff:0a00:0001',
      '::ffff:a9fe:a9fe',
      '::ffff:127.0.0.1',
      '::ffff:169.254.169.254',
      '::7f00:1',
      '::127.0.0.1',
      '2002:7f00:1::',
      '2001::1',
      '64:ff9b::127.0.0.1',
      '64:ff9b:1::7f00:1',
    ]) {
      assert.equal(isPublicAddress(addr), false, addr);
    }
  });

  test('vẫn cho phép địa chỉ IPv6 công khai và IPv4-mapped công khai', () => {
    for (const addr of [
      '93.184.216.34',
      '2606:4700:4700::1111',
      '2001:4860:4860::8888',
      '::ffff:93.184.216.34',
      '::ffff:5db8:d822',
      '0:0:0:0:0:ffff:5db8:d822',
    ]) {
      assert.equal(isPublicAddress(addr), true, addr);
    }
  });
});

function crc32(buf) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf) >>> 0;
  let crc = 0xffffffff;
  for (const byte of buf) {
    crc ^= byte;
    for (let i = 0; i < 8; i += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZip(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawData = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data || '', 'utf8');
    const method = entry.method ?? 8;
    const compData = method === 8 ? zlib.deflateRawSync(rawData) : rawData;
    const flags = entry.dataDescriptor ? 0x08 : 0x00;
    const crc = entry.crc ?? crc32(rawData);
    const declaredUncomp = entry.declaredUncompressedSize ?? rawData.length;
    const localComp = entry.dataDescriptor ? 0 : compData.length;
    const localUncomp = entry.dataDescriptor ? 0 : declaredUncomp;

    const lfh = Buffer.alloc(30 + nameBuf.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(flags, 6);
    lfh.writeUInt16LE(method, 8);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(localComp, 18);
    lfh.writeUInt32LE(localUncomp, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(lfh, 30);

    const dd = entry.dataDescriptor ? Buffer.alloc(16) : Buffer.alloc(0);
    if (entry.dataDescriptor) {
      dd.writeUInt32LE(0x08074b50, 0);
      dd.writeUInt32LE(crc, 4);
      dd.writeUInt32LE(compData.length, 8);
      dd.writeUInt32LE(declaredUncomp, 12);
    }

    localParts.push(lfh, compData, dd);

    const cdh = Buffer.alloc(46 + nameBuf.length);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(flags, 8);
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(compData.length, 20);
    cdh.writeUInt32LE(declaredUncomp, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt32LE(offset, 42);
    nameBuf.copy(cdh, 46);
    cdParts.push(cdh);

    offset += lfh.length + compData.length + dd.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

describe('assertSafeDocxZip & DOCX ZIP bomb protection', () => {
  test('chấp nhận file DOCX hợp lệ tối thiểu và trích xuất đúng chữ', async () => {
    const docx = buildZip([
      {
        name: '[Content_Types].xml',
        data: '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      },
      {
        name: '_rels/.rels',
        data: '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      },
      {
        name: 'word/document.xml',
        data: '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Giải phẫu tim</w:t></w:r></w:p></w:body></w:document>',
        dataDescriptor: true,
      },
    ]);
    assert.doesNotThrow(() => assertSafeDocxZip(docx));
    const extracted = await extractFromFile('ok.docx', docx);
    assert.match(extracted.pages[0].text, /Giải phẫu tim/);
  });

  test('chặn ZIP bomb khai báo kích thước giải nén lớn ở header với lỗi 413', async () => {
    const bomb = buildZip([
      { name: 'word/document.xml', data: 'abc', declaredUncompressedSize: MAX_DOCX_UNCOMPRESSED_BYTES + 1 },
    ]);
    await assert.rejects(
      () => extractFromFile('bomb.docx', bomb),
      (err) => err instanceof AppError && err.status === 413 && /quá lớn/.test(err.message),
    );
  });

  test('chặn DEFLATE ZIP bomb giả mạo header uncompressedSize = 100 bằng giải nén thực tế (413)', async () => {
    const bigZeroPayload = Buffer.alloc(MAX_DOCX_UNCOMPRESSED_BYTES + 1024);
    const bomb = buildZip([
      { name: 'word/document.xml', data: bigZeroPayload, method: 8, declaredUncompressedSize: 100 },
    ]);
    assert.ok(bomb.length < MAX_FILE_BYTES, 'file nén phải nhỏ hơn giới hạn upload 25 MB');
    await assert.rejects(
      () => extractFromFile('bomb.docx', bomb),
      (err) => err instanceof AppError && err.status === 413 && /quá lớn/.test(err.message),
    );
  });

  test('chặn ZIP bomb cộng dồn nhiều file vượt quá 50 MB và ZIP quá nhiều entry', async () => {
    const halfPlus = Buffer.alloc(Math.floor(MAX_DOCX_UNCOMPRESSED_BYTES / 2) + 2048);
    const multiBomb = buildZip([
      { name: 'word/a.xml', data: halfPlus, method: 8, declaredUncompressedSize: 100 },
      { name: 'word/b.xml', data: halfPlus, method: 8, declaredUncompressedSize: 100 },
    ]);
    await assert.rejects(
      () => extractFromFile('bomb.docx', multiBomb),
      (err) => err instanceof AppError && err.status === 413,
    );

    const manyEntries = buildZip(
      Array.from({ length: MAX_DOCX_ENTRIES + 1 }, (_, i) => ({ name: `f${i}.txt`, data: '', method: 0 })),
    );
    assert.throws(() => assertSafeDocxZip(manyEntries), (err) => err instanceof AppError && err.status === 413);
  });

  test('từ chối ZIP hỏng hoặc dùng ZIP64 sentinel với lỗi 400', () => {
    assert.throws(() => assertSafeDocxZip(Buffer.from('PK\x03\x04not-a-valid-zip')), (err) => err instanceof AppError && err.status === 400);
    const zip64 = buildZip([{ name: 'a.txt', data: 'x', method: 0 }]);
    const eocdOffset = zip64.length - 22;
    zip64.writeUInt32LE(0xffffffff, eocdOffset + 12);
    assert.throws(() => assertSafeDocxZip(zip64), (err) => err instanceof AppError && err.status === 400);
  });
});
