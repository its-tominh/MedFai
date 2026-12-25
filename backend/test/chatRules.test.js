import test from 'node:test';
import assert from 'node:assert/strict';
import { chatPrompt, chatQueries, linkSources, normalizeChat } from '../chatRules.js';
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
  assert.deepEqual(linkSources('Không có trong sách [1].', []), { text: 'Không có trong sách.', sources: [] });
});

test('lời nhắc nói rõ khi không tìm thấy sách', () => {
  assert.match(chatPrompt(ask('điện tâm đồ'), []), /không tìm thấy đoạn nào/);
});

test('đọc câu trả lời JSON hoặc chữ thường, JSON bị cắt thì bỏ', () => {
  assert.equal(readChatAnswer('{"answer": "Cơ delta"}'), 'Cơ delta');
  assert.equal(readChatAnswer('```json\n{"answer": "Cơ delta"}\n```'), 'Cơ delta');
  assert.equal(readChatAnswer('Cơ delta dạng vai [1].'), 'Cơ delta dạng vai [1].');
  assert.equal(readChatAnswer('{"answer": "Cơ del'), '');
  // Dấu nháy hoặc chỗ xuống dòng chưa được thoát đúng kiểu JSON thì vẫn đọc được
  assert.equal(readChatAnswer('{"answer": "Van "mũ ni" [1].\n- Lá trước\\n- Lá sau"}'), 'Van "mũ ni" [1].\n- Lá trước\n- Lá sau');
  // Hết giới hạn token: máy chủ AI trả về nội dung rỗng, chỉ còn phần vỏ của phản hồi
  assert.equal(readChatAnswer('{"choices":[{"message":{"content":""},"finish_reason":"length"}]}'), '');
});
