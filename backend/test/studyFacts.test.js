import test from 'node:test';
import assert from 'node:assert/strict';
import { studyFacts } from '../studyFacts.js';

const facts = async (question, ...texts) => (await studyFacts(question, texts.map((text) => ({ text })))).join('\n');

test('câu hỏi về cơ có thẻ của các cơ mà đoạn sách nhắc tên', async () => {
  const text = await facts('Nêu các cơ vùng cánh tay trước và động tác của chúng', 'Lớp nông có cơ nhị đầu cánh tay, lớp sâu có cơ quạ cánh tay và cơ cánh tay.');
  assert.match(text, /Cơ quạ cánh tay: .*Động tác: Gấp và khép cánh tay/);
  assert.match(text, /Cơ nhị đầu cánh tay: .*Động tác: Gấp khuỷu, ngửa cẳng tay/);
  assert.equal(await facts('Cơ chế đông máu', 'Lớp nông có cơ nhị đầu cánh tay.'), '');
});

test('so sánh, dây thần kinh và bài học', async () => {
  assert.match(await facts('Van hai lá khác van ba lá chỗ nào?'), /Số lá: Hai lá: trước và sau \/ Ba lá: trước, sau và vách/);
  const nerves = await facts('Thần kinh giữa khác thần kinh trụ chỗ nào?');
  assert.match(nerves, /Thần kinh giữa: /);
  assert.match(nerves, /Thần kinh trụ: .*cảm giác da gan tay/);
  assert.match(await facts('Cho mình mẹo nhớ 12 dây thần kinh sọ'), /dây VI chi phối cơ thẳng ngoài/);
});

test('hỏi về một cơ thì có đủ động tác, chỗ AI hay sai có câu nhắc riêng', async () => {
  assert.match(await facts('cơ delta có tác dụng gì'), /Động tác: Dạng cánh tay; phần trước gấp và xoay trong/);
  assert.match(await facts('so sánh thần kinh giữa và thần kinh trụ'), /ba cơ mô cái .* hai cơ giun 1, 2/);
  assert.match(await facts('so sánh thần kinh giữa và thần kinh trụ'), /Thần kinh trụ không đi qua ống cổ tay/);
  assert.match(await facts('so sánh động mạch vành phải và động mạch vành trái'), /nhánh mũ nuôi nhĩ trái/);
  assert.match(await facts('vì sao gãy thân xương cánh tay hay liệt thần kinh quay'), /duỗi khuỷu thường còn/);
  assert.match(await facts('mẹo nhớ 12 đôi dây thần kinh sọ'), /XII hạ thiệt/);
});

test('câu không nhắc tới gì trong MedFai thì không thêm gì', async () => {
  assert.equal(await facts('Kháng sinh beta-lactam là gì?', 'Thuốc ức chế tổng hợp vách tế bào.'), '');
});
