# Mẫu JSON biên soạn nội dung học tập (MedFai)

Các mẫu dưới đây là JSON hợp lệ, khớp trực tiếp với các bộ kiểm thử trong `backend/test/`. Thay thế giá trị mẫu và kiểm tra tên mesh thật trong `frontend/js/anatomyVi.js` / `frontend/models/*.glb` trước khi lưu.

## 1. Bài học mới (`frontend/data/study-roadmap.json`)

Đặt vào mảng `topics` của một `stage` phù hợp. Nếu giảng viên chưa kiểm duyệt, giữ `"review": true` và ghi `source` cho cả bài lẫn từng câu hỏi.

```json
{
  "id": "ten-bai-viet-khong-dau",
  "title": "Tên bài giải phẫu",
  "latin": "Anatomical English or Latin name",
  "keywords": ["tên thường gọi", "bệnh lý liên quan", "English term"],
  "level": "co-ban",
  "review": true,
  "source": {
    "book": "t1",
    "page": "120–124"
  },
  "overview": "Mô tả ngắn gọn cấu trúc, đặc điểm chính.",
  "location": "Vị trí giải phẫu và liên quan với các cơ quan lân cận.",
  "function": "Chức năng sinh lý chính.",
  "landmarks": [
    "Mốc giải phẫu thứ nhất cần nhớ.",
    "Mốc giải phẫu thứ hai phục vụ thăm khám."
  ],
  "quiz": {
    "question": "Câu hỏi nhớ mốc giải phẫu?",
    "options": ["Lựa chọn A", "Lựa chọn B", "Lựa chọn C", "Lựa chọn D"],
    "answer": 0,
    "explain": "Giải thích ngắn vì sao lựa chọn A đúng.",
    "source": { "book": "t1", "page": 120 }
  },
  "clinical": "Liên hệ lâm sàng thực tế (triệu chứng, đường mổ, đọc phim).",
  "clinicalQuiz": {
    "question": "Câu hỏi tình huống lâm sàng liên quan?",
    "options": ["Lựa chọn A", "Lựa chọn B", "Lựa chọn C", "Lựa chọn D"],
    "answer": 1,
    "explain": "Giải thích cơ chế liên hệ lâm sàng của lựa chọn B.",
    "source": { "book": "t1", "page": 122 }
  },
  "moreQuiz": [
    {
      "question": "Câu hỏi bổ sung số 1?",
      "options": ["Lựa chọn A", "Lựa chọn B", "Lựa chọn C", "Lựa chọn D"],
      "answer": 2,
      "explain": "Giải thích lựa chọn C.",
      "source": { "book": "t1", "page": 121 }
    },
    {
      "question": "Câu hỏi bổ sung số 2?",
      "options": ["Lựa chọn A", "Lựa chọn B", "Lựa chọn C", "Lựa chọn D"],
      "answer": 3,
      "explain": "Giải thích lựa chọn D.",
      "source": { "book": "t1", "page": 123 }
    },
    {
      "question": "Câu hỏi bổ sung số 3?",
      "options": ["Lựa chọn A", "Lựa chọn B", "Lựa chọn C", "Lựa chọn D"],
      "answer": 0,
      "explain": "Giải thích lựa chọn A.",
      "source": { "book": "t1", "page": 124 }
    }
  ]
}
```

## 2. Ánh xạ 3D (`study-mesh-map.json`) & gắn khoa (`study-departments.json`)

Trong `study-mesh-map.json` → `nodes`:

```json
"ten-bai-viet-khong-dau": {
  "layers": ["skeleton", "joints"],
  "meshes": ["mesh_key_l", "mesh_key_r"],
  "view": "front"
}
```

Trong `study-departments.json` → `blocks[].departments[].lessons`: thêm `"ten-bai-viet-khong-dau"` vào đúng thứ tự học của ít nhất một khoa.

## 3. Cặp dễ nhầm (`frontend/data/study-compare.json`)

```json
{
  "id": "cap-a-b",
  "lessons": ["ten-bai-viet-khong-dau"],
  "layers": ["vessels", "organs"],
  "view": "front",
  "a": { "name": "Cấu trúc A", "meshes": ["mesh_a"] },
  "b": { "name": "Cấu trúc B", "meshes": ["mesh_b"] },
  "rows": [
    { "label": "Vị trí", "a": "Mô tả vị trí A", "b": "Mô tả vị trí B" },
    { "label": "Cấu tạo", "a": "Đặc điểm cấu tạo A", "b": "Đặc điểm cấu tạo B" },
    { "label": "Liên hệ lâm sàng", "a": "Dấu hiệu ở A", "b": "Dấu hiệu ở B" }
  ],
  "tip": "Mẹo ngắn giúp phân biệt nhanh A và B.",
  "source": { "book": "t1", "page": "44, 45" }
}
```

## 4. Thẻ cơ (`study-muscles.json`) & thẻ khớp/dây chằng/thần kinh (`study-joints.json`)

Trong `study-muscles.json`:

```json
"muscle_key": {
  "group": "upper_arm_muscles",
  "origin": "Nguyên ủy theo sách giáo khoa",
  "insertion": "Bám tận theo sách giáo khoa",
  "nerve": "Tên dây thần kinh chi phối",
  "action": "Động tác chính"
}
```

Trong `study-joints.json`:

```json
"ligament_key": {
  "place": "Chỗ bám hoặc đường đi đúng theo trang sách",
  "role": "Vai trò chính theo trang sách",
  "source": { "book": "t1", "page": 45 }
}
```

## 5. Ca trực hôm nay (`shift-cases.json`)

Lưu ý: `patient` bắt đầu bằng `"Nữ,"` → `sex: "female"`, ngược lại `"male"`. Độ dài đáp án đúng ≤ 1.6× đáp án nhiễu dài nhất.

```json
{
  "id": "ma-ca-benh",
  "disease": "Tên bệnh lý điển hình",
  "patient": "Nam, 45 tuổi, triệu chứng chính.",
  "sex": "male",
  "teaser": "Một câu gợi mở ngắn cho thẻ Ca trực trên trang Study.",
  "story": [
    "Bệnh sử ngắn gọn với các dữ kiện định hướng giải phẫu.",
    "Triệu chứng thăm khám thực thể."
  ],
  "lesson": "ten-bai-viet-khong-dau",
  "target": {
    "ask": "Cơ quan nào đang tổn thương? Bấm vào cơ quan đó trên mô hình.",
    "keys": ["organ_key"],
    "hint": "Gợi ý mốc định vị giải phẫu mà không lộ thẳng tên.",
    "why": "Lý do lâm sàng vì sao bệnh cảnh khớp với cơ quan này.",
    "view": "front",
    "frame": ["organ_key"],
    "solid": [],
    "ghost": { "skin": 0.16, "skeleton": 0.18, "organs": 0.1 },
    "extra": ["organ_key", "neighbor_key"]
  },
  "questions": [
    {
      "lesson": "ten-bai-viet-khong-dau",
      "question": "Câu hỏi 1 về mốc giải phẫu của ca bệnh?",
      "options": ["Phương án A", "Phương án B", "Phương án C", "Phương án D"],
      "answer": 0,
      "explain": "Giải thích ngắn gọn dựa trên giải phẫu."
    },
    {
      "lesson": "ten-bai-viet-khong-dau",
      "question": "Câu hỏi 2 về cơ chế hoặc liên quan?",
      "options": ["Phương án A", "Phương án B", "Phương án C", "Phương án D"],
      "answer": 1,
      "explain": "Giải thích ngắn gọn."
    },
    {
      "lesson": "ten-bai-viet-khong-dau",
      "question": "Câu hỏi 3 về ứng dụng lâm sàng/đường mổ?",
      "options": ["Phương án A", "Phương án B", "Phương án C", "Phương án D"],
      "answer": 2,
      "explain": "Giải thích ngắn gọn."
    }
  ]
}
```

## 6. Tổn thương minh hoạ (`case-lesions.json`)

Không dùng dấu `—` hoặc `→` trong `title`/`note`; `note` kết thúc bằng dấu `.`. Bỏ trường `"layers"` nếu ca này chỉ có trong Ca trực hôm nay (không có trong `guess-cases.json`).

```json
"ma-ca-benh": {
  "title": "Tên ngắn gọn tổn thương minh hoạ",
  "note": "Mô tả hình ảnh thay đổi trên mô hình và lưu ý khác biệt nếu có ngoài thực tế.",
  "show": ["organ_key"],
  "camera": { "of": "organ_key", "at": [0.5, 0.5, 0.5], "mm": 60, "view": [0, 0, 1] },
  "shapes": [
    {
      "key": "organ_key",
      "effects": [
        { "do": "swell", "by": 2.0 },
        { "do": "stain", "color": "#8e1f1c", "color2": "#b8493d", "amount": 0.9, "grain": 8 }
      ]
    }
  ]
}
```

## Checklist trước khi chạy `npm test`

- [ ] Mọi `id` duy nhất, chữ thường không dấu + dấu gạch ngang (`^[a-z0-9-]+$`).
- [ ] Bài mới đã có mặt trong cả `study-roadmap.json`, `study-departments.json` và `study-mesh-map.json`.
- [ ] Câu hỏi mới chỉ **append** vào `moreQuiz`, không xoá/đảo thứ tự câu cũ.
- [ ] Tất cả khóa `source.book` tồn tại trong `books`, số trang là trang in (dùng `–` cho khoảng trang của bài `review: true`).
- [ ] Ca trực mới đã có tổn thương khớp khóa trong `case-lesions.json` và đúng giới tính.
- [ ] Giữ nguyên nhãn `"Hình minh hoạ, cần giảng viên duyệt"` cho tổn thương minh hoạ.
- [ ] Đã cập nhật `docs/context/*.md` và `README.md` nếu đổi hành vi, dữ liệu hoặc cấu trúc file.
