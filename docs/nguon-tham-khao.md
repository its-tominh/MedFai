# Nguồn và giấy phép

Phông chữ, mô hình 3D và nội dung mà MedFai sử dụng.

- Phông chữ Fraunces, Plus Jakarta Sans (giấy phép SIL OFL 1.1, xem `frontend/fonts/OFL.txt`), lấy từ Google Fonts.
- Vị trí huyệt của mèo bác sĩ: bảng huyệt trong các bài báo truy cập mở (CC BY) trên Trials, Chinese Medicine, BMC và Frontiers, tóm tắt lại bằng tiếng Việt; link từng bài nằm trong `backend/acupoints.js` và hiện cạnh mỗi huyệt.
- Thư viện vẽ 3D: [Three.js](https://github.com/mrdoob/three.js) 0.170.0 (giấy phép MIT), bản sao nằm trong `frontend/vendor/`.
- Mô hình 3D: [open-anatomy-3d](https://github.com/MervinR07/open-anatomy-3d) (mã MIT, mô hình CC BY 4.0, từ BodyParts3D, Human Reference Atlas và MakeHuman).
- Mô hình 3D chi tiết của Guessing và Study: BodyParts3D © The Database Center for Life Science (CC BY 4.0), lấy qua gói npm `@dagno/anatomy-model@0.1.2` (CC BY 4.0).
- Cơ lưng rộng, cơ thành bụng, cơ nhai, cơ mặt, vài cơ nhỏ ở lưng, mu chân, dây chằng, sụn và bao khớp, tủy sống, thần kinh ngoại biên và các dây thần kinh sọ, các xoang tĩnh mạch màng cứng và một phần mạch máu vùng cổ, mặt (`more-*.glb`): [Z-Anatomy](https://github.com/Z-Anatomy/Models-of-human-anatomy) (CC BY-SA 4.0). Được dùng cả khi ứng dụng có thu phí, nhưng phải ghi công và mọi bản chỉnh sửa của các tệp này cũng phải phát hành theo CC BY-SA 4.0; mã nguồn ứng dụng không bị ràng buộc. Chi tiết ở `frontend/models/ATTRIBUTION.md`.
- Số liệu của tab Mô phỏng: danh sách nguồn (Merck Manual, AMBOSS, OpenStax, NIOSH và các bài trên PubMed Central) nằm trong `frontend/data/sim-blood.json`, `frontend/data/sim-heart.json`, `frontend/data/sim-forces.json` và hiện ngay trong từng kịch bản.
- Cách tổ chức trang Study và Guessing tham khảo [AllRoadmap](https://allroadmap.com/) và [Astra Human Body Atlas](https://app.astra-ai.co/en-US/lab/human-body-3d); không dùng mã hay tài nguyên của hai trang này.
- Câu tự kiểm tra có số trang và 5 bài về giác quan, phần phụ của da và 2 bài về thần kinh tay, chân trong Study: *Giản yếu giải phẫu người*, *Bài giảng Giải phẫu học*, Tập 1 và Tập 2, *Giải phẫu người* của Trường Đại học Y Hà Nội (một số câu tự kiểm tra và thẻ dây chằng). Phần lớn câu lâm sàng, sinh lý, thần kinh và miễn dịch dẫn *First Aid for the USMLE Step 1 2021*; sáu câu về khám bệnh dẫn *Oxford Handbook of Clinical Medicine*, bản in lần 10 (chỉ có bản xem trước gồm chương 1 và 2); thêm một câu dẫn *Giáo trình cấp cứu thông thường* (diễn đạt lại, không chép nguyên văn).
- Kho sách chung mà mèo bác sĩ và phần tạo quiz tra cứu: toàn văn năm cuốn tiếng Việt (*Giản yếu giải phẫu người*, *Bài giảng Giải phẫu học* Tập 1 và Tập 2, *Giáo trình cấp cứu thông thường*, *Giải phẫu người* của Trường Đại học Y Hà Nội) và 214 ghi chú tiếng Việt tự soạn, ghi số trang, từ *First Aid for the USMLE Step 1 2021* và bản xem trước của *Oxford Handbook of Clinical Medicine*. Chữ của hai cuốn tiếng Anh không nằm trong kho; nội dung sách không nằm trong repo.
- Tài liệu Google Gen AI SDK (`@google/genai`), Pinecone TypeScript SDK v9, Express 5, node-postgres, Neon.
- Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân (ô đồng ý lưu thông tin trong form).
