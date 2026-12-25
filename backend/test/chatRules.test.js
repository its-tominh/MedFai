import test from 'node:test';
import assert from 'node:assert/strict';
import { breakLines, chatPrompt, chatQueries, chatTopic, cleanNext, tidyAnswer, linkSources, moveCites, normalizeChat, partialAnswer } from '../chatRules.js';
import { readChatAnswer } from '../aiAgent.js';

const ask = (text, extra = {}) => normalizeChat({ messages: [{ role: 'user', text }], ...extra });

test('câu hỏi trống, quá dài hoặc lời cuối không phải của người học thì bị từ chối', () => {
  assert.throws(() => ask(' '), { status: 400 });
  assert.throws(() => ask('a'.repeat(501)), { status: 400 });
  assert.throws(() => normalizeChat({ messages: [{ role: 'assistant', text: 'xin chào' }] }), { status: 400 });
  assert.throws(() => normalizeChat(null), { status: 400 });
});

test('chỉ giữ 6 lời gần nhất và cắt phần đang xem', () => {
  const messages = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: `lời ${i}` }));
  const chat = normalizeChat({ messages: [...messages, { role: 'user', text: 'cơ delta bám ở đâu' }], context: { topic: 'Vai', text: 'x'.repeat(9000) } });
  assert.deepEqual(chat.history.map((m) => m.text), ['lời 6', 'lời 7', 'lời 8', 'lời 9', 'lời 10', 'lời 11']);
  assert.equal(chat.context.text.length, 2000);
});

test('câu tìm sách bỏ lời nói thường ngày; câu trỏ tới bài đang xem thì tìm thêm theo bài', () => {
  assert.deepEqual(chatQueries(ask('Bạn ơi cho mình hỏi cơ nhị đầu cánh tay bám ở đâu ạ?')), ['cơ nhị đầu cánh tay bám']);
  const context = { topic: 'Cơ hoành', text: 'Cơ hô hấp chính' };
  assert.deepEqual(chatQueries(ask('thần kinh nào chi phối cơ này?', { context })), ['thần kinh nào chi phối cơ này', 'Cơ hoành']);
  assert.deepEqual(chatQueries(ask('động mạch cánh tay chia thành những nhánh nào', { context })), ['động mạch cánh tay chia thành những nhánh nào']);
  const followUp = normalizeChat({ messages: [{ role: 'user', text: 'Tam giác đùi gồm những gì?' }, { role: 'assistant', text: '...' }, { role: 'user', text: 'còn ống khép?' }] });
  assert.deepEqual(chatQueries(followUp), ['còn ống khép', 'Tam giác đùi gồm những gì']);
  assert.deepEqual(chatQueries(ask('Mẹo nhớ 12 dây thần kinh sọ')), ['12 dây thần kinh sọ']);
  // Hỏi về câu vừa sai: chỉ phần đang xem giúp tìm sách, không tìm "các câu mình sai".
  for (const question of ['Giải thích các câu mình sai', 'Vì sao mình sai câu này?', 'Cho mình mẹo nhớ các câu này', 'câu 2 sai ở đâu']) {
    assert.deepEqual(chatQueries(ask(question, { context })), ['Cơ hoành'], question);
  }
  assert.deepEqual(chatQueries(ask('Bệnh nào dễ nhầm với Viêm ruột thừa cấp?')), ['Viêm ruột thừa cấp']);
  assert.deepEqual(chatQueries(ask('Vì sao ca này là "Thoát vị bẹn"?')), ['Thoát vị bẹn']);
  assert.deepEqual(chatQueries(ask('Cho mình mẹo nhớ nhanh các cơ chóp xoay với')), ['các cơ chóp xoay với']);
});

test('câu so sánh được tách thành hai vế nối bằng "và" để tìm sách cho từng vế', () => {
  const cases = {
    'Van hai lá khác van ba lá chỗ nào?': 'Van hai lá và van ba lá',
    'So sánh động mạch vành phải với động mạch vành trái': 'động mạch vành phải và động mạch vành trái',
    'Phân biệt cơ nhị đầu cánh tay và cơ cánh tay': 'cơ nhị đầu cánh tay và cơ cánh tay',
    'Thận phải và thận trái khác nhau thế nào?': 'Thận phải và thận trái',
    'Sự giống và khác nhau giữa phổi phải và phổi trái': 'phổi phải và phổi trái',
    'Hỗng tràng so với hồi tràng': 'Hỗng tràng và hồi tràng',
    'Thần kinh giữa khác gì thần kinh trụ?': 'Thần kinh giữa và thần kinh trụ',
    // Có chữ "khác" nhưng không so sánh
    'Các nhánh khác của động mạch cảnh ngoài': 'Các nhánh khác của động mạch cảnh ngoài',
    'Động mạch dưới đòn nối với những động mạch nào khác trong cổ': 'Động mạch dưới đòn nối với những động mạch nào khác trong cổ',
  };
  for (const [question, query] of Object.entries(cases)) assert.deepEqual(chatQueries(ask(question)), [query], question);
});

test('nguồn được đánh lại số theo thứ tự dẫn, số không có thật bị bỏ', () => {
  const passages = [{ title: 'A' }, { title: 'B' }, { title: 'C' }];
  const { text, sources } = linkSources('Ý một [3]. Ý hai [1, 3] và ý ba [9].', passages);
  assert.equal(text, 'Ý một [1]. Ý hai [2][1] và ý ba.');
  assert.deepEqual(sources.map((s) => s.title), ['C', 'A']);
  assert.equal(linkSources('Ý một [2], [2]. Ý hai [2], [1], rồi hết.', passages).text, 'Ý một [1]. Ý hai [1][2], rồi hết.');
  assert.deepEqual(linkSources('Không có trong sách [1].', []), { text: 'Không có trong sách.', sources: [], order: [] });
});

test('lời nhắc nói rõ khi không tìm thấy sách', () => {
  assert.match(chatPrompt(ask('điện tâm đồ'), []), /không tìm thấy đoạn nào/);
  assert.match(chatPrompt(ask('điện tâm đồ'), [], { searchFailed: true }), /đang lỗi/);
});

test('câu gõ tắt hoặc không dấu được tìm theo tên có dấu trước', () => {
  assert.deepEqual(chatQueries(ask('than kinh quay chay o dau', { terms: ['Thần kinh quay'] })), ['Thần kinh quay', 'than kinh quay chay o dau']);
  assert.deepEqual(chatQueries(ask('đm vành trái khác đm vành phải', { terms: ['Động mạch vành trái', 'Động mạch vành phải'] })),
    ['Động mạch vành trái và Động mạch vành phải', 'đm vành trái và đm vành phải']);
  assert.deepEqual(ask('cơ delta', { terms: ['a', 'b', 'c', 'd'] }).terms, ['a', 'b', 'c']);
  assert.deepEqual(ask('cơ delta', { terms: 'x' }).terms, []);
  assert.equal(ask('cơ delta', { terms: ['x'.repeat(900)] }).terms[0].length, 100);
});

test('chủ đề để tạo quiz lấy từ câu hỏi, câu nối tiếp thì lấy theo câu trước hoặc bài đang mở', () => {
  assert.equal(chatTopic(ask('Thần kinh giữa khác gì thần kinh trụ?')), 'Thần kinh giữa và thần kinh trụ');
  assert.equal(chatTopic(ask('Cho mình mẹo nhớ 12 dây thần kinh sọ')), '12 dây thần kinh sọ');
  assert.equal(chatTopic(ask('Vì sao mình sai câu này?', { context: { topic: 'Cơ hoành', text: 'Câu hỏi...' } })), 'Cơ hoành');
  assert.equal(chatTopic(ask('than kinh quay o dau', { terms: ['Thần kinh quay'] })), 'Thần kinh quay');
  assert.ok(chatTopic(ask(`cơ ${'x '.repeat(200)}`)).length <= 150);
});

test('câu hỏi gợi ý: bỏ câu trùng, câu quá dài, thứ không phải chữ', () => {
  assert.deepEqual(cleanNext(['Cơ delta do thần kinh nào chi phối?', 'cơ delta do thần kinh nào chi phối', 5, null, 'x'.repeat(200), 'Cơ **trên gai** bám vào đâu [2]?'], 'Cơ delta ở đâu?'),
    ['Cơ delta do thần kinh nào chi phối?', 'Cơ trên gai bám vào đâu?']);
  assert.deepEqual(cleanNext(['Cơ delta ở đâu'], 'Cơ delta ở đâu?'), []);
  assert.deepEqual(cleanNext('không phải mảng', 'a'), []);
  assert.equal(cleanNext(['Câu số một?', 'Câu số hai?', 'Câu số ba?', 'Câu số bốn?'], 'a').length, 3);
});

test('đọc phần câu trả lời đang viết dở, bỏ mẩu cuối chưa trọn', () => {
  const full = '{"answer": "Van \\"hai lá\\" có **2 lá** [1].\\n- Lá trước [2, 3]", "next": ["Van ba lá có mấy lá?"]}';
  const done = 'Van "hai lá" có **2 lá** [1].\n- Lá trước [2, 3]';
  assert.equal(partialAnswer(full), done);
  assert.equal(partialAnswer('\u200b{"answer"'), '');
  assert.equal(partialAnswer('Cơ delta **dạng vai** [1'), 'Cơ delta **dạng vai**');
  assert.equal(partialAnswer('Cơ delta dạng vai [1].\nnext: ["Cơ'), 'Cơ delta dạng vai [1].');
  assert.equal(partialAnswer('```json'), '');
  assert.equal(partialAnswer('{"answer": "Van \\"hai lá\\" có **2 l'), 'Van "hai lá" có **2 l**');
  assert.equal(partialAnswer('{"answer": "Van hai lá [1'), 'Van hai lá');
  // Cắt ở bất kỳ chỗ nào cũng không lộ dấu ngoặc, dấu sao lẻ hay phần "next"
  for (let i = 0; i < full.length; i += 1) {
    const text = partialAnswer(full.slice(0, i));
    assert.doesNotMatch(text, /\\|next|\[[^\]]*$/, full.slice(0, i));
    assert.equal(text.split('**').length % 2, 1, full.slice(0, i));
  }
});

test('đọc câu trả lời JSON hoặc chữ thường, JSON bị cắt thì bỏ', () => {
  const read = (raw) => readChatAnswer(raw).answer;
  assert.deepEqual(readChatAnswer('\u200b{"answer": "Cơ delta", "next": ["Cơ trên gai?"]}'), { answer: 'Cơ delta', next: ['Cơ trên gai?'] });
  assert.equal(read('{"answer": "Cơ delta"}'), 'Cơ delta');
  assert.equal(read('```json\n{"answer": "Cơ delta"}\n```'), 'Cơ delta');
  assert.equal(read('Cơ delta dạng vai [1].'), 'Cơ delta dạng vai [1].');
  assert.equal(read('{"answer": "Cơ del'), '');
  assert.deepEqual(readChatAnswer('Cơ delta dạng vai [1].\n\nnext: ["Cơ trên gai?", "Cơ dưới vai?"]'), { answer: 'Cơ delta dạng vai [1].', next: ['Cơ trên gai?', 'Cơ dưới vai?'] });
  // Dấu nháy hoặc chỗ xuống dòng chưa được thoát đúng kiểu JSON thì vẫn đọc được
  assert.equal(read('{"answer": "Van "mũ ni" [1].\n- Lá trước\\n- Lá sau"}'), 'Van "mũ ni" [1].\n- Lá trước\n- Lá sau');
  assert.deepEqual(readChatAnswer('{"answer": "Van "mũ ni" [1].\n| A | B |", "next": ["Van ba lá?"]}'), { answer: 'Van "mũ ni" [1].\n| A | B |', next: ['Van ba lá?'] });
  // Hết giới hạn token: máy chủ AI trả về nội dung rỗng, chỉ còn phần vỏ của phản hồi
  assert.equal(read('{"choices":[{"message":{"content":""},"finish_reason":"length"}]}'), '');
});

test('số nguồn ghi lệch được dời sang đoạn thật sự nói ý đó, còn lại giữ nguyên', () => {
  const passages = [
    { text: 'Cơ delta giạng cánh tay, bám vào lồi củ delta xương cánh tay.' },
    { text: 'Nhóm cơ cánh tay trước có tác dụng gấp cẳng tay, do thần kinh cơ bì chi phối.' },
    { text: 'Cơ nhị đầu cánh tay có đầu dài bám vào củ trên ổ chảo.' },
  ];
  const move = (text) => moveCites(text, passages);
  assert.equal(move('Nhóm cơ cánh tay trước có tác dụng gấp cẳng tay [3].'), 'Nhóm cơ cánh tay trước có tác dụng gấp cẳng tay [2].');
  assert.equal(move('- Nhóm cơ trước gấp cẳng tay, do thần kinh cơ bì chi phối [2].'), '- Nhóm cơ trước gấp cẳng tay, do thần kinh cơ bì chi phối [2].');
  // Mỗi số chỉ xét ý đứng ngay trước nó
  assert.equal(move('Đầu dài bám vào củ trên ổ chảo [3], còn cơ delta giạng cánh tay và bám vào lồi củ delta [1].'),
    'Đầu dài bám vào củ trên ổ chảo [3], còn cơ delta giạng cánh tay và bám vào lồi củ delta [1].');
  // Nhiều số đứng liền nhau: bỏ số lệch, không để trùng; số nào còn góp phần riêng thì giữ
  const biceps = 'Nhóm cơ cánh tay trước có tác dụng gấp cẳng tay, do thần kinh cơ bì chi phối';
  for (const marks of ['[3], [2]', '[2], [3]', '[2][3]', '[3, 2]', '[1], [3]']) assert.equal(move(`${biceps} ${marks}.`), `${biceps} [2].`);
  const both = `${biceps}, còn đầu dài bám vào củ trên ổ chảo [2], [3].`;
  assert.equal(move(both), both);
  // Câu tóm tắt gộp hai đoạn: đoạn chỉ nói một phần vẫn là nguồn đúng
  assert.equal(move(`${biceps} [3], còn cơ delta giạng cánh tay [1].`), `${biceps} [2], còn cơ delta giạng cánh tay [1].`);
  // Không đủ bằng chứng, số không có thật, ô trong bảng: để nguyên
  for (const text of ['Cơ này rất khoẻ [1].', 'Cơ này rất khoẻ [1, 3].', 'Gấp cẳng tay do thần kinh cơ bì chi phối [9].',
    '| Động tác | gấp cẳng tay, do thần kinh cơ bì chi phối [1] |']) assert.equal(move(text), text);
});

test('bỏ câu chào đầu câu trả lời, nhắc lại lời dặn theo loại câu hỏi', () => {
  assert.equal(tidyAnswer('Chào bạn, cơ delta giạng cánh tay.'), 'Cơ delta giạng cánh tay.');
  assert.equal(tidyAnswer('Chào bạn, mình giải thích giúp bạn nhé. Cơ delta giạng vai [1] [kiến thức có sẵn].'), 'Cơ delta giạng vai [1].');
  assert.equal(tidyAnswer('Mình chia sẻ với bạn rằng cơ delta giạng cánh tay.'), 'Cơ delta giạng cánh tay.');
  assert.equal(tidyAnswer('Chào bạn,'), '');   // chữ mới hiện tới đây
  assert.equal(tidyAnswer('Cơ delta. Chào bạn, hẹn gặp lại.'), 'Cơ delta. Chào bạn, hẹn gặp lại.');
  const prompt = (question, facts) => chatPrompt(normalizeChat({ messages: [{ role: 'user', text: question }] }), [], { facts });
  assert.match(prompt('Van hai lá khác van ba lá chỗ nào?'), /NHẮC LẠI: answer mở đầu ngay bằng dòng/);
  assert.match(prompt('Vì sao liệt thần kinh quay gây bàn tay rơi?'), /NHẮC LẠI: không mở đầu bằng/);
  assert.match(prompt('Cơ nào giạng vai?'), /NHẮC LẠI: .*kể riêng từng cơ/);
  assert.doesNotMatch(prompt('Cơ chế đông máu'), /kể riêng từng cơ/);
  assert.match(prompt('Cơ delta làm gì?', ['Cơ delta: Động tác: Giạng cánh tay']), /KIẾN THỨC CÓ SẴN TRONG MEDFAI:\n- Cơ delta: /);
});

test('bảng và danh sách viết trên một dòng được chia lại dòng', () => {
  const table = '| Điểm so sánh | A | B |\n| Vị trí | trái [1] | phải |\nKhác nhau ở vị trí.';
  assert.equal(breakLines('| Điểm so sánh | A | B | | Vị trí | trái [1] | phải | Khác nhau ở vị trí.'), table);
  assert.equal(breakLines('| Điểm so sánh | A | B || Vị trí | trái [1] | phải | Khác nhau ở vị trí.'), table);
  assert.equal(breakLines('| Điểm so sánh | A | B | Vị trí | trái [1] | phải | Khác nhau ở vị trí.'), table);
  assert.equal(breakLines(table), table);
  assert.equal(breakLines(`Hai dây khác nhau: ${table.replaceAll('\n', ' ')}`), `Hai dây khác nhau:\n${table}`);
  const wide = '| Điểm | A | B | C |\n| Vị trí | trái |  | phải |\n\nMẹo nhớ.';
  assert.equal(breakLines(wide), wide);
  assert.equal(breakLines('Có hai bước: 1. Gấp khuỷu. 2. Xoay ngoài.'), 'Có hai bước:\n1. Gấp khuỷu.\n2. Xoay ngoài.');
  assert.equal(breakLines('Xem hình 7.21. 2 cơ này bám ở củ lớn.'), 'Xem hình 7.21. 2 cơ này bám ở củ lớn.');
  assert.equal(breakLines('Có ba nhóm: - **Cảm giác**: I, II [1]. - Vận động: III [2]. Mẹo: nhớ theo nhóm.'), 'Có ba nhóm:\n- **Cảm giác**: I, II [1].\n- Vận động: III [2].\nMẹo: nhớ theo nhóm.');
  assert.equal(breakLines('Cơ gấp - duỗi cổ tay.'), 'Cơ gấp - duỗi cổ tay.');
});
