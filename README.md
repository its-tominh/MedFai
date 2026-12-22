# LaziFai — Minigame quiz thu lead cho fanpage — Cuộc thi Vibe Coding 2026

## 1. Thông tin chung

| Hạng mục | Nội dung |
|---|---|
| Tên sản phẩm | LaziFai |
| Tên đội thi | VIPER Studio |
| Thành viên | Nguyễn Thái Minh (project manager) · Phạm Thành Long (software developer) · Trần Hữu Vương Duy (full-stack developer) |
| Bảng thi | Bảng A - Công nghệ |
| Đề bài bốc thăm | Đề số 03 — MINIGAME QUIZ THU LEAD CHO FANPAGE |
| Demo online | https://lazifai.vercel.app/ |
| Video demo (≤ 02 phút) | `<URL>` |
| Source ZIP | `<URL tải gói mã nguồn ZIP>` |
| Minh chứng dùng AI | [docs/minh-chung-ai.md](docs/minh-chung-ai.md) (1 trang, 3 vòng thử và sửa + 5 ảnh trong `docs/minh-chung-ai/`, kèm trong ZIP) |
| Bảng kiểm thử | [TESTING.md](TESTING.md) (6 ca bắt buộc Bảng A) · [docs/test-cases.md](docs/test-cases.md) (bảng đầy đủ, mục 11) |

## 2. Tính năng chính

5 tính năng theo Đề 03 (chi tiết từng tính năng ở danh sách bên dưới):

| # | Tính năng đề yêu cầu | Trong LaziFai |
|---|---|---|
| 1 | Trang tạo quiz: nhập 5 câu trắc nghiệm 4 đáp án (có thể chỉnh sửa thêm bớt câu hỏi và dạng câu hỏi), 
| 2 | AI gợi ý câu hỏi theo chủ đề | Tab "Tự soạn" (mặc định 5 câu × 4 đáp án, thêm/bớt 3–10 câu) và "Tạo nhanh bằng AI". Đồng thời có lựa chọn khiến AI đi tìm ảnh phù hợp cho từng câu hỏi quiz của bạn
| 3 | Màn kết quả + form lấy tên và SĐT, lưu localStorage | Form Họ tên + SĐT + ô đồng ý (không tick sẵn); lưu `qlv_lead`, `qlv_history` trong localStorage và lưu vào PostgreSQL |Và có nút xóa lịch sử
| 4 | Bảng xếp hạng Top 10 | Top 10 theo điểm giảm dần, cùng điểm thì ai nhanh hơn đứng trên; SĐT bị che; tự làm mới 10 giây |
| 5 | Nút chia sẻ kết quả lên Facebook | Sao chép sẵn nội dung có điểm + link quiz, rồi mở trang chia sẻ Facebook |

## 3. Công nghệ sử dụng

| Lớp | Công nghệ (đúng như mã nguồn) |
|---|---|
| Giao diện | HTML/CSS/JS thuần, ES modules, Tailwind/CSS Modules/Framer Motion/Swiper, không bundler. Font Google Fonts: Fraunces (tiêu đề) + Plus Jakarta Sans (nội dung)|
   | Hiệu ứng | CSS thuần: token màu trong `:root`, `@keyframes`, `scroll-snap`, `backdrop-filter` (thẻ và popup kính mờ); View Transitions API khi chuyển màn; `requestAnimationFrame` cho đếm ngược và trượt thẻ; hạt pháo hoa/khói là phần tử DOM chạy bằng CSS (`frontend/js/fx.js`) |
   | Máy chủ | Node.js ≥ 20, Express 5.3.0 (ESM). Máy chủ phục vụ luôn thư mục `frontend/`|
   | AI | Gemini (`@google/genai`) hoặc Motapis — API tương thích OpenAI chạy model Claude, gọi bằng `fetch` có sẵn trong Node, không thêm thư viện. Embedding luôn dùng Gemini |

| Thư viện | `@google/genai` 2.31.0, `@pinecone-database/pinecone` 9.1.0, `pg` 8.23.1, `express-rate-limit` 8.7.1, `cors` 2.8.6, `dotenv` 18.0.9, `unpdf` 1.8.1 (đọc PDF), `mammoth` 1.13.0 (đọc DOCX) |

| Lưu trữ | PostgreSQL trên Neon (quiz, lead, lượt chơi, tài khoản admin, danh mục tài liệu); Pinecone (vector kho tri thức); localStorage phía trình duyệt (lead, lịch sử chơi) |

| Triển khai | <Deploy qua vercel>|

## 4. Tích hợp AI

- **Chế độ đang dùng**: <API thật>
  - API thật: Gemini: <gemini-3.5-flash (dự phòng: gemini-3.5-flash-lite), gpt-5.6-sol, claude-sonnet-4-20250514>

- **Bảo mật khoá API**: Không ghi khoá trong mã nguồn phía client. Đặt trong biến môi trường (`.env`, không commit) và gọi qua serverless function / proxy; nếu chỉ dùng Mock thì không cần khoá.

Biến môi trường (`backend/.env.example`):

```env
PORT=3000
DATABASE_URL=            # connection string Neon
DATABASE_SSL=true
AI_PROVIDER=motapis      # gemini hoặc motapis; nếu có MOTAPIS_API_KEY thì mặc định dùng motapis
GEMINI_API_KEY=          # dùng cho embedding/RAG
GEMINI_MODEL=gemini-3.5-flash
GEMINI_FALLBACK_MODEL=gemini-3.5-flash-lite   # để trống để tắt
GEMINI_EMBEDDING_MODEL=gemini-embedding-001
EMBEDDING_DIMENSION=768  # phải bằng số chiều của Pinecone index
MOTAPIS_API_KEY=         # dùng cho sinh quiz qua Motapis/Claude-compatible API
MOTAPIS_BASE_URL=https://motapis.com/v1
MOTAPIS_MODEL=claude-sonnet-4-20250514
MOTAPIS_FALLBACK_MODEL=
PINECONE_API_KEY=        # để trống thì AI chạy không có RAG
PINECONE_INDEX=quiz-lead-knowledge
PINECONE_NAMESPACE=fanpage-knowledge
PINECONE_CLOUD=aws
PINECONE_REGION=us-east-1
RAG_MIN_SCORE=0.55
CORS_ORIGIN=             # chỉ cần khi frontend ở domain khác
TRUST_PROXY=0            # đặt 1 khi chạy sau reverse proxy (Render, Nginx, Cloudflare)
NODE_ENV=                # đặt production khi triển khai để cookie admin có cờ Secure
DATABASE_POOL_MAX=10
UNSPLASH_ACCESS_KEY=     # Access Key của Unsplash để tự động tìm/chọn ảnh minh họa cho câu hỏi
```

## 5. Cài đặt và chạy local

Yêu cầu:
- Node.js ≥ 20
- Tài khoản [Neon](https://neon.tech) (PostgreSQL miễn phí).
- Key Gemini tại [Google AI Studio](https://aistudio.google.com/apikey) (embedding/RAG, và sinh quiz nếu không dùng Motapis).
- (Tuỳ chọn) Key Motapis nếu muốn sinh quiz bằng model Claude.
- (Khuyến nghị) Tài khoản [Pinecone](https://app.pinecone.io).

### 5.1. Cài thư viện và tạo file `.env`

```bash
cd backend
npm install
cp .env.example .env      # Windows (cmd): copy .env.example .env
```

Mở `backend/.env` bằng VS Code hoặc Notepad. Dán giá trị ngay sau dấu `=`, không có dấu cách, không thêm ngoặc kép. File này đã nằm trong `.gitignore`; không gửi file này cho ai.

### 5.2. Điền cấu hình và khởi tạo

1. **Neon**: New Project, chọn khu vực Singapore → **Connect** → copy chuỗi `postgresql://...` vào `DATABASE_URL`. Tạo bảng bằng lệnh:

   ```bash
   npm run db:init
   ```

   Hoặc dán `backend/sql/schema.sql` vào SQL Editor của Neon. Lệnh `db:init` chạy lại nhiều lần được.

2. **AI tạo quiz** (chọn một):
   - **Gemini**: điền `GEMINI_API_KEY`, đặt `AI_PROVIDER=gemini` (hoặc để trống và không điền `MOTAPIS_API_KEY`).
   - **Motapis**: điền `MOTAPIS_API_KEY`, `MOTAPIS_BASE_URL=https://motapis.com/v1`, `AI_PROVIDER=motapis` (hoặc để `AI_PROVIDER` trống). Vẫn cần `GEMINI_API_KEY` cho embedding/RAG.
3. **Pinecone** (không bắt buộc): dán key `pcsk_...` vào `PINECONE_API_KEY`, sau đó tạo index 768 chiều, cosine:

   ```bash
   npm run pinecone:init
   ```

4. **Tài khoản admin đầu tiên** (lệnh sẽ hỏi tên đăng nhập, tên hiển thị, mật khẩu):

   ```bash
   npm run admin:create
   ```

### 5.3. Chạy

```bash
npm start
```

Mở http://localhost:3000.
- Máy chủ báo thiếu cấu hình nào thì in dòng `⚠ Thiếu ...` khi khởi động.
- Kiểm tra nhanh trạng thái PostgreSQL / AI / Pinecone:

  ```bash
  curl http://localhost:3000/api/health
  ```

- Chế độ tự khởi động lại khi sửa code: `npm run dev`.

### 5.4. Triển khai online

Chạy như một Web Service Node:
- Root directory: `backend`. Build: `npm install`. Start: `npm start`.
- Khai báo các biến môi trường ở mục 4 trên trang quản trị của dịch vụ; **không** tải file `.env` lên.
- Đặt `NODE_ENV=production` và `TRUST_PROXY=1`.
- Chia sẻ link dạng `https://<tên miền>/?quiz=<id>`.

## 6. Cấu trúc thư mục

```text
VIBE-CODING-2026/
├── frontend/                 # Máy chủ phục vụ tĩnh thư mục này
│   ├── index.html            # Khung SPA: 4 <section id="screen-...">; script nội tuyến cho màn chào, popup + hướng dẫn 4 bước, dải thẻ vuốt lặp vô hạn
│   ├── style.css             # Giao diện sáng kiểu editorial, biến màu trong :root
│   └── js/
│       ├── app.js            # state chung, api(), storage, toast, copyText, setBusy, showScreen + lịch sử Back/Forward
│       ├── createQuiz.js     # Màn Tạo quiz: đăng nhập/đăng ký admin, 4 tab, đính kèm ảnh câu hỏi, bật/tắt streak, xuất CSV
│       ├── playQuiz.js       # Màn Chơi: mở quiz, đếm ngược 30 giây, /check, điểm xem trước, chuỗi đúng & 3 Boost trợ giúp
│       ├── fx.js             # Hiệu ứng toàn màn hình khi chơi: lớp phủ, rung màn hình, băng/khiên/chém, pháo hoa chuỗi, kim tuyến rơi
│       ├── celebrate.js      # Màn tổng kết (ngưỡng 60%): mèo tam thể SVG, hào quang, xu bay, âm thanh Web Audio, xem đáp án
│       ├── resultLead.js     # Màn Kết quả: /preview-score, form lead, lưu localStorage, chia sẻ
│       └── leaderboard.js    # Màn Bảng xếp hạng: Top 10, tự làm mới 10 giây
├── backend/
│   ├── server.js             # Toàn bộ route Express, xác thực admin bằng cookie, giới hạn tần suất, xử lý lỗi
│   ├── db.js                 # Toàn bộ câu SQL (tham số $1, $2, ...)
│   ├── quizRules.js          # Luật chung: kiểm tra câu hỏi/ảnh, tính điểm, thưởng chuỗi, Boost, chuẩn hoá SĐT/tên, ẩn đáp án
│   ├── aiAgent.js            # Sinh quiz (Gemini hoặc Motapis): tách truy vấn, prompt, JSON, thử lại + model dự phòng
│   ├── vectorDb.js           # Pinecone + embedding: cắt đoạn, nạp, xoá, tìm ngữ cảnh theo namespace tài khoản
│   ├── knowledgeSources.js   # Lấy chữ từ PDF/DOCX/TXT/MD và link web (chống SSRF)
│   ├── errors.js             # AppError(status, thông điệp tiếng Việt)
│   ├── sql/schema.sql        # DDL chạy lại được (IF NOT EXISTS)
│   ├── scripts/              # initDb.js, initPinecone.js, createAdmin.js
│   ├── test/                 # quizRules.test.js (npm test)
│   ├── .env.example          # Mẫu biến môi trường (không có giá trị thật)
│   └── package.json
├── TESTING.md                # 6 ca kiểm thử bắt buộc Bảng A (đã chạy thật)
├── docs/
│   ├── test-cases.md         # Bảng kiểm thử đầy đủ
│   ├── minh-chung-ai.md      # Minh chứng dùng AI (1 trang): 3 vòng thử và sửa
│   ├── minh-chung-ai/        # 5 ảnh minh chứng (PNG)
│   └── architecture/         # architecture.json → sơ đồ kiến trúc (GitHub Actions + Archify)
├── GEMINI.md                 # Chuẩn code + context dự án cho AI (Gemini CLI tự nạp)
├── CLAUDE.md                 # Hướng dẫn review cho Claude Code (nạp kèm GEMINI.md)
└── README.md
```

## 7. Truy cập và phân quyền

- **Người chơi**: không cần tài khoản.
  - Khi mở bằng link `/?quiz=<id>`, giao diện ẩn phần dành cho chủ shop (menu tạo quiz, đăng nhập, hướng dẫn).
  - Thêm `#tao-quiz` vào link để mở màn quản trị.
- **Admin (chủ fanpage)**:
  - Đăng nhập bằng tên đăng nhập hoặc email + mật khẩu. Phiên lưu ở cookie `HttpOnly; SameSite=Strict`, hạn 7 ngày.
  - Mỗi tài khoản chỉ thấy quiz và kho tri thức của mình (Pinecone namespace `<PINECONE_NAMESPACE>--<id tài khoản>`).
- Tài khoản demo cho ban giám khảo: `<tên đăng nhập / mật khẩu demo — chỉ ghi trong hồ sơ nộp, không commit>`. <minh1234/ Taxadmin?24?>

## 8. Giới hạn hiện tại

- Hạn mức dịch vụ bên ngoài: AI soạn quiz có thể chạy quá 60 giây, nhất là quiz 10 câu (trình duyệt báo quá giờ nhưng máy chủ vẫn có thể tạo xong bản nháp). Gemini miễn phí bị giới hạn số lần gọi mỗi phút, còn Unsplash bản thử nghiệm chỉ có 50 lượt tìm ảnh mỗi giờ. Khi hết lượt, quiz vẫn tạo được nhưng thiếu ảnh hoặc phải tự soạn.
- Điểm số và quiz được khoá để giữ công bằng: điểm chỉ do máy chủ tính từ lượt chơi do chính máy chủ cấp, không nhận dữ liệu trình duyệt tự gửi. Quiz đã công khai thì không sửa được câu hỏi, chỉ chỉnh được thời hạn mở/đóng hoặc nhân bản sang quiz mới. Xoá quiz là xoá vĩnh viễn.
- Giới hạn về dữ liệu và nội dung: lịch sử chơi, “Tiếp tục lượt chơi” sau khi tải lại trang và “Xem đáp án” chỉ dùng được trên cùng trình duyệt, cùng phiên. Kho tri thức không đọc được PDF dạng ảnh scan hay bài đăng Facebook/Instagram/TikTok, mỗi tài liệu tối đa 100.000 ký tự. Mỗi quiz có 3–10 câu, mỗi câu tối đa 4 đáp án.

## 9. Nguồn tham khảo

- Google Fonts: Fraunces, Plus Jakarta Sans.
- Tài liệu Google Gen AI SDK (`@google/genai`), Pinecone TypeScript SDK v9, Express 5, node-postgres, Neon.
- Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân (ô đồng ý lưu thông tin trong form).
- Đề bài và tiêu chí chấm vòng loại Vibe Coding 2026.

## 10. Minh chứng dùng AI để xây dựng sản phẩm

Tối đa 1 trang kèm tối đa 5 ảnh/đoạn hội thoại chọn lọc. Ghi mục tiêu → yêu cầu cho AI → vấn đề phát hiện khi thử → yêu cầu sửa → kết quả kiểm tra lại.

<https://docs.google.com/document/d/1aw0EiYqz0Zz6nXOWjmbpjcAXwNnjlZWO2yG6g3gnIDQ/edit?usp=drive_link>

## 11. Bảng kiểm thử

Bảng A: ít nhất 6 ca, gồm 2 bình thường, 2 đầu vào không hợp lệ, 2 ca biên/sự cố.

Tóm tắt các ca đã chạy:

| Mã ca | Loại ca | Dữ liệu và bước thử | Kỳ vọng | Kết quả thực tế | Đạt/Chưa đạt |
|---|---|---|---|---|---|
| TC01 | Bình thường | Đúng cả 5 câu, mỗi câu 1 giây | 1.950 điểm (2.130 điểm khi bật thưởng chuỗi) | `{ score: 1950, correctCount: 5, completionTime: 5 }` | Đạt |
| TC02 | Bình thường | So `pointsFor` frontend và backend ở 121 mốc thời gian (đọc đề 1–4s) | Luôn khớp | Khớp toàn bộ | Đạt |
| TC03 | Không hợp lệ | SĐT `123`, `0212345678`, 11 số, có chữ | 400 "Số điện thoại không hợp lệ..." | Từ chối cả 7 giá trị | Đạt |
| TC04 | Không hợp lệ | Quiz có 2 đáp án trùng, thiếu đáp án đúng, chỉ 4 câu | 400, chỉ rõ câu sai | "Câu 4: các đáp án không được trùng nhau." ... | Đạt |
| TC06 | Biên | Câu 1 hết giờ, 4 câu còn lại đúng sau 1 giây (trong thời gian đọc đề) | 1.560 điểm, tổng 34 giây | Đúng như kỳ vọng | Đạt |
| TC07 | Biên / gian lận | `elapsedMs` = -50000, 999999, "abc"; `choice` = 9 | Kẹp về 0–30.000 ms, không sập | Đúng như kỳ vọng | Đạt |
| TC31 | Streak & Boost | Chuỗi đúng ≥ 3, Boost `freeze`, `shield`, `50/50` và ảnh câu hỏi | Thưởng +30/+60/+90; `freeze` = 390đ; `shield` giữ chuỗi; `50/50` loại 2 câu sai cho `single` | 45/45 test tự động đều đạt | Đạt |
| TC10 | Không hợp lệ | Gửi JSON hỏng tới `/preview-score` | 400 | `{"error":"Dữ liệu gửi lên không đúng định dạng JSON."}` | Đạt |
| TC12 | Sự cố | Gửi body khoảng 300 KB | 413 | `{"error":"Dữ liệu gửi lên quá lớn."}` | Đạt |

## 12. Hồ sơ bàn giao

- Source ZIP chứa mã nguồn và README này. Lệnh này chỉ đóng gói file đã commit, nên `.env` và `node_modules` không bị đưa vào. Chỉ kèm cấu hình mẫu `backend/.env.example`.
- Video tối đa 2 phút, thao tác thực tế đủ 5 tính năng.
- Minh chứng dùng AI và bảng kiểm thử có liên kết riêng.
- Tài khoản và quiz demo: <minh1234/ Taxadmin?24?>.
- Bản nộp trước hạn là căn cứ chấm; không sửa tính năng sau hạn nộp.
