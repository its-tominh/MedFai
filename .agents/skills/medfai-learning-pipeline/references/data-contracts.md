# Lược đồ dữ liệu & ràng buộc tự động

Toàn bộ ràng buộc dưới đây được kiểm tra tự động bởi `backend/test/studyData.test.js`, `backend/test/shiftData.test.js`, `backend/test/lesions.test.js` và `backend/test/companionLookup.test.js`.

## 1. Hằng số dùng chung

- **`SYSTEM_ORDER`** (`frontend/js/anatomyVi.js`):
  `["skin", "muscles", "skeleton", "organs", "vessels", "nerves", "joints"]`
- **`levels`** (`study-roadmap.json`):
  `"co-ban"` (Cơ bản) · `"trung-cap"` (Trung cấp) · `"nang-cao"` (Nâng cao)
- **`books`** (`study-roadmap.json`):
  - `"gy"`: Giản yếu giải phẫu người
  - `"t1"`: Bài giảng Giải phẫu học, Tập 1
  - `"t2"`: Bài giảng Giải phẫu học, Tập 2
  - `"cc"`: Giáo trình cấp cứu thông thường
  - `"hn"`: Giải phẫu người, Đại học Y Hà Nội
  - `"fa"`: First Aid for the USMLE Step 1 2021
  - `"ox"`: Oxford Handbook of Clinical Medicine, 10th edition
- **`view`**: `"front" | "back" | "left" | "right"`
- **`sex`**: `"male" | "female"`

## 2. `frontend/data/study-roadmap.json`

Gồm `levels`, `books`, `stages`. Mỗi `stage` là một bài tổng quan (có thêm `short`) và chứa mảng `topics` là các bài con.

- `id`: duy nhất trên toàn bộ bài (`stages` + `topics`), khớp `/^[a-z0-9-]+$/`.
- Trường văn bản bắt buộc không rỗng: `title`, `latin`, `level`, `overview`, `location`, `function`, `clinical`.
- `landmarks`: mảng ≥ 1 chuỗi không rỗng.
- `keywords`: nên có đầy đủ tên thường gọi, bệnh lý liên quan và tên tiếng Anh (phục vụ `studySearch.js`).
- `practice` (tuỳ chọn): phải trùng `set.id` có thật trong `frontend/data/guess-parts.json`.
- **Câu hỏi** (`quiz`, `clinicalQuiz`, `moreQuiz`):
  - Mỗi bài có ít nhất **5 câu** tổng cộng.
  - Nội dung `question` là **duy nhất trên toàn bộ file**.
  - Mỗi câu cần `question`, `explain`, mảng `options` không trùng lặp, `answer` là số nguyên hợp lệ (`options[answer]` tồn tại).
  - **Quy tắc bất biến**: chỉ **append** câu mới vào cuối `moreQuiz`, không xoá/đảo thứ tự vì `qid` lưu trong `qlv_study_seen` và `qlv_study_wrong` là chỉ số mảng.
- **Nguồn sách**:
  - `quiz.source`: `book` thuộc `books`, `page` là **số nguyên** (trang in).
  - Nếu bài có `"review": true`:
    - Bài phải có `source: { book, page }` với `book` thuộc `books` và `page` khớp `/^\d+(–\d+)?$/` (dấu gạch en-dash `–`, không dùng `-`).
    - **Mọi** câu hỏi trong bài đó đều phải có `source`.

## 3. `frontend/data/study-departments.json`

- `blocks[].departments[]`: mỗi khoa có `id` duy nhất, `title`, `about` không rỗng, mảng `lessons` không rỗng và không trùng lặp trong cùng khoa.
- Mọi `lessonId` trong `lessons` phải tồn tại trong `study-roadmap.json`.
- **Phủ 100%**: mọi bài trong `study-roadmap.json` phải nằm trong ít nhất 1 khoa (một bài có thể nằm ở nhiều khoa, tiến độ được dùng chung).

## 4. `frontend/data/study-mesh-map.json`

- Tập khóa của `nodes` phải trùng **1-1** với tập `id` bài học trong `study-roadmap.json`.
- `layers`: mảng ≥ 1 lớp thuộc `SYSTEM_ORDER`.
- `view`: `"front" | "back" | "left" | "right"`.
- `sex` (tuỳ chọn): `"male" | "female"`. Nếu không ghi, test kiểm trên mô hình `male`.
- `meshes`: từng khóa phải có trong `PART_VI` hoặc `DETAIL_VI` (sau khi bỏ hậu tố `_l`/`_r`) **và** có node thật trong `body-<sex>.glb` hoặc `more-<sex>.glb`.
- **Phủ 100% `PART_VI`**: mọi khóa trong `PART_VI` phải xuất hiện trong ít nhất 1 bài, đảm bảo bấm bất kỳ bộ phận nào trên mô hình 3D cũng mở được bài.

## 5. `frontend/data/study-compare.json`

- Mảng các cặp dễ nhầm, mỗi mục có `id` duy nhất.
- `lessons`: ≥ 1 `lessonId` có thật trong `study-roadmap.json`.
- `layers`: tất cả thuộc `SYSTEM_ORDER`.
- `tip`: chuỗi không rỗng.
- `rows`: ≥ 3 hàng; mỗi hàng có `label`, `a`, `b` không rỗng và `a !== b`.
- `a.meshes`, `b.meshes`: từng khóa phải có node thật (hoặc `<key>_l`) trong `body-male-lite.glb` hoặc `more-male-lite.glb`.
- `source` (tuỳ chọn): `book` thuộc `books`, `page` khớp `/^\d+(, \d+)*$/`.

## 6. `frontend/data/study-muscles.json`

- Mỗi khóa phải tồn tại trong `MUSCLE_VI` hoặc `PART_VI` (`<key>` hoặc `<key>_l`).
- Đủ các trường không rỗng: `group`, `origin`, `insertion`, `nerve`, `action`.
- `group` (hoặc `<group>_l`) phải nằm trong `meshes` của ít nhất 1 bài trong `study-mesh-map.json`.
- `marksOf(field, value)` trong `studyQuestions.js` phải nhận diện được ≥ 1 mốc cho cả `origin`, `insertion`, `nerve`; mỗi câu hỏi tự sinh phải tạo được đúng 4 lựa chọn khác nhau mà đáp án nhiễu không trùng mốc với đáp án đúng.

## 7. `frontend/data/study-joints.json`

- Mỗi khóa phải có trong `more-male-lite.glb` (`<key>` hoặc `<key>_l`).
- `place` không rỗng; `role` không được là chuỗi rỗng `""` (có thể bỏ qua nếu không có).
- Bắt buộc `source: { book, page }` với `book` thuộc `books` và `page` là số nguyên. Chỉ ghi đúng điều trang sách nêu.

## 8. `frontend/data/shift-cases.json`

- Mỗi ca có `id` duy nhất; `disease`, `patient`, `teaser` không rỗng; `story` ≥ 1 đoạn không rỗng.
- `sex` bắt buộc khớp `patient`: bắt đầu bằng `"Nữ,"` thì `"female"`, còn lại `"male"`.
- `lesson`: phải có thật trong `study-roadmap.json`.
- `questions`: đúng **3 câu**; mỗi câu có `question`, `explain`, `lesson` có thật, đúng **4** `options` khác nhau, `answer` hợp lệ, và **`options[answer].length <= longestDistractor * 1.6`**.
- `target`:
  - Đủ `ask`, `hint`, `why`, `view` hợp lệ; các lớp trong `solid` và khóa của `ghost` thuộc `SYSTEM_ORDER`.
  - Mọi khóa trong `keys`, `frame`, `extra` phải có mặt trong **cả bản thường lẫn `-lite.glb`** của đúng giới tính.
  - Nếu `keys.length > 1`, bắt buộc có `answer` (tên hiển thị chung).
  - Nếu `solid` rỗng, mọi khóa trong `keys` phải có trong `extra` (hoặc là con trực tiếp của một node trong `extra`).

## 9. `frontend/data/case-lesions.json`

- Tập khóa phải khớp **1-1** với `shift-cases.json` (và phủ toàn bộ `guess-cases.json`).
- `title`, `note` không rỗng; `note` phải kết thúc bằng dấu `.`; **không chứa** `—` hoặc `→` trong `title + note`.
- `layers`: chỉ có ở các ca cũng nằm trong `guess-cases.json`, và mỗi lớp phải trùng ít nhất 1 `clue.layer` của ca đó.
- `show`: mảng ≥ 1 khóa; `camera.mm > 0`; `camera.view` là vector 3 phần tử khác 0.
- `shapes.length + (masses?.length || 0) > 0`; màu viết đúng dạng `#rrggbb` thường (6 chữ số hex).
- Mọi khóa trong `show`, `camera.of`, `shapes[].key`, `shapes[].effects[].of`, `masses[].of` phải có mặt trong cả bản thường lẫn `-lite.glb` của đúng giới tính.

## 10. Đồng bộ tải trước & tiến độ người học

- **`frontend/index.html`**: `studyData.test.js` kiểm tra danh sách `modulepreload` khớp đồ thị import tĩnh của `app.js`, mảng nạp sau khớp `loadAppScreens()`, và mảng preload `'study-...'` khớp với `study.js`.
- **Đồng bộ tài khoản** (`frontend/js/progressSync.js` + `backend/progressRules.js`): khi thêm khóa tiến độ `qlv_*`, phải cập nhật `KEYS`, `collect()`, `save()` và quy tắc hợp nhất **idempotent**, rồi bổ sung kiểm thử trong `backend/test/progressRules.test.js`.
- **Cơ sở dữ liệu**: kiểm tra bảng `study_progress` / `activity_progress` (`study_extra`) trước khi ghi kiểu dữ liệu mới; mọi thay đổi `backend/sql/schema.sql` phải dùng câu lệnh chạy lại được (`IF NOT EXISTS`).
