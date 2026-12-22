# Sơ đồ kiến trúc tự động (Archify + GitHub Actions)

`architecture.json` là **nguồn duy nhất** của sơ đồ kiến trúc. Workflow
`.github/workflows/architecture-diagram.yml` render nó thành HTML bằng Archify v3.2.0.

| Sự kiện | Kết quả |
|---|---|
| Mở / cập nhật Pull Request | Artifact `architecture-diagram`, lưu 14 ngày (mở `index.html`). Nếu PR sửa `architecture.json` thì có thêm `compare.html` so với nhánh gốc. |
| Push / merge vào `main` | Artifact `architecture-diagram`, lưu 90 ngày. Đăng lên GitHub Pages chỉ khi đã bật `ENABLE_PAGES` (xem dưới). |
| Chạy tay (tab Actions → *Architecture diagram* → *Run workflow*) | Như push vào `main`. |

Xem bản mới nhất: tab **Actions** → *Architecture diagram* → lần chạy mới nhất trên `main` →
mục **Artifacts** → tải `architecture-diagram`, giải nén, mở `index.html`.

Mỗi lần render, link "mở mã nguồn" trong sơ đồ được gắn vào đúng commit vừa build.

## Khi CI báo đỏ ở bước *Render architecture diagram*

Archify kiểm tra mọi `sources[].path` / `line` / `end_line` trong `architecture.json`
vẫn tồn tại trong code. Lỗi kiểu
`requests line 130, but frontend/js/playQuiz.js has 120 lines` nghĩa là code đã
dời chỗ: sửa lại số dòng (hoặc đường dẫn) tương ứng trong `architecture.json` rồi push lại.

## Khi kiến trúc thay đổi (thêm module, API, dịch vụ mới)

CI chỉ render lại, không tự vẽ lại cấu trúc. Người sửa kiến trúc cập nhật
`architecture.json` trong cùng PR — cách nhanh nhất: nhờ Claude Code dùng skill
`archify` cập nhật file này theo code mới. Reviewer xem `compare.html` trong artifact của PR.

## Chạy thử trên máy

```bash
git clone https://github.com/tt-a1i/archify .archify-tool
git -C .archify-tool checkout 208acba8d412335185b2056fedf54b3405df43fb
node .github/scripts/build-architecture.mjs .archify-tool/archify/bin/archify.mjs _site/index.html
```

Mở `_site/index.html` bằng trình duyệt. `_site/` và `.archify-tool/` không được commit.

## Bật GitHub Pages (tùy chọn, Team Leader)

Mặc định tắt: GitHub Pages chỉ dùng được khi repo public hoặc tài khoản trả phí.
Khi đủ điều kiện:

1. **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. **Settings → Secrets and variables → Actions → Variables → New repository variable**:
   `ENABLE_PAGES` = `true`.

Từ lần push tiếp theo vào `main`, sơ đồ được đăng tại
`https://its-tominh.github.io/VIBE-CODING-2026/`. Xóa biến để tắt lại.
