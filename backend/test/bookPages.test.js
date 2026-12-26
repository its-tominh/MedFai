import test from 'node:test';
import assert from 'node:assert/strict';
import { printedPage, withPrintedPages } from '../bookPages.js';
import { findPassages, sourceLabel } from '../aiAgent.js';

const GIAN_YEU = 'Giản yếu giải phẫu người';

test('đổi trang PDF sang số in, kể cả chỗ sách bị quét trùng trang', () => {
  assert.deepEqual([72, 73, 251, 252, 253].map((p) => printedPage(GIAN_YEU, p)), [73, 70, 248, 248, 249]);
  assert.equal(printedPage('Bài giảng Giải phẫu học, Tập 1', 78), 77);
  assert.equal(printedPage('Bài giảng Giải phẫu học, Tập 2', 1), null);   // trang bìa chưa đánh số
  assert.deepEqual([5, 20, 37, 60].map((p) => printedPage('Giáo trình cấp cứu thông thường', p)), [null, 14, 31, 54]);
  assert.deepEqual([4, 20, 396].map((p) => printedPage('Giải phẫu người, Đại học Y Hà Nội', p)), [null, 16, 392]);
  assert.equal(printedPage('First Aid USMLE Step 1 2021 (ghi chú tiếng Việt)', 316), 316);   // ghi chú lưu sẵn số in
  assert.equal(printedPage('Oxford Handbook of Clinical Medicine (ghi chú tiếng Việt)', 35), 35);
  assert.equal(printedPage('Sách chưa có mốc', 37), null);
});

test('chưa biết số in thì giữ nguyên trang PDF', () => {
  const passage = { title: 'Sinh lý', pageFrom: 12, pageTo: 13 };
  assert.deepEqual(withPrintedPages(passage), passage);
  assert.deepEqual(withPrintedPages({ title: GIAN_YEU, pageFrom: null, pageTo: null }), { title: GIAN_YEU, pageFrom: null, pageTo: null });
  assert.equal(sourceLabel(withPrintedPages({ title: GIAN_YEU, pageFrom: 144, pageTo: 145 })), `${GIAN_YEU} (trang 141-142)`);
  assert.equal(sourceLabel(withPrintedPages({ title: GIAN_YEU, pageFrom: 72, pageTo: 73 })), `${GIAN_YEU} (trang 73)`);
});

test('chỉ đổi trang của sách trong kho chung, không đổi tài liệu riêng trùng tên', async () => {
  const match = (docId) => ({ id: `${docId}#1`, score: 1, metadata: { docId, title: GIAN_YEU, text: 'Nội dung', pageFrom: 81, pageTo: 81 } });
  const documents = [{ id: 'chung', namespace: 'n', embedded: false, shared: true }, { id: 'rieng', namespace: 'n', embedded: false, shared: false }];
  const { contexts } = await findPassages(documents, ['tim'], { maxContexts: 4 }, { byKeyword: async () => [match('chung'), match('rieng')], loadText: async () => [] });
  assert.deepEqual(Object.fromEntries(contexts.map((c) => [c.docId, c.pageFrom])), { chung: 78, rieng: 81 });
});
