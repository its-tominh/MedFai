# Kế hoạch triển khai toàn bộ hạng mục ưu tiên Nhóm A và tài liệu thiết kế chuyên sâu

Tài liệu này cụ thể hóa yêu cầu **R1** (lập kế hoạch trước khi thực hiện) cho 5 hạng mục ưu tiên Nhóm A từ [Báo cáo Đánh giá Toàn diện MedFai](https://med-fai.vercel.app) kết hợp phần thiết kế chuyên sâu **R3** (*Ca trực vignette Y4–Y6* và *Thi chạy trạm tự gõ tên*) và đồng bộ tài liệu **R4**, dưới ràng buộc **đóng băng giao diện hiện tại** (`GEMINI.md` mục 0.0, 0.7, 0.8).

---

## 1. Mục tiêu và nguyên tắc ràng buộc bất biến

1. **Tuân thủ đóng băng giao diện (`GEMINI.md` 0.0, 0.7, 0.8):**
   - Không sửa màu sắc, font chữ, cỡ chữ, khoảng cách, bo góc, bóng đổ, bố cục hoặc đường cong chuyển động trong `frontend/style.css` và `frontend/index.html`.
   - Không thêm mã màu hex thô trong CSS hoặc JS. Mọi thành phần giao diện mới phát sinh ở chế độ *Thi chạy trạm tự gõ tên* hoặc ghi chú *Khác biệt giáo trình* chỉ tái sử dụng token `:root` và lớp có sẵn (`.kb-modes`, `.kb-mode`, `.btn`, `.btn-primary`, `.btn-small`, `.hint`, `.stack`, thẻ `<input>` toàn cục).
   - Không thay đổi danh sách `modulepreload` trong `frontend/index.html` và không kéo module học/3D vào đường dẫn `body.is-player` (`?quiz=`).
2. **Tương thích trình duyệt và an toàn bảo mật:**
   - Tuyệt đối không dùng regex lookbehind (`(?<=`, `(?<!`) trong `frontend/` (`staticFiles.test.js` kiểm tra cho Safari iOS < 16.4).
   - Mọi nội suy dữ liệu vào DOM phải qua `escapeHtml()`.
   - Mọi truy vấn PostgreSQL dùng tham số hóa `$1, $2, ...`; thay đổi bảng trong `backend/sql/schema.sql` phải viết dạng chạy lại được (`IF NOT EXISTS`, `DROP CONSTRAINT IF EXISTS ... ADD CONSTRAINT`) và chạy `npm run db:init` trên cơ sở dữ liệu thật **trước khi** triển khai mã máy chủ mới.
   - Không thêm phụ thuộc npm mới (`backend/package.json` giữ nguyên); không giả lập dịch vụ AI/Pinecone bị thiếu (trả `AppError(503, ...)` qua `notConfigured()`).
3. **Bảo toàn dữ liệu người học và tính trung thực học thuật:**
   - Trong `frontend/data/study-roadmap.json`, không đảo thứ tự hoặc xóa phần tử trong `moreQuiz` để bảo toàn chỉ số đã lưu trong `qlv_study_seen` và `qlv_study_wrong`; các câu cần sửa được viết lại tại chỗ (*in-place*).
   - Không bịa số trang sách: mọi `source: { book, page }` bổ sung cho `study-roadmap.json`, `study-muscles.json` và `study-compare.json` phải đối chiếu từ trích dẫn đã kiểm chứng trong kho sách chung (`gy`, `t1`, `t2`, `cc`, `hn`, `fa`, `ox`); các câu hỏi quy ước lâm sàng không có trang nguồn trong 7 sách được viết lại tại chỗ theo ý có nguồn xác thực.
   - Giữ nguyên cờ `"review": true` (hiển thị `"Chờ giảng viên duyệt"`) và dòng `"Hình minh hoạ, cần giảng viên duyệt"` bên cạnh tổn thương 3D.

---

## 2. Thứ tự thực hiện, phụ thuộc và phân chia phạm vi tệp

### 2.1. Sơ đồ thứ tự thực hiện theo đợt (Wave)

```text
Đợt 1 (song song, tách biệt 100% tệp sở hữu):
  ├── M1: Lõi Backend (A1: fifty_question_index + shield; A4-route: /continue; A5-quota: xác minh email)
  ├── M3: Gia cố Serverless (A5-sources: SSRF IPv6 + DOCX ZIP bomb trong knowledgeSources.js)
  ├── M4: Chuẩn hoá dữ liệu học thuật (A2: review, source, cổng 1.6x, noteDiff)
  └── M5: Liên thông Guessing -> Trí nhớ 3D & Thi chạy trạm Tự gõ tên (A3)
         │
         ▼
  [Cổng kiểm 1: cd backend && npm test]
         │
         ▼
Đợt 2 (tuần tự sau M1 và M4):
  └── M2: Tối ưu RAG & Mèo bác sĩ (A4-AI/RAG: gemini-3.6-flash, thinkingConfig,
          L2-norm & token embedding, pre-cache 29 cặp study-compare.json, .env.example)
         │
         ▼
  [Cổng kiểm 2: cd backend && npm test]
         │
         ▼
Đợt 3 (sau khi M1–M5 đạt cổng kiểm):
  └── M6: Tài liệu R1, thiết kế chuyên sâu R3 & đồng bộ tài liệu R4
         │
         ▼
  [Cổng kiểm cuối: cd backend && npm test + kiểm tra quy chuẩn UI/Safari]
```

Lý do chia thứ tự:
- **M1, M3, M4, M5** không giao nhau về tệp chỉnh sửa nên chạy song song ở Đợt 1.
- **M2** chạy ở Đợt 2 vì: (a) `backend/chatCache.js` đọc `frontend/data/study-compare.json` (chỉ sau khi **M4** điền đủ `source` và `noteDiff` cho 29 cặp); (b) `backend/vectorDb.js` gọi `recordTokens()` tích hợp với `aiUsage.js` của **M1**; (c) `backend/.env.example` gom đồng thời biến model của **M2** và biến hạn mức xác minh email của **M1**.
- **M6** chạy cuối cùng để số liệu thực nghiệm trong `docs/test-cases.md`, `docs/gioi-han.md` và mô tả kiến trúc trong `docs/context/*`, `README.md`, `GEMINI.md` phản ánh đúng kết quả chạy thật của M1–M5.

### 2.2. Ma trận phân công tệp và phạm vi tác động từng hạng mục

| Hạng mục / Gói việc | Tệp mã nguồn & dữ liệu chịu tác động | Bảng SQL / Biến môi trường mới |
|---|---|---|
| **A1 — Vá đồng bộ Game Logic (`boost-fifty` & `shield`)** *(M1)* | `backend/sql/schema.sql`, `backend/db.js`, `backend/server.js`, `frontend/js/playQuiz.js`, `backend/test/quizRules.test.js`, `backend/test/serverSecurity.test.js` | Cột mới `quiz_attempts.fifty_question_index SMALLINT` kèm ràng buộc `CHECK (fifty_question_index IS NULL OR fifty_question_index BETWEEN 0 AND 9)` |
| **A2 — Chuẩn hoá độ tin cậy dữ liệu học thuật** *(M4)* | `frontend/data/study-roadmap.json`, `frontend/data/study-muscles.json`, `frontend/data/study-compare.json`, `frontend/js/study.js`, `backend/test/studyData.test.js` | Không đổi SQL hay `.env`; thêm trường tùy chọn `noteDiff` và chuẩn hoá `review: true`, `source` |
| **A3 — Liên thông Guessing → Trí nhớ 3D & Tự gõ tên** *(M5)* | `frontend/js/stationRules.js`, `frontend/js/stationGame.js`, `frontend/js/partGame.js`, `frontend/js/caseGame.js`, `frontend/js/guessing.js`, `backend/test/guessData.test.js` | Không đổi SQL; thêm khóa con `tram-go-<setId>` trong `localStorage` `qlv_guess_best` (tự đồng bộ qua `guessBest`) |
| **A4 — Tối ưu RAG & Mèo bác sĩ** *(M1 + M2)* | `backend/sql/schema.sql`, `backend/db.js`, `backend/server.js`, `backend/aiAgent.js`, `backend/vectorDb.js`, `backend/chatCache.js`, `backend/chatRules.js`, `backend/.env.example`, `backend/test/aiProvider.test.js`, `backend/test/chatRules.test.js`, `backend/test/serverSecurity.test.js` | Cập nhật `ai_usage_kind_check` thêm `'ingest_continue'`; đổi mặc định `GEMINI_MODEL=gemini-3.6-flash` |
| **A5 — Gia cố bảo mật serverless** *(M1 + M2 + M3)* | `backend/knowledgeSources.js`, `backend/aiUsage.js`, `backend/db.js`, `backend/server.js`, `backend/.env.example`, `backend/test/knowledge.test.js`, `backend/test/aiUsage.test.js`, `backend/test/serverSecurity.test.js` | Thêm biến `AI_UNVERIFIED_DAILY_LIMIT=1`, `AI_UNVERIFIED_CHAT_DAILY_LIMIT=5`, `AI_REQUIRE_EMAIL_VERIFIED=false` |
| **R1, R3, R4 — Kế hoạch, Thiết kế sâu & Đồng bộ tài liệu** *(M6)* | `docs/ke-hoach-trien-khai-nhom-a.md`, `docs/thiet-ke-ca-truc-vignette-y4-y6.md`, `docs/thiet-ke-thi-chay-tram-tu-go-ten.md`, `README.md`, `GEMINI.md`, `docs/gioi-han.md`, `docs/test-cases.md`, `docs/context/*.md` | Không sửa mã chạy; cập nhật tài liệu khớp 100% mã nguồn và kết quả kiểm thử thực tế |

---

## 3. Chi tiết kỹ thuật từng hạng mục Nhóm A

### 3.1. Hạng mục A1 — Vá đồng bộ Game Logic (`boost-fifty` & `shield`)
- **Vấn đề gốc:** `POST /api/quizzes/:id/boost-fifty` trước đây chỉ ghi vào JSONB `boosts` mà chưa có cột `fifty_question_index` chuyên biệt trên `quiz_attempts`, đồng thời cần bảo đảm dù client gửi `fifty: false` ở `POST /check` thì câu tiếp theo vẫn bị chặn `409` và logic giữ/tiêu thụ `shield` ở `playQuiz.js` (`showAnswerResult`, `resumeAttempt`) khớp tuyệt đối với `quizRules.js:computeScore()`.
- **Giải pháp:**
  1. Thêm cột `fifty_question_index SMALLINT` vào `quiz_attempts` (`backend/sql/schema.sql`) và câu lệnh `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` chạy lại được.
  2. Trong `backend/db.js`, thêm `recordAttemptFifty({ attemptId, quizId, questionIndex })` cập nhật nguyên tử khi `current_index = $3 AND completed_at IS NULL AND (fifty_question_index IS NULL OR fifty_question_index = $3)`.
  3. Trong `backend/server.js`, `POST /api/quizzes/:id/boost-fifty`, `GET /api/quizzes/:id/attempts/:attemptId` và `POST /api/quizzes/:id/check` đều đọc/ưu tiên `attempt.fifty_question_index` trước `boosts.fifty`.
  4. Kiểm tra và giữ nguyên nhánh `resumeAttempt()` trong `frontend/js/playQuiz.js` (chỉ bật lại `activeBoosts.shield` khi `isBoostsEnabled() && isStreakBonusEnabled()` và chưa tiêu thụ ở câu sai), kèm test đối chiếu từng bước với `computeScore()`.

### 3.2. Hạng mục A2 — Chuẩn hoá độ tin cậy dữ liệu học thuật
- **Vấn đề gốc:** Chỉ 7/74 bài gắn `review: true`; 26/546 câu roadmap, 165/165 thẻ cơ và 24/29 cặp so sánh thiếu `source`; 19/546 câu vi phạm tỷ lệ độ dài đáp án đúng > 1,6× phương án nhiễu dài nhất; 5+ câu dùng phương án gộp `"Cả hai/Cả ba/Không phổi nào"`; một số kiến thức khác biệt giữa giáo trình Y Hà Nội, Y Dược TP.HCM và Oxford chưa được ghi chú tại chỗ.
- **Giải pháp:**
  1. Gắn `review: true` và `source: { book, page }` (tính từ khoảng trang đã kiểm chứng của các câu trong bài) cho toàn bộ 74/74 bài trong `study-roadmap.json`.
  2. Bổ sung `source` đã đối chiếu chéo từ 7 sách trong kho cho toàn bộ 546 câu (10 câu gắn nguồn trực tiếp từ kho sách/khớp/chuẩn bị sẵn; 15 câu quy ước đọc phim/thang điểm không có trang sách gốc được viết lại tại chỗ theo ý giải phẫu–lâm sàng có trang nguồn xác thực trong cùng bài, giữ nguyên chỉ số mảng `moreQuiz`).
  3. Bổ sung `source: { book, page }` cho 165/165 mục trong `study-muscles.json` và 29/29 cặp trong `study-compare.json` (từ `study-joints.json`, `preparedAnswers.js` và `study-roadmap.json`).
  4. Viết lại tại chỗ các câu có đáp án đúng > 1,6× phương án nhiễu và các câu chứa phương án gộp; thêm cổng kiểm tự động tương ứng vào `backend/test/studyData.test.js`.
  5. Thêm trường tùy chọn `noteDiff` cho các bài/câu/cơ/cặp có sai khác giáo trình (`tinh-mach-chu`, `co-lung`, `tim`, `co-vai`, `co-cang-chan`, `van-hai-la-ba-la`, `chu-tren-duoi`, `co-tron`...) và hiển thị bằng lớp `.hint` có sẵn trong `frontend/js/study.js` (riêng `factsHtml` chỉ hiển thị khi `!brief` để thẻ mặt trước/sau giữ gọn).

### 3.3. Hạng mục A3 — Liên thông Guessing → Trí nhớ 3D và Thi chạy trạm "Tự gõ tên"
- **Liên thông Guessing → `qlv_study_review`:**
  1. Xây dựng hàm thuần `buildLessonResolver({ nodes, partLessons, muscles })` trong `frontend/js/stationRules.js` (chọn bài trong `study-mesh-map.json` có ít mesh nhất, rơi về `part-lessons.json` rồi `study-muscles.json` theo nhóm cơ).
  2. Tải lười 3 tệp bản đồ trong `frontend/js/guessing.js` khi vào màn (`api(...).catch(() => null)`, giữ nguyên danh sách preload `index.html`) và cung cấp `stage.lessonOf(keys)`.
  3. Khi trả lời sai ở `partGame.js`, nộp bài có trạm sai ở `stationGame.js`, hoặc đoán sai ca ở `caseGame.js`, gọi `recordOutsideAnswer(lessonId, false)` để đánh dấu bài đó `due` đỏ trên Bản đồ trí nhớ 3D. Không gọi `recordOutsideAnswer(..., true)` từ Guessing để tránh tạo "vững giả".
- **Thi chạy trạm "Tự gõ tên":**
  - Chi tiết thiết kế đầy đủ được mô tả trong tài liệu chuyên sâu [`docs/thiet-ke-thi-chay-tram-tu-go-ten.md`](thiet-ke-thi-chay-tram-tu-go-ten.md). Trên giao diện, giữ mặc định `Chọn 4 tên` (`choice`) để không ảnh hưởng luồng E2E hiện có, thêm tùy chọn `Tự gõ tên` (`recall`) tái sử dụng `.kb-modes`, lưu điểm riêng dưới tiền tố `tram-go-` trong `qlv_guess_best`.

### 3.4. Hạng mục A4 — Tối ưu tốc độ & chi phí RAG / Mèo bác sĩ
- Đổi mặc định `GEMINI_MODEL` từ `gemini-3.5-flash` (deprecated) sang `gemini-3.6-flash` (`backend/aiAgent.js`, `backend/.env.example`).
- Thêm `thinkingLevelFor(model, preferred)` và gắn `thinkingConfig: { thinkingLevel: thinkingLevelFor(subqueryModel, 'MINIMAL') }` (tự nâng lên `'LOW'` với dòng `3.7`/`3.8`/`2.5`/`4`) chỉ cho `expandQueries()` chạy trên model phụ nhanh `GEMINI_MODELS[1] || GEMINI_MODELS[0]`, giữ nguyên suy luận cho `generateQuiz()`.
- Thêm `l2Normalize(vector)` trong `backend/vectorDb.js` để chuẩn hoá đơn vị mọi vector 768 chiều đầu ra của `embed()`, đồng thời gọi `recordTokens(EMBEDDING_MODEL, inputTokens, 0)` để kiểm soát chi phí embedding.
- Bọc `POST /api/knowledge/:id/continue` trong `withAiUsage({ accountId: req.admin.id, kind: 'ingest_continue', db }, ...)` (`ingest_continue` kiểm tra trần ngân sách `AI_DAILY_BUDGET_VND` và xác minh email mà không trừ thêm lượt `ingest_document`).
- Pre-cache 29 cặp dễ nhầm trong `backend/chatCache.js` (`COMPARE_CACHE` và `compareAnswer()`): chỉ trả lời tức thì (`prepared: true`) khi câu hỏi không có lịch sử chat, không có `context`, tài khoản không có tài liệu riêng, chứa **đủ cả 2 vế** và có ý so sánh (`compares()` hoặc dấu hiệu so sánh không dấu).

### 3.5. Hạng mục A5 — Gia cố bảo mật serverless
- **SSRF IPv6 (`backend/knowledgeSources.js`):** Bổ sung các dải chuyển tiếp/đặc biệt (`::ffff:0:0/96`, `::/96`, `64:ff9b:1::/48`, `100::/64`, `2001::/32`, `2001:2::/48`, `2001:10::/28`, `2002::/16`, `fec0::/10`), viết `parseIpv6Hextets()` để chặn IPv4-mapped dạng hex (`::ffff:7f00:1`, `0:0:0:0:0:ffff:7f00:0001`), từ chối zone ID (`%`), vẫn cho phép IPv6 và IPv4-mapped công khai.
- **Chống ZIP bomb DOCX (`backend/knowledgeSources.js`):** Cài đặt `assertSafeDocxZip(buffer)` đọc End of Central Directory & Central Directory và **giải nén thật** bằng `zlib.inflateRawSync(..., { maxOutputLength })` (không thêm package ngoài, không tin header `uncompressedSize` bị làm giả), giới hạn tổng dung lượng giải nén tối đa `50 MB` (`MAX_DOCX_UNCOMPRESSED_BYTES`) và `2.000` entry (`MAX_DOCX_ENTRIES`), từ chối ZIP64 sentinel hoặc file mã hoá.
- **Hạn mức AI theo xác minh email & vệ sinh lỗi (`backend/aiUsage.js`, `backend/db.js`, `backend/server.js`):**
  - Thêm `AI_UNVERIFIED_DAILY_LIMIT` (mặc định `1` quiz/tài liệu mỗi ngày), `AI_UNVERIFIED_CHAT_DAILY_LIMIT` (mặc định `5` câu chat/ngày) và `AI_REQUIRE_EMAIL_VERIFIED` (mặc định `false`, khi `true` chặn `403` ngay đầu các tuyến `/api/quizzes/generate`, `/api/knowledge*`, `/api/unsplash/search` và trong `startAiUsage`).
  - `POST /api/chat` trả đúng `limit` hiệu lực theo trạng thái xác minh email.
  - `PUT /api/knowledge/uploads/:id/parts/:index` kiểm tra sớm `index < 0`; `GET /api/health` ẩn chi tiết nội bộ lỗi Pinecone (`Chưa kết nối được Pinecone`), ghi log thật ra `console.error`.

---

## 4. Rủi ro kỹ thuật và phương án giảm thiểu

| Rủi ro | Mức độ | Phương án giảm thiểu đã áp dụng |
|---|---|---|
| **Chưa chạy `npm run db:init` trước khi deploy code mới** (`fifty_question_index`, `'ingest_continue'`) | Cao | Giữ `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` và `DROP CONSTRAINT IF EXISTS ... ADD CONSTRAINT` chạy lại an toàn trong `schema.sql`; ghi chú bắt buộc trong `GEMINI.md` mục 3 và `docs/context/data.md`. |
| **Vỡ chỉ số `qlv_study_seen` / `qlv_study_wrong` khi sửa câu roadmap** | Trung bình | Cấm đổi vị trí/xóa phần tử `moreQuiz`; mọi câu vi phạm 1,6×, phương án gộp hoặc thiếu nguồn đều viết lại **tại chỗ** đúng chỉ số cũ. |
| **Sai lệch nhận diện tên trong *Tự gõ tên* hoặc `compareAnswer` bắt nhầm** | Trung bình | Tách side (`trái`/`phải`) **trước** `familiarName()`; không dùng lookbehind; yêu cầu khớp đủ cả 2 vế tách biệt + từ khóa so sánh trong `chatCache.js`; từ chối từ chung chung 1 khái niệm (`cơ`, `xương`, `mạch`, `thần kinh`). |
| **Độ trễ khi nạp 3 tệp bản đồ Study trong Guessing trên mạng chậm / mock test** | Thấp | Tải lười sau `enter()` với `.catch(() => null)` trên từng `api()`, không làm hỏng luồng chơi khi offline và không đụng danh sách preload của `index.html`. |
| **Đẩy code vi phạm đóng băng UI hoặc Safari iOS cũ** | Cao | Không chỉnh `frontend/style.css` và `frontend/index.html`; kiểm tra tự động regex lookbehind qua `staticFiles.test.js` và kiểm tra `git diff` cuối đợt. |

---

## 5. Ma trận kiểm chứng

| Hạng mục | Bộ test tự động kiểm chứng | Tiêu chí đạt |
|---|---|---|
| **A1** | `backend/test/quizRules.test.js`, `backend/test/serverSecurity.test.js` | `boost-fifty` ghi `fifty_question_index`, chặn câu sau bằng `409` ngay cả khi gửi `fifty: false` ở `/check`; `shield` ở `playQuiz.js` khớp `computeScore()` cả khi F5. |
| **A2** | `backend/test/studyData.test.js` | 74/74 bài `review: true` có `source`; 546/546 câu roadmap, 165/165 cơ, 29/29 cặp so sánh có `source`; 100% câu đạt cổng độ dài ≤ 1,6× và không có phương án gộp; các mục `noteDiff` trọng tâm đầy đủ. |
| **A3** | `backend/test/guessData.test.js`, `backend/test/staticFiles.test.js` | 193/193 câu *Đoán bộ phận* và 12/12 ca *Đoán bệnh* ánh xạ tới `lessonId` thật; `matchStationTyped` xử lý đúng dấu, không dấu, `đ→d`, dấu cũ, viết tắt, tên quen gọi, tiền tố `cơ `, và từ chối từ chung chung; không có regex lookbehind. |
| **A4** | `backend/test/aiProvider.test.js`, `backend/test/chatRules.test.js`, `backend/test/serverSecurity.test.js` | `GEMINI_MODEL` mặc định là `gemini-3.6-flash`; `expandQueries()` dùng `thinkingConfig` `MINIMAL`/`LOW`; `embed()` chuẩn hoá L2 và gọi `recordTokens()`; `COMPARE_CACHE` đủ 29 cặp `prepared: true` với `sources` số nguyên; `/continue` qua `withAiUsage` (`ingest_continue`). |
| **A5** | `backend/test/knowledge.test.js`, `backend/test/aiUsage.test.js`, `backend/test/serverSecurity.test.js` | Chặn dải IPv6 chuyển tiếp và hex IPv4-mapped; chặn DEFLATE ZIP bomb giả header bằng `413`; áp đúng trần AI chưa xác minh email (`1` quiz/tài liệu, `5` chat) và `AI_REQUIRE_EMAIL_VERIFIED=true` trả `403`; ẩn lỗi thô Pinecone ở `/api/health`. |
| **Toàn cục** | `cd backend && npm test` | Toàn bộ 40 suite (383/383 test) đạt 100%, 0 fail; kiểm tra `e2e` riêng trên môi trường đã cài Playwright (`cd e2e && npm test`). |
