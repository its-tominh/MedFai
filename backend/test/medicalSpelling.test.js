import test from 'node:test';
import assert from 'node:assert/strict';
import { hasScanTypos, repairMedicalText } from '../medicalSpelling.js';
import { preparePages } from '../knowledgeSources.js';

test('repairMedicalText sửa cụm sai trong sách y scan, giữ chữ hoa và khoảng trắng', () => {
  assert.equal(repairMedicalText('Dây thân kinh giữa, TỈNH MẠCH nền và động  mạch cánh ngoài'), 'Dây thần kinh giữa, TĨNH MẠCH nền và động  mạch cảnh ngoài');
  assert.equal(repairMedicalText('Thận\nkinh chỉ phối các xương chỉ trên uà chỉ dưới'), 'Thần\nkinh chi phối các xương chi trên và chi dưới');
  assert.equal(repairMedicalText('Tỉnh hoàn, tỉnh mạch tỉnh hoàn'), 'Tinh hoàn, tĩnh mạch tinh hoàn');
  assert.equal(repairMedicalText('tổn thương thận kinh, tuyến thượng thân'), 'tổn thương thần kinh, tuyến thượng thận');
  assert.equal(repairMedicalText('Mặt ngoời uỏ não, ứnh mạch tỉm, cơ khép lón. Báứm tận: ụ ngồi'), 'Mặt ngoài vỏ não, tĩnh mạch tim, cơ khép lớn. Bám tận: ụ ngồi');
});

test('repairMedicalText giữ nguyên câu đúng', () => {
  for (const text of [
    'Động mạch cánh tay, thần kinh giữa và tĩnh mạch nền', 'Chỉ trên xác, mô hình các chi tiết sau', 'Tiêm chỉ dưới da',
    'Thân đốt sống, thận phải, tỉnh Nam Định', 'Xuất phát từ cung động mạch chủ', 'vết thương thận trái', 'cạnh trong xương hộp',
    'Để trả lời câu hỏi 12', 'Tuyến này chỉ tiết ra chất kiềm', 'là mốc để tìm mạch máu',
    'Dải thị giác', 'cung này tương tự cung động mạch', 'dịch não tủy gọi là não thất', 'cứu nạn nhân đuối nước', 'cơ hầu màn hầu', 'hệ thống nối cửa chủ',
  ]) assert.equal(repairMedicalText(text), text);
});

test('chỉ sửa tài liệu theo trang có nhiều cụm sai khác nhau', () => {
  assert.equal(hasScanTypos('Dây thân kinh giữa. Thân kinh trụ. Thân kinh quay.'), false);
  const scanned = 'Thân kinh giữa đi cùng tỉnh mạch. Các chỉ tiết ở thất lưng, dạ dầy và bán câu đại não được mô tả sau đây.';
  assert.equal(hasScanTypos(scanned), true);
  assert.match(preparePages([{ page: 1, text: scanned }]).pages[0].text, /^Thần kinh giữa đi cùng tĩnh mạch\. Các chi tiết ở thắt lưng, dạ dày và bán cầu/);
  assert.equal(preparePages([{ text: scanned }]).pages[0].text, scanned);
});
