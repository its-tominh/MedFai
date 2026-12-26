// Đổi số trang PDF của sách trong kho y khoa chung sang số in trên giấy. Hàm thuần.
// Mỗi mốc [trang PDF bắt đầu, độ lệch]: số in = trang PDF - độ lệch. Đã đối chiếu với số in ở mép trang và với
// các nguồn trong frontend/data/study-*.json (vốn ghi số in). Giản yếu bị quét trùng vài trang nên có ba mốc.
const SHIFTS = {
  'Giản yếu giải phẫu người': [[1, -1], [73, 3], [252, 4]],
  'Bài giảng Giải phẫu học, Tập 1': [[1, 1]],
  'Bài giảng Giải phẫu học, Tập 2': [[1, 1]],
  'Giáo trình cấp cứu thông thường': [[1, 6]],
  'Giải phẫu người, Đại học Y Hà Nội': [[1, 4]],
  // Hai tài liệu ghi chú đã lưu sẵn số in của sách gốc.
  'First Aid USMLE Step 1 2021 (ghi chú tiếng Việt)': [[1, 0]],
  'Oxford Handbook of Clinical Medicine (ghi chú tiếng Việt)': [[1, 0]],
};

// null khi chưa biết số in của sách, hoặc trang nằm trước chỗ sách bắt đầu đánh số.
export function printedPage(title, pdfPage) {
  const shift = SHIFTS[String(title).normalize('NFC')]?.findLast(([from]) => pdfPage >= from)?.[1];
  const page = pdfPage - shift;
  return page > 0 ? page : null;
}

// Chỉ dùng cho sách trong kho chung: tài liệu riêng của người dùng có thể trùng tên nhưng là bản quét khác.
export function withPrintedPages(passage) {
  const pageFrom = printedPage(passage.title, passage.pageFrom);
  if (!passage.pageFrom || !pageFrom) return passage;
  const pageTo = printedPage(passage.title, passage.pageTo || passage.pageFrom);
  return { ...passage, pageFrom, pageTo: Math.max(pageFrom, pageTo), printed: true };
}
