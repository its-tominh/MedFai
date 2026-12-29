# MedFai

MedFai là web học sinh học và giải phẫu trên mô hình cơ thể người 3D, dành cho sinh viên y Việt Nam. Bạn học theo bài, chơi đoán bộ phận, xem mô phỏng và hỏi mèo bác sĩ kèm trang sách. Quiz là phần phụ để tự kiểm tra.

**Dùng thử:** https://med-fai.vercel.app

Sản phẩm của VIPER Studio: Nguyễn Thái Minh, Phạm Thành Long, Trần Hữu Vương Duy.

> Nội dung do AI hỗ trợ biên soạn và đang chờ giảng viên duyệt. MedFai chỉ dùng để ôn tập, không dùng để chẩn đoán hay điều trị.

## MedFai có gì

**Study: học theo bài**
- 74 bài (đều có nguồn sách và gắn chờ giảng viên duyệt, kèm chú thích khác biệt giáo trình), xếp theo 15 khoa bệnh viện, theo hệ cơ quan hoặc theo sơ đồ.
- Mỗi bài gắn với mô hình 3D, có phần tự nhớ tên, thẻ ghi nhớ, 29 cặp dễ nhầm và câu hỏi kiểm tra.
- Lịch ôn thi, thi thử, sổ câu sai và lịch nhắc ôn lại.
- Ca trực hôm nay: mỗi ngày một ca bệnh ngắn.

**Guessing: chơi với cơ thể 3D**
- Đoán bộ phận: 193 câu, trả lời bằng cách bấm vào mô hình, có thêm chế độ thi chạy trạm (Chọn 4 tên hoặc Tự gõ tên); câu sai tự chuyển sang mục cần ôn của Study.
- Đoán bệnh: 12 ca bệnh có tổn thương minh hoạ.
- Khám phá: bật tắt từng lớp, tách rời các bộ phận, xem lát cắt kiểu CT và MRI.
- Mô phỏng: dòng máu, nhịp tim và lực cơ khi vận động.

**Quiz: làm và chia sẻ đề**
- Làm quiz công khai hoặc Daily Quiz mới mỗi ngày, không cần tài khoản.
- Tự soạn đề, hoặc để AI soạn từ chủ đề và tài liệu của bạn. Đề AI luôn là bản nháp cho tới khi bạn duyệt.
- Gửi link cho bạn bè và xem bảng xếp hạng, có màn chiếu kèm mã QR cho lớp học. Người chơi chỉ cần nhập tên để lưu điểm.

**Mèo bác sĩ: hỏi khi bí**
- Tra cứu cơ, xương, mạch, thần kinh, huyệt và 29 cặp dễ nhầm mà không tốn lượt AI.
- Hỏi đáp AI dựa trên kho sách, ghi rõ tên sách và số trang; tài khoản chưa xác minh email có hạn mức AI thấp hơn mỗi ngày.

### Khi nào cần đăng nhập

| Không cần tài khoản | Cần tài khoản |
|---|---|
| Study, Guessing, Ca trực | Lưu tiến độ và học tiếp trên máy khác |
| Làm quiz, lưu điểm lên bảng xếp hạng | Tạo quiz, nạp tài liệu, tải kết quả CSV |
| Tra cứu với mèo bác sĩ | Hỏi đáp AI, xem đoạn sách và hình trong sách |

Đăng nhập bằng Google, mã gửi qua email hoặc mật khẩu.

## Chạy trên máy của bạn

Cần có [Node.js](https://nodejs.org) 20 trở lên và một cơ sở dữ liệu PostgreSQL, ví dụ gói miễn phí của [Neon](https://neon.tech).

**1. Cài đặt**

```bash
cd backend
npm install
cp .env.example .env      # Windows (cmd): copy .env.example .env
```

**2. Điền `backend/.env`**

Chỉ `DATABASE_URL` là bắt buộc. Các khoá còn lại mở thêm tính năng:

| Biến | Dùng để | Nếu bỏ trống |
|---|---|---|
| `DATABASE_URL` | Lưu tài khoản, quiz, điểm | Không đăng nhập, không làm quiz được |
| `GEMINI_API_KEY` | Tìm trong sách theo nghĩa, soạn quiz và trả lời bằng Gemini | Chỉ tìm được theo từ khoá |
| `MOTAPIS_API_KEY` | Soạn quiz và trả lời bằng Claude qua Motapis | Đặt `AI_PROVIDER=gemini` để dùng Gemini |
| `PINECONE_API_KEY` | Kho tìm kiếm tài liệu theo nghĩa | Chỉ tìm được theo từ khoá |
| `UNSPLASH_ACCESS_KEY` | Tự tìm ảnh cho câu hỏi | Quiz AI không có ảnh |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Đăng nhập Google | Dùng cách đăng nhập khác |
| `RESEND_API_KEY`, `EMAIL_FROM` | Gửi mã đăng nhập và đặt lại mật khẩu | Không gửi được mã qua email |

Mọi biến khác, kèm giải thích, nằm trong [`backend/.env.example`](backend/.env.example).

**3. Tạo bảng, tạo tài khoản rồi chạy**

```bash
npm run db:init           # tạo bảng, chạy lại nhiều lần được
npm run admin:create      # tạo tài khoản đầu tiên
npm start
```

Mở http://localhost:3000. Muốn biết dịch vụ nào chưa cấu hình, mở http://localhost:3000/api/health; trang này trả mã 503 khi database hỏng, nên dùng được cho công cụ theo dõi web.

### Các lệnh khác

Chạy trong thư mục `backend`:

| Lệnh | Việc làm |
|---|---|
| `npm run dev` | Chạy và tự khởi động lại khi sửa code |
| `npm test` | Chạy kiểm thử tự động |
| `npm run pinecone:init` | Tạo kho tìm kiếm trên Pinecone |
| `npm run figures:import -- "<file .jsonl>"` | Nạp hình trong sách (file không có trong repo) |
| `npm run db:backup` | Sao lưu dữ liệu ra một file |
| `npm run db:restore -- "<file>"` | Khôi phục vào cơ sở dữ liệu trống đã chạy `db:init`; thêm `--account <tên>` để chỉ lấy một tài khoản |
| `npm run db:schedule` | Windows: tự sao lưu lúc 21:00 mỗi ngày |

### Test trên trình duyệt

Playwright tự mở trình duyệt, đăng nhập, làm quiz, học bài và bấm mô hình 3D như người dùng. Test dùng một database dựng tạm trên máy, không đọc `backend/.env` và không gửi email hay gọi AI thật. Cài `backend` trước (bước 1 ở trên), rồi:

```bash
cd e2e
npm install
npm run setup             # tải trình duyệt, chỉ cần lần đầu
npm test
```

`npm run test:ui` mở cửa sổ xem từng bước, `npm run report` mở báo cáo lần chạy gần nhất. GitHub cũng chạy bộ test này trên mỗi PR.

## Đưa lên mạng

Bản chính chạy trên Vercel và tự cập nhật khi nhánh `main` thay đổi. Các nhánh khác không có bản xem thử.

Khi tạo project mới trên Vercel:
1. Đặt **Root Directory** là `backend` và chọn preset **Express**.
2. Thêm các biến môi trường, kèm `NODE_ENV=production` và `TRUST_PROXY=1`.
3. Đặt `APP_BASE_URL` là địa chỉ web (bắt buộc khi `NODE_ENV=production`) và `CRON_SECRET` là một chuỗi ngẫu nhiên từ 16 ký tự, chỉ gồm chữ và số. Thiếu khoá này thì lịch tạo Daily Quiz mỗi sáng không chạy. Nếu dùng đăng nhập Google, thêm `<địa chỉ web>/api/auth/google/callback` vào Google Cloud Console.

### Đường vào qua Cloudflare

MedFai có thêm địa chỉ <https://app.medfai.workers.dev>, dành cho mạng di động tới Vercel chậm. Cloudflare nhận yêu cầu ở gần người dùng rồi lấy trang, API và mô hình 3D từ Vercel, nên địa chỉ này luôn giống bản chính và không cần đưa lên lại khi sửa web. Hai địa chỉ dùng chung tài khoản và dữ liệu.

1. Chỉ khi sửa `cloudflare/worker.js` mới cần đưa lên lại: chạy `npx wrangler deploy` ở thư mục gốc, cấu hình nằm trong `wrangler.jsonc`.
2. Đặt cùng một chuỗi bí mật `PROXY_SECRET` ở secret của worker và ở biến môi trường của Vercel, để máy chủ giới hạn tần suất theo đúng từng người dùng.
3. Đăng nhập Google chỉ chạy ở địa chỉ ghi trong `APP_BASE_URL`. Muốn dùng nó ở địa chỉ Cloudflare thì đổi biến này và thêm địa chỉ callback mới trong Google Cloud Console.

Máy chủ đặt ở Singapore để gần cơ sở dữ liệu. Nếu chuyển vùng của Neon, đổi cả `regions` trong `backend/vercel.json`.

## Bên trong

Giao diện viết bằng HTML, CSS và JavaScript thuần, không có bước build. Mô hình 3D dùng Three.js. Máy chủ dùng Node.js với Express 5, dữ liệu nằm trong PostgreSQL và Pinecone.

```text
frontend/     giao diện, mô hình 3D, nội dung bài học (data/)
backend/      máy chủ, luật tính điểm, AI, kiểm thử
e2e/          test trên trình duyệt (Playwright)
docs/         tài liệu chi tiết
```

Vài nguyên tắc khi sửa code:
- Điểm và đồng hồ do máy chủ tính. Đáp án không gửi xuống trình duyệt trước khi người chơi trả lời.
- Tên sách và số trang do máy chủ ghi từ đoạn sách tìm được, không để AI tự viết.
- MedFai không thu số điện thoại. Người chơi quiz được nhận ra bằng một mã ngẫu nhiên lưu trên trình duyệt.
- Giới hạn thao tác đếm theo từng người, không theo mạng, để cả lớp dùng chung một Wi-Fi vẫn chơi được.
- Máy chủ không tự sửa bảng dữ liệu. Bản cập nhật có thêm cột thì chạy `npm run db:init` trước khi đưa lên mạng.
- Khoá API chỉ nằm trong `.env` hoặc trên Vercel. Không đưa khoá hay mật khẩu lên GitHub, không gửi qua chat.

## Bảo mật dữ liệu

- Chỉ chủ quiz xem được đáp án, sửa, xoá và tải kết quả; mỗi lượt chơi hoàn tất chỉ được lưu điểm một lần lên bảng xếp hạng và mỗi trợ giúp chỉ dùng một lần theo bản ghi trên máy chủ.
- Nạp tài liệu từ URL chặn cả các dải IPv6 chuyển tiếp chống SSRF; tệp DOCX được giải nén kiểm tra thực tế (tối đa 50 MB sau giải nén) để chống ZIP bomb.
- Kết nối PostgreSQL mặc định xác thực chứng chỉ TLS (`rejectUnauthorized: true`), máy chủ gửi kèm các header bảo mật (`CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `HSTS` ở production) và xác minh OTP trong giao dịch khoá dòng.
- Khi email được xác minh lần đầu, mật khẩu, liên kết Google và các phiên đăng nhập có từ trước bị gỡ.
- File sao lưu chứa tên người dùng và mật khẩu đã băm, bản cũ còn có thể chứa số điện thoại. Không commit, không gửi cho người khác.

## Giới hạn cần biết

- Bài học, câu hỏi, ca bệnh, tổn thương minh hoạ và Daily Quiz chưa được giảng viên duyệt.
- AI có thể trả lời sai, và có lúc mất hơn một phút khi nhà cung cấp quá tải.
- Mô hình 3D cần mạng để tải lần đầu. Bản điện thoại mới thử bằng trình duyệt giả lập, chưa thử trên iPhone thật.
- Chưa có thanh toán và gói trả phí.

Danh sách đầy đủ: [docs/gioi-han.md](docs/gioi-han.md).

## Đọc thêm

- [Quy tắc chung khi viết code](GEMINI.md) và [mô tả từng phần](docs/context/)
- [API](docs/context/api.md), [dữ liệu](docs/context/data.md), [cách AI hoạt động](docs/context/ai.md)
- [Kế hoạch Nhóm A](docs/ke-hoach-trien-khai-nhom-a.md), [thiết kế Ca trực Y4–Y6](docs/thiet-ke-ca-truc-vignette-y4-y6.md), [thiết kế Thi chạy trạm tự gõ tên](docs/thiet-ke-thi-chay-tram-tu-go-ten.md)
- [Từng file làm gì](docs/context/source-tree.md)
- [Ca kiểm thử chạy tay](docs/test-cases.md)
- [Nguồn và giấy phép](docs/nguon-tham-khao.md).

##Deploy lại trên vercel lần 1