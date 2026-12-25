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
| Video demo (≤ 02 phút) | https://drive.google.com/file/d/1Inw9s5al2QD7y4sS4kE0JmvGGfOzLwKz/view?usp=drive_link |
| Source ZIP | https://drive.google.com/drive/folders/12kAaPcLHbirCV_5KzEuWwqziOSgSDk5u?usp=drive_link |
| Minh chứng dùng AI | https://docs.google.com/document/d/1aw0EiYqz0Zz6nXOWjmbpjcAXwNnjlZWO2yG6g3gnIDQ/edit?usp=drive_link |
| Bảng kiểm thử | Kèm trực tiếp tại [Mục 11 bên dưới](#11-bảng-kiểm-thử) |

## 2. Tính năng chính

5 tính năng theo Đề 03:

| # | Tính năng đề yêu cầu | Trong LaziFai |
|---|---|---|
| 1 | Trang tạo quiz: nhập 05 câu hỏi trắc nghiệm (mỗi câu 04 đáp án), hoặc nhờ AI gợi ý câu hỏi theo chủ đề | Tab **"Tự soạn"** (mặc định 5 câu × 4 đáp án, cho phép thêm/bớt 3–10 câu và đổi dạng câu; câu mới không chọn sẵn đáp án đúng, rời trang khi chưa lưu thì trình duyệt hỏi lại) và tab **"Tạo nhanh bằng AI"** theo chủ đề (kết hợp RAG từ kho tri thức sản phẩm + tự động tìm ảnh minh họa Unsplash cho từng câu hỏi). |
| 2 | Trang chơi: hiển thị từng câu hỏi, đếm ngược 30 giây mỗi câu, tính điểm theo đáp án đúng và tốc độ trả lời | Hiển thị từng câu (`1/N`), đếm ngược 30 giây bằng `requestAnimationFrame` (cảnh báo đỏ khi ≤ 5 giây). Hết 30 giây tự động tính là sai (0 điểm) và chuyển sang câu tiếp theo. Tính điểm theo đáp án đúng + tốc độ trả lời (tối đa 390 điểm/câu trong thời gian đọc đề 1–4s, giảm dần về 100 điểm ở giây 30), kèm thưởng chuỗi đúng (Streak Bonus) và 3 quyền trợ giúp (Boost: Đóng băng giờ, Khiên giữ chuỗi, 50/50). |
| 3 | Màn hình kết quả + form nhập tên/số điện thoại để nhận quà (lưu `localStorage`) | Hộp thoại tổng kết kiểu Duolingo (ngưỡng 60%) + điểm chính thức từ máy chủ. Form nhập Họ tên + SĐT + ô đồng ý nhận quà (không tick sẵn, kể cả khi chơi lại); lưu `qlv_lead`, `qlv_history` vào `localStorage` (có nút xóa lịch sử) và đồng bộ vào PostgreSQL. |
| 4 | Bảng xếp hạng Top 10 người chơi điểm cao nhất | Top 10 sắp xếp theo điểm giảm dần (cùng điểm thì ai hoàn thành nhanh hơn xếp trên); SĐT được che dạng `091****678`; đánh dấu `(bạn)` cho dòng của người chơi hiện tại; tự làm mới mỗi 10 giây. |
| 5 | Nút chia sẻ kết quả (copy nội dung để đăng Facebook) | Nút sao chép sẵn nội dung kết quả (kèm điểm số, hashtag `#MedFai` và link quiz) vào clipboard, đồng thời mở cửa sổ chia sẻ Facebook (`sharer.php`). |

Thanh điều hướng chia ứng dụng thành 3 luồng (mở ứng dụng thì vào thẳng Study; nút "Hướng dẫn" chạy hướng dẫn từng bước riêng của trang hoặc tab Guessing đang mở, dạng Spotlight: cả màn hình tối mờ, chỉ phần đang được chỉ sáng lên và vẫn bấm được; mèo bác sĩ có ở mọi trang, kéo thả để đổi chỗ, ẩn và hiện lại được, vị trí lưu trên trình duyệt; trên điện thoại mèo là nút tròn nhỏ sát mép, tự lánh khi cuộn xuống): **Guessing**, gồm 4 tab trên cùng một mô hình cơ thể người 3D: **Đoán bộ phận** (14 bộ, 190 câu hỏi và chế độ trộn, gồm xương, 19 mốc xương phải bấm đúng chỗ, từng cơ, từng động mạch, tĩnh mạch, thần kinh ở tay chân và thân mình, dây thần kinh sọ, khớp và dây chằng, nội tạng; câu hỏi cơ nằm sâu thì lớp che bên ngoài được bỏ ra sẵn; mỗi lượt tối đa 10 câu ngẫu nhiên, trả lời bằng cách bấm vào mô hình, 2 lần bấm mỗi câu, có gợi ý, hết lượt thì luyện lại được riêng các câu sai; chế độ **Thi chạy trạm**: 10 trạm, mỗi trạm 40 giây, nhìn cấu trúc được tô sáng hoặc mốc được chấm rồi chọn 1 trong 4 tên, hết giờ tự sang trạm sau, kết quả và giải thích chỉ hiện khi xong), **Đoán bệnh** (12 ca bệnh giả định, ca của người bệnh nữ dùng cơ thể nữ; lăn vòng chọn để đổi 6 lớp cơ thể, bấm điểm sáng để thu dấu hiệu rồi chọn chẩn đoán; dấu hiệu nằm đúng cơ quan bị bệnh thì mô hình phóng tới và hiện **tổn thương minh hoạ**, ví dụ thùy phổi đông đặc, ruột thừa sưng đỏ, xương gãy lệch, có nút Tổn thương / Bình thường để so sánh; đoán trúng nhận điểm và thẻ bệnh với màn chúc mừng như phần Quiz) và **Khám phá** (bật/tắt lớp Da, Cơ, Xương, Nội tạng, Mạch máu, Thần kinh, Khớp; rê chuột/chạm hiện tên tiếng Việt, thanh Tách rời ngay trên khung 3D: nửa đầu tách các bộ phận tại chỗ, nửa sau xếp hơn 1.000 bộ phận đang hiện thành bảng, bấm một bộ phận trong bảng thì cơ thể ghép lại và chỉ ra chỗ của nó, tìm kiếm tới từng bộ phận, cơ nằm sâu thì các lớp khác tự mờ đi, cơ thể nam/nữ, chọn mô hình Nét hoặc Nhẹ; nút **Lát cắt** cắt cơ thể theo mặt phẳng ngang, đứng ngang hoặc đứng dọc và đặt ảnh cắt cạnh mô hình, xem được dạng hình vẽ, CT mô phỏng và MRI T1 mô phỏng, có nhãn tên, phóng to, tên mức đốt sống và chiều ảnh theo quy ước đọc phim; chọn bộ phận nào thì lát cắt dời tới bộ phận đó, phóng to sẵn nếu nó rất nhỏ, và vẫn giữ nó trong ảnh khi đổi hướng cắt), **Study** (74 bài giải phẫu tiếng Việt kèm thuật ngữ Latin/Anh, xếp theo 15 khoa của một bệnh viện: Tiếp đón, Khối Nội, Khối Ngoại, Chuyên khoa; mỗi khoa có tiến độ, nút Học khoa này và Kiểm tra khoa 10 câu, một bài có thể thuộc nhiều khoa và dùng chung tiến độ; có 3 chế độ xem: Theo khoa, Theo hệ (11 nhóm, cùng dạng danh sách) và Sơ đồ (lộ trình 11 chặng dạng mindmap); tìm kiếm, lọc theo mức độ, chủ đề (ở chế độ Sơ đồ), trạng thái Chưa học / Đang học / Đã nắm lưu trên trình duyệt, mỗi bài có liên hệ lâm sàng, ít nhất 5 câu tự kiểm tra (2 câu hiện sẵn, còn lại nằm trong phần Trắc nghiệm của tab Kiểm tra; 125 câu ghi rõ tên sách và số trang cạnh lời giải) và danh sách từng bộ phận, riêng cơ có nguyên ủy, bám tận, thần kinh chi phối và động tác; nút Ôn tập hỏi lại bài đã học theo lịch giãn dần 1, 3, 7, 14, 30 ngày, trả lời sai thì bài về mục Cần ôn, câu chưa làm đúng được hỏi trước, mở một bài giữa lượt ôn vẫn quay lại làm tiếp được; bài về cơ có thêm hơn 390 câu hỏi nguyên ủy, bám tận, thần kinh tạo thẳng từ bảng cơ; tìm được từng cơ trên mô hình; nút Luyện trên mô hình mở đúng bộ câu của Đoán bộ phận; chọn bài thì mô hình 3D phóng tới bộ phận, bấm bộ phận thì mở bài tương ứng, nhãn tên có đường chỉ quanh mô hình và nút bật/tắt; nút **Tách rời** kéo riêng các bộ phận của bài ra khỏi nhau, kéo hết thì chúng xếp thành bảng mẫu vật có ghi tên, bấm một mẫu để đọc thông tin của nó; nút chuyển **Giải phẫu | Trí nhớ** trên mô hình tô màu cơ thể và lộ trình theo lịch ôn (xám chưa học, đỏ cần ôn kèm viền nhấp nháy và nhãn chữ, vàng sắp đến hạn, xanh còn nhớ), bấm một vùng để ôn đúng vùng đó hoặc bấm Ôn hết, câu sai được hỏi lại cuối lượt, xong lượt thì vùng đổi từ đỏ sang xanh trên mô hình; đầu trang có thẻ **Ca trực hôm nay**: mỗi ngày một ca bệnh giả định khoảng 5 phút trên màn toàn khung, gồm đọc bệnh án, bấm chỗ tổn thương trên mô hình 3D (cơ thể nam hoặc nữ theo người bệnh) trong 2 lần bấm, xem tổn thương minh hoạ ngay trên mô hình và so sánh với hình bình thường, trả lời 3 câu rồi mèo chúc mừng; thẻ ghi chuỗi ngày và 7 ngày gần đây, trực xong thì thu nhỏ; đang làm dở mà thoát hoặc tải lại trang thì trong ngày vẫn làm tiếp được; xong ca thì xem lại được câu hỏi và đáp án; bài có câu sai vào mục Cần ôn và chuyển đỏ trên bản đồ trí nhớ, cuối ca có nút mở bài liên quan và nút xem bản đồ; mèo ở Guessing và Quiz nhắc một lần mỗi ngày nếu chưa trực) và **Quiz**, gồm **Danh sách quiz** (đứng trước và mở mặc định khi vào Quiz; bố cục kiểu VNOI với số câu, phân loại y khoa, lượt làm, tìm kiếm, lọc, nút Tự tạo ở cuối trang và **Daily Quiz** do AI tự sinh nền mỗi ngày lúc 06:00 GMT+7, đánh số từ ngày 24/10/2024; quiz tạo trước ngày 22/12/2026 là quiz cũ của LaziFai trong database dùng chung nên không hiện ở đây, link trực tiếp vẫn mở được) và **Tạo quiz** (toàn bộ tính năng ở bảng trên, kèm nút công khai lên Danh sách quiz mặc định bật và phân loại chuyên khoa).

**Phóng to mô hình 3D**: nút "Phóng to" ở góc khung 3D của Study, Guessing và Ca trực đưa khung nổi lên giữa màn hình, nền phía sau tối đi. Trong lúc phóng to vẫn chơi, học và trả lời câu hỏi bình thường, bật tắt được cột nội dung bên cạnh; đóng bằng nút "Thu nhỏ", phím Esc, bấm ra ngoài hoặc nút Back.

**Mèo bác sĩ** (con mèo ở góc màn hình, bấm vào để mở khung chat; khi chưa mở thì thỉnh thoảng hiện một bong bóng mẹo nhỏ ở lề trang, trên điện thoại là một dải mỏng ở đáy có nút đóng):
- **Tra cứu**: gõ tên cơ, xương, dây thần kinh, mạch máu, bài học hoặc huyệt (có dấu, không dấu hay gõ tắt "đm", "tm", "tk"; huyệt gõ được cả mã như LI4) để nhận định nghĩa ngắn, mở ngay trên mô hình 3D và xem đoạn sách kèm số trang. Không gọi AI, không tốn lượt; phần đoạn sách cần đăng nhập. Có 91 huyệt thường gặp, chỉ ghi vị trí, mỗi huyệt có link tới bài báo làm nguồn.
- **Hỏi đáp AI** (cần đăng nhập): giải thích cơ chế, so sánh, mẹo nhớ. Mèo tìm trong kho sách rồi mới trả lời, cuối câu ghi "Nguồn: tên sách - tr. N" và bấm vào đọc được đúng đoạn sách đã dùng. Câu so sánh ("X khác gì Y") được trả lời bằng bảng, mỗi ô có nguồn riêng. Trong lúc chờ, khung chat hiện ngay định nghĩa hoặc bảng "Dễ nhầm" có sẵn trong Study rồi tới các đoạn sách vừa tìm được; AI viết tới đâu hiện tới đó. Đóng khung chat trong lúc chờ thì mèo báo bằng bong bóng khi trả lời xong. Mặc định 20 câu mỗi ngày cho một tài khoản, đổi bằng `AI_CHAT_DAILY_LIMIT`.
- **Hình trong sách**: hình giải phẫu có ghi tên phần vừa hỏi hiện ngay trong lúc chờ, dưới câu trả lời và trong Tra cứu; nhãn mang tên đó được khoanh đỏ và ghi rõ dưới hình, bấm vào hình để xem lớn. Cần đăng nhập.
- **Học tiếp từ câu trả lời**: "Xem trên mô hình 3D" mở đúng bộ phận vừa nói tới (trên điện thoại là khung phóng to có thẻ kiến thức bên dưới), cặp dễ nhầm thì có nút "Đặt cạnh nhau"; "Kiểm tra mình" hỏi ngay 3 câu có sẵn về phần đó, không gọi AI, kết quả vào lịch ôn và sổ câu sai của Study, câu sai có nút "Vì sao mình sai?"; "Tạo quiz" điền sẵn chủ đề; "Sao chép" lấy câu trả lời kèm tên sách và trang; dưới cùng là 3 câu nên hỏi tiếp.
- Câu hỏi kể dấu hiệu nguy hiểm của người thật (đau ngực, khó thở, liệt nửa người, muốn tự làm hại mình...) thì khung chat hiện ngay lời khuyên và nút gọi 115, không đợi AI; việc nhận ra dựa trên từ khoá nên có thể sót.
- Đoạn chat được giữ trên trình duyệt khi tải lại trang (30 lượt gần nhất, tối đa 7 ngày), xoá khi bấm "Đoạn mới", đăng xuất hoặc đổi tài khoản.
- Mèo biết bài, bộ phận, câu hỏi vừa làm, ca bệnh vừa đoán xong và các câu sai của lượt Đoán bộ phận, Thi chạy trạm hay quiz vừa chơi để gợi ý câu nên hỏi; câu chưa trả lời, ca đang đoán thì mèo không nhận nội dung, để không thành chỗ xem đáp án. Mèo tự ẩn khi thi thử, chơi quiz có đồng hồ và trong Ca trực.

**Cách học trong Study** (dùng chung cho cả 3 chế độ Theo khoa, Theo hệ, Sơ đồ):
- Bài học chia 4 tab Tóm tắt, Bộ phận, Lâm sàng, Kiểm tra; có ghi chú riêng và nút "Bài khó" để lọc lại sau.
- **Học từng bước**: xem bài, tách rời mô hình, tự nhớ tên, trả lời 3 câu (câu sai được hỏi lại ở cuối). Đúng quá nửa số câu ngay lần đầu thì bài được đánh dấu "Đã nắm".
- **Tự nhớ tên**: tên trên mô hình 3D đổi thành dấu hỏi, người học tự gọi tên, lật thẻ rồi tự chấm; tên hiện dần khi đã nhớ, thẻ quên được hỏi lại ở cuối lượt.
- **Thẻ ghi nhớ cơ**: mặt trước là tên cơ và vị trí trên mô hình, mặt sau là nguyên ủy, bám tận, thần kinh, động tác.
- **Dễ nhầm** (tab Bộ phận): 29 cặp như cơ tròn bé và cơ tròn lớn, van hai lá và van ba lá được đặt cạnh nhau trên mô hình và trong bảng, sau đó tự phân biệt từng đặc điểm.
- **Lịch ôn thi**: chọn ngày thi và các khoa cần ôn, app chia đều bài mới cho từng ngày, xen lượt ôn lại theo lịch giãn cách và dành 1 đến 3 ngày cuối để ôn tổng. Bỏ lỡ một ngày thì phần còn thiếu tự chia cho các ngày sau; nút "Học tiếp" và "Bài tiếp" đi theo phạm vi thi.
- **Thi thử**: chọn khoa và số câu (10, 20, 40, 60), làm bài có đồng hồ (60 giây mỗi câu, tính chung cả bài), đổi đáp án, đánh dấu câu cần xem lại, tải lại trang vẫn làm tiếp được. Đáp án chỉ hiện sau khi nộp hoặc hết giờ, kèm kết quả từng khoa, giải thích và trang sách; câu sai vào lịch ôn và ôn lại được ngay.
- **Kết quả học**: chuỗi ngày học, số câu mỗi ngày trong 14 ngày, tỉ lệ đúng 7 ngày, khoa nên ôn thêm và **sổ câu sai** (câu sai nằm trong sổ tới khi làm đúng ở lượt sau, có nút ôn riêng và nút in ra giấy với đáp án ở phần cuối), kèm điểm các lần thi thử gần đây. Sổ câu sai, nhật ký ngày và điểm thi thử đồng bộ theo tài khoản.
- Đầu trang có kế hoạch hôm nay: ôn bài đến hạn, học bài tiếp theo, trực một ca; việc xong tự đánh dấu.
- Mục tiêu 10 câu mỗi ngày, lời khen khi đúng liên tiếp 3, 5, 10 câu, âm thanh ngắn (tổng hợp bằng Web Audio, có nút tắt) và chuyển động khi trả lời, lật thẻ, nắm xong bài. Máy bật "giảm chuyển động" thì bỏ các hiệu ứng này.

**Mô phỏng** (tab thứ tư của Guessing, chọn được cơ thể nam hoặc nữ) có ba phần chạy ngay trên mô hình 3D:
- **Dòng máu**: hồng cầu chạy theo đường tâm của mạch máu thật trên mô hình, đỏ là giàu oxy, xanh là nghèo oxy, tím là hệ tĩnh mạch cửa. Xem toàn thân hoặc đi theo một giọt máu qua từng chặng của 7 tuyến (phổi, não, tim, tay, ruột và gan, thận, chân) kèm độ bão hoà oxy, áp lực và vận tốc; so sánh phân bố máu lúc nghỉ và lúc gắng sức; hai kịch bản cục máu đông (từ tĩnh mạch chân lên phổi, từ nhĩ trái lên não).
- **Nhịp tim**: quả tim trên mô hình đập thật, các buồng co bóp và bốn van đóng mở theo sáu pha của chu chuyển tim. Xem bổ đôi (có giọt máu chạy qua van), nhìn bốn van từ trên xuống, hoặc nguyên khối; kéo thanh thời gian hoặc kéo trên biểu đồ áp lực và thể tích, chạy chậm tới 0,1 lần, bật tiếng tim T1 và T2.
- **Phân tích lực**: mô hình làm 9 động tác (gập khuỷu, dạng vai, cúi nhấc vật, squat, đứng một chân, kiễng gót, cúi đầu nhìn điện thoại, duỗi cổ tay, tiếp đất), 5 động tác có nhiều cách làm để so sánh. Trọng tâm là chuyển động của cơ: cơ co ngắn thì phồng lên, bị kéo dài thì thon đi, màu đậm dần theo lực, cơ đối kháng đang thả lỏng có màu xanh xám; cạnh mô hình ghi tên cơ chính và việc nó đang làm (co ngắn lại, vừa kéo vừa dài ra, gồng giữ). Chạm vào một cơ để xem riêng cơ đó. Mũi tên lực (lực cơ, lực ép khớp, trọng lượng) tắt sẵn và bật bằng nút; vùng dễ đau hiện một chấm nhỏ khi chọn trong danh sách. Kéo thanh cân nặng và vật mang thì lực và biểu đồ tính lại ngay. Mỗi động tác ghi công thức và nguồn.

Từ 23/12/2026, chữ trên giao diện, chủ đề mẫu và lời nhắc cho AI dùng tên **MedFai** và ngữ cảnh ôn tập của sinh viên y.

## 3. Công nghệ sử dụng

| Lớp | Công nghệ (đúng như mã nguồn) |
|---|---|
| Giao diện | HTML/CSS/JS thuần. Font Fraunces (tiêu đề) + Plus Jakarta Sans (nội dung), tệp nằm trong `frontend/fonts/` nên không cần gọi Google Fonts |
| Đồ họa 3D (Guessing, Study) | Three.js `0.170.0` (ESM, `OrbitControls`, `GLTFLoader`, `MeshoptDecoder`, `RoomEnvironment`) và `open-anatomy-3d@0.1.0` nạp động qua `importmap` từ jsDelivr CDN khi mở màn Guessing hoặc Study, dọn WebGL khi rời màn. Cả hai dùng chung mô hình trong `frontend/models/` (khoảng 2 triệu tam giác khi đứng yên và 0,45 triệu khi xoay, 971 bộ phận ở cơ thể nam, 966 ở cơ thể nữ, có màu và bóng khe tính sẵn, vân cơ, vân xương, mạch nhỏ trên nội tạng vẽ bằng shader, bóng đổ mềm và khử răng cưa dựng thêm khi mô hình đứng yên; mỗi lớp cơ thể được vẽ gộp trong một lệnh thay vì từng bộ phận; bản nhẹ khoảng 0,3 triệu tam giác, 3 MB cho cả hai tệp (tải về khoảng 1,7 MB sau khi nén), tự dùng trên điện thoại, không có bóng đổ; cơ lưng rộng, cơ thành bụng, cơ nhai, cơ mặt, vài cơ nhỏ ở lưng và mu chân nằm ở tệp riêng `more-*.glb`); `open-anatomy-3d` cung cấp danh mục bộ phận và tọa độ khớp |
| Hiệu ứng | CSS thuần: token màu trong `:root`, `@keyframes`, `scroll-snap`, `backdrop-filter` (thẻ và popup kính mờ); View Transitions API khi chuyển màn; `requestAnimationFrame` cho đếm ngược và trượt thẻ; hạt pháo hoa/khói là phần tử DOM chạy bằng CSS (`frontend/js/fx.js`) |
| Máy chủ | Node.js ≥ 20, Express 5.3.0 (ESM). Máy chủ phục vụ luôn thư mục `frontend/` |
| AI | Gemini (`@google/genai`) hoặc Motapis — API tương thích OpenAI chạy model Claude, gọi bằng `fetch` có sẵn trong Node, không thêm thư viện. Embedding luôn dùng Gemini |
| Thư viện | `@google/genai` 2.31.0, `@pinecone-database/pinecone` 9.1.0, `pg` 8.23.1, `express-rate-limit` 8.7.1, `cors` 2.8.6, `dotenv` 18.0.9, `unpdf` 1.8.1 (đọc PDF), `mammoth` 1.13.0 (đọc DOCX) |
| Lưu trữ | PostgreSQL trên Neon (quiz, lead, lượt chơi, tài khoản admin, danh mục tài liệu); Pinecone (vector kho tri thức); `localStorage` phía trình duyệt (lead, lịch sử chơi) |
| Triển khai | Vercel — https://lazifai.vercel.app |


## 4. Tích hợp AI

- **Chế độ đang dùng**: API thật (không có Mock).
  - Sinh quiz: Claude `claude-sonnet-5` qua Motapis (API tương thích OpenAI, gọi bằng `fetch`). Có thể đổi sang Gemini `gemini-3.5-flash` (dự phòng `gemini-3.5-flash-lite`) bằng `PROVIDER gemini`.
  - Embedding và tách câu truy vấn: Gemini `gemini-embedding-001` (768 chiều).
- **Mục đích**: từ chủ đề y khoa người tạo quiz nhập (và bài giảng, giáo trình đã nạp), AI soạn 3–10 câu hỏi tiếng Việt có đáp án và giải thích, trộn 3 dạng câu: chọn 1 đáp án, Đúng/Sai, chọn nhiều đáp án.

**Luồng xử lý** (`backend/aiAgent.js`, `backend/vectorDb.js`):
1. **Kiểm tra đầu vào**: chủ đề 2–150 ký tự; số câu kẹp trong 3–10 (sai thì dùng 5); chỉ admin đăng nhập mới gọi được; tối đa 6 lần/phút.
2. **Lấy ngữ cảnh (RAG)**: AI tách chủ đề thành tối đa 3 câu truy vấn con → tìm bằng hai cách rồi trộn thứ hạng: theo nghĩa (vector Pinecone) và theo từ khoá (chữ lưu trong PostgreSQL, `backend/keywordSearch.js`), **chỉ trong tài liệu của tài khoản đang đăng nhập và kho y khoa chung** (ngưỡng tương đồng 0,55; khi nhiều nhất một đoạn khớp từ khoá của chủ đề thì đoạn trong kho chung chỉ gần nghĩa phải đạt 0,7) → chọn các đoạn gần nhất, chia chỗ cho nhiều tài liệu rồi lấp phần còn trống → đưa khoảng 800 ký tự cho mỗi câu hỏi vào câu lệnh (4.000 ký tự cho 5 câu, 8.000 cho 10 câu).
   - Lúc nạp: chữ được làm sạch theo từng trang (bỏ tên sách, số trang lặp lại), cắt đoạn khoảng 900 ký tự, không vắt qua hai chương hoặc mục lớn, và nhớ số trang PDF cùng tên mục.
   - Với sách đã quét (`backend/vietnameseText.js`): nối lại chữ bị tách ("g iải p h ẫ u" → "giải phẫu"); bỏ mục lục, mục tiêu bài học, nhãn rời trong hình và phần câu hỏi trắc nghiệm, kể cả kiểu "Câu 2: ... A. ... B. ..." và bảng Đúng/Sai (để AI không lấy phương án sai làm kiến thức); từ chối sách bị mất dấu tiếng Việt và hướng dẫn nhận dạng lại.
   - Sách quét hay bị máy đọc nhầm dấu ("thân kinh", "tỉnh mạch", "chỉ phối"): `backend/medicalSpelling.js` sửa theo bảng cụm từ y khoa, chỉ khi tài liệu có từ 5 cụm sai khác nhau trở lên. Số đo bị đọc sai cũng được sửa ("dài 15 em" thành "15 cm", "gấp 909" thành "gấp 90°"). Số 5 bị đọc thành "ð" ("4,ð5 mm" là 4,5 mm) được sửa mỗi khi lấy đoạn sách ra dùng (`repairFives()`), để AI không phải đoán con số.
   - Tìm theo từ khoá không cần Gemini hay Pinecone, nên tài liệu vừa lưu đã dùng được ngay, và vẫn dùng được khi hết hạn mức embedding. Đoạn phải chứa ít nhất 70% số từ của chủ đề, nằm gần nhau hoặc trong tên mục, mới được chọn; danh mục tài liệu tham khảo bị loại và bảng mục tiêu bài học, phần kết luận, chữ rơi ra từ hình vẽ bị hạ điểm. Trước khi gửi cho AI, tên Latin máy đọc sai trong ngoặc và số hình được bỏ đi để đỡ tốn token (`dropMisreadAsides`), chuỗi ký tự rác do máy đọc nét vẽ trong hình cũng được cắt (`dropScanNoise`). Vế chỉ gồm từ chung ("biến chứng", "tiêu chuẩn chẩn đoán") không được tìm riêng, và chủ đề kiểu "Bệnh học X: ..." mà sách không nhắc tới X thì không lấy đoạn nào. Khi kho sách chỉ có 1–2 đoạn nhắc tới chủ đề (ví dụ thuốc hạ huyết áp), AI không bị ép phải hỏi theo sách, câu còn lại ghi "Chưa có nguồn".
   - Chủ đề nhiều vế ("xương, khớp gối và các nhóm cơ chi dưới") được tách ra, các vế lần lượt góp đoạn tốt nhất của mình để vế nào cũng có đoạn sách.
   - `backend/clinicalTerms.js` thêm cách gọi trong sách ("khớp háng" thành "khớp hông", "dây số VII" thành "thần kinh mặt") và cấu trúc giải phẫu đứng sau một dấu hiệu lâm sàng ("bàn tay rủ" tìm "thần kinh quay", "đục thuỷ tinh thể" tìm "thấu kính"). Bảng có khoảng 90 cách gọi khác như "liên sườn" / "gian sườn", "amidan" / "hạnh nhân khẩu cái". Chủ đề chỉ có tên cơ quan hoặc hệ cơ quan ("Tim", "Tuyến vú", "Hệ thần kinh", "Tư thế giải phẫu") được tìm thêm bằng tên các phần của nó. Phần này chỉ giúp tìm đoạn sách, không đổi chủ đề gửi cho AI.
   - Giáo trình dài được nạp nối tiếp, mỗi lượt 100 đoạn; bị ngắt giữa chừng thì bấm "Nạp tiếp". File trên 3 MB được trình duyệt tải lên theo từng phần 3 MB.
   - Daily Quiz: khi kho chung có sách, 2 trong 3 ngày lấy chủ đề mà sách có nội dung, vì quiz này được công khai mà không qua người duyệt.
   - Câu hỏi từ hình trong sách (`backend/figureQuiz.js`) **không gọi AI**: máy chủ tìm hình theo chủ đề (hiểu cả tên sách gọi khác, ví dụ "khớp háng" là "khớp hông"), che một tên thành dấu "?", xoá luôn tên của các đáp án nhiễu trên hình rồi tạo bản nháp. Tên do máy đọc từ sách quét, đã lọc theo chữ trong sách nhưng vẫn cần người tạo đối chiếu.
   - Mèo bác sĩ (`backend/chatRules.js`, `answerChat()` trong `aiAgent.js`) dùng lại đúng kho sách, cách tìm và nhà cung cấp AI ở trên. Máy chủ gửi các đoạn tìm được kèm số thứ tự, AI phải ghi số đoạn sau mỗi ý; máy chủ đổi số thành tên sách và số trang, số không tồn tại thì bỏ. AI không tự viết tên sách hay số trang, và số ghi lệch rõ ràng sang đoạn khác thì được dời về đúng đoạn. Không có đoạn nào phù hợp thì câu trả lời được ghi rõ là chưa có nguồn. Câu so sánh ("X khác Y chỗ nào") được tìm riêng cho từng vế để vế nào cũng có đoạn sách, và trả lời bằng bảng. Câu gõ tắt hoặc không dấu thì trình duyệt gửi kèm tên đầy đủ của bộ phận để tìm đúng sách. AI viết tới đâu máy chủ chuyển tới đó, kèm 3 câu hỏi tiếp mà câu trả lời chưa nói tới. Thẻ cơ, đường đi của dây thần kinh, bài Study và bảng "Dễ nhầm" có sẵn trong MedFai cũng được gửi kèm (`backend/studyFacts.js`), vì sách hay chỉ nhắc tên cơ mà không nói động tác; ý chỉ có ở đó thì không ghi nguồn sách. Phần tìm sách bị lỗi thì AI được báo để không nói nhầm là sách không có. Phần "Tra cứu" chỉ tìm theo từ khoá, không gọi AI. Hình trong sách được chọn theo tên bộ phận ghi trên hình hoặc trong chú thích (`figuresNaming()` trong `figureQuiz.js`), cũng không gọi AI. Câu hỏi có tên huyệt thì vị trí huyệt trong `backend/acupoints.js` được gửi kèm như một đoạn tài liệu; huyệt chưa có trong đó thì AI phải nói là chưa có nguồn.
   - Gói miễn phí của Motapis chỉ nhận 2 yêu cầu cùng lúc: yêu cầu bị từ chối vì lý do này được chờ và gọi lại, tối đa khoảng 28 giây.
3. **Ràng buộc khi gọi AI**: câu lệnh hệ thống bắt viết tiếng Việt, không bịa số liệu/tên riêng/giá, ưu tiên tài liệu tham khảo, nêu rõ số câu từng dạng. Đầu ra bị ép về JSON (Gemini: `responseMimeType: application/json` + `responseSchema` có `enum` dạng câu; Motapis: `response_format: json_object` + khung JSON mẫu trong câu lệnh).

**Kiểm soát đầu ra** (không tin kết quả AI):
- Máy chủ đọc lại JSON, chấp nhận vài tên trường AI hay đặt sai (`quizTitle`, `items`).
- Chạy lại `validateTitle` và `validateQuestions`: đúng số câu, câu hỏi 5–300 ký tự, đúng số đáp án theo dạng câu (Đúng/Sai 2, còn lại 4), đáp án không trùng, đáp án đúng nằm trong phạm vi.
- Tạo lại cùng chủ đề (hoặc Daily Quiz quay lại chủ đề cũ) thì AI nhận danh sách tối đa 20 câu đã hỏi để hỏi ý khác (`listAskedQuestions`).
- Xáo vị trí đáp án của câu 4 lựa chọn (`shuffleOptions` trong `quizRules.js`), vì AI hay đặt đáp án đúng ở A và hầu như không đặt ở D. Giữ nguyên thứ tự khi đáp án là dãy số tăng dần hoặc có nhắc chữ cái ("Cả A và B").
- `missingQuestionTypes`: bắt buộc đủ cả 3 dạng câu.
- Câu "chọn nhiều" mà AI không trả danh sách đáp án đúng thì bị loại, **máy chủ không tự đoán đáp án**.
- Số thứ tự tài liệu AI trích dẫn được đổi thành tên tài liệu thật kèm số trang hoặc chương (sách trong kho chung dùng số in trên sách, xem `backend/bookPages.js`; tài liệu khác ghi "trang PDF"); số nào không tồn tại thì bỏ.
- Với mỗi câu dựa trên tài liệu, AI phải chép kèm một câu trích nguyên văn 8–20 từ. Máy chủ dò câu trích trong các đoạn đã gửi cho AI (bỏ qua dấu câu, hoa thường và dấu tiếng Việt vì sách scan hay sai dấu, bỏ qua cả tên Latin trong ngoặc): tìm thấy thì ghi nguồn theo trang của đúng đoạn đó và hiện câu trích ở khung duyệt nháp, không thấy thì bỏ nguồn và ghi "Chưa có nguồn". Bước này chứng minh câu trích có thật trong tài liệu, không chứng minh câu hỏi và đáp án suy ra đúng từ câu trích, nên người tạo quiz vẫn cần đọc đối chiếu. Với câu một đáp án, nếu câu trích nhắc nguyên văn một lựa chọn sai mà không nhắc đáp án đang đánh dấu, máy chủ cảnh báo để người tạo kiểm tra (`suspectAnswers()`). Câu chọn nhiều bị cảnh báo khi câu trích nhắc đích danh một lựa chọn đang bị coi là sai; câu Đúng/Sai bị cảnh báo khi ghi "Đúng" mà nhận định khác câu trích ở một từ trái nghĩa (trái/phải, trước/sau, động mạch/tĩnh mạch...) hoặc một con số, hay ghi "Sai" mà nhận định chép đúng câu trích; riêng Daily Quiz đăng thẳng không ai duyệt thì soạn lại thêm một lần.
- Sai bất kỳ điều nào ở trên thì AI soạn lại **1 lần**; vẫn sai thì báo lỗi 502 bằng tiếng Việt, không lưu quiz hỏng.
- Quiz AI luôn lưu ở trạng thái **Bản nháp**: người tạo quiz xem, sửa, rồi mới bấm Công khai. Đáp án đúng không bao giờ gửi xuống trình duyệt người chơi.

**Khi AI hoặc dịch vụ ngoài lỗi**:
- Lỗi tạm thời (500/502/503/504, mất mạng): thử lại sau 1,5 giây và 4 giây, rồi chuyển sang model dự phòng. Lỗi 404/429: chuyển thẳng sang model dự phòng. Sai key (400/401/403): dừng ngay. Motapis có lúc từ chối phục vụ ứng dụng của nhóm (trả mã 200 kèm một thông báo thay cho câu trả lời): máy chủ nhận ra, không đưa thông báo đó cho người dùng và nhờ Gemini trả lời thay nếu có `GEMINI_API_KEY`.
- Mọi lỗi đổi thành câu tiếng Việt: hết hạn mức → 429; sai key, sai model, quá tải → 502; thiếu key → 503 (tab "Tự soạn" vẫn dùng được).
- Một trong hai cách tìm bị lỗi thì dùng cách còn lại. Cả hai đều lỗi, chưa có tài liệu hoặc không tìm thấy đoạn liên quan: vẫn tạo quiz bằng kiến thức chung và **hiện cảnh báo** cho người tạo quiz. Bước tách truy vấn lỗi thì chỉ tìm theo chủ đề.
- Unsplash hết lượt hoặc lỗi: quiz vẫn tạo được, câu thiếu ảnh có cảnh báo.

- **Bảo mật khoá API**: khoá chỉ nằm trong biến môi trường của máy chủ (`backend/.env` khi chạy local, Environment Variables trên Vercel), không commit. Trình duyệt chỉ gọi API của máy chủ LaziFai, không bao giờ thấy khoá. Link web nạp vào kho tri thức bị chặn truy cập địa chỉ nội bộ (chống SSRF).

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
MOTAPIS_MODEL=claude-sonnet-5-20250514
MOTAPIS_FALLBACK_MODEL=
PINECONE_API_KEY=        # để trống thì AI chạy không có RAG
PINECONE_INDEX=quiz-lead-knowledge
PINECONE_NAMESPACE=fanpage-knowledge
PINECONE_CLOUD=aws
PINECONE_REGION=us-east-1
RAG_MIN_SCORE=0.55
SHARED_LIBRARY_ADMINS=   # tên đăng nhập được nạp vào kho y khoa chung, phân tách bằng dấu phẩy; để trống = không ai
KNOWLEDGE_MAX_CHARS_PER_ACCOUNT=5000000  # tổng số ký tự tài liệu riêng tối đa của mỗi tài khoản
CORS_ORIGIN=             # chỉ cần khi frontend ở domain khác
TRUST_PROXY=0            # đặt 1 khi chạy sau reverse proxy (Render, Nginx, Cloudflare)
NODE_ENV=                # đặt production khi triển khai để cookie admin có cờ Secure
DATABASE_POOL_MAX=10
BACKUP_DIR=              # thư mục chứa bản sao lưu; để trống = MedFai-backups trong thư mục người dùng
BACKUP_KEEP=30           # số bản sao lưu gần nhất được giữ lại
UNSPLASH_ACCESS_KEY=     # Access Key của Unsplash để tự động tìm/chọn ảnh minh họa cho câu hỏi
AI_BLOCK_PARALLEL=true   # mỗi tài khoản chỉ soạn một quiz AI một lúc; false để tắt
AI_LIMITS_ENABLED=false  # true để bật hạn mức tạo quiz AI theo tài khoản
AI_DAILY_LIMIT=          # lượt/ngày cho tài khoản chưa có gói; để trống = không giới hạn
AI_MONTHLY_LIMIT=        # lượt/tháng cho tài khoản chưa có gói; để trống = không giới hạn
AI_CHAT_DAILY_LIMIT=20   # số câu mỗi tài khoản được hỏi mèo bác sĩ trong một ngày; 0 = tạm tắt
AI_CHAT_PROVIDER=        # để trống = giống AI_PROVIDER; gemini = chỉ mèo bác sĩ dùng Gemini
AI_CHAT_MODEL=           # model riêng cho mèo bác sĩ, nên chọn loại rẻ và nhanh; để trống = dùng model soạn quiz (trên Gemini gọi GEMINI_FALLBACK_MODEL trước cho nhanh)
AI_DAILY_BUDGET_VND=     # trần chi phí AI ước tính mỗi ngày của cả app; để trống = tắt
AI_PRICE_INPUT_VND=      # giá 1 triệu token gửi đi, để ước tính chi phí
AI_PRICE_OUTPUT_VND=     # giá 1 triệu token trả lời
DAILY_QUIZ_ENABLED=true  # tự động sinh Daily Quiz mỗi ngày lúc 06:00 GMT+7
DAILY_QUIZ_EPOCH=2024-10-24   # ngày bắt đầu tính số thứ tự Daily Quiz 1, 2, ...
DAILY_QUIZ_HOUR_VN=6     # giờ chuyển ngày tạo Daily Quiz theo giờ Việt Nam (GMT+7)
CRON_SECRET=             # tuỳ chọn bảo vệ endpoint /api/cron/daily-quiz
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

   Sao lưu (chỉ đọc cơ sở dữ liệu, không gồm phiên đăng nhập) và khôi phục:

   ```bash
   npm run db:backup                                   # ghi một file .json.gz vào BACKUP_DIR
   npm run db:schedule                                 # Windows: tự sao lưu mỗi ngày lúc 21:00 (-- -At 07:30 để đổi giờ, -- -Remove để gỡ)
   npm run db:restore -- "<file .json.gz>"             # chỉ nạp vào cơ sở dữ liệu trống đã chạy db:init
   npm run db:restore -- "<file>" --account <tên>      # chỉ nạp tài khoản đó và quiz của họ
   ```

   File sao lưu chứa SĐT người chơi và mật khẩu đã băm: không commit, không gửi cho người khác. Kết quả từng lần chạy nằm trong `backup.log` cùng thư mục.

2. **AI tạo quiz** (chọn một):
   - **Gemini**: điền `GEMINI_API_KEY`, đặt `AI_PROVIDER=gemini` (hoặc để trống và không điền `MOTAPIS_API_KEY`).
   - **Motapis**: điền `MOTAPIS_API_KEY`, `MOTAPIS_BASE_URL=https://motapis.com/v1`, `AI_PROVIDER=motapis` (hoặc để `AI_PROVIDER` trống). Vẫn cần `GEMINI_API_KEY` cho embedding/RAG.
3. **Pinecone** (không bắt buộc): dán key `pcsk_...` vào `PINECONE_API_KEY`, sau đó tạo index 768 chiều, cosine:

   ```bash
   npm run pinecone:init
   ```

   Kho hình cho nút "Tạo từ hình trong sách giải phẫu" và cho hình trong khung chat của mèo bác sĩ (không bắt buộc) nạp bằng file `.jsonl` đã tách sẵn, không nằm trong repo vì là nội dung sách:

   ```bash
   npm run figures:import -- "<đường dẫn hinh.jsonl>"
   ```

4. **Đăng nhập Google OAuth & gửi mã OTP qua Resend** (không bắt buộc khi chạy thử local):
   - **Google OAuth 2.0**: tạo OAuth Client ID tại Google Cloud Console, khai báo Authorized redirect URI là `http://localhost:3000/api/auth/google/callback` (và `https://<tên miền>/api/auth/google/callback` khi deploy), điền `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` và `APP_BASE_URL` trong `backend/.env`.
   - **Resend** (mã OTP 6 số cho đăng nhập email, xác minh email và quên mật khẩu): điền `RESEND_API_KEY` và `EMAIL_FROM` trong `backend/.env`.

5. **Tài khoản admin đầu tiên** (lệnh sẽ hỏi tên đăng nhập, tên hiển thị, mật khẩu từ 8 ký tự):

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
- Trên Vercel, `backend/vercel.json` chỉ cho deploy khi `main` thay đổi; nhánh khác và PR không có bản xem thử. `regions` đặt máy chủ ở Singapore (`sin1`), cùng nơi với cơ sở dữ liệu Neon; đổi vùng của Neon thì đổi cả ở đây. Cần xem thử một nhánh thì tạm thêm `"<tên nhánh>": true` vào `git.deploymentEnabled`.

## 6. Cấu trúc thư mục

```text
VIBE-CODING-2026/
├── frontend/                 # Máy chủ phục vụ tĩnh thư mục này
│   ├── index.html            # Khung SPA: 8 <section id="screen-..."> (guessing, study, shift, bank, create, play, result, leaderboard); script nội tuyến cho màn chào, popup + hướng dẫn từng bước riêng cho mỗi trang và mỗi tab Guessing, mèo gợi ý kéo thả được, dải thẻ vuốt lặp vô hạn; danh sách modulepreload và nạp trước dữ liệu Study để trang mở nhanh hơn
│   ├── style.css             # Giao diện sáng tông hồng đào, biến màu trong :root
│   ├── mascot-doctor.svg     # Linh vật mèo tam thể mặc áo blouse trắng (màn chào, góc màn hình)
│   ├── mascot-logo.svg       # Đầu mèo áo blouse: logo thanh trên và biểu tượng tab
│   ├── data/
│   │   ├── study-roadmap.json   # Nội dung 74 bài của trang Study, nguồn sách của từng câu (sửa hoặc thêm bài tại đây)
│   │   ├── study-departments.json # Khoa bệnh viện của trang Study: 4 khối, 15 khoa và các bài trong từng khoa (đổi khoa của bài tại đây)
│   │   ├── study-muscles.json   # Nguyên ủy, bám tận, thần kinh chi phối và động tác của từng cơ (khóa trùng MUSCLE_VI hoặc PART_VI trong anatomyVi.js)
│   │   ├── study-joints.json    # Chỗ bám và vai trò của 46 dây chằng, sụn, bao khớp, đường đi của 13 dây thần kinh, kèm trang sách
│   │   ├── part-lessons.json    # Bộ phận nhỏ chỉ thuộc bài học qua nhóm lớn của nó (nhánh thần kinh, mạch, dây chằng): mèo bác sĩ biết mở bài nào
│   │   ├── study-compare.json   # 29 cặp cấu trúc dễ nhầm của trang Study: hai cột so sánh và mẹo nhớ
│   │   ├── study-mesh-map.json  # Ánh xạ id bài <-> tên mesh, lớp hiển thị và góc nhìn trên mô hình 3D
│   │   ├── guess-parts.json     # Bộ câu hỏi của trò Đoán bộ phận (sửa hoặc thêm câu tại đây)
│   │   ├── guess-cases.json     # Các lớp của vòng lăn và ca bệnh của trò Đoán bệnh (`sex` của mỗi ca chọn cơ thể nam hay nữ)
│   │   ├── case-lesions.json    # Tổn thương minh hoạ của 20 ca bệnh: bộ phận, kiểu tổn thương, vị trí, màu, góc nhìn và lời giải thích (dùng chung cho Đoán bệnh và Ca trực)
│   │   ├── sim-blood.json       # Mô phỏng dòng máu: tuyến, kịch bản cục máu đông, chữ và số liệu của từng mạch, phân bố cung lượng tim, nguồn
│   │   ├── sim-paths.json       # Đường tâm mạch máu tính sẵn từ mô hình 3D nam và nữ (thay tệp .glb làm mạch đổi chỗ thì phải tính lại)
│   │   ├── sim-heart.json       # Nhịp tim: sáu pha, bốn van, cách xem, nguồn
│   │   ├── sim-forces.json      # Phân tích lực: tư thế từng động tác, cơ, mũi tên, vùng dễ đau, công thức, nguồn
│   │   └── shift-cases.json     # 20 ca của Ca trực hôm nay: bệnh án, giới tính người bệnh (`sex`), chỗ tổn thương trên mô hình, 3 câu hỏi và bài Study liên quan (thêm ca tại đây)
│   ├── fonts/                # Phông chữ Fraunces và Plus Jakarta Sans (woff2, tách phần Latin, tiếng Việt, ký tự khác), giấy phép OFL.txt
│   ├── models/               # body-male.glb, body-female.glb (mô hình 3D dùng chung cho Guessing và Study), bản nhẹ body-male-lite.glb, body-female-lite.glb; more-*.glb (cơ lưng rộng, cơ thành bụng, cơ nhai, cơ mặt, vài cơ nhỏ ở lưng và mu chân, mạch cổ và não, dây chằng và sụn khớp, tủy sống và thần kinh ngoại biên, giấy phép CC BY-SA 4.0) và ATTRIBUTION.md (nguồn, giấy phép, phần đã chỉnh)
│   └── js/
│       ├── app.js            # state chung, api(), storage, toast, copyText, setBusy, showScreen + lịch sử Back/Forward
│       ├── auth.js           # Tài khoản và đăng nhập toàn ứng dụng: Google OAuth 2.0, Email OTP 6 số, Mật khẩu, Quên mật khẩu, Liên kết email, tự nhận phiên lúc khởi động
│       ├── guessing.js       # Luồng Guessing (#guessing): 4 tab Đoán bộ phận, Đoán bệnh, Khám phá, Mô phỏng; nạp khung 3D trong enter(), dọn trong leave()
│       ├── partGame.js       # Trò Đoán bộ phận: lượt chơi, chấm điểm, gợi ý, danh sách câu
│       ├── stationGame.js    # Chế độ "Thi chạy trạm" của Đoán bộ phận: 10 trạm, đồng hồ, kết quả
│       ├── stationRules.js   # Tên đáp án, tên sai gần đúng, cách tính bấm trúng mốc xương và câu vừa làm gửi cho mèo (hàm thuần)
│       ├── caseGame.js       # Trò Đoán bệnh: vòng lăn đổi lớp, dấu hiệu, chẩn đoán, bộ thẻ bệnh
│       ├── lesionShape.js    # Phép dựng tổn thương trên lưới 3D: đổi màu, sưng, nổi cục, rách, gãy, đứt, mở ô nhìn vào trong, thêm khối (không dùng DOM)
│       ├── lesionView.js     # Gắn tổn thương lên khung 3D và gỡ ra trở lại mô hình gốc, đưa camera tới chỗ bệnh
│       ├── lesionStage.js    # Phần chung của Đoán bệnh và Ca trực: nạp tổn thương, dựng sẵn, nút Tổn thương / Bình thường, nhãn minh hoạ
│       ├── simTab.js         # Tab Mô phỏng: chọn kịch bản, nút chạy, thanh thời gian, biểu đồ, cột giải thích
│       ├── simFlow.js        # Dòng máu: ghép đường mạch thành vòng kín, hồng cầu và giọt máu được theo dõi trên canvas 2D
│       ├── simForce.js       # Phân tích lực: diễn động tác, cơ co hay giãn, tô cơ, mũi tên lực và vùng dễ đau (bật khi cần)
│       ├── simPhysics.js     # Phép tính cân bằng đòn bẩy của từng động tác (hàm thuần, có kiểm thử)
│       ├── simHeartTab.js    # Nhịp tim: cách xem, giọt máu, biểu đồ áp lực và thể tích, tiếng tim, cột bên
│       ├── simHeart.js       # Quả tim 3D đang đập: biến dạng lưới tim, lá van đóng mở, mặt cắt
│       ├── simHeartCycle.js  # Áp lực, thể tích, độ mở van theo thời gian trong một nhịp
│       ├── simPose.js        # Gắn bộ khung xương ẩn vào mô hình để cử động được, vật cầm tay
│       ├── bodyViewer3d.js   # Khung 3D dùng chung cho Guessing và Study: ánh sáng, chọn bộ phận, đánh dấu, tách rời; vẽ theo nhu cầu, trả WebGL khi rời màn
│       ├── anatomyVi.js      # Từ điển giải phẫu tiếng Việt cho 147 bộ phận, tên từng cơ, xương, mạch máu, thần kinh, phần nội tạng riêng và bộ lọc tìm kiếm không dấu, nhận cả tên gọi khác như "gian sườn", "khớp hông" (dùng chung cho Guessing và Study)
│       ├── stillRender.js   # Ảnh đứng yên của khung 3D: bóng đổ mềm, bóng ở khe và khử răng cưa khi mô hình nghỉ
│       ├── fastRaycast.js   # Dò tia nhanh khi rê chuột và bấm vào mô hình (chia lưới thành cụm 64 tam giác)
│       ├── study.js          # Luồng Study (#study): danh sách khoa, sơ đồ lộ trình, bộ lọc, tiến độ, ôn tập giãn cách, panel bài học, liên kết hai chiều với mô hình 3D
│       ├── bodySlice.js      # Tính lát cắt từ lưới 3D: tô nhãn bộ phận, buồng tim, đường thở, dịch não tủy; phối màu hình vẽ, CT, MRI (không dùng DOM)
│       ├── sliceView.js      # Khung Lát cắt của Khám phá: thanh kéo, ba mặt phẳng, nhãn tên, phóng to, ảnh dán lên mô hình 3D
│       ├── studyBody3d.js    # Lớp nối của Study với bodyViewer3d.js: đổi ánh xạ bài học thành lớp hiện, lớp mờ và góc nhìn
│       ├── studyQuestions.js # Câu hỏi ôn của Study: câu soạn sẵn và câu tạo từ study-muscles.json, chọn phương án sai không trùng mốc với đáp án
│       ├── studyCards.js     # Lượt thẻ ghi nhớ (tự nhớ tên, thẻ cơ): chọn thẻ, hỏi lại thẻ quên (hàm thuần, có kiểm thử)
│       ├── studySound.js     # Âm thanh ngắn của Study tổng hợp bằng Web Audio, dùng chung nút tắt tiếng qlv_sound
│       ├── studyMemory.js    # Bản đồ trí nhớ: lịch ôn 1, 3, 7, 14, 30 ngày, trạng thái nhớ, bài nào tô màu cho bộ phận nào (hàm thuần, có kiểm thử)
│       ├── studyExam.js      # Lịch ôn thi: chia bài mới và lượt ôn cho từng ngày tới hôm thi (hàm thuần, có kiểm thử)
│       ├── studyExamCard.js  # Thẻ "Lịch ôn thi" trên trang Study: đặt lịch, việc hôm nay, lịch từng ngày
│       ├── studyMock.js      # Thi thử: chia câu cho các khoa, chấm điểm (hàm thuần, có kiểm thử)
│       ├── studyMockCard.js  # Màn "Thi thử" trên trang Study: chọn đề, làm bài có đồng hồ, kết quả
│       ├── studySearch.js    # Tìm bài theo từ trọn vẹn, từ khoá bệnh và tên thường gọi (hàm thuần, có kiểm thử)
│       ├── studyStats.js     # Nhật ký học theo ngày, sổ câu sai, khoa cần ôn thêm (hàm thuần, có kiểm thử)
│       ├── studyStatsCard.js # Thẻ "Kết quả học" trên trang Study
│       ├── studyLabels.js    # Nhãn tên có đường chỉ quanh mô hình 3D của Study: chọn bộ phận nhìn thấy, xếp cột trái phải, kéo dây
│       ├── shift.js          # Ca trực hôm nay (#ca-truc): thẻ đầu trang Study, màn toàn khung, lời nhắc của mèo
│       ├── shiftLog.js       # Sổ trực: chuỗi ngày, 7 ngày gần đây, chọn ca cho hôm nay (hàm thuần, có kiểm thử)
│       ├── companionChat.js  # Khung chat của mèo bác sĩ: Tra cứu, Hỏi đáp AI hiện chữ dần, trích dẫn trang sách, mở mô hình 3D, kiểm tra nhanh, tạo quiz
│       ├── companionLookup.js # Tra tên cơ, xương, thần kinh, mạch máu và bài học trong dữ liệu có sẵn; nhận ra bộ phận, cặp dễ nhầm và dấu hiệu nguy hiểm trong câu hỏi (hàm thuần, có kiểm thử)
│       ├── modelFocus.js     # Phóng to khung 3D ra giữa màn hình (Study, Guessing, Ca trực): mở, đóng, cột bên, nút Back
│       ├── modelQuality.js   # Chọn mô hình 3D bản nét hoặc bản nhẹ theo máy và theo lựa chọn của người dùng, tải sẵn mô hình
│       ├── modelFiles.js     # Địa chỉ và phiên bản các tệp mô hình 3D
│       ├── viewGestures.js   # Cử chỉ trên khung 3D: hai ngón phóng to và dời, chạm hai lần, tâm xoay, lướt bảng mẫu vật
│       ├── partBatch.js      # Vẽ gộp các bộ phận của một lớp cơ thể trong một lệnh
│       ├── questionBank.js   # Danh sách quiz công khai (#bo-cau-hoi, mặc định khi mở Quiz): bảng kiểu VNOI, lọc phân loại, Daily Quiz và nút Tự tạo ở cuối trang
│       ├── createQuiz.js     # Màn Tạo quiz: 6 tab (AI, Tự soạn, Tài liệu ôn tập, Quiz của tôi, Chơi thử, Bảng xếp hạng), tùy chọn công khai mặc định bật, phân loại, đính kèm ảnh, streak, xuất CSV
│       ├── playQuiz.js       # Màn Chơi (độc lập cho khách qua link /?quiz= và nhúng trong tab Chơi thử của Tạo quiz): mở quiz, đếm ngược 30 giây, /check, điểm xem trước, chuỗi đúng & 3 Boost trợ giúp
│       ├── fx.js             # Hiệu ứng toàn màn hình khi chơi: lớp phủ, rung màn hình, băng/khiên/chém, nổ chuỗi điểm, kim tuyến rơi
│       ├── celebrate.js      # Màn tổng kết (ngưỡng 60%): mèo đất nặn áo blouse, đường điện tim, kim tuyến, âm thanh tổng hợp bằng Web Audio, xem đáp án
│       ├── progressSync.js   # Đồng bộ tiến độ Study, Guessing, Ca trực theo tài khoản khi đã đăng nhập
│       ├── spotlight.js      # Lớp tối của hướng dẫn từng bước, khoét lỗ sáng đúng phần đang được chỉ
│       ├── clayCat.js        # Mèo đất nặn tách lớp SVG cho màn tổng kết
│       ├── resultLead.js     # Màn Kết quả: /preview-score, form lead, lưu localStorage, chia sẻ
│       └── leaderboard.js    # Màn Bảng xếp hạng (độc lập cho khách qua link /?quiz= và nhúng trong tab Bảng xếp hạng của Tạo quiz): Top 10, tự làm mới 10 giây
├── backend/
│   ├── server.js             # Toàn bộ route Express, xác thực đa phương thức bằng cookie phiên, giới hạn tần suất, xử lý lỗi
│   ├── authProvider.js       # Google OAuth 2.0 (PKCE), gửi mã OTP 6 số qua Resend, băm OTP và quy tắc liên kết tài khoản an toàn
│   ├── db.js                 # Toàn bộ câu SQL (tham số $1, $2, ...)
│   ├── quizRules.js          # Luật chung: kiểm tra câu hỏi/ảnh, tính điểm, thưởng chuỗi, Boost, chuẩn hoá SĐT/tên, ẩn đáp án
│   ├── aiAgent.js            # Sinh quiz (Gemini hoặc Motapis): tách truy vấn, prompt, JSON, thử lại + model dự phòng
│   ├── vectorDb.js           # Pinecone + embedding: cắt đoạn theo chương và trang, nạp, xoá, tìm ngữ cảnh trong tài liệu được phép
│   ├── knowledgeSources.js   # Lấy chữ từ PDF (theo trang)/DOCX/TXT/MD và link web (chống SSRF), làm sạch văn bản
│   ├── vietnameseText.js     # Sửa lớp chữ của sách tiếng Việt đã quét, bỏ trắc nghiệm và mục lục (hàm thuần, có kiểm thử)
│   ├── medicalSpelling.js    # Sửa cụm chữ y khoa bị máy đọc sai trong sách quét (hàm thuần, có kiểm thử)
│   ├── clinicalTerms.js      # Từ đồng nghĩa y khoa và dấu hiệu lâm sàng -> cấu trúc giải phẫu, cho tìm theo từ khoá (hàm thuần)
│   ├── keywordSearch.js      # Tìm theo từ khoá: tách cụm từ, chấm điểm đoạn, trộn thứ hạng với tìm theo nghĩa (hàm thuần)
│   ├── figureQuiz.js         # Câu hỏi che tên từ hình trong sách: tìm hình theo chủ đề, che tên trên PNG, chọn đáp án nhiễu; tìm hình có ghi tên bộ phận cho mèo bác sĩ (hàm thuần, không gọi AI)
│   ├── progressRules.js      # Kiểm tra và gộp tiến độ học của hai máy
│   ├── aiUsage.js            # Ghi lượt gọi AI, token, chi phí ước tính; chặn chạy trùng, hạn mức, trần chi tiêu
│   ├── acupoints.js          # Vị trí 91 huyệt kèm nguồn, nhận ra huyệt trong câu hỏi (hàm thuần, có kiểm thử)
│   ├── bookPages.js          # Đổi trang PDF sang số in trên sách cho kho y khoa chung (hàm thuần, có kiểm thử)
│   ├── chatRules.js          # Mèo bác sĩ: kiểm tra câu hỏi, câu lệnh cho AI, đổi số trích dẫn thành tên sách và trang (hàm thuần, có kiểm thử)
│   ├── studyFacts.js         # Kiến thức có sẵn trong Study liên quan tới câu hỏi, gửi kèm cho mèo bác sĩ (có kiểm thử)
│   ├── errors.js             # AppError(status, thông điệp tiếng Việt)
│   ├── staticFiles.js        # Gửi tệp frontend kèm chỉ dẫn lưu đệm (mô hình 3D và phông chữ giữ một năm, tệp khác hỏi lại theo nội dung), chia tệp mô hình lớn thành từng đoạn
│   ├── sql/schema.sql        # DDL chạy lại được (IF NOT EXISTS)
│   ├── scripts/              # initDb.js, backupDb.js + restoreDb.js (sao lưu, khôi phục), scheduleBackup.ps1 (đặt lịch sao lưu trên Windows), initPinecone.js, importFigures.js (nạp hình trong sách), createAdmin.js, capture3d.js (chụp mô hình 3D từ 4 góc, cần Playwright cài riêng)
│   ├── test/                 # Kiểm thử tự động (npm test), mỗi tệp *.test.js theo tên module nó kiểm; các tệp *Data.test.js kiểm dữ liệu trong frontend/data
│   ├── vercel.json           # Vercel chỉ deploy nhánh main, máy chủ đặt ở Singapore
│   ├── .env.example          # Mẫu biến môi trường (không có giá trị thật)
│   └── package.json
├── docs/
│   ├── context/              # Mô tả chi tiết từng phần cho AI lập trình (màn hình, dữ liệu, AI, giao diện, API), chỉ đọc khi cần sửa phần đó
│   ├── architecture/         # Sơ đồ kiến trúc (architecture.json)
│   └── minh-chung-ai/        # Ảnh minh chứng dùng AI
├── GEMINI.md                 # Quy tắc chung của nhóm và mục lục docs/context/, nạp ở mỗi phiên AI
├── CLAUDE.md                 # Hướng dẫn riêng cho Claude Code, nạp GEMINI.md
└── README.md
```

## 7. Truy cập và phân quyền

- **Người dùng chưa có tài khoản (khách)**:
  - Làm được quiz công khai, Daily Quiz và link chia sẻ `/?quiz=<id>`, học Study / Guessing / Ca trực nhưng tiến độ chỉ lưu cục bộ trên trình duyệt đang dùng (`localStorage`).
  - Hạn chế: không hỏi đáp AI với mèo bác sĩ và không xem đoạn sách khi tra cứu, không tạo được quiz AI/tự soạn, không nạp tài liệu ôn tập RAG, không quản lý "Quiz của tôi" / xuất CSV và không đồng bộ tiến độ giữa nhiều thiết bị.
  - Khi mở bằng link `/?quiz=<id>`, giao diện ẩn điều hướng ngoài quiz nhưng vẫn giữ nút tài khoản ở góc phải trên để người có tài khoản đăng nhập hoặc quay về trang học đầy đủ.
- **Người dùng đã tạo tài khoản MedFai**:
  - Tham gia toàn bộ tính năng: đồng bộ tiến độ Study / Bản đồ trí nhớ / Guessing / Ca trực qua nhiều thiết bị, tạo quiz AI & tự soạn, nạp tài liệu ôn tập, quản lý quiz và xuất CSV, tự điền tên hiển thị ở màn Kết quả.
  - Hỗ trợ 3 phương thức đăng nhập: **Google / Gmail** (OAuth 2.0 + PKCE, `/api/auth/google`), **Mã Email OTP 6 số** gửi qua Resend (`/api/auth/email-otp/*`, dùng được cho mọi nhà cung cấp email và trình duyệt nhúng Facebook/Zalo) và **Email hoặc tên đăng nhập + Mật khẩu** (tối thiểu 8 ký tự, tự đăng nhập ngay khi đăng ký, có Quên mật khẩu qua OTP 6 số và Liên kết/Xác minh email).
  - Phiên lưu ở cookie `qlv_admin_session` (`HttpOnly; SameSite=Lax`, `Secure` khi HTTPS/production), thời hạn 30 ngày và tự động gia hạn trượt khi còn dưới 15 ngày. CSDL lưu thêm bảng `account_identities` (liên kết Google) và `auth_challenges` (mã OTP đã băm SHA-256).
  - Khi email của một tài khoản được xác minh lần đầu bằng mã đăng nhập hoặc mã quên mật khẩu, mật khẩu, liên kết Google và các phiên đặt trước đó bị gỡ; người dùng đặt lại mật khẩu mới trong tài khoản nếu cần.
  - Chỉ chủ quiz xem được đáp án, sửa, xoá và xuất CSV. Daily Quiz và quiz không có chủ thì không tài khoản nào làm được các việc này.
  - Mỗi tài khoản chỉ thấy quiz và tài liệu riêng của mình (Pinecone namespace `<PINECONE_NAMESPACE>--<id tài khoản>`), cùng danh sách kho y khoa chung (`<PINECONE_NAMESPACE>--shared`). Chỉ tài khoản có tên trong `SHARED_LIBRARY_ADMINS` được nạp hoặc xoá ở kho chung.
  - Ngăn lưu được ghi theo từng tài liệu, nên đổi `PINECONE_NAMESPACE` không làm mất tài liệu đã nạp.
- **Tài khoản demo cho Ban Giám Khảo**:
  - Tên đăng nhập: `minh1234`
  - Mật khẩu: `Taxadmin?24?`

## 8. Giới hạn hiện tại

- Đồng bộ tiến độ: chỉ chạy khi đã đăng nhập; mỗi lần gộp hai máy, bài trả lời sau quyết định lịch ôn. Ca trực đang làm dở và cài đặt hiển thị vẫn chỉ nằm trên từng trình duyệt.
- Hạn mức và trần chi tiêu AI: đã có nhưng mặc định tắt, chi phí chỉ là ước tính theo giá điền trong `.env` và chưa gồm tiền embedding. Dùng thử và thanh toán mới có bảng (`plans`, `subscriptions`, `payments`), chưa có màn hình hay cổng thanh toán.
- Mèo bác sĩ: câu trả lời do AI viết từ đoạn sách tìm được, có thể sai và không dùng để chẩn đoán hay điều trị. Bốn cuốn trong kho chung ghi số trang in trên sách; tài liệu tự nạp ghi số trang của file PDF. Kho huyệt có 91 huyệt, tóm tắt từ bài báo, chờ giảng viên duyệt và chưa có nhiều huyệt thường gặp khác (như Hoàn khiêu, Dũng tuyền). Một câu hỏi AI thường mất 5 đến 40 giây, có lúc Motapis chậm tới gần 2 phút; model mặc định suy nghĩ xong mới gửi gần như cả câu một lúc nên chữ hiện dần chưa giúp được nhiều. Cho riêng mèo dùng Gemini (`AI_CHAT_PROVIDER=gemini`) thì chữ đầu hiện sau 6 đến 13 giây (đo 15 câu, `gemini-3.5-flash-lite`, lúc Gemini quá tải thì khoảng 21 giây), nhưng bản miễn phí có giới hạn số câu mỗi ngày. Khoá Gemini miễn phí hết hạn mức embedding trong ngày thì mèo chỉ còn tìm sách theo từ khoá. Bàn phím ảo mới thử bằng giả lập, chưa thử trên iPhone thật. Cơ sở dữ liệu tạo trước ngày 25/12/2026 phải chạy lại `npm run db:init` thì phần Hỏi đáp mới hoạt động.
- Sao lưu tự động chỉ chạy trên máy đã đặt lịch, khi máy bật và đã đăng nhập Windows. Vector trong Pinecone không nằm trong bản sao.
- Điện thoại: tốc độ và giao diện được đo trên trình duyệt giả lập điện thoại (Chromium), chưa đo trên máy thật và chưa thử trên Safari của iPhone.
- Daily Quiz: chỉ tự sinh khi máy chủ đang chạy, đã nối cơ sở dữ liệu và có khoá AI; câu hỏi do AI soạn và lên danh sách ngay, chưa được giảng viên hay bác sĩ duyệt.
- Guessing: câu hỏi và 12 ca bệnh do AI biên soạn, chưa được giảng viên hay bác sĩ duyệt, chỉ dùng để ôn tập; điểm và thẻ bệnh lưu trên trình duyệt (và theo tài khoản nếu đã đăng nhập), không lên bảng xếp hạng. Mọi máy hiện bản nhẹ trước (tải khoảng 1,9 MB), máy tính tải tiếp bản nét phía sau (khoảng 12 MB) rồi tự thay vào; mở thẳng Mô phỏng thì tab này dùng bản nhẹ tới khi đổi tab. Tên và cách chia các bộ phận nhỏ dựa trên tên trong BodyParts3D, bản dịch tiếng Việt do AI soạn, cần giảng viên soát lại; vân cơ, vân xương, mạch nhỏ trên bề mặt nội tạng và vùng sụn khớp chỉ để dễ nhìn, không phải dữ liệu quét. Cơ lưng rộng, cơ thẳng bụng, cơ chéo bụng trong, cơ ngang bụng, cơ vuông thắt lưng, cơ nhiều chân, các cơ nhai và cơ mặt lấy từ Z-Anatomy rồi nắn cho khớp với xương của mô hình này, nên đường bờ có thể lệch vài mm so với giải phẫu thật. Lớp da là hình người mặc áo ba lỗ và quần thể thao trơn như mô hình giáo khoa; tóc, mi mắt, móng, nếp tay, tĩnh mạch và gân dưới da là phần khắc thêm cho dễ nhìn. Phổi và ranh giới 5 thùy phổi là khối mô phỏng; các lớp bên trong cơ thể nữ được co giãn từ bản nam theo tỉ lệ nữ nên không phải dữ liệu chụp riêng.
- Tổn thương trên mô hình: hình dạng, màu và vị trí của cả 20 tổn thương do AI dựng bằng cách biến đổi mô hình lành, không lấy từ ảnh bệnh nhân hay tiêu bản, và chưa được giảng viên hay bác sĩ duyệt; ứng dụng luôn ghi "Hình minh hoạ, cần giảng viên duyệt" bên cạnh. Một số chỗ được vẽ quá lên để dễ nhìn (khe gãy xương thuyền, vùng nhồi máu mới), lời giải thích ở từng ca có nói rõ.
- Thần kinh ngoại biên, tủy sống và phần lớn dây thần kinh sọ lấy từ Z-Anatomy, đặt theo xương nên đường đi có thể lệch vài mm so với cơ và mạch; các dây chính được làm dày để nhìn rõ. Thần kinh lang thang chỉ có đoạn đến phần trên lồng ngực, chưa có đám rối thắt lưng và cùng tách riêng. Tọa độ 19 mốc xương suy từ chỗ bám của cơ và hình dạng xương, chưa được giảng viên duyệt.
- Lớp Khớp: 188 dây chằng, sụn, bao khớp và mạc giữ gân lấy từ Z-Anatomy, đặt theo xương của từng cơ thể nên có thể lệch vài mm; chưa có mạc giữ gân gấp cổ tay, lát cắt chưa hiện dây chằng, và sụn mặt khớp là vùng ước tính tô trên xương.
- Lát cắt: ảnh được tính từ mô hình 3D trong trình duyệt, không phải phim chụp thật; độ sáng CT và MRI T1 là mức gần đúng cho từng loại mô. Tủy sống dưới đốt cổ C2, khoang mũi và dịch quanh não được dựng thêm theo xương quanh nó; mô hình không có khoang họng sau lưỡi, dây chằng nhỏ và mạch dưới 1 mm, chỗ trống giữa các tạng hiện thành mỡ.
- Vùng chậu của cơ thể nữ: hình dạng từng cơ quan lấy từ nguồn mở, còn vị trí và đường đi (tử cung, vòi trứng, buồng trứng, niệu đạo, đoạn cuối niệu quản, mạch buồng trứng, đại tràng xích ma) do nhóm đặt lại theo mô tả giải phẫu, cần giảng viên duyệt. Nguồn không có dây chằng rộng, dây chằng tròn, động mạch tử cung và cơ quan sinh dục ngoài của nữ nên mô hình cũng không có.
- Mô phỏng nhịp tim: chuyển động của tim được dựng từ mô hình tĩnh theo số liệu chu chuyển tim của người khoẻ lúc nghỉ, không phải ảnh quay tim thật; đường cong vẽ theo giá trị điển hình; cơ nhú không được dựng riêng; chữ do AI biên soạn, chưa được giảng viên duyệt.
- Mô phỏng: lực được tính bằng cân bằng đòn bẩy ở tư thế đứng yên (bỏ qua gia tốc, dây chằng, áp lực ổ bụng, cơ đối kháng cùng co), dùng để so sánh tư thế chứ không để chẩn đoán hay kê bài tập; động tác, mức đậm nhạt của cơ, tốc độ và số chấm hồng cầu là minh hoạ. Nội dung chữ và số liệu do AI biên soạn từ các nguồn ghi trong tab, chưa được giảng viên hay bác sĩ duyệt; việc cơ co ngắn hay dài ra suy từ đường đi của cơ trên mô hình 3D, độ phồng của bụng cơ được làm rõ hơn thật.
- Ca trực hôm nay: 20 ca và 60 câu hỏi do AI biên soạn, chưa được giảng viên hay bác sĩ duyệt; hết 20 ca thì lặp lại từ đầu. Chuỗi ngày tính theo giờ của máy; chưa đăng nhập thì chỉ lưu trên trình duyệt (`localStorage`), nên đổi máy hoặc xóa dữ liệu trình duyệt sẽ mất chuỗi.
- Study: bài thi thử đang làm chỉ lưu trên trình duyệt đang dùng, không đồng bộ qua tài khoản (lịch ôn từ các câu đã trả lời thì có).
- Study: cách xếp bài vào 15 khoa, nội dung 74 bài, phần liên hệ lâm sàng, 546 câu tự kiểm tra (385 câu có dẫn trang sách) và bảng nguyên ủy, bám tận, thần kinh, động tác của từng cơ do AI biên soạn, chưa được giảng viên hay bác sĩ duyệt; chưa đăng nhập thì tiến độ và lịch ôn chỉ lưu trên trình duyệt đang dùng. Ghi chú, dấu bài khó, thẻ đã nhớ và mục tiêu ngày được đồng bộ theo tài khoản sau khi chạy lại `npm run db:init`; chưa chạy thì riêng các mục này chỉ nằm trên trình duyệt. Khi hai máy cùng học một ngày, mục tiêu ngày lấy số lớn hơn chứ không cộng lại. Năm bài Các giác quan, Mắt, Tai, Mũi và xoang cạnh mũi, Lông móng và tuyến da soạn theo sách giải phẫu, có nhãn "Chờ giảng viên duyệt"; chưa có khoa Nhi vì tài liệu hiện có không đủ nội dung. Mô hình 3D không có các chi tiết bên trong tai, lông và móng. Bảng so sánh 29 cặp dễ nhầm do AI biên soạn, chưa được giảng viên duyệt. Mô hình 3D dùng chung với Guessing (thư viện Three.js tải từ jsDelivr CDN), khớp chỉ hiện dạng điểm cầu; bài học về cơ vẫn chia theo nhóm cơ. Bản đồ trí nhớ chỉ tính từ câu trả lời trong Study và Ca trực, chưa tính điểm Guessing; vùng cần ôn nằm sâu có thể bị một vùng cần ôn khác ở lớp ngoài che, khi đó tắt lớp ngoài trong "Các lớp". Khung hẹp chỉ gắn nhãn cho những bộ phận nhìn thấy rõ nhất; bảng mẫu vật của bài có quá nhiều bộ phận thì không ghi tên khi khung nhỏ, bấm Phóng to hoặc bấm từng mẫu để xem tên.
- Motapis: ngày 25/12/2026 có lần từ chối phục vụ với thông báo chỉ dành cho công cụ lập trình. Khi đó Gemini trả lời thay; nếu bị từ chối thường xuyên thì cần chọn nhà cung cấp AI khác.
- Hạn mức dịch vụ bên ngoài: AI soạn quiz có thể chạy quá 60 giây, nhất là quiz 10 câu (trình duyệt báo quá giờ nhưng máy chủ vẫn có thể tạo xong bản nháp). Gemini miễn phí bị giới hạn số lần gọi mỗi phút, còn Unsplash bản thử nghiệm chỉ có 50 lượt tìm ảnh mỗi giờ. Khi hết lượt, quiz vẫn tạo được nhưng thiếu ảnh hoặc phải tự soạn.
- Điểm số và quiz được khoá để giữ công bằng: điểm chỉ do máy chủ tính từ lượt chơi do chính máy chủ cấp, không nhận dữ liệu trình duyệt tự gửi. Quiz đã công khai thì không sửa được câu hỏi, chỉ chỉnh được thời hạn mở/đóng hoặc nhân bản sang quiz mới. Xoá quiz là xoá vĩnh viễn.
- Giới hạn về dữ liệu và nội dung: lịch sử chơi, “Tiếp tục lượt chơi” sau khi tải lại trang và “Xem đáp án” chỉ dùng được trên cùng trình duyệt, cùng phiên. Kho tri thức không đọc được trang ảnh scan (app báo số trang bị bỏ qua), PDF dùng font cũ TCVN3 hay bài đăng Facebook/Instagram/TikTok; mỗi file tối đa 25 MB, mỗi tài liệu tối đa 1.500.000 ký tự, mỗi tài khoản tối đa 5.000.000 ký tự. Số trang trích dẫn là số thứ tự trang trong file PDF, có thể lệch với số in trên giấy. Nạp giáo trình dài cần giữ trang mở. Kho y khoa chung đang trống và chưa có ai được cấp quyền nạp. Mỗi quiz có 3–10 câu, mỗi câu tối đa 4 đáp án.

## 9. Nguồn tham khảo

- Phông chữ Fraunces, Plus Jakarta Sans (giấy phép SIL OFL 1.1, xem `frontend/fonts/OFL.txt`), lấy từ Google Fonts.
- Vị trí huyệt của mèo bác sĩ: bảng huyệt trong các bài báo truy cập mở (CC BY) trên Trials, Chinese Medicine, BMC và Frontiers, tóm tắt lại bằng tiếng Việt; link từng bài nằm trong `backend/acupoints.js` và hiện cạnh mỗi huyệt.
- Mô hình 3D: [open-anatomy-3d](https://github.com/MervinR07/open-anatomy-3d) (mã MIT, mô hình CC BY 4.0, từ BodyParts3D, Human Reference Atlas và MakeHuman).
- Mô hình 3D chi tiết của Guessing và Study: BodyParts3D © The Database Center for Life Science (CC BY 4.0), lấy qua gói npm `@dagno/anatomy-model@0.1.2` (CC BY 4.0).
- Cơ lưng rộng, cơ thành bụng, cơ nhai, cơ mặt, vài cơ nhỏ ở lưng, mu chân, dây chằng, sụn và bao khớp, tủy sống, thần kinh ngoại biên và các dây thần kinh sọ, các xoang tĩnh mạch màng cứng và một phần mạch máu vùng cổ, mặt (`more-*.glb`): [Z-Anatomy](https://github.com/Z-Anatomy/Models-of-human-anatomy) (CC BY-SA 4.0). Được dùng cả khi ứng dụng có thu phí, nhưng phải ghi công và mọi bản chỉnh sửa của các tệp này cũng phải phát hành theo CC BY-SA 4.0; mã nguồn ứng dụng không bị ràng buộc. Chi tiết ở `frontend/models/ATTRIBUTION.md`.
- Số liệu của tab Mô phỏng: danh sách nguồn (Merck Manual, AMBOSS, OpenStax, NIOSH và các bài trên PubMed Central) nằm trong `frontend/data/sim-blood.json`, `frontend/data/sim-heart.json`, `frontend/data/sim-forces.json` và hiện ngay trong từng kịch bản.
- Cách tổ chức trang Study và Guessing tham khảo [AllRoadmap](https://allroadmap.com/) và [Astra Human Body Atlas](https://app.astra-ai.co/en-US/lab/human-body-3d); không dùng mã hay tài nguyên của hai trang này.
- Câu tự kiểm tra có số trang và 5 bài về giác quan, phần phụ của da và 2 bài về thần kinh tay, chân trong Study: *Giản yếu giải phẫu người*, *Bài giảng Giải phẫu học*, Tập 1 và Tập 2 (diễn đạt lại, không chép nguyên văn).
- Tài liệu Google Gen AI SDK (`@google/genai`), Pinecone TypeScript SDK v9, Express 5, node-postgres, Neon.
- Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân (ô đồng ý lưu thông tin trong form).
- Đề bài và tiêu chí chấm vòng loại Vibe Coding 2026.

## 10. Minh chứng dùng AI để xây dựng sản phẩm

Tối đa 1 trang kèm tối đa 5 ảnh/đoạn hội thoại chọn lọc. Ghi mục tiêu → yêu cầu cho AI → vấn đề phát hiện khi thử → yêu cầu sửa → kết quả kiểm tra lại.

## 11. Bảng kiểm thử

Bảng A yêu cầu tối thiểu 6 ca (2 bình thường, 2 đầu vào không hợp lệ, 2 ca biên/sự cố). Toàn bộ ca dưới đây đã được chạy thực tế trên máy chủ kết nối Neon PostgreSQL + AI thật:

| Mã ca | Loại ca | Dữ liệu và bước thử | Kỳ vọng | Kết quả thực tế | Đạt/Chưa đạt |
|---|---|---|---|---|---|
| TC01 | Bình thường | Đúng cả 5 câu, mỗi câu 1 giây | 1.950 điểm (2.130 điểm khi bật thưởng chuỗi) | `{ score: 1950, correctCount: 5, completionTime: 5 }` | Đạt |
| TC02 | Bình thường | So `pointsFor` frontend và backend ở 121 mốc thời gian (đọc đề 1–4s) | Luôn khớp | Khớp toàn bộ | Đạt |
| TC03 | Không hợp lệ | SĐT `123`, `0212345678`, 11 số, có chữ | 400 "Số điện thoại không hợp lệ..." | Từ chối cả 7 giá trị | Đạt |
| TC04 | Không hợp lệ | Quiz có 2 đáp án trùng, thiếu đáp án đúng, chỉ 4 câu | 400, chỉ rõ câu sai | "Câu 4: các đáp án không được trùng nhau." ... | Đạt |
| TC05 | Biên | Câu 1 hết giờ, 4 câu còn lại đúng sau 1 giây (trong thời gian đọc đề) | 1.560 điểm, tổng 34 giây | Đúng như kỳ vọng | Đạt |
| TC06 | Biên / gian lận | `elapsedMs` = -50000, 999999, "abc"; `choice` = 9 | Kẹp về 0–30.000 ms, không sập | Đúng như kỳ vọng | Đạt |
| TC07 | Streak & Boost | Chuỗi đúng ≥ 3, Boost `freeze`, `shield`, `50/50` và ảnh câu hỏi | Thưởng +30/+60/+90; `freeze` = 390đ; `shield` giữ chuỗi; `50/50` loại 2 câu sai cho `single` | 45/45 test tự động đều đạt | Đạt |
| TC08 | Không hợp lệ | Gửi JSON hỏng tới `/preview-score` | 400 | `{"error":"Dữ liệu gửi lên không đúng định dạng JSON."}` | Đạt |
| TC09 | Sự cố | Gửi body khoảng 300 KB | 413 | `{"error":"Dữ liệu gửi lên quá lớn."}` | Đạt |

## 12. Hồ sơ bàn giao

- Source ZIP chứa mã nguồn (`frontend/`, `backend/`) và `README.md` này; chỉ kèm cấu hình mẫu (`backend/.env.example`), không chứa khóa API thật.
- Video tối đa 2 phút thể hiện thao tác thực tế và đủ 5 tính năng.
- Minh chứng dùng AI có liên kết ở Mục 1 và Mục 10; bảng kiểm thử nằm trực tiếp tại Mục 11.
- Tài khoản admin demo: `minh1234` / Mật khẩu: `Taxadmin?24?`.
- Bản nộp trước hạn là căn cứ chấm; không sửa tính năng sau hạn nộp.
