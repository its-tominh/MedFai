# Nguồn và giấy phép của mô hình 3D

Các tệp `body-male.glb`, `body-female.glb` và các bản nhẹ hơn của chúng `body-*-lite.glb`, `body-*-mini.glb` là tác phẩm phái sinh, phát hành theo **CC BY 4.0** (https://creativecommons.org/licenses/by/4.0/). Khi dùng lại phải giữ phần ghi công này.

Các tệp `more-male.glb`, `more-female.glb`, các bản nhẹ hơn `more-*-lite.glb`, `more-*-mini.glb`, và ảnh chụp mô hình `poster-male.webp`, `poster-female.webp` (có các cơ này trong hình) là tác phẩm phái sinh của Z-Anatomy, phát hành theo **CC BY-SA 4.0** (https://creativecommons.org/licenses/by-sa/4.0/): được dùng cho mục đích thương mại, phải ghi công, và mọi bản chỉnh sửa của các tệp này phải giữ cùng giấy phép. Chúng được để riêng để điều kiện này không áp lên các tệp `body-*.glb`.

| Phần | Nguồn | Giấy phép |
|---|---|---|
| Xương, cơ, mạch máu, thần kinh, nội tạng, da nam | BodyParts3D, © The Database Center for Life Science, lấy qua Human Atlas và gói npm `@dagno/anatomy-model@0.1.2` | CC BY 4.0 |
| Cách chia 147 bộ phận, tên khóa, tọa độ khớp | `open-anatomy-3d@0.1.0` (https://github.com/MervinR07/open-anatomy-3d) | Mã MIT, mô hình CC BY 4.0 |
| Tử cung, buồng trứng, vòi trứng, âm đạo, tuyến vú | Human Reference Atlas, HuBMAP, qua `open-anatomy-3d` | CC BY 4.0 |
| Da nữ | MakeHuman, qua `open-anatomy-3d` | CC0 |
| Cơ lưng rộng, thẳng bụng, chéo bụng ngoài và trong, ngang bụng, tháp, vuông thắt lưng, nhiều chân, gian gai ngực và thắt lưng, duỗi các ngón chân ngắn, gian cốt mu chân, các cơ nhai, cơ mặt, cơ bám da cổ, lá trước bao cơ thẳng bụng, cân trên sọ; xoang tĩnh mạch màng cứng, tĩnh mạch cảnh trong, ngoài và trước, động mạch cảnh ngoài và các nhánh mặt, thái dương nông, chẩm, đoạn cổ của động mạch cảnh và động mạch đốt sống; tủy sống từ cổ đến thắt lưng, đuôi ngựa, thần kinh ngoại biên và các dây thần kinh sọ mà BodyParts3D không có (tệp `more-*.glb`) | Z-Anatomy, The libre 3D atlas of anatomy (Gauthier Kervyn, Marcin Zielinski, Kousaku Okubo), https://github.com/Z-Anatomy/Models-of-human-anatomy, bản `Startup.blend` ngày 02/05/2023 (commit e38ea5e), lấy qua gói npm `@authorod/svitylo-3d-anatomy-data@1.2.0`; dựa trên BodyParts3D, © The Database Center for Life Science | CC BY-SA 4.0 |

## MedFai đã thay đổi

- Gộp các mảnh chi tiết vào các khóa bộ phận của `open-anatomy-3d`, bỏ mảnh trùng và khoang rỗng, giảm bớt tam giác ở mạch máu và vài phần nhỏ.
- Giảm số tam giác (sai số tối đa khoảng 0,2 mm), chia nhỏ các cạnh cong để bề mặt mịn hơn, thêm một mức chi tiết thưa dùng khi xoay, và làm tròn tọa độ tới 0,05 mm để tệp nhẹ hơn.
- Tách các nhóm thành từng cơ, xương, mạch máu, dây thần kinh và phần nội tạng riêng theo tên trong dữ liệu BodyParts3D của `@dagno/anatomy-model`.
- Chuyển về đúng hệ cơ những cơ bị nguồn xếp vào xương (cơ chày trước, chày sau, các cơ mác, cơ dưới vai, cơ nâng vai, dải chậu chày, cơ hai bụng) và tô lại màu.
- Thêm các phần bên trong lấy từ cùng nguồn: nhân nền và não thất, van tim, cây phế quản, thể thủy tinh, dải thị giác, tinh hoàn; ở cơ thể nữ các phần này được co giãn theo cơ quan chứa chúng.
- Bản nhẹ giảm tam giác với sai số khoảng 1 mm cho điện thoại; tọa độ làm tròn tới 0,2 mm, pháp tuyến và màu còn 7 bit để tải nhanh hơn.
- Bản nhẹ có thêm một mức lưới thưa (cùng đỉnh, ít tam giác hơn) dùng khi xoay trên máy yếu.
- Bản rất nhẹ (`-mini`) giảm tiếp từ bản nhẹ với sai số khoảng 2 mm ở da, cơ, xương và 5 mm ở phần sâu, chỉ hiện trong lúc chờ bản nhẹ; vài nhánh mạch nhỏ không còn.
- Tô màu theo loại mô, tô nhạt hai đầu gân, tính sẵn bóng khe vào màu đỉnh; tô lại mỡ dọc mạch vành, dải cơ dọc đại tràng, lách và túi mật.
- Phổi là khối dựng mô phỏng, không phải bề mặt trong dữ liệu gốc: lấp khoang trong khung sườn quanh cây phế quản, trên cơ hoành và ngoài tim, rồi chia 3 thùy bên phải, 2 thùy bên trái theo vị trí thường gặp của khe chếch và khe ngang.
- Mặt khớp được tô màu sụn ở chỗ hai xương nằm sát và đối mặt nhau. Đây là vùng ước tính từ hình dạng xương, không phải dữ liệu quét.
- Da được chia nhỏ và làm mịn, bỏ lớp trong của lưới da nam, thêm hai nhãn cầu đơn giản. Lưới da nữ được nắn lại cho khớp với xương và cơ nữ.
- Lớp da mặc áo ba lỗ và quần thể thao trơn, bề mặt dưới lớp vải được làm phẳng, không có chi tiết giải phẫu. Tóc, lông mày, mi mắt, môi, móng, nếp ngón, chỉ tay, tĩnh mạch và gân dưới da là phần khắc và tô thêm theo vị trí xương và mạch trong cùng mô hình, không phải dữ liệu quét.
- Bộ phận nằm sát hoặc lòi khỏi da được lùi vào dưới da tối đa khoảng 4 mm, chủ yếu ở bàn tay và bàn chân nữ.
- Dữ liệu gốc đặt cả hai tuyến vú ở bên phải và chìm trong cơ ngực: tuyến trái được dời sang đúng bên trái, cả hai được đặt lại thành lớp nằm trên cơ, dưới da, rồi dời ra ngoài 6 mm cho đầu ống tuyến trùng với đỉnh vú của lớp da.
- Vùng chậu nữ: dữ liệu gốc đặt tử cung, âm đạo, buồng trứng và vòi trứng thấp hơn khoảng 3 cm, còn bàng quang, niệu đạo, niệu quản, đại tràng xích ma và mạch sinh dục theo hình dạng của nam. Các cơ quan này được đặt lại theo mô tả giải phẫu: tử cung gập ra trước trên bàng quang gần rỗng, buồng trứng trong hố buồng trứng, vòi trứng vòng qua cực trên buồng trứng (vòi bên trái là ảnh đối xứng của vòi bên phải vì lưới gốc bị thủng), niệu đạo dựng lại thành ống thẳng dài khoảng 3,5 cm, niệu quản đi sát sau buồng trứng và bên cổ tử cung, mạch tinh hoàn đổi thành mạch buồng trứng, đại tràng xích ma vòng phía trên và sau tử cung. Các nhánh mạch chỉ có ở nam được bỏ. Đường đi là phần dựng lại, không phải dữ liệu quét.
- Hướng thớ của các cơ rộng bản và vùng cân trắng ở thành bụng, ở cơ thang được suy từ nguyên ủy và bám tận, không phải dữ liệu quét. Chỗ cơ chuyển thành gân ở cẳng tay, bàn tay, đùi, cẳng chân và bàn chân cũng là ước lượng theo phần trăm chiều dài đoạn chi.
- BodyParts3D không có cơ lưng rộng, các lớp cơ thành bụng, cơ nhiều chân, cơ gian gai ngực và thắt lưng, cơ duỗi các ngón chân ngắn, cơ gian cốt mu chân, cơ nhai và cơ mặt, nên các cơ này lấy từ Z-Anatomy: chỉnh cho khớp với xương của từng cơ thể, xếp lại thứ tự lớp để không cơ nào đâm xuyên cơ khác, mở lá trước bao cơ thẳng bụng thành một phần riêng để thấy cơ thẳng bụng, tô màu và tính bóng khe như các cơ còn lại, giảm tam giác. Cơ chéo bụng ngoài trong `more-*.glb` thay cho bản trong `body-*.glb`. Đường bờ có thể lệch vài mm so với giải phẫu thật.
- Dây chằng, sụn chêm, sụn viền, đĩa khớp, bao khớp và mạc giữ gân (lớp Khớp) lấy từ Z-Anatomy: mỗi xương của nguồn được khớp với xương cùng tên của từng cơ thể, dây chằng đi theo hai xương mà nó bám; tấm mỏng được làm dày thêm khoảng 0,35 mm mỗi mặt để nhìn rõ, tô màu, tính bóng khe và giảm tam giác. Không dùng mạc giữ gân gấp cổ tay và vòng quanh cổ xương đùi của nguồn vì đặt chưa đúng chỗ.
- Thần kinh: BodyParts3D chỉ có não, đoạn tủy trên cùng, dây thị giác và vài dây sọ quanh ổ mắt. Tủy sống còn lại, các rễ, đám rối cánh tay, thần kinh ở tay, chân, thân mình, thân giao cảm và các dây sọ khác lấy từ Z-Anatomy, đặt theo xương của từng cơ thể, đẩy vào dưới da ở chỗ bị lòi ra. Nguồn vẽ phần lớn dây chỉ dày khoảng 1 mm nên các dây chính được làm dày gần cỡ thật để nhìn rõ. Đường đi có thể lệch vài mm so với cơ và mạch của mô hình này; thần kinh lang thang chỉ có đoạn đến phần trên lồng ngực. Chưa có đám rối thắt lưng và cùng dưới dạng riêng.
- Mạch vùng cổ và não: BodyParts3D bị hụt đoạn trên tĩnh mạch cảnh trong, đoạn giữa động mạch cảnh và đoạn cổ của động mạch đốt sống. Phần thiếu lấy từ Z-Anatomy, khớp theo xương rồi nối vào đúng đầu ống đang có; các lưới ghép này cũng nằm trong `more-*.glb` (CC BY-SA 4.0) và thay cho bản cùng tên trong `body-*.glb`. Nhánh động mạch hàm, lưỡi, giáp trên và tĩnh mạch mặt chưa có.
- Các lớp bên trong cơ thể nữ được co giãn từ bản nam theo vị trí và kích thước trong mô hình nữ của `open-anatomy-3d`.

Mô hình chỉ dùng để học, không dùng cho chẩn đoán hay điều trị.
