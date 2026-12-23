# Nguồn và giấy phép của mô hình 3D

Các tệp `body-male.glb`, `body-female.glb` và hai bản nhẹ `body-male-lite.glb`, `body-female-lite.glb` là tác phẩm phái sinh, phát hành theo **CC BY 4.0** (https://creativecommons.org/licenses/by/4.0/). Khi dùng lại phải giữ phần ghi công này.

| Phần | Nguồn | Giấy phép |
|---|---|---|
| Xương, cơ, mạch máu, thần kinh, nội tạng, da nam | BodyParts3D, © The Database Center for Life Science, lấy qua Human Atlas và gói npm `@dagno/anatomy-model@0.1.2` | CC BY 4.0 |
| Cách chia 147 bộ phận, tên khóa, tọa độ khớp | `open-anatomy-3d@0.1.0` (https://github.com/MervinR07/open-anatomy-3d) | Mã MIT, mô hình CC BY 4.0 |
| Tử cung, buồng trứng, vòi trứng, âm đạo, tuyến vú | Human Reference Atlas, HuBMAP, qua `open-anatomy-3d` | CC BY 4.0 |
| Da nữ | MakeHuman, qua `open-anatomy-3d` | CC0 |

## MedFai đã thay đổi

- Gộp các mảnh chi tiết vào các khóa bộ phận của `open-anatomy-3d`, bỏ mảnh trùng và khoang rỗng, giảm bớt tam giác ở mạch máu và vài phần nhỏ.
- Giảm số tam giác (sai số tối đa 0,3 mm, mạch máu và thần kinh 0,08 mm) và làm tròn tọa độ tới 0,05 mm để tệp nhẹ hơn.
- Tách các nhóm cơ thành từng cơ riêng theo tên trong dữ liệu BodyParts3D của `@dagno/anatomy-model`.
- Chuyển về đúng hệ cơ những cơ bị nguồn xếp vào xương (cơ chày trước, chày sau, các cơ mác, cơ dưới vai, cơ nâng vai, dải chậu chày, cơ hai bụng) và tô lại màu.
- Bản nhẹ giảm tam giác với sai số khoảng 1 mm cho điện thoại yếu.
- Tô màu theo loại mô, tô nhạt hai đầu gân, tính sẵn bóng khe vào màu đỉnh.
- Phổi là khối dựng mô phỏng quanh cây phế quản và mạch phổi, không phải bề mặt trong dữ liệu gốc.
- Các lớp bên trong cơ thể nữ được co giãn từ bản nam theo vị trí và kích thước trong mô hình nữ của `open-anatomy-3d`.

Mô hình chỉ dùng để học, không dùng cho chẩn đoán hay điều trị.
