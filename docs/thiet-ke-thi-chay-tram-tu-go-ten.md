# Thiết kế chuyên sâu: Thi chạy trạm "Tự gõ tên" (OSPE Active Recall)

Tài liệu này mô tả thiết kế sư phạm, trải nghiệm người dùng, thuật toán so khớp đáp án và kiểm chứng kỹ thuật cho chế độ **Thi chạy trạm "Tự gõ tên"** (`style = 'recall'`) trong màn hình *Guessing → Bộ phận*. Thiết kế này được **đồng bộ 100%** với mã nguồn đã cài đặt ở Milestone M5 (`frontend/js/stationRules.js`, `frontend/js/stationGame.js`, `frontend/js/partGame.js`, `frontend/js/guessing.js`, `backend/test/guessData.test.js`).

---

## 1. Động lực sư phạm và sự khác biệt với chế độ "Chọn 4 tên"

| Tiêu chí | Chọn 4 tên (`style = 'choice'`, mặc định) | Tự gõ tên (`style = 'recall'`) |
|---|---|---|
| **Mục tiêu luyện tập** | Làm quen nhận diện cấu trúc trên 3D; tránh đoán mò nhờ 3 phương án nhiễu gần vị trí nhất (`stationChoices()`). | Mô phỏng sát kỳ thi chạy trạm thực tế (OSPE/Spotter) tại các trường Y: đứng trước xác/mô hình chỉ có kim hoặc vùng đánh dấu, **tự hồi tưởng tên** không có A/B/C/D để loại trừ. |
| **Luật thời gian** | 40 giây / trạm (`STATION_SECONDS = 40`), 10 trạm/lượt, hết giờ tự chuyển trạm, không quay lại. | Giữ nguyên 40 giây/trạm, 10 trạm/lượt, hết giờ tự lưu nội dung đang gõ (`current().choice.trim()`) rồi sang trạm kế tiếp. |
| **Phản hồi khi thi** | Ẩn đúng/sai tới khi nộp bài ở trạm 10. | Giữ nguyên nguyên tắc ẩn kết quả tới cuối lượt để không ảnh hưởng tâm lý các trạm sau. |
| **Điểm số & Lưu trữ** | 100 điểm/trạm đúng; lưu kỷ lục vào `qlv_guess_best['tram-<setId>']`. | 100 điểm/trạm đúng; tách bảng kỷ lục riêng `qlv_guess_best['tram-go-<setId>']` để không trộn điểm giữa hai độ khó khác nhau. |
| **Liên thông Study SRS** | Trạm sai ghi `recordOutsideAnswer(lessonId, false)` vào `qlv_study_review`. | Trạm sai ghi `recordOutsideAnswer(lessonId, false)` vào `qlv_study_review`, đẩy bài liên quan về trạng thái `due` đỏ trên Bản đồ trí nhớ 3D. |

---

## 2. Trải nghiệm người dùng và tuân thủ đóng băng giao diện (`GEMINI.md` 0.8)

### 2.1. Chọn kiểu thi & Bảo toàn luồng E2E mặc định
- Ở cột bên (`#part-side`) trong `partGame.js`: khi radio `part-mode` đang ở `"Thi chạy trạm"` (`station`), hiển thị thêm nhóm chọn thứ hai dùng nguyên lớp `.kb-modes.part-modes` (`role="radiogroup"` với `name="station-style"`):
  - **`Chọn 4 tên`** (`value="choice"`, **mặc định** để mọi luồng cũ và E2E `mo-hinh-3d.spec.js` tiếp tục chạy y nguyên).
  - **`Tự gõ tên`** (`value="recall"`).
- Gợi ý mô tả phía dưới tự động đổi theo `STATION_STYLES[stationStyle].hint(data.roundSize)` qua lớp `.hint` sẵn có.

### 2.2. Khung nhập liệu khi đang thi (`#part-prompt` trong `stationGame.js`)
- Khi `exam.style === 'recall'`, **không** dựng nhóm nút `.station-options` A/B/C/D; thay vào đó dựng biểu mẫu tối giản tái sử dụng lớp `.stack`, `<input>` toàn cục và `.btn.btn-primary.btn-small`:
  ```html
  <form id="station-recall-form" class="stack">
    <input id="station-recall-input" type="text"
           autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"
           placeholder="Gõ tên cấu trúc (có hoặc không dấu)..."
           aria-label="Tên cấu trúc" value="...">
    <div class="guess-actions">
      <button type="submit" class="btn btn-primary btn-small">Xác nhận trạm</button>
    </div>
  </form>
  ```
- Thuộc tính `autocomplete="off"`, `autocorrect="off"`, `autocapitalize="off"`, `spellcheck="false"` ngăn trình duyệt/bàn phím điện thoại tự gợi ý từ tiếng Việt hoặc lưu lịch sử ô nhập từ trạm trước.
- Gõ chữ (`onInput`) tự cập nhật nhãn nút `#station-next` giữa `"Bỏ qua trạm này"` và `"Trạm tiếp theo"` (hoặc `"Nộp bài"` ở trạm cuối) và gọi `host.stage.remember()` để lưu nháp. Nhấn Enter hoặc nút `"Xác nhận trạm"` kích hoạt `submit` được ủy quyền ở `#part-prompt` về `station.onSubmit()`.
- Không thêm tệp CSS mới và không chỉnh `frontend/style.css`.

### 2.3. Khôi phục sau F5 / Reload trên điện thoại (`qlv_guess_now`)
- `stationGame.snapshot()` lưu `style`, danh sách `items` kèm `answer`, `aliases` (tên tiếng Anh `enName` bỏ `(Left)/(Right)` và alias bổ sung từ câu hỏi) và `choice` đã gõ dở.
- `partGame.applyRecall()` khôi phục lại cả `stationStyle` và gọi `station.restore(...)` ngay cả khi mô hình 3D đang tải nền, đồng hồ tiếp tục đếm khi `onModelReady()` kích hoạt `station.resume()`.

---

## 3. Thuật toán so khớp đáp án (`frontend/js/stationRules.js`)

Thuật toán được cài đặt hoàn toàn bằng hàm thuần trong `stationRules.js`, **không dùng regex lookbehind** (`(?<=`, `(?<!`) để bảo đảm tương thích với Safari iOS < 16.4 (được kiểm tra bởi `staticFiles.test.js`).

### 3.1. Chuỗi biến đổi chuẩn hoá (`normalizeStationAnswer(raw)`)

```text
  Chuỗi người học gõ (raw)
        │
        ▼  1. oldToneMarks() + gộp khoảng trắng
  "bap tay trai" / "tuyến tuỵ" / "đ.m. quay"
        │
        ▼  2. extractSide() — Tách hậu tố bên (trái)/(phải) TRƯỚC familiarName()
        │     Vì familiarName() tra từ điển toàn cụm ("bắp tay", không có "bắp tay trái")
        ▼
  text = "bap tay", side = "trai"
        │
        ▼  3. familiarName(text) -> normalizeSearchText(...) (anatomyVi.js)
        │     Đưa "đ" -> "d", bỏ dấu thanh, đồng bộ SYNONYMS ("bao tử" -> "da day", "khớp hông" -> "khop hang")
        ▼
  "bap tay" -> "co nhi dau canh tay"
        │
        ▼  4. Chuẩn hoá dấu chấm viết tắt ("đ.m." -> "dm"), dấu "&" -> "va", dấu câu -> khoảng trắng
        │     Mở rộng cụm số ("2 la" -> "hai la", "3 la" -> "ba la", "c1" -> "dot doi", "c2" -> "dot truc")
        ▼
  "dot doi" / "van hai la"
        │
        ▼  5. Ánh xạ từ khóa viết tắt từng từ (ABBREV)
        │     dm -> dong mach | tm -> tinh mach | tk -> than kinh | dc -> day chang
        │     acl -> day chang cheo truoc | pcl -> day chang cheo sau
        │     mcl -> day chang ben chay   | lcl -> day chang ben mac
        ▼
  Chuỗi chuẩn cuối cùng để so khớp
```

Lưu ý chi tiết kỹ thuật:
- **Kiểm tra mâu thuẫn bên (`extractSide`):** Nếu người học gõ rõ bên (`trái` hoặc `phải`) mà khác với bên ghi trong `expectedName` (ví dụ gõ `"bap tay phai"` cho `"Cơ nhị đầu cánh tay (trái)"`), hệ thống trả `false` ngay. Nếu người học bỏ qua bên (chỉ gõ `"bap tay"` hoặc `"Cơ nhị đầu cánh tay"`), vẫn chấp nhận khi cụm tên cấu trúc khớp.
- **Tránh thay nhầm `"C1"`/`"C2"` khi đã viết đầy đủ:** Chỉ chuyển `c1` → `dot doi`, `c2` → `dot truc` khi chuỗi chưa chứa sẵn `dot doi` / `dot truc` (tránh lặp chữ khi đáp án gốc là `"Đốt đội (C1)"`).

### 3.2. Mở rộng biến thể đích & quy tắc chấm (`matchStationTyped`)

Với mỗi `expectedName` và danh sách `extraNames` (`item.aliases`, gồm `enName` bỏ `(Left)/(Right)`):
1. **`candidateForms(name)`** tách thêm các dạng hợp lệ của đáp án:
   - Nguyên văn (`"Đại tràng (ruột già)"`, `"Đốt đội (C1)"`).
   - Bỏ chú thích trong ngoặc (`"Đại tràng"`, `"Đốt đội"`).
   - Bỏ đuôi `"và các nhánh"` / `"and branches"` / `"and tributaries"` (`"Tĩnh mạch cửa"` khớp với `"Tĩnh mạch cửa và các nhánh"`).
   - Tách hai vế phân cách bằng `" / "` nếu có.
2. **Từ chối ngay đầu vào rỗng hoặc quá chung chung (`GENERIC_WORDS`):**
   - Các chuỗi chỉ gồm 1 khái niệm loại cấu trúc như `'co'`, `'xuong'`, `'mach'`, `'dong mach'`, `'tinh mach'`, `'than kinh'`, `'day chang'`, `'khop'`, `'sun'`, `'nhom co'` luôn bị đánh sai (`false`).
3. **Khớp trực tiếp hoặc lược tiền tố `"cơ "`:**
   - Nếu `targets.has(typedNorm)` → `true`.
   - Nếu chuỗi đã chuẩn hoá có **từ 2 từ trở lên**, chưa bắt đầu bằng `"co "`, và `targets.has("co " + typedNorm)` → `true` (ví dụ `"nhị đầu cánh tay"` khớp `"Cơ nhị đầu cánh tay"`, `"ức đòn chũm"` khớp `"Cơ ức đòn chũm"`).
   - Nếu chỉ còn **1 từ** sau `"cơ "` (ví dụ `"may"` đối với `"Cơ may"`, `"cắn"` đối với `"Cơ cắn"`) → **từ chối** (`false`) để tránh đoán trúng ngẫu nhiên bằng một từ đơn ngắn.

---

## 4. Phản hồi sau thi, liên thông Study SRS và Mèo bác sĩ

### 4.1. Phản hồi từng trạm khi nộp bài (`done === true`)
- Với trạm làm đúng: hiển thị xanh `.feedback.good` với nội dung `Đúng: <Tên chuẩn>.` kèm `item.q.explain`.
- Với trạm làm sai hoặc bỏ trống: hiển thị đỏ `.feedback.bad` phân biệt rành mạch động từ theo chế độ:
  - Khi `style === 'recall'`: `Đáp án: <Tên chuẩn>. Bạn đã gõ: <nội dung>.` hoặc `Bạn chưa gõ đáp án.`
  - Khi `style === 'choice'`: `Đáp án: <Tên chuẩn>. Bạn đã chọn: <nội dung>.` hoặc `Bạn chưa chọn đáp án.`
- Danh sách bên phải (`#part-side`) mở khóa bấm xem lại từng trạm (`1..10`) kèm xoay camera về đúng cấu trúc hoặc điểm mốc `spot` trên mô hình 3D.

### 4.2. Liên thông Guessing → `qlv_study_review` & `askedAbout()` cho Mèo bác sĩ
- Trong `guessing.js`: `loadLessonMap()` nạp bất đồng bộ `/data/study-mesh-map.json`, `/data/part-lessons.json` và `/data/study-muscles.json` và dựng `resolveLesson = buildLessonResolver(...)`. Hàm này tra theo thứ tự ưu tiên:
  1. Khóa mesh trực tiếp hoặc dạng bỏ `_l`/`_r` trong `study-mesh-map.json` (nếu nhiều bài cùng chứa mesh đó, chọn bài có **ít mesh nhất** — tức bài chuyên sâu nhất thay vì bài tổng quan).
  2. Bảng `part-lessons.json` cho những cấu trúc thuộc bài thông qua nhóm cha.
  3. `groupKey` của `viewer.info(key)` và nhóm `muscles[base].group` trong `study-muscles.json`.
- Khi `stationGame.finish()` chạy, với mỗi trạm `!isRight(item)`, hệ thống gọi `host.stage.lessonOf(item.q.keys)` → nếu ra `lessonId` hợp lệ, gọi `recordOutsideAnswer(lessonId, false)` để đưa bài học tương ứng về trạng thái `due` đỏ trên Bản đồ trí nhớ 3D của Study.
- Khi bấm `"Hỏi mèo bác sĩ"` ở cuối lượt thi, `stationGame.chatContext()` gom tối đa 5 trạm sai qua `askedAbout()` (`stationRules.js`), truyền rõ `picked` là chuỗi sinh viên đã gõ sai để Mèo bác sĩ đối chiếu và nhắc điểm dễ nhầm.

---

## 5. Tiêu chí kiểm chứng tự động và kiểm thử trình duyệt

1. **Kiểm thử hàm thuần (`backend/test/guessData.test.js`):**
   - `buildLessonResolver` ánh xạ **100%** (193/193 câu *Đoán bộ phận* và 12/12 ca *Đoán bệnh*) về các `lessonId` tồn tại thật trong `study-roadmap.json`.
   - `normalizeStationAnswer` và `matchStationTyped` đạt 100% các nhóm tình huống: có dấu, không dấu, `đ`→`d`, dấu thanh kiểu cũ (`tuỵ`/`tụy`), viết tắt (`đm`, `tm`, `tk`, `dc`, `đ.m.`, `ACL`, `PCL`, `MCL`, `LCL`, `2 lá`, `3 lá`, `C1`, `C2`), tên quen gọi (`bắp tay`, `xương quai xanh`, `bao tử`, `khớp hông`, `tk phế vị`), tách bên `(trái)`/`(phải)` trước `familiarName()`, `extraNames` tiếng Anh, bỏ `"cơ "` khi còn ≥ 2 từ (và từ chối khi chỉ còn 1 từ như `"may"`, `"cắn"`), dạng ngoặc / nhánh (`Đại tràng (ruột già)`, `... và các nhánh`), và từ chối chuỗi rỗng / từ chung chung / đáp án sai.
2. **Kiểm thử tương thích Safari & đóng băng UI (`backend/test/staticFiles.test.js`):**
   - Toàn bộ tệp `frontend/js/*.js` (bao gồm `stationRules.js`, `stationGame.js`, `partGame.js`) không chứa regex lookbehind `(?<=` / `(?<!`.
3. **Kiểm thử E2E đề xuất (`e2e/tests/mo-hinh-3d.spec.js`):**
   - Chế độ mặc định `"Chọn 4 tên"` chạy thông suốt toàn bộ các kịch bản cũ.
   - Chuyển sang `"Tự gõ tên"`, kiểm tra `.station-options` không được dựng, `#station-recall-input` nhận phím và Enter nộp trạm, F5 giữa lượt khôi phục đúng `style = 'recall'` và các trạm đã làm, nộp bài lưu điểm dưới `qlv_guess_best['tram-go-...']` và trạm sai đẩy bài sang `qlv_study_review`.
