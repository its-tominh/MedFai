# Ca kiểm thử chạy tay

Kiểm thử tự động nằm trong `backend/test/`, chạy bằng `npm test`. Bảng dưới ghi các ca đã chạy thật; TC01, TC02 và TC04 đến TC09 lấy từ hồ sơ LaziFai.

| Mã ca | Loại ca | Dữ liệu và bước thử | Kỳ vọng | Kết quả thực tế | Đạt/Chưa đạt |
|---|---|---|---|---|---|
| TC01 | Bình thường | Đúng cả 5 câu, mỗi câu 1 giây | 1.950 điểm (2.130 điểm khi bật thưởng chuỗi) | `{ score: 1950, correctCount: 5, completionTime: 5 }` | Đạt |
| TC02 | Bình thường | So `pointsFor` frontend và backend ở 121 mốc thời gian (đọc đề 1–4s) | Luôn khớp | Khớp toàn bộ | Đạt |
| TC03 | Không hợp lệ | Lưu điểm với mã người chơi trống, sai định dạng hoặc là số điện thoại (thay ca kiểm tra số điện thoại cũ, 25/12/2026) | 400, nhắc tải lại trang | Từ chối cả 6 giá trị trong test tự động | Đạt |
| TC04 | Không hợp lệ | Quiz có 2 đáp án trùng, thiếu đáp án đúng, chỉ 4 câu | 400, chỉ rõ câu sai | "Câu 4: các đáp án không được trùng nhau." ... | Đạt |
| TC05 | Biên | Câu 1 hết giờ, 4 câu còn lại đúng sau 1 giây (trong thời gian đọc đề) | 1.560 điểm, tổng 34 giây | Đúng như kỳ vọng | Đạt |
| TC06 | Biên / gian lận | `elapsedMs` = -50000, 999999, "abc"; `choice` = 9 | Kẹp về 0–30.000 ms, không sập | Đúng như kỳ vọng | Đạt |
| TC07 | Streak & Boost | Chuỗi đúng ≥ 3, Boost `freeze`, `shield`, `50/50` và ảnh câu hỏi | Thưởng +30/+60/+90; `freeze` = 390đ; `shield` giữ chuỗi; `50/50` loại 2 câu sai cho `single` | 45/45 test tự động đều đạt | Đạt |
| TC08 | Không hợp lệ | Gửi JSON hỏng tới `/preview-score` | 400 | `{"error":"Dữ liệu gửi lên không đúng định dạng JSON."}` | Đạt |
| TC09 | Sự cố | Gửi body khoảng 300 KB | 413 | `{"error":"Dữ liệu gửi lên quá lớn."}` | Đạt |
| TC10 | Bình thường | Chơi và lưu điểm ở cỡ 1440px và 375px: lưu lần đầu, chơi lại cùng tên, rồi đổi sang tên khác trên cùng máy (25/12/2026, máy thử) | Chơi lại cùng tên vẫn một dòng; tên khác thành dòng mới; dòng của mình có chữ "(bạn)" | Đúng như kỳ vọng, không cuộn ngang | Đạt |
| TC11 | Bảo mật | Gọi `GET/POST /api/cron/daily-quiz` khi thiếu `CRON_SECRET`, truyền `?secret=`, Bearer sai và `Authorization: Bearer <CRON_SECRET>` (`serverSecurity.test.js`) | Thiếu `CRON_SECRET` trả 503; `?secret=` và Bearer sai trả 401; Bearer đúng trả 200 | Đạt tự động trong `npm test` | Đạt |
| TC12 | Bảo mật / Cạnh tranh | Xác minh cùng mã OTP 6 số song song, gửi lại OTP song song, replay `attemptId` cho người chơi khác / cùng người chơi ở `POST /api/quizzes/:id/leads`, và gửi cookie `%E0%A4%A` hỏng (`serverSecurity.test.js`) | Chỉ 1 yêu cầu OTP thành công (còn lại 400); gửi lại song song trả 429; cùng `playerId` idempotent không tăng `playCount`, khác `playerId` trả 409; cookie hỏng trả 401/302 không trả 500 | Đạt tự động trong `npm test` | Đạt |
| TC13 | Bảo mật / Đăng ký & Đặt lại mật khẩu | (1) Đăng ký tự động trùng `admin_accounts_username_key` vs trùng `uq_admin_accounts_email` trên `/api/admin/register`, `/api/auth/email-otp/verify`, `/api/auth/google/callback` và ràng buộc `23505` lạ/cũ (so khớp `schema.sql`); (2) Gọi `POST /api/auth/password-reset/request` liên tiếp, chéo username/email (kể cả chữ hoa/field `email`), song song và khi thiếu Resend cho tài khoản tồn tại, không tồn tại, không có email và bị khoá; kiểm tra hồi quy `email/request-verify` (`serverSecurity.test.js`) | Trùng `admin_accounts_username_key` thử lại tạo thành công (201); trùng `uq_admin_accounts_email` hoặc `23505` khác dừng ngay sau 1 lần gọi DB (409 / 302 `auth_error`); `password-reset/request` luôn trả 200 giống hệt nhau (503 đồng nhất khi thiếu Resend), gửi tối đa 1 email trong cooldown, OTP đầu đổi được mật khẩu, còn `email/request-verify` vẫn giữ cooldown 429 | Đạt tự động trong `npm test` | Đạt |
| TC14 | Tải | 60 người chung một IP chơi hết quiz 5 câu, xem điểm, lưu điểm và mở bảng xếp hạng cùng lúc (`rateLimits.test.js`) | Không ai nhận 429; database đọc quiz dưới 10 lần | Đạt tự động trong `npm test` | Đạt |
| TC15 | Bảo mật | Một lượt chơi gọi 130 lần mỗi phút; đoán mật khẩu một tài khoản 11 lần; một mạng đăng nhập sai 100 lần (`rateLimits.test.js`) | Chỉ lượt chơi đó bị chặn từ lần 121; lần đoán thứ 11 bị chặn; mạng bị chặn sau 100 lần sai | Đạt tự động trong `npm test` | Đạt |
| TC16 | Tải | Máy thử riêng, 200 người chung một IP trong 45 giây, database cách 5 ms (26/12/2026) | Không lỗi | 1.488 yêu cầu, 0 lỗi, 95% dưới 0,04 giây; bản cũ chặn toàn bộ khi 40 người chung IP | Đạt |
| TC17 | Tải / Sao lưu | Khởi động máy chủ và mở quiz khi một giao dịch đọc 8 giây đang chạy (26/12/2026) | Mở được ngay | 0,02 giây; bản cũ chờ 6,6 giây | Đạt |
