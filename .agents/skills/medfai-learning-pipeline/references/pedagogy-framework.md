# Khung sư phạm & rubric biên soạn câu hỏi Y khoa (MedFai)

Tài liệu này ánh xạ nguyên lý sư phạm Y khoa vào đúng các mô-đun đang chạy trong MedFai.

## 1. Vòng lặp học tập 5 pha

| Pha | Mục tiêu nhận thức | Tính năng & file MedFai | Cơ chế kiểm soát chất lượng |
| --- | --- | --- | --- |
| 1. Định hướng & trực quan 3D | Xây dựng bản đồ không gian 3 chiều của cơ quan theo bối cảnh lâm sàng | `Theo khoa` (`study-departments.json`: 4 khối, 15 khoa), `Theo hệ`, `Sơ đồ` (`study-roadmap.json`: 11 chặng, 74 bài), `Tách rời`, `Nhãn tên` (`studyLabels.js`) | Mỗi bài gắn với mesh 3D cụ thể (`study-mesh-map.json`), tìm kiếm theo từ khoá tiếng Việt/bệnh lý/tiếng Anh (`studySearch.js`) |
| 2. Học chủ động theo bước (`guide`) | Chuyển từ nhìn thụ động sang gọi tên và tự giải thích | `study.js` (xem → tách rời → gọi tên có mask `?` → trả lời 3 câu) | Bài không có mesh riêng bỏ qua 2 bước giữa; đúng > 50% lần đầu mới chuyển `Đã nắm`; câu sai lặp lại ở cuối lượt (`repeat`) |
| 3. Củng cố phân biệt & hồi tưởng | Chống nhầm lẫn giữa các cấu trúc gần giống và thuộc lòng nguyên ủy/bám tận/thần kinh | Flashcard (`studyCards.js`, 8 thẻ/lượt hoặc 5 trong `guide`), bảng so sánh cặp dễ nhầm (`study-compare.json`) + `Tự phân biệt` | Thẻ quên quay lại cuối lượt; cả bộ thẻ tính **1 lần** `recordAnswer()` (đúng khi ≥ 80% lần đầu) |
| 4. Ghi nhớ giãn cách & lập lịch thi | Duy trì trí nhớ dài hạn và phân bổ tải học trước ngày thi | `studyMemory.js`, Bản đồ trí nhớ 3D, `studyExam.js`, `studyMock.js`, `studyStats.js` | Khoảng cách `REVIEW_DAYS = [1, 3, 7, 14, 30]`; chống "vững giả"; 1–3 ngày cuối chỉ ôn toàn phạm vi; thi thử ghi câu sai cuối cùng |
| 5. Vận dụng lâm sàng & Socratic | Chuyển kiến thức giải phẫu sang tư duy khám và xử trí ca bệnh | `Ca trực hôm nay` (`shift.js`, `shift-cases.json`, `case-lesions.json`), *Mèo bác sĩ* (`companionChat.js`, `chatRules.js`) | Định vị tổn thương trước khi hỏi đáp; sai ghi `recordOutsideAnswer(lessonId, false)` ngay để đẩy về `due`; cảnh báo 115 cho ca cấp cứu |

## 2. Quy tắc thuật toán ghi nhớ & ôn thi

Khi chỉnh sửa `studyMemory.js`, `studyExam.js`, `studyMock.js` hoặc `studyStats.js`, giữ nguyên các bất biến sư phạm sau:

- **Trạng thái trí nhớ** (`memoryOf`):
  - `none`: chưa có bản ghi ôn tập (màu xám trên bản đồ trí nhớ).
  - `due`: `due - now <= 0` (cần ôn ngay, màu đỏ).
  - `soon`: còn ≤ 2 ngày **và** đã qua quá nửa khoảng chờ hiện tại (màu vàng). Điều kiện "nửa khoảng chờ" đảm bảo bài vừa ôn xong (mốc 1 ngày) vẫn màu xanh thay vì lập tức chuyển vàng.
  - `good-1` .. `good-5`: càng đậm là bậc lặp lại càng cao.
- **Chống "vững giả"** (`nextReview`):
  - Trả lời đúng khi đang `good-*` **không** được nâng `step` hay đẩy `due` đi xa hơn; chỉ cập nhật `last = now`.
  - Trả lời sai luôn đưa về `{ step: 0, due: now, last: now }`.
- **Sổ tay câu sai (`qlv_study_wrong`)**:
  - Câu sai ghi dấu thời gian âm; chỉ khi trả lời đúng trong **một lượt khác** mới chuyển sang dương để xoá (trả lời đúng do lặp lại trong cùng lượt `again` không xoá).
- **Lập lịch ôn thi (`studyExam.js`)**:
  - `planExam()` luôn tính động từ tiến độ hiện tại và lịch ôn, không lưu cứng kế hoạch ngày.
  - Bài mới của các khoa đã chọn chia đều; 1–3 ngày cuối (`finalDays()`) chỉ ôn toàn bộ phạm vi.
- **Thi thử (`studyMock.js`)**:
  - Chia đều câu giữa các khoa đã chọn rồi tới từng bài.
  - Dùng một mốc hết giờ tuyệt đối (`MOCK_SECONDS = 60` giây/câu) để đồng hồ vẫn chạy khi rời trang hoặc F5.
  - Không lưu điểm và không hiện đáp án trước khi nộp bài; khi ghi kết quả bằng `answersToRecord()`, bỏ qua câu bỏ trống và **ghi câu sai sau cùng** để câu đúng khác cùng bài không vô tình xoá trạng thái `due`.

## 3. Khung dẫn dắt Socratic cho Mèo bác sĩ

Khi cải tiến prompt hoặc UI phản hồi của *Mèo bác sĩ*:

1. **Chẩn đoán ngắn**: hỏi hoặc gợi lại mốc giải phẫu nền trước khi kết luận cơ chế bệnh sinh.
2. **Mỗi lượt một bước tiến**: ưu tiên đưa câu hỏi tiếp nối (`reply.next`) gắn sát bài học hiện tại thay vì đổ một khối lý thuyết dài.
3. **Nối vòng học tập**: dưới câu trả lời có nguồn, luôn mở đường sang hành động thực hành sẵn có của MedFai (*Xem trên mô hình 3D*, *Đặt cạnh nhau*, *Kiểm tra mình* 3 câu, *Tạo quiz*).
4. **Ranh giới an toàn**:
   - Không gợi ý hay tiết lộ đáp án cho câu hỏi đang làm, thẻ chưa lật, mock exam hoặc quiz đang chạy.
   - Luôn hiện hướng dẫn gọi **115** ngay lập tức nếu nội dung mô tả tình huống cấp cứu.
   - Không thay thế chẩn đoán hay chỉ định điều trị ngoài đời thực.

## 4. Rubric biên soạn câu hỏi Y khoa

Áp dụng thang nhận thức Bloom rút gọn cho mỗi bài (tối thiểu 5 câu: `quiz`, `clinicalQuiz`, `moreQuiz[3+]`):

- **Tầng 1 — Nhớ mốc giải phẫu** (`quiz`, câu nền trong `moreQuiz`): vị trí, ranh giới, cấu tạo, nguồn cấp máu, chi phối thần kinh.
- **Tầng 2 — Hiểu liên quan / cơ chế** (`moreQuiz`): vì sao tổn thương dây X gây dấu hiệu Y, so sánh cặp dễ nhầm, đi qua các lớp giải phẫu.
- **Tầng 3 — Vận dụng lâm sàng** (`clinicalQuiz`, `shift-cases.json`): đọc phim X-quang/CT/MRI, đường mổ, vị trí nghe tim/bắt mạch, triệu chứng khu trú.

Tiêu chí bắt buộc cho từng câu:

- **Đáp án nhiễu có nghĩa**: cùng nhóm cấu trúc/cùng loại từ, là lỗi nhầm phổ biến của sinh viên Y; không dùng "Tất cả đều đúng" hoặc lựa chọn vô lý.
- **Cân bằng độ dài**: đáp án đúng không được dài hơn rõ rệt (trong `shift-cases.json`, test bắt buộc `độ dài đáp án đúng <= 1.6 * độ dài đáp án nhiễu dài nhất`).
- **Giải thích sư phạm (`explain`)**: súc tích, chỉ rõ *vì sao đáp án đúng đúng* (liên hệ mốc/cơ chế), không lặp nguyên văn đáp án.
- **Trung thực nguồn & duyệt chuyên môn**: ghi `source: { book, page }` theo số **trang in**; bài chưa được giảng viên duyệt gắn `"review": true` và tổn thương minh hoạ giữ nhãn `"Hình minh hoạ, cần giảng viên duyệt"`.
