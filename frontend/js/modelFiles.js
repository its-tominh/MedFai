// Địa chỉ các tệp mô hình 3D. Máy chủ cho trình duyệt giữ tệp có ?v= trong một năm (backend/staticFiles.js),
// nên thay một tệp .glb thì phải đổi MODEL_VERSION; npm test báo sai và cho biết giá trị mới.
export const MODEL_VERSION = '129a12846e';

const fileUrl = (name, sex, lite) => `models/${name}-${sex}${lite ? '-lite' : ''}.glb?v=${MODEL_VERSION}`;

// Bản lite khoảng 1/3 số tam giác, cùng tên bộ phận, dành cho điện thoại (modelQuality.js).
export const bodyUrl = (sex, lite) => fileUrl('body', sex, lite);
// Các cơ BodyParts3D không có (cơ lưng rộng, cơ thẳng bụng, cơ mặt...) nằm ở tệp riêng vì giấy phép khác (CC BY-SA 4.0).
export const moreUrl = (sex, lite) => fileUrl('more', sex, lite);
