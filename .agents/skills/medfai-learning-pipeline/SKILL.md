---
name: medfai-learning-pipeline
description: >-
  Designs, authors, extends, and validates the medical-student learning pipeline in MedFai
  (Study departments/roadmap, 3D mesh links, flashcards, confusable pairs, spaced-repetition
  review, exam planner, mock exams, Ca trực hôm nay OSCE cases, and Socratic Doctor Cat flows).
  Use when asked to build or improve a study sequence, add medical lessons/questions/cases,
  tune spaced repetition or exam planning, or extend Study progress sync in MedFai.
---

# MedFai Learning Pipeline

Skill nội bộ dành riêng cho việc thiết kế, biên soạn, mở rộng và kiểm định **chuỗi học tập cho sinh viên Y** trong MedFai.

## Mục tiêu & phạm vi

Chuỗi học tập khép kín của MedFai gồm 5 chặng liên hoàn:

1. **Định vị & quan sát 3D**: `Theo khoa` (4 khối, 15 khoa trong `study-departments.json`), `Theo hệ`, `Sơ đồ` (11 chặng, 74 bài trong `study-roadmap.json`), `Tách rời` và `Nhãn tên`.
2. **Học theo bước (`guide`)**: xem mô hình → tách rời → gọi tên (che `?`) → trả lời 3 câu hỏi (đúng > 50% lần đầu mới chuyển `Đã nắm`; câu sai lặp lại cuối lượt).
3. **Luyện nhớ chủ động (`cards`, `compare`)**: flashcard gọi tên bộ phận & thẻ cơ (nguyên ủy, bám tận, thần kinh, động tác), bảng so sánh cặp dễ nhầm (`study-compare.json`) và tự phân biệt.
4. **Lặp lại ngắt quãng & đánh giá**: `studyMemory.js` (`REVIEW_DAYS = [1, 3, 7, 14, 30]`), Bản đồ trí nhớ 3D, `studyExam.js` (lập lịch ôn thi động), `studyMock.js` (thi thử có đếm ngược), sổ tay câu sai và `studyStats.js`.
5. **Vận dụng lâm sàng & suy luận**: `Ca trực hôm nay` (OSCE mini kèm tổn thương 3D minh hoạ) và *Mèo bác sĩ* dẫn dắt tư duy theo lối Socratic.

## Đọc ngữ cảnh bắt buộc trước khi sửa

Trước khi chỉnh code hoặc dữ liệu, đọc đúng tài liệu của khu vực liên quan:

- Quy chuẩn dự án: [GEMINI.md](../../../GEMINI.md)
- Luồng Study & Ca trực: [docs/context/study.md](../../../docs/context/study.md)
- `state`, khóa `qlv_*`, đồng bộ tiến độ: [docs/context/data.md](../../../docs/context/data.md)
- *Mèo bác sĩ*: [docs/context/doctor-cat.md](../../../docs/context/doctor-cat.md)

Tài liệu tham chiếu cục bộ của skill (chỉ đọc phần cần dùng):

- Khung sư phạm & rubric câu hỏi Y khoa: [./references/pedagogy-framework.md](./references/pedagogy-framework.md)
- Lược đồ dữ liệu & ràng buộc tự động: [./references/data-contracts.md](./references/data-contracts.md)
- Mẫu JSON sẵn dùng khi soạn nội dung: [./references/authoring-templates.md](./references/authoring-templates.md)

## Quy trình thực hiện theo loại tác vụ

### 1. Thiết kế / nâng cấp chuỗi học tập hoặc thuật toán ôn tập

Áp dụng cho `study.js`, `studyMemory.js`, `studyExam.js`, `studyMock.js`, `studyStats.js`, `studyCards.js`, `shift.js`, `shiftLog.js`.

1. Đọc [./references/pedagogy-framework.md](./references/pedagogy-framework.md) để giữ tính liên kết giữa 5 pha học tập và chống học vẹt / "vững giả".
2. Tách toàn bộ phép tính thành hàm thuần (không đụng DOM hoặc `localStorage`) để `node:test` kiểm thử trực tiếp.
3. Nếu thêm hoặc đổi khóa tiến độ `qlv_*`: cập nhật đồng bộ `KEYS`, `collect()`, `save()` trong `frontend/js/progressSync.js` và quy tắc hợp nhất **idempotent** trong `backend/progressRules.js` cùng `backend/test/progressRules.test.js`.
4. Nếu thêm module JS hoặc tệp `frontend/data/study-*.json` mới: cập nhật danh sách `modulepreload` và mảng preload trong `frontend/index.html` (được `studyData.test.js` kiểm tra).

### 2. Soạn bài học, câu hỏi, thẻ cơ/khớp, cặp dễ nhầm

Áp dụng cho `study-roadmap.json`, `study-departments.json`, `study-mesh-map.json`, `study-compare.json`, `study-muscles.json`, `study-joints.json`.

1. Đọc [./references/data-contracts.md](./references/data-contracts.md) và lấy mẫu từ [./references/authoring-templates.md](./references/authoring-templates.md).
2. Kiểm tra tên mesh có thật trong `frontend/js/anatomyVi.js` và trong `frontend/models/*.glb` đúng giới tính.
3. Trích nguồn sách bằng khóa trong `books` và **số trang in** (`source.page`). Bài chưa có giảng viên duyệt phải gắn `"review": true` kèm `source` cho cả bài và từng câu hỏi.
4. **Chỉ nối thêm (append)** vào `moreQuiz` để không lệch `qid` đã lưu trong `qlv_study_seen` và `qlv_study_wrong`.
5. Luôn đồng bộ bộ 3 file: `study-roadmap.json` ↔ `study-departments.json` ↔ `study-mesh-map.json`.

### 3. Soạn Ca trực hôm nay & Tổn thương minh hoạ

Áp dụng cho `shift-cases.json` và `case-lesions.json`.

1. Đọc mục Ca trực & Tổn thương trong [./references/data-contracts.md](./references/data-contracts.md) và [./references/authoring-templates.md](./references/authoring-templates.md).
2. Bảo đảm `sex` (`male`/`female`) khớp tiền tố `patient` (`Nữ,` → `female`), đủ đúng 3 câu hỏi, và độ dài đáp án đúng ≤ 1.6× đáp án nhiễu dài nhất.
3. Thêm đúng 1 mục tương ứng vào `case-lesions.json` (tập khóa phải khớp 1-1 với `shift-cases.json`). Không dùng `—` hoặc `→` trong `title`/`note`, và luôn giữ nhãn **"Hình minh hoạ, cần giảng viên duyệt"** cạnh phần hiển thị tổn thương.

### 4. Nâng cấp Mèo bác sĩ theo hướng Socratic

Áp dụng cho `backend/chatRules.js`, `frontend/js/companionChat.js`, `frontend/js/companionLookup.js`.

1. Dẫn dắt bằng câu hỏi gợi mở, gợi ý bước kế tiếp (xem mô hình 3D, đặt cạnh nhau, kiểm tra nhanh 3 câu, tạo quiz) thay vì chỉ trả đáp án một chiều.
2. **Không bao giờ tiết lộ đáp án** khi người học đang làm câu hỏi chưa trả lời, thẻ chưa lật, bài thi thử hoặc quiz đang chạy (`chatContext()` phải rỗng trong các trạng thái này).
3. Nguồn sách và số trang do máy chủ gắn từ đoạn trích tìm được, không để mô hình tự bịa.
4. Giữ cảnh báo **115** ngay lập tức cho tình huống cấp cứu (`urgentIn()`), không chẩn đoán hoặc kê đơn thật.

## Ràng buộc bất di bất dịch của MedFai

- **UI đã đóng băng** (`GEMINI.md` 0.0 & 0.8): không đổi màu, font, cỡ chữ, khoảng cách, bo góc, bóng đổ, bố cục hay animation trừ khi Team Leader yêu cầu rõ.
- **Ngôn ngữ**: 100% tiếng Việt có dấu đầy đủ cho chuỗi hiển thị và thông báo lỗi (ngoại lệ duy nhất: `Guessing`, `Study`). Không dùng emoji trong nhãn UI.
- **Tương thích Safari**: không dùng regex lookbehind (`(?<=`, `(?<!`) trong `frontend/` (được `staticFiles.test.js` kiểm tra).
- **Phụ thuộc**: không thêm npm package mới khi chưa có duyệt của Team Leader.
- **Đồng bộ tài liệu** (rule 0.6): cập nhật `docs/context/*.md` và `README.md` trong cùng lần sửa nếu thay đổi tính năng, cấu trúc file, dữ liệu, API hoặc biến môi trường.

## Cổng kiểm định bắt buộc (Verification Gate)

Sau mọi thay đổi liên quan tới chuỗi học tập, chạy trên PowerShell từ thư mục gốc dự án:

```powershell
cd backend; npm test
```

Xác nhận toàn bộ các bộ test liên quan đều đạt (`0 fail`), đặc biệt:

- `studyData.test.js`, `shiftData.test.js`, `lesions.test.js`
- `studyMemory.test.js`, `studyExam.test.js`, `studyMock.test.js`, `studyCards.test.js`, `studySearch.test.js`, `studyStats.test.js`
- `companionLookup.test.js`, `progressRules.test.js`, `staticFiles.test.js`

Khi thay đổi luồng tương tác màn hình `study`, `shift`, mô hình 3D hoặc giao diện điện thoại (375px), chạy thêm:

```powershell
cd e2e; npm test
```
