# Thiết kế chuyên sâu: Ca trực vignette Y4–Y6 (Mở rộng `Ca trực hôm nay`)

Tài liệu này đặc tả thiết kế sư phạm, cấu trúc dữ liệu, luồng tương tác và tiêu chí kiểm chứng cho **Ca trực vignette Y4–Y6** (mở rộng trên nền màn hình `shift` — *Ca trực hôm nay*, `#ca-truc`), giúp MedFai chuyển dịch từ công cụ ôn giải phẫu Y1–Y2 sang trợ lý thực hành đi tua lâm sàng và ôn thi tốt nghiệp/Bác sĩ nội trú cho sinh viên Y4–Y6.

> **Nguyên tắc thiết kế:** Bảo toàn tính tương thích ngược 100% với 20 ca trực hiện có trong `frontend/data/shift-cases.json`, giữ nguyên nguyên tắc đóng băng giao diện (`GEMINI.md` 0.0, 0.7, 0.8), và gắn nhãn minh bạch học thuật tới khi giảng viên/bác sĩ thẩm định.

---

## 1. Cơ sở sư phạm: Bắc cầu Tiền lâm sàng Y1–Y3 sang Lâm sàng Y4–Y6

### 1.1. Điểm nghẽn của phiên bản hiện tại
- `study-departments.json` đã phân 15 khoa bệnh viện, nhưng bên trong vẫn là 74 bài Giải phẫu đại thể.
- `shift-cases.json` hiện có 20 ca (13 nam, 7 nữ), mỗi ca chỉ gồm 1 bệnh án ngắn (`story[]`) → 1 bước định vị 3D → 3 câu MCQ độc lập (`questions[]`), chưa có khoa **Nhi khoa**, thiếu mảng **Sản phụ khoa cấp cứu** (thai ngoài tử cung, tiền sản giật, băng huyết sau sinh), **Hồi sức/Nhiễm** (sốc nhiễm khuẩn, sốt xuất huyết Dengue) và **Dược lâm sàng** (chỉnh liều, tương tác thuốc, xử trí phản vệ).
- Sinh viên Y4–Y6 khi đi trực không chỉ trả lời "cấu trúc nào hỏng", mà phải đi qua chuỗi lập luận lâm sàng liên hoàn:
  1. **Đánh giá ban đầu & Sinh hiệu:** nhận diện bệnh nhân nguy kịch (ABCDE, thang điểm cảnh báo).
  2. **Đề xuất & Đọc cận lâm sàng:** chọn xét nghiệm/chẩn đoán hình ảnh phù hợp và đọc các thông số cốt lõi (khí máu động mạch, điện giải đồ, men tim, ECG, mô tả X-quang/CT chuẩn).
  3. **Định khu giải phẫu bệnh học trên 3D:** đối chiếu cơ quan/mạch/thần kinh đích và tổn thương minh hoạ.
  4. **Xử trí ban đầu & Tránh bẫy đi trực:** xử trí cấp cứu tuyến đầu, chống chỉ định thuốc và bẫy thường gặp khi gọi tua trực trên.

### 1.2. Phân tầng ca bệnh theo giai đoạn học (`tier`)
- **`preclinical` (Y1–Y3, mặc định cho 20 ca hiện tại):** Trọng tâm định khu giải phẫu lâm sàng (ví dụ: viêm ruột thừa điểm McBurney, nhồi máu cơ tim cấp và nhánh vành, tràn khí màng phổi).
- **`clinical` (Y4–Y6 — Ca trực vignette):** Ca bệnh liên hoàn nhiều bước theo khoa đi tua (**Nội**, **Ngoại**, **Sản**, **Nhi**, **Cấp cứu**, **Dược lâm sàng**), thời lượng 6–8 phút/ca, vẫn giữ cấu trúc một màn hình tập trung `position: fixed` (`body.is-shift`) và luật chuỗi ngày không đổi.

---

## 2. Cấu trúc dữ liệu mở rộng tương thích ngược (`shift-cases.json` & `case-lesions.json`)

Mọi trường mới đều **tùy chọn** trên 20 ca cũ (`tier` mặc định `'preclinical'`), để `shift.js` và `shiftData.test.js` tiếp tục chạy bình thường trong suốt quá trình mở rộng dần từng khoa.

### 2.1. Lược đồ JSON mở rộng của `frontend/data/shift-cases.json`

```json
{
  "id": "thai-ngoai-tu-cung-vo",
  "tier": "clinical",
  "department": "san-phu",
  "review": true,
  "disease": "Thai ngoài tử cung vỡ",
  "patient": "Nữ, 27 tuổi, trễ kinh 6 tuần, đau bụng dưới đột ngột và choáng váng.",
  "sex": "female",
  "teaser": "Trễ kinh 6 tuần, đau bụng hạ vị dữ dội một bên kèm mạch nhanh, huyết áp tụt.",
  "vignette": {
    "vitals": {
      "pulse": "118 lần/phút",
      "bp": "85/55 mmHg",
      "rr": "22 lần/phút",
      "temp": "36,6 °C",
      "spo2": "97% (khí trời)"
    },
    "chiefComplaint": "Đau chói hố chậu phải, ngất thoáng qua khi đứng dậy.",
    "history": [
      "Kinh cuối cách đây 6 tuần, chưa khám thai.",
      "Da niêm nhợt, chi lạnh ẩm, bụng chướng nhẹ, phản ứng thành bụng vùng hạ vị.",
      "Thăm âm đạo: tử cung kích thước bình thường, túi cùng sau căng đau (tiếng kêu Douglas)."
    ],
    "labs": [
      { "name": "Quickstick / beta-hCG", "value": "Dương tính", "flag": "high" },
      { "name": "Hemoglobin (Hb)", "value": "82 g/L", "flag": "low" },
      { "name": "Nhóm máu", "value": "O Rh(+)", "flag": "normal" }
    ],
    "imaging": [
      {
        "kind": "ultrasound",
        "title": "Siêu âm ổ bụng tại giường (FAST)",
        "summary": "Buồng tử cung trống; khối hỗn hợp cạnh phần phụ phải và dịch tự do lượng nhiều ở túi cùng Douglas và khoang Morison."
      }
    ],
    "ecg": null
  },
  "story": [
    "Nữ 27 tuổi, trễ kinh 6 tuần, vào cấp cứu vì đau hạ vị dữ dội và choáng váng; mạch 118 l/ph, HA 85/55 mmHg.",
    "Siêu âm tại giường thấy buồng tử cung trống, dịch tự do lượng nhiều túi cùng Douglas; beta-hCG dương tính, Hb 82 g/L."
  ],
  "lesson": "sinh-duc-nu",
  "target": {
    "ask": "Cấu trúc giải phẫu nào thường làm tổ lạc chỗ nhất và vỡ gây xuất huyết nội?",
    "keys": ["uterine_tube_r"],
    "answer": "Vòi tử cung phải",
    "hint": "Ống dẫn nối sừng tử cung tới buồng trứng; đoạn bóng là nơi thường gặp nhất.",
    "why": "Thai làm tổ ở vòi tử cung phát triển làm căng và vỡ thành vòi, gây chảy máu ổ bụng cấp (túi cùng Douglas căng đau).",
    "view": "front",
    "frame": ["uterus", "uterine_tube_r", "ovary_r"],
    "solid": [],
    "ghost": { "skin": 0.14, "skeleton": 0.16, "organs": 0.12 },
    "extra": ["uterus", "uterine_tube_l", "uterine_tube_r", "ovary_l", "ovary_r", "bladder"]
  },
  "steps": [
    {
      "phase": "workup",
      "lesson": "sinh-duc-nu",
      "question": "Xử trí thăm dò ưu tiên ngay tại giường ở bệnh nhân nghi thai ngoài tử cung có huyết động không ổn định là gì?",
      "options": [
        "Siêu âm tại giường đánh giá dịch ổ bụng và làm beta-hCG nhanh",
        "Chụp CT ổ bụng có thuốc cản quang tĩnh mạch trước khi truyền dịch",
        "Hẹn tái khám ngoại trú sau 48 giờ để theo dõi động học beta-hCG",
        "Chụp cộng hưởng từ vùng chậu không cấp cứu"
      ],
      "answer": 0,
      "explain": "Bệnh nhân đang có dấu hiệu sốc mất máu (mạch nhanh, tụt HA): tuyệt đối không đưa đi chụp CT/MRI kéo dài mà ưu tiên hồi sức và siêu âm tại giường.",
      "trap": "Bẫy đi trực: trì hoãn phẫu thuật cầm máu để chờ chụp CT hoặc chờ kết quả định lượng beta-hCG sau 48 giờ.",
      "source": { "book": "cc", "page": 142 }
    },
    {
      "phase": "diagnosis",
      "lesson": "sinh-duc-nu",
      "question": "Nguồn máu chảy ồ ạt trong thai ngoài tử cung vỡ đến từ vòng nối động mạch nào quanh vòi tử cung?",
      "options": [
        "Nhánh động mạch tử cung nối với động mạch buồng trứng",
        "Động mạch thẹn trong nối với động mạch trực tràng giữa",
        "Động mạch thượng vị dưới nối với động mạch bịt",
        "Động mạch mạc treo tràng dưới nối với động mạch chậu trong"
      ],
      "answer": 0,
      "explain": "Vòi tử cung được cấp máu giàu bởi vòng nối giữa nhánh vòi của động mạch tử cung và động mạch buồng trứng nên vỡ gây xuất huyết nội nhanh.",
      "source": { "book": "t2", "page": 298 }
    },
    {
      "phase": "management",
      "lesson": "sinh-duc-nu",
      "question": "Trong lúc chờ phòng mổ cấp cứu, bước hồi sức ban đầu nào đúng nhất?",
      "options": [
        "Lập hai đường truyền tĩnh mạch lớn, truyền dịch tinh thể và dự trù máu khẩn",
        "Cho bệnh nhân uống nhiều nước ấm và tiêm thuốc giảm đau NSAID",
        "Đặt bệnh nhân ở tư thế Fowler cao đầu 60 độ",
        "Chọc dò túi cùng Douglas nhiều lần để tháo hết máu tụ"
      ],
      "answer": 0,
      "explain": "Cần hồi sức chống sốc giảm thể tích bằng hai đường truyền lớn, dự trù hồng cầu lắng nhóm phù hợp và báo phẫu thuật viên mổ cầm máu khẩn.",
      "trap": "Bẫy đi trực: dùng NSAID hoặc tư thế đầu cao ở bệnh nhân tụt huyết áp do mất máu cấp.",
      "source": { "book": "cc", "page": 144 }
    }
  ],
  "sources": [
    { "book": "t2", "page": 298 },
    { "book": "cc", "page": 142 }
  ]
}
```

### 2.2. Quy ước trường dữ liệu mới và tương thích với `case-lesions.json`
- **`department`:** Mã khoa khớp `study-departments.json` (`noi-tiet`, `tim-mach`, `ho-hap`, `tieu-hoa`, `than-kinh`, `ngoai-bung`, `chan-thuong`, `tiet-nieu`, `san-phu`, `cap-cuu`) và thêm mã `'nhi'` / `'duoc-lam-sang'` khi bổ sung tài liệu kho chung tương ứng.
- **`vignette`:** Khi có mặt trên ca `clinical`, `readView()` hiển thị gọn sinh hiệu (`vitals`), triệu chứng nổi bật và hộp cận lâm sàng (`labs` / `imaging` / `ecg`) dùng lại lớp `.chip`, `.study-clinical` và bảng chuẩn bị sẵn (không thay đổi CSS). Các trường `story[]` vẫn giữ làm tóm tắt chuẩn để tương thích ngược.
- **`steps[]` (3–5 bước chuẩn lâm sàng):** Thay hoặc mở rộng mảng `questions[]` (`workup` → `diagnosis` → `management`), mỗi phần tử bắt buộc có `lesson`, `question`, `options[4]` (đáp án đúng ≤ 1,6× phương án nhiễu dài nhất, không có phương án gộp), `answer`, `explain`, `source: { book, page }`, và tùy chọn `trap` (*Bẫy đi trực*).
- **`case-lesions.json`:** Mọi ca mới đều phải có một bản ghi tương ứng 1–1 trong `case-lesions.json` (`lesions.test.js` kiểm tra khóa khớp 100%, màu `#rrggbb`, không dùng `—`/`→` trong `title`/`note`, dựng được trên cả lưới `coarse: 1` và `coarse: 1.5`). Các ca *Dược lâm sàng* hoặc bệnh lý hệ thống không có tổn thương cục bộ trên mô hình dùng `window`/`stain` vùng cơ quan đích (ví dụ: co thắt phế quản trên `trachea` + `lung_*` trong phản vệ, hay hoại tử ống thận/gan trong ngộ độc paracetamol) kèm dòng `"Hình minh hoạ, cần giảng viên duyệt"`.

---

## 3. Luồng học và trải nghiệm runtime trên màn `#ca-truc`

### 3.1. Chu trình 4 chặng trong một ca Vignette (`run.step`)

```text
  [1. read: Tiếp nhận & Sinh hiệu]
        │  (Xem bệnh sử, sinh hiệu; bấm "Đánh giá cận lâm sàng" hoặc "Khám trên mô hình")
        ▼
  [2. workup: Cận lâm sàng & Phân biệt]  (chỉ hiện với ca có step phase === 'workup')
        │  (Chọn xét nghiệm ưu tiên / đọc kết quả labs, ECG, X-quang)
        ▼
  [3. locate: Định khu 3D & Tổn thương]
        │  (2 lần chạm/bấm trên mô hình 3D; sai lần 1 hiện gợi ý; xong bước này mới mở lesion)
        ▼
  [4. quiz (diagnosis -> management): Xử trí & Bẫy đi trực]
        │  (2–4 câu nối tiếp; câu sai hiển thị ngay `trap` và đưa vào `qlv_study_wrong` / `qlv_study_review`)
        ▼
  [openCelebration() -> done: Tổng kết ca trực & Chuyển Study / Mèo bác sĩ]
```

- **Bộ lọc tầng Y1–Y3 / Y4–Y6 trong thẻ Ca trực (`#shift-card`):** Mặc định `pickCase()` quay vòng lần lượt theo `counts` để mọi ca đều được gặp; người học có thể giữ nguyên luồng mặc định hoặc chọn nhanh bộ lọc tầng (`Tất cả | Tiền lâm sàng | Lâm sàng Y4–Y6`) lưu cục bộ trong `localStorage` mà không làm thay đổi bố cục thẻ đã đóng băng.
- **Không phụ thuộc tuyệt đối vào WebGL:** Giữ nguyên nguyên tắc hiện tại của `shift.js` — nếu WebGL hoặc tải `.glb` thất bại, bước `locate` chuyển `located = 'skipped'` không trừ điểm, sinh viên Y4–Y6 vẫn hoàn thành toàn bộ phần đọc sinh hiệu, cận lâm sàng và xử trí bình thường.
- **Khôi phục giữa chừng (`qlv_shift_run`):** Giữ cấu trúc `{ caseId, day, step, wrong, located, at, answers, spent }`, bổ sung lưu `workup` vào tiến trình `step` để F5 hay chuyển tab trên điện thoại không mất kết quả cận lâm sàng đã chọn.

### 3.2. Tái sử dụng hệ thống giao diện đóng băng
- Sinh hiệu (`vitals`) hiển thị bằng hàng `.chip` có sẵn (`Mạch 118 l/ph`, `HA 85/55 mmHg`, `SpO2 97%`).
- Thẻ `imaging` / `ecg` dùng khối `.study-clinical` hoặc `<details class="shift-recap">` có sẵn.
- Mục *Bẫy đi trực* (`trap`) nối trực tiếp trong `.feedback` sau khi chọn đáp án (`<small>...</small>`), giữ đúng chuẩn tương phản và kích thước chữ ≥ 12px.

---

## 4. Nguồn RAG lâm sàng, Mèo bác sĩ chống lộ đáp án và tích hợp tiến độ

### 4.1. Mở rộng kho tri thức chung (`shared`) & `bookPages.js` / `clinicalTerms.js`
1. **Kho tài liệu chung (`PINECONE_NAMESPACE--shared`):**
   - Bổ sung theo mô hình ghi chú tiếng Việt chuẩn hoá (tương tự *First Aid* / *Oxford Handbook*) cho các chuyên khoa thiếu trong `docs/gioi-han.md`: **Sản phụ khoa cấp cứu**, **Nhi khoa thường gặp**, **Hồi sức – Cấp cứu**, và **Dược lâm sàng thiết yếu** (phản vệ, chỉnh liều suy thận/gan, tương tác thuốc nguy hiểm).
   - Mọi tài liệu mới nạp vào kho chung đều phải đăng ký bảng ánh xạ số trang in trong `backend/bookPages.js` (`SHIFTS`), nếu là bản ghi chú do nhóm biên soạn theo sách gốc thì ghi `[1, 0]` để `printedPage()` gắn `printed: true`.
2. **Mở rộng từ đồng nghĩa lâm sàng (`backend/clinicalTerms.js`):**
   - Bổ sung cặp cụm từ lâm sàng → từ khóa giáo trình trong `CLINICAL` (ví dụ: `'thai ngoài tử cung' -> ['vòi tử cung', 'túi cùng trực tràng tử cung']`, `'sốt xuất huyết' -> ['thoát huyết tương', 'tiểu cầu']`, `'phản vệ' -> ['adrenalin', 'phù thanh quản']`, `'lồng ruột' -> ['van hồi manh tràng', 'hồi tràng']`).
3. **Đọc phim/ECG trong kho hình ảnh (`book_figures`):**
   - Tận dụng cơ chế `figureQuiz.js` hiện có (PNG xám 2 bit + nhãn tọa độ pixel) để nạp thêm hình sơ đồ điện tim (STEMI thành trước V1–V4, thành dưới DII–DIII–aVF, rung nhĩ) hoặc X-quang quy ước minh hoạ (tràn khí màng phổi, hơi tự do dưới hoành), luôn giữ dòng chú thích rõ hình minh hoạ phục vụ ôn tập.

### 4.2. Tích hợp Mèo bác sĩ (`companionChat.js`) — Nguyên tắc chống lộ đáp án
- **Trong khi đang ở bước `locate` (chưa trả lời) hoặc đang làm câu `workup`/`management` chưa chọn đáp án:** `shift.chatContext()` **bắt buộc trả `null`** (hoặc giữ nguyên cơ chế ẩn mèo bác sĩ khi `body.is-shift` đang bật, chỉ mở nút `"Hỏi mèo bác sĩ"` ở màn `done` hoặc sau khi câu hỏi đã có lời giải thích), tuyệt đối không để người học dùng khung chat để tra đáp án trước khi chọn.
- **Ở màn tổng kết `done`:** nút `"Hỏi mèo bác sĩ"` truyền ngữ cảnh gồm bệnh danh (`disease`), bước người học làm sai (`locate` hoặc câu `steps[i]`), bẫy đi trực (`trap`) và bài học liên quan (`lesson`), giúp Mèo bác sĩ giải thích theo lối Socratic và trích xuất đúng đoạn sách/hình minh hoạ qua RAG.
- **An toàn y khoa (`GEMINI.md` 3 & `urgentIn()`):** Mọi ca trực vẫn giữ câu nhắc `"Ca bệnh giả định để ôn tập, không dùng để tự chẩn đoán."` và Mèo bác sĩ tiếp tục từ chối tư vấn đơn thuốc hoặc chẩn đoán bệnh thật cho người dùng.

### 4.3. Chấm điểm và liên kết tiến độ (`shiftLog.js`, `study.js`, `progressSync.js`)
- **Công thức điểm trong một ca Vignette:**
  - Định vị 3D (`locate`): `100` điểm (lần 1) / `50` điểm (lần 2) / `0` điểm (bỏ qua hoặc sai 2 lần). Nếu không khởi động được WebGL (`skipped`), bỏ bước này khỏi mẫu số `total` như hiện tại.
  - Mỗi câu trong `steps[]` (`workup`, `diagnosis`, `management`): `100` điểm/câu trả lời đúng; trả lời sai vẫn tính tổng số câu hoàn thành nhưng không cộng điểm.
- **Ghi nhận vào SRS (`qlv_study_review` & `qlv_study_wrong`):**
  - Mọi câu sai ở `locate` hoặc `steps[i]` gọi ngay `recordOutsideAnswer(lessonId, false)` để chuyển bài Study tương ứng thành trạng thái `due` (màu đỏ trên Bản đồ trí nhớ 3D).
  - Một `lessonId` chỉ được gọi `recordOutsideAnswer(id, true)` khi **toàn bộ** bước liên quan tới `lessonId` đó trong ca (trên lượt chính thức, không phải `"Làm lại ca"`) đều trả lời đúng.
- **Đồng bộ qua tài khoản (`qlv_shift`):** Giữ nguyên cấu trúc `{ last, streak, days, counts, result }` trong `shiftLog.js` và `progressRules.js`; `counts[caseId]` tăng đều giúp 40–50 ca trực không lặp lại cho tới khi đi hết một vòng. `qlv_shift_run` tiếp tục là `DEVICE_KEYS` chỉ lưu trên máy đang làm dở.

---

## 5. Tiêu chí kiểm chứng tự động và E2E

### 5.1. Kiểm thử dữ liệu tĩnh (`backend/test/shiftData.test.js` & `lesions.test.js`)
1. Mọi ca có `tier: 'clinical'` phải có `department` hợp lệ (khớp `study-departments.json` hoặc danh sách khoa lâm sàng mở rộng), `vignette` hợp lệ (ít nhất 1 chỉ số sinh hiệu và 1 dữ kiện lâm sàng/cận lâm sàng) và `sources` không rỗng.
2. Mỗi ca có đủ 3–5 câu trong `steps[]` (hoặc `questions[]`), mỗi câu có:
   - `lesson` tồn tại trong `study-roadmap.json`.
   - Đủ 4 phương án khác nhau, **không** dùng phương án gộp (`"Cả hai..."`, `"Tất cả..."`).
   - Độ dài đáp án đúng ≤ `1.6 ×` độ dài phương án nhiễu dài nhất.
   - `source: { book, page }` hợp lệ với bảng `books`.
3. `sex` (`male` / `female`) khớp 100% tiền tố bệnh án `patient`.
4. Mọi khóa trong `target.keys`, `frame`, `extra` đều tồn tại trong cả bản nét và bản nhẹ của mô hình đúng giới; `case-lesions.json` có khóa khớp 1–1 với `shift-cases.json` và dựng lưới kín đạt chuẩn trong `lesions.test.js`.

### 5.2. Kiểm thử đơn vị và E2E (`shiftLog`, `progressRules`, `e2e/tests/study.spec.js`)
1. `shiftLog.test` (trong `shiftData.test.js`): `pickCase()` đi hết danh sách ca mở rộng trước khi lặp; tính chuỗi qua nửa đêm và lệch múi giờ chính xác.
2. `e2e`: Mở ca `clinical` giả định, đi qua đủ 4 bước (`read` → `workup` → `locate` → `management`), kiểm tra F5 khôi phục đúng bước từ `qlv_shift_run`, kiểm tra tổn thương chỉ mở sau bước `locate`, câu sai đẩy đúng `lessonId` sang trạng thái `due` đỏ ở Bản đồ trí nhớ 3D, và kiểm tra hiển thị tốt trên khung 375px không cuộn ngang.
