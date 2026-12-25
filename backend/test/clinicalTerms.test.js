import test from 'node:test';
import assert from 'node:assert/strict';
import { relatedQueries, topicParts } from '../clinicalTerms.js';
import { keywordPhrases, passageQuality, rankKeywordHits, takeTurns } from '../keywordSearch.js';

test('đổi cách gọi hiện nay sang từ trong sách', () => {
  assert.deepEqual(relatedQueries('Giải phẫu khớp háng'), ['giải phẫu khớp hông']);
  assert.ok(relatedQueries('Hẹp van hai lá').includes('van nhĩ thất trái'));
  assert.ok(relatedQueries('Tuỷ sống').includes('tủy gai'));
  assert.ok(relatedQueries('Đau thần kinh toạ').includes('thần kinh ngồi'));
  assert.deepEqual(relatedQueries('Tủy gai'), []);
});

test('dây thần kinh sọ gọi theo số', () => {
  assert.ok(relatedQueries('Dây thần kinh sọ số VII').includes('thần kinh mặt'));
  assert.ok(relatedQueries('Liệt dây X').includes('thần kinh lang thang'));
  assert.ok(relatedQueries('thần kinh số 5').includes('thần kinh sinh ba'));
  assert.deepEqual(relatedQueries('Dây thần kinh số 15'), ['thần kinh số 15']);
});

test('dấu hiệu lâm sàng dẫn tới cấu trúc, đứng trước chủ đề gốc', () => {
  assert.equal(relatedQueries('Dấu hiệu bàn tay rủ')[0], 'thần kinh quay');
  assert.ok(relatedQueries('Liệt dây thần kinh quay').includes('thần kinh quay'));
  assert.ok(relatedQueries('CPR người lớn').includes('hồi sinh tim phổi'));
});

test('không đoán khi chủ đề không liên quan hoặc quá mơ hồ', () => {
  for (const topic of ['Vỡ gan', 'Đái tháo đường type 2', 'Quý hiếm', '', null, 'Động mạch cánh tay']) assert.deepEqual(relatedQueries(topic), [], String(topic));
});

test('passageQuality loại danh mục tham khảo, hạ bảng mục tiêu bài học', () => {
  assert.equal(passageQuality('TÀI LIỆU THAM KHẢO\n1. Bộ Y tế (2013)'), 0);
  assert.equal(passageQuality('(A) và (B) đúng. Nếu mệnh đề (A) sai thì chọn d'), 0);
  assert.equal(passageQuality('138. Cơ nào dưới đây thuộc lớp cơ giữa của gan chân : a) Cơ vuông gan chân. b) Cơ dạng ngón cái.'), 0);
  assert.equal(passageQuality('64. Thần kinh giữa :\n1. Được tạo bởi hai rễ.\n2. Bắt chéo động mạch.\n3. Không chi phối cơ gấp cổ tay quay.\n4. Cảm giác 3 ngón rưỡi.'), 0);
  assert.equal(passageQuality('2. Các bước sơ cứu : 1. Gọi 115. 2. Kiểm tra đường thở. 3. Ép tim ngoài lồng ngực.'), 1);
  assert.equal(passageQuality('Trong các trường hợp sau đây, cần gọi cấp cứu ngay.'), 1);
  assert.ok(passageQuality('1. Mô tả được tim. 2. Vẽ được sơ đồ. 3. Nêu được các nhánh.') < 1);
  assert.equal(passageQuality('Động mạch vành phải tách từ cung động mạch chủ. Có thể xác định được vị trí.'), 1);

  assert.ok(passageQuality('Khớp gối là khớp phức hợp của cơ thể.', 'CHI DƯỚI - MỤC TIỂU BÀI GIẢNG') < 1);
  assert.ok(passageQuality('Dây chằng cùng ụ ngồi Thần kinh ngồi Cơ khép lớn Cơ bán màng Cơ bán gân Động mạch kheo Cơ hình lê') < 1);

  const phrases = keywordPhrases('tim phổi');
  const hit = (chunkIndex, text) => ({ phrase: 'tim phổi', rank: 0.1, documentId: 'd', chunkIndex, text });
  const ranked = rankKeywordHits([
    hit(0, 'Mô tả được tim phổi. Vẽ được sơ đồ. Nêu được các bước.'), hit(1, 'Hồi sinh tim phổi gồm ép tim.'), hit(2, 'Tài liệu tham khảo: tim phổi'),
  ], phrases, 100);
  assert.deepEqual(ranked.map((c) => c.chunkIndex), [1, 0]);
});

test('topicParts tách chủ đề nhiều vế, mỗi vế vẫn đủ nghĩa', () => {
  assert.deepEqual(topicParts('Giải phẫu xương, khớp gối và các nhóm cơ chi dưới'), ['xương chi dưới', 'khớp gối', 'nhóm cơ chi dưới']);
  assert.deepEqual(topicParts('Giải phẫu dạ dày, gan, đường mật và mạch máu ổ bụng'), ['dạ dày', 'gan', 'đường mật', 'mạch máu ổ bụng']);
  assert.deepEqual(topicParts('Hồi sinh tim phổi cơ bản: ép tim ngoài lồng ngực và thổi ngạt'), ['hồi sinh tim phổi cơ bản', 'ép tim ngoài lồng ngực', 'thổi ngạt']);
  for (const topic of ['Động mạch cánh tay', 'Khớp vai', '', null]) assert.deepEqual(topicParts(topic), []);
});

test('takeTurns lấy xen kẽ, bỏ đoạn đã lấy', () => {
  const list = (...ids) => ids.map((id) => ({ id }));
  assert.deepEqual(takeTurns([list('a', 'b', 'c'), list('a', 'd'), []]).map((x) => x.id), ['a', 'd', 'b', 'c']);
});

test('chủ đề chỉ có tên cơ quan được tìm thêm bằng tên các phần của nó', () => {
  assert.ok(relatedQueries('Giải phẫu: Tim').includes('đáy tim'));
  assert.ok(relatedQueries('Mạch máu phổi').includes('tĩnh mạch phổi'));
  assert.ok(relatedQueries('Tư thế giải phẫu').includes('mặt phẳng nằm ngang'));
  assert.ok(relatedQueries('Tuyến vú').includes('quầng vú'));
  assert.ok(relatedQueries('Hệ thần kinh').includes('hệ thần kinh trung ương'));
  assert.ok(!relatedQueries('Liệt thần kinh quay').includes('hệ thần kinh trung ương'));
  for (const topic of ['Hồi sinh tim phổi', 'Bệnh học: hẹp van tim', 'Tư thế nằm nghiêng an toàn']) {
    assert.ok(!relatedQueries(topic).some((query) => ['đáy tim', 'rốn phổi', 'mặt phẳng nằm ngang'].includes(query)), topic);
  }
  assert.deepEqual(topicParts('Động mạch cảnh và đầu cổ'), ['động mạch cảnh']);
  assert.deepEqual(topicParts('Da và các lớp bề mặt'), ['da', 'lớp bề mặt']);
});

test('cách gọi khác và bệnh thường gặp được đổi sang từ của sách', () => {
  const cases = [
    ['Cơ liên sườn', 'cơ gian sườn'], ['Đa giác Willis', 'vòng động mạch não'], ['Khoang phúc mạc', 'ổ phúc mạc'], ['Viêm amidan', 'viêm hạnh nhân khẩu cái'],
    ['Đục thuỷ tinh thể', 'thấu kính'], ['Thông liên thất', 'vách gian thất'], ['Thủng màng nhĩ', 'màng nhĩ'], ['Hoại tử chỏm xương đùi', 'chỏm xương đùi'],
    ['Khàn tiếng sau mổ', 'thần kinh quặt ngược'], ['Mạch máu nuôi não', 'vòng động mạch não'],
  ];
  for (const [topic, query] of cases) assert.ok(relatedQueries(topic).includes(query), `${topic}: ${relatedQueries(topic)}`);
  // Chữ "liệt" trong "tiền liệt" là tên cơ quan, không phải triệu chứng
  assert.deepEqual(relatedQueries('Tuyến tiền liệt'), []);
  assert.deepEqual(relatedQueries('Bong gân cổ chân'), []);
});

test('từ hỏi không làm loãng chủ đề', () => {
  assert.deepEqual(keywordPhrases('Xương đòn ra sao').map((p) => p.phrase), ['xương đòn']);
  assert.ok(!keywordPhrases('Liên quan của thận với cơ quan xung quanh').some((p) => p.phrase.includes('xung quanh')));
});
