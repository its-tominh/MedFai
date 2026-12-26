// Địa chỉ các tệp mô hình 3D. Máy chủ cho trình duyệt giữ tệp có ?v= trong một năm (backend/staticFiles.js),
// nên thay một tệp .glb thì phải đổi MODEL_VERSION; npm test báo sai và cho biết giá trị mới.
export const MODEL_VERSION = '43ea78061e';

// Bản nhẹ có số riêng, để đổi nó thì máy tính không phải tải lại bản nét 12 MB.
export const LITE_VERSION = '8ceacd6075';
// Bản rất nhẹ và ảnh chờ có số riêng (ảnh chờ còn ghi số này trong index.html), để đổi chúng thì máy người dùng không phải tải lại hai bản kia.
export const MINI_VERSION = '81d46001c4';

// level: 'mini' (rất nhẹ, chỉ để thấy sớm), 'lite' (khoảng 1/3 số tam giác, dành cho điện thoại) hoặc 'full' (nét).
// Ba bản có cùng tên bộ phận. modelQuality.js chọn bản.
const fileUrl = (name, sex, level) => `models/${name}-${sex}${level === 'full' ? '' : `-${level}`}.glb?v=${{ mini: MINI_VERSION, lite: LITE_VERSION, full: MODEL_VERSION }[level]}`;

export const bodyUrl = (sex, level) => fileUrl('body', sex, level);
// Bản nét của cơ thể lớn hơn mức 10 MB mà CDN của Vercel chịu giữ, nên xin máy chủ từng nửa (backend/staticFiles.js) rồi ghép lại.
const HALVES = 2;
export const bodyPieces = (sex, level) => (level !== 'full' ? [bodyUrl(sex, level)]
  : Array.from({ length: HALVES }, (_, i) => `${bodyUrl(sex, level)}&part=${i}&of=${HALVES}`));
// Các cơ BodyParts3D không có (cơ lưng rộng, cơ thẳng bụng, cơ mặt...) nằm ở tệp riêng vì giấy phép khác (CC BY-SA 4.0).
export const moreUrl = (sex, level) => fileUrl('more', sex, level);

// Ảnh tĩnh nhìn từ trước, hiện trong khung chờ. index.html đặt sẵn ảnh nam; màn nào mở cơ thể nữ thì đổi.
export const posterUrl = (sex) => `models/poster-${sex}.webp?v=${MINI_VERSION}`;
export const setPoster = (overlay, sex) => { overlay.querySelector('.anatomy-poster').src = posterUrl(sex); };
