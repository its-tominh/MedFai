// Địa chỉ các tệp mô hình 3D. Máy chủ cho trình duyệt giữ tệp có ?v= trong một năm (backend/staticFiles.js),
// nên thay một tệp .glb thì phải đổi MODEL_VERSION; npm test báo sai và cho biết giá trị mới.
export const MODEL_VERSION = '7212e43469';

const fileUrl = (name, sex, lite) => `models/${name}-${sex}${lite ? '-lite' : ''}.glb?v=${MODEL_VERSION}`;

// Bản lite khoảng 1/3 số tam giác, cùng tên bộ phận, dành cho điện thoại (modelQuality.js).
export const bodyUrl = (sex, lite) => fileUrl('body', sex, lite);
// Bản nét của cơ thể lớn hơn mức 10 MB mà CDN của Vercel chịu giữ, nên xin máy chủ từng nửa (backend/staticFiles.js) rồi ghép lại.
const HALVES = 2;
export const bodyPieces = (sex, lite) => (lite ? [bodyUrl(sex, lite)]
  : Array.from({ length: HALVES }, (_, i) => `${bodyUrl(sex, lite)}&part=${i}&of=${HALVES}`));
// Các cơ BodyParts3D không có (cơ lưng rộng, cơ thẳng bụng, cơ mặt...) nằm ở tệp riêng vì giấy phép khác (CC BY-SA 4.0).
export const moreUrl = (sex, lite) => fileUrl('more', sex, lite);
