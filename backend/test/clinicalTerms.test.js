import test from 'node:test';
import assert from 'node:assert/strict';
import { relatedQueries } from '../clinicalTerms.js';
import { keywordPhrases, passageQuality, rankKeywordHits } from '../keywordSearch.js';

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
  assert.ok(passageQuality('1. Mô tả được tim. 2. Vẽ được sơ đồ. 3. Nêu được các nhánh.') < 1);
  assert.equal(passageQuality('Động mạch vành phải tách từ cung động mạch chủ. Có thể xác định được vị trí.'), 1);

  const phrases = keywordPhrases('tim phổi');
  const hit = (chunkIndex, text) => ({ phrase: 'tim phổi', rank: 0.1, documentId: 'd', chunkIndex, text });
  const ranked = rankKeywordHits([
    hit(0, 'Mô tả được tim phổi. Vẽ được sơ đồ. Nêu được các bước.'), hit(1, 'Hồi sinh tim phổi gồm ép tim.'), hit(2, 'Tài liệu tham khảo: tim phổi'),
  ], phrases, 100);
  assert.deepEqual(ranked.map((c) => c.chunkIndex), [1, 0]);
});
