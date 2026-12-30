<div align="center">

<a href="https://med-fai.vercel.app">
  <img src="frontend/share.jpg" alt="MedFai: học giải phẫu và sinh học trên cơ thể 3D" width="820">
</a>

<h1>MedFai</h1>

<p>Web học sinh học và giải phẫu trên mô hình cơ thể người 3D cho sinh viên y Việt Nam. Quiz là phần phụ để tự kiểm tra.</p>

<p>Vanilla JS · Three.js · Express 5 · PostgreSQL · Pinecone</p>

<p>
  <a href="https://med-fai.vercel.app">Dùng thử</a> ·
  <a href="https://app.medfai.workers.dev">Đường vào Cloudflare</a> ·
  <a href="#chạy-trên-máy-của-bạn">Chạy trên máy</a> ·
  <a href="#đưa-lên-mạng">Đưa lên mạng</a> ·
  <a href="#giới-hạn-cần-biết">Giới hạn</a>
</p>

<p>Sản phẩm của VIPER Studio: Nguyễn Thái Minh, Phạm Thành Long, Trần Hữu Vương Duy.</p>

</div>

> [!WARNING]
> Nội dung do AI hỗ trợ biên soạn và đang chờ giảng viên duyệt. MedFai chỉ dùng để ôn tập, không dùng để chẩn đoán hay điều trị.

## MedFai có gì

<div align="center">
<table>
  <tr>
    <td align="center"><a href="https://med-fai.vercel.app/#study"><img src="frontend/models/poster-male.webp" alt="Mô hình cơ thể nam dùng trong Study" height="180"></a><br><a href="https://med-fai.vercel.app/#study">Study theo 15 khoa</a></td>
    <td align="center"><a href="https://med-fai.vercel.app/#guessing"><img src="frontend/models/poster-female.webp" alt="Mô hình cơ thể nữ dùng trong Guessing" height="180"></a><br><a href="https://med-fai.vercel.app/#guessing">Guessing &amp; Mô phỏng 3D</a></td>
    <td align="center"><a href="https://med-fai.vercel.app/#ca-truc"><img src="frontend/icons/icon-512.png" alt="Biểu tượng mèo bác sĩ của MedFai" height="160"></a><br><a href="https://med-fai.vercel.app/#ca-truc">Ca trực &amp; Mèo bác sĩ</a></td>
  </tr>
</table>
</div>

| Phân hệ | Nội dung chính | Mở nhanh |
| --- | --- | --- |
| **Study** | 74 bài (có nguồn sách, gắn chờ giảng viên duyệt và chú thích khác biệt giáo trình), xếp theo 15 khoa, theo hệ hoặc theo sơ đồ. Mỗi bài gắn mô hình 3D, có phần tự nhớ tên, 165 thẻ cơ, 29 cặp dễ nhầm, 546 câu kiểm tra, lịch ôn thi, thi thử, sổ câu sai và Ca trực hôm nay (20 ca, mỗi ngày một ca ngắn). | [`#study`](https://med-fai.vercel.app/#study), [`#ca-truc`](https://med-fai.vercel.app/#ca-truc) |
| **Guessing** | Đoán bộ phận (193 câu bấm trên mô hình, có thi chạy trạm `Chọn 4 tên` hoặc `Tự gõ tên`; câu sai tự chuyển sang mục cần ôn của Study). Đoán bệnh (12 ca có tổn thương minh hoạ). Khám phá (bật tắt lớp, tách rời, lát cắt kiểu CT và MRI). Mô phỏng (dòng máu, nhịp tim, lực cơ). | [`#guessing`](https://med-fai.vercel.app/#guessing) |
| **Quiz** | Làm quiz công khai hoặc Daily Quiz mới mỗi ngày mà không cần tài khoản. Tự soạn đề hoặc để AI soạn bản nháp từ chủ đề và tài liệu; gửi link, chiếu mã QR cho lớp và lưu điểm lên bảng xếp hạng chỉ bằng tên. | [`#bo-cau-hoi`](https://med-fai.vercel.app/#bo-cau-hoi) |
| **Mèo bác sĩ** | Tra cứu cơ, xương, mạch, thần kinh, 91 huyệt và 29 cặp dễ nhầm mà không tốn lượt AI. Hỏi đáp AI theo kho sách kèm tên sách và số trang; tài khoản chưa xác minh email có hạn mức ngày thấp hơn. | Góc màn hình trên web |

### Khi nào cần đăng nhập

| Không cần tài khoản | Cần tài khoản |
| --- | --- |
| Học Study, chơi Guessing, làm Ca trực | Lưu tiến độ và học tiếp trên máy khác |
| Làm quiz, lưu điểm lên bảng xếp hạng | Tạo quiz, nạp tài liệu, tải kết quả CSV |
| Tra cứu với mèo bác sĩ | Hỏi đáp AI, xem đoạn sách và hình trong sách |

Đăng nhập bằng Google, mã 6 số gửi qua email hoặc mật khẩu.

## Chạy trên máy của bạn

Cần [Node.js](https://nodejs.org) 20 trở lên và một cơ sở dữ liệu PostgreSQL, ví dụ gói miễn phí của [Neon](https://neon.tech).

**1. Cài đặt**

```bash
cd backend
npm install
cp .env.example .env      # Windows (cmd): copy .env.example .env
```

**2. Điền `backend/.env`**

Chỉ `DATABASE_URL` là bắt buộc. Các khoá còn lại bật thêm tính năng:

| Biến | Dùng để | Nếu bỏ trống |
| --- | --- | --- |
| `DATABASE_URL` | Lưu tài khoản, quiz, điểm trên [Neon](https://neon.tech) | Không đăng nhập, không làm quiz được |
| `GEMINI_API_KEY` | Tìm sách theo nghĩa, soạn quiz và trả lời bằng [Gemini](https://aistudio.google.com/apikey) | Chỉ tìm được theo từ khoá |
| `MOTAPIS_API_KEY` | Soạn quiz và trả lời bằng Claude qua [Motapis](https://motapis.com) | Đặt `AI_PROVIDER=gemini` để dùng Gemini |
| `PINECONE_API_KEY` | Kho tìm kiếm tài liệu theo nghĩa trên [Pinecone](https://app.pinecone.io) | Chỉ tìm được theo từ khoá |
| `UNSPLASH_ACCESS_KEY` | Tự tìm ảnh câu hỏi qua [Unsplash](https://unsplash.com/developers) | Quiz AI không có ảnh |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Đăng nhập Google từ [Google Cloud Console](https://console.cloud.google.com) | Dùng cách đăng nhập khác |
| `RESEND_API_KEY`, `EMAIL_FROM` | Gửi mã xác nhận và đặt lại mật khẩu qua [Resend](https://resend.com) | Không gửi được mã qua email |

Toàn bộ biến môi trường kèm chú thích nằm trong [`backend/.env.example`](backend/.env.example).

**3. Tạo bảng, tạo tài khoản rồi chạy**

```bash
npm run db:init           # tạo bảng, chạy lại nhiều lần được
npm run admin:create      # tạo tài khoản đầu tiên
npm start
```

Mở http://localhost:3000. Mở http://localhost:3000/api/health để xem dịch vụ nào chưa cấu hình; trang này trả mã 503 khi database hỏng nên dùng được cho công cụ theo dõi web.

<details>
<summary>Các lệnh khác trong <code>backend</code> và test trên trình duyệt (<a href="https://playwright.dev">Playwright</a>)</summary>

Chạy trong thư mục `backend`:

| Lệnh | Việc làm |
| --- | --- |
| `npm run dev` | Chạy và tự khởi động lại khi sửa code |
| `npm test` | Chạy bộ kiểm thử tự động (383 bài test) |
| `npm run pinecone:init` | Tạo kho tìm kiếm trên Pinecone |
| `npm run figures:import -- "<file .jsonl>"` | Nạp hình trong sách (file không nằm trong repo) |
| `npm run db:backup` | Sao lưu dữ liệu ra một file |
| `npm run db:restore -- "<file>"` | Khôi phục vào database trống đã chạy `db:init`; thêm `--account <tên>` để chỉ lấy một tài khoản |
| `npm run db:schedule` | Windows: tự sao lưu lúc 21:00 mỗi ngày |

Kiểm thử trình duyệt bằng Playwright mở Chromium, đăng nhập, làm quiz, học bài và bấm mô hình 3D như người dùng. Bộ test dùng một database dựng tạm trên máy, không đọc `backend/.env`, không gửi email hay gọi AI thật, và chạy tự động trên mỗi PR. Cài `backend` trước rồi chạy:

```bash
cd e2e
npm install
npm run setup             # tải trình duyệt, chỉ cần lần đầu
npm test
```

Dùng `npm run test:ui` để xem từng bước trên cửa sổ trình duyệt, và `npm run report` để mở báo cáo gần nhất.

</details>

## Đưa lên mạng

Bản chính chạy trên [Vercel](https://vercel.com) và tự cập nhật khi nhánh `main` thay đổi. Các nhánh khác không có bản xem thử.

1. Tạo project với **Root Directory** là `backend` và preset **Express**.
2. Thêm biến môi trường, kèm `NODE_ENV=production` và `TRUST_PROXY=1`.
3. Đặt `APP_BASE_URL` là địa chỉ web (bắt buộc khi `NODE_ENV=production`) và `CRON_SECRET` là chuỗi ngẫu nhiên từ 16 ký tự chữ và số để lịch Daily Quiz mỗi sáng chạy được. Nếu bật đăng nhập Google, thêm `<APP_BASE_URL>/api/auth/google/callback` vào Google Cloud Console.

Máy chủ đặt ở Singapore để gần database. Khi đổi vùng Neon, đổi cả `regions` trong [`backend/vercel.json`](backend/vercel.json).

<details>
<summary>Đường vào qua Cloudflare (<code>app.medfai.workers.dev</code>)</summary>

Địa chỉ <https://app.medfai.workers.dev> chạy qua [Cloudflare Workers](https://workers.cloudflare.com) để giảm độ trễ khi mạng di động vào Vercel chậm. Worker chuyển yêu cầu trang, API và mô hình 3D tới Vercel nên hai địa chỉ dùng chung tài khoản và dữ liệu.

1. Chỉ chạy `npx wrangler deploy` ở thư mục gốc khi sửa [`cloudflare/worker.js`](cloudflare/worker.js) hoặc [`wrangler.jsonc`](wrangler.jsonc).
2. Đặt cùng một chuỗi bí mật `PROXY_SECRET` ở secret của worker và ở biến môi trường Vercel để giới hạn tần suất theo đúng từng người dùng.
3. Đăng nhập Google chỉ chạy ở địa chỉ ghi trong `APP_BASE_URL`. Muốn dùng qua Cloudflare, đổi biến này và thêm callback mới trong Google Cloud Console.

</details>

## Bên trong

Giao diện viết bằng HTML, CSS và JavaScript thuần, không có bước build. Mô hình 3D dùng [Three.js](https://threejs.org). Máy chủ chạy Node.js với [Express 5](https://expressjs.com), dữ liệu lưu trên PostgreSQL và Pinecone.

```text
frontend/     giao diện, mô hình 3D, dữ liệu bài học (data/)
backend/      máy chủ, luật tính điểm, AI, kiểm thử
cloudflare/   worker chuyển tiếp cho địa chỉ phụ
e2e/          test trên trình duyệt (Playwright)
docs/         tài liệu chi tiết và thiết kế
```

- Máy chủ tự tính điểm và đo đồng hồ, không gửi đáp án xuống trình duyệt trước khi người chơi trả lời.
- Máy chủ ghi tên sách và số trang từ đoạn sách tìm được, không để AI tự viết trích dẫn.
- MedFai không thu số điện thoại; trình duyệt nhận diện người chơi quiz bằng một mã ngẫu nhiên lưu cục bộ.
- Hệ thống đếm giới hạn thao tác theo từng người để cả lớp dùng chung một Wi-Fi vẫn chơi được.
- Máy chủ không tự sửa bảng SQL lúc chạy; khi bản cập nhật thêm cột, chạy `npm run db:init` trước khi đưa lên mạng.
- Khoá API chỉ nằm trong `.env` hoặc trên Vercel; không đưa khoá hay mật khẩu lên GitHub hoặc gửi qua chat.

## Bảo mật dữ liệu

- Chỉ chủ quiz xem được đáp án, sửa, xoá và tải kết quả; mỗi lượt chơi hoàn tất chỉ lưu điểm một lần, mỗi trợ giúp dùng một lần theo cột `fifty_question_index` trên máy chủ.
- Luồng nạp tài liệu từ URL chặn IPv4/IPv6 nội bộ và các dải IPv6 chuyển tiếp để chống SSRF; file DOCX được giải nén kiểm tra thực tế với trần 50 MB và 2.000 mục bên trong để chống ZIP bomb.
- Kết nối PostgreSQL mặc định xác thực chứng chỉ TLS (`rejectUnauthorized: true`). Máy chủ gắn `CSP`, `X-Frame-Options`, `X-Content-Type-Options`, thêm `HSTS` ở production, và xác minh OTP trong giao dịch khoá dòng.
- Lần đầu xác minh email sẽ gỡ mật khẩu, liên kết Google và các phiên đăng nhập có từ trước.
- File sao lưu chứa tên đăng nhập và mật khẩu đã băm (bản cũ còn có thể chứa số điện thoại). Không commit và không gửi cho người khác.

## Giới hạn cần biết

- Bài học, câu hỏi, ca bệnh, tổn thương minh hoạ và Daily Quiz chưa được giảng viên duyệt.
- AI có thể trả lời sai, và đôi lúc mất hơn một phút khi nhà cung cấp quá tải.
- Mô hình 3D cần mạng ở lần tải đầu; bản điện thoại mới thử trên trình duyệt giả lập, chưa thử trên iPhone thật.
- Chưa có màn hình thanh toán hay gói trả phí.

Xem danh sách đầy đủ trong [`docs/gioi-han.md`](docs/gioi-han.md).

## Đọc thêm

| Chủ đề | Tài liệu |
| --- | --- |
| Quy tắc viết code & cấu trúc tệp | [`GEMINI.md`](GEMINI.md), [`docs/context/source-tree.md`](docs/context/source-tree.md), [`docs/context/`](docs/context/) |
| API, dữ liệu & cách AI hoạt động | [`docs/context/api.md`](docs/context/api.md), [`docs/context/data.md`](docs/context/data.md), [`docs/context/ai.md`](docs/context/ai.md) |
| Học tập, 3D & mèo bác sĩ | [`docs/context/study.md`](docs/context/study.md), [`docs/context/guessing-3d.md`](docs/context/guessing-3d.md), [`docs/context/doctor-cat.md`](docs/context/doctor-cat.md) |
| Kế hoạch & thiết kế tính năng | [`docs/ke-hoach-trien-khai-nhom-a.md`](docs/ke-hoach-trien-khai-nhom-a.md), [`docs/thiet-ke-ca-truc-vignette-y4-y6.md`](docs/thiet-ke-ca-truc-vignette-y4-y6.md), [`docs/thiet-ke-thi-chay-tram-tu-go-ten.md`](docs/thiet-ke-thi-chay-tram-tu-go-ten.md) |
| Kiểm thử, giới hạn & nguồn giấy phép | [`docs/test-cases.md`](docs/test-cases.md), [`docs/gioi-han.md`](docs/gioi-han.md), [`docs/nguon-tham-khao.md`](docs/nguon-tham-khao.md) |
