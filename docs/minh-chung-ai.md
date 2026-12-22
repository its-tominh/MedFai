# Minh chứng dùng AI để xây dựng LaziFai

**Cách đội dùng AI.** Long (frontend) và Duy (backend) viết code cùng Gemini/Copilot, luôn nạp `GEMINI.md` làm chuẩn bắt buộc. Trưởng nhóm giao việc bằng danh sách nhiệm vụ (`progress.md`, ảnh 1), rồi dùng Claude Code (nạp `CLAUDE.md`) để rà soát, sửa và chạy thử trước khi gộp. Mỗi vòng dưới đây: **mục tiêu → yêu cầu cho AI → vấn đề khi thử → yêu cầu sửa → kết quả kiểm tra lại**.

**Vòng 1 — Hiệu ứng Boost toàn màn hình (ảnh 2, 3).**
Mục tiêu: dùng Boost phải có phản hồi rõ ràng, mượt trên điện thoại. Yêu cầu: lớp phủ toàn màn hình, rung màn hình, băng tuyết / khiên / nhát chém, chỉ dùng `transform`/`opacity`. Vấn đề khi thử: lớp băng gần như vô hình trên nền kem, nhát chém bay ra ngoài màn hình. Yêu cầu sửa: tăng độ đậm token băng, xoay nhát chém quanh tâm. Kiểm tra lại: chụp màn hình từng hiệu ứng, thấy rõ; bật "giảm chuyển động" thì chỉ còn mờ dần.

**Vòng 2 — Màn tổng kết kiểu Duolingo, ngưỡng 60% (ảnh 4).**
Mục tiêu: chúc mừng khi đạt ≥ 60%, động viên khi dưới 60%. Yêu cầu: mèo tam thể, xu bay vào bộ đếm điểm, "Điểm thưởng XP". Vấn đề khi thử: xu bay lệch vì hộp thoại có `backdrop-filter`; ứng dụng không có hệ XP nên hiện số XP riêng là bịa số liệu. Yêu cầu sửa: gắn xu vào `body`, "XP" chỉ là nhãn của điểm chính thức do máy chủ tính. Kiểm tra lại: 8 đồng xu tới đúng biểu tượng, bộ đếm dừng ở đúng điểm máy chủ.

**Vòng 3 — AI soạn 3–10 câu, đủ 3 dạng câu hỏi (ảnh 5).**
Mục tiêu: chủ shop chọn số câu; bộ đề luôn có Đúng/Sai, chọn 1 và chọn nhiều đáp án. Yêu cầu: thêm `questionCount`, sửa lời nhắc và schema theo N câu. Vấn đề khi thử với AI thật: 5 câu đạt nhưng 3 và 10 câu lỗi 502, vì AI tự đặt khoá `quizTitle` thay cho `title`. Yêu cầu sửa: đưa khung JSON bắt buộc vào lời nhắc, chấp nhận khoá đặt nhầm. Kiểm tra lại: 3 → 1/1/1, 5 → 3/1/1, 10 → 6/2/2 câu theo từng dạng, đạt ngay lần đầu; chơi thử quiz 3 câu ra màn "Cố gắng lên nào!" đúng 1/3 câu.

## Ảnh minh chứng (5 ảnh)

| # | Ảnh | Nội dung |
|---|---|---|
| 1 | ![Danh sách nhiệm vụ giao cho AI](minh-chung-ai/anh-1-danh-sach-nhiem-vu.png) | `progress.md`: danh sách nhiệm vụ giao cho AI (giảm thời gian đọc đề, thưởng chuỗi, ảnh câu hỏi, 3 Boost, hashtag, ảnh Unsplash) và các lỗi cần sửa; bên phải là ứng dụng đang chạy |
| 2 | ![Yêu cầu hiệu ứng Boost](minh-chung-ai/anh-2-yeu-cau-hieu-ung-boost.png) | Yêu cầu cho AI làm hiệu ứng toàn màn hình và hiệu ứng Boost; bên phải là màn chơi đang thử "Đóng băng giờ" |
| 3 | ![Kết quả giảm thời gian đọc đề](minh-chung-ai/anh-3-ket-qua-diem-doc-de.png) | AI báo cáo kết quả: thời gian đọc đề không trừ điểm giảm từ 2–8 giây xuống 1–4 giây, đồng bộ frontend và backend; cột phải là lịch sử các phiên làm việc với AI |
| 4 | ![Yêu cầu màn tổng kết](minh-chung-ai/anh-4-yeu-cau-man-tong-ket.png) | Yêu cầu nâng cấp màn chúc mừng kiểu Duolingo và kế hoạch AI chia nhỏ (ngưỡng 60%, mèo, xu bay, âm thanh); bên phải là màn kết quả trước khi nâng cấp |
| 5 | ![Kết quả AI soạn 3–10 câu](minh-chung-ai/anh-5-ket-qua-3-10-cau.png) | AI báo cáo phần AI soạn 3–10 câu (những gì làm khác yêu cầu, những gì chưa thử) và danh sách việc đã xong; bên phải là quiz 3 câu chơi thử ra màn "Cố gắng lên nào!" |
