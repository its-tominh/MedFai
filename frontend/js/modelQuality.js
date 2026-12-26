// Chọn bản mô hình 3D: "full" (nét) hoặc "lite" (nhẹ, khoảng 2 MB). Dùng chung cho Guessing, Study và Ca trực.
import { storage } from './app.js';
import { LITE_VERSION, bodyUrl, moreUrl } from './modelFiles.js';

const KEY = 'qlv_model_quality';   // 'full' | 'lite' khi người dùng tự chọn; không có = tự chọn theo máy
const PHONE_MAX_PX = 600;          // cạnh ngắn của màn hình; lớn hơn là máy tính bảng

// Card đồ họa vẽ không kịp lúc xoay hình thì bodyViewer3d.js tăng mức này: 0 = vẽ như thường, 1 = lúc xoay vẽ lưới thưa và
// ít điểm ảnh hơn, 2 = thêm lần mở sau vẽ theo lối của máy yếu. Nhớ lại hai tuần, vì có khi máy chỉ đang nóng.
const STRAIN_KEY = 'qlv_gpu_strain';   // { level, at }
const STRAIN_KEEP_MS = 14 * 24 * 3600 * 1000;
export const MAX_STRAIN = 2;
export function gpuStrain() {
  const saved = storage.get(STRAIN_KEY);
  return saved && Date.now() - saved.at < STRAIN_KEEP_MS ? Math.min(MAX_STRAIN, saved.level) : 0;
}
export const saveStrain = (level) => storage.set(STRAIN_KEY, { level, at: Date.now() });

// Trên màn điện thoại bản nhẹ trông gần như bản nét mà tải ít hơn khoảng 5 lần.
function prefersLite() {
  if (gpuStrain() === MAX_STRAIN) return true;
  if (!window.matchMedia('(pointer: coarse)').matches) return false;
  if (Math.min(screen.width, screen.height) < PHONE_MAX_PX) return true;
  // deviceMemory không có trên iPad; khi đó chỉ dựa vào dấu máy yếu đặt ở đầu index.html.
  return document.documentElement.classList.contains('is-low-power') || (navigator.deviceMemory ?? 8) <= 4;
}

export function isLiteModel() {
  const saved = storage.get(KEY);
  return saved ? saved === 'lite' : prefersLite();
}

// Người dùng tự chọn "Nhẹ" là để máy chạy mượt: khi đó bỏ cả vân bề mặt.
export const isPlainModel = () => storage.get(KEY) === 'lite';

export const setModelQuality = (quality) => storage.set(KEY, quality);

// Máy đã từng tải bản nhẹ thì nó còn trong bộ đệm của trình duyệt: mở thẳng bản đó, khỏi qua bản rất nhẹ.
const SEEN_KEY = 'qlv_model_seen';   // { v: LITE_VERSION, sexes: ['male', ...] }
const seenSexes = () => {
  const seen = storage.get(SEEN_KEY);
  return seen?.v === LITE_VERSION && Array.isArray(seen.sexes) ? seen.sexes : [];
};
export function rememberModel(sex) {
  const sexes = seenSexes();
  if (!sexes.includes(sex)) storage.set(SEEN_KEY, { v: LITE_VERSION, sexes: [...sexes, sex] });
}

const SLOW_MBPS = 5;
// Bản hiện ra đầu tiên khi mở màn 3D. Máy tính mạng khá thì bản nhẹ cũng tới gần như ngay.
export function firstLevel(sex) {
  if (seenSexes().includes(sex)) return 'lite';
  const { effectiveType = '4g', downlink = Infinity } = navigator.connection || {};
  return isLiteModel() || effectiveType !== '4g' || downlink < SLOW_MBPS ? 'mini' : 'lite';
}

let preloaded = false;

// Tải mô hình cùng lúc với thư viện 3D thay vì chờ thư viện xong. Chỉ cần cho lần mở màn 3D đầu tiên.
export function preloadBody(sex = 'male') {
  if (preloaded) return;
  preloaded = true;
  // Bản nặng hơn tải sau khi đã thấy mô hình (load() trong bodyViewer3d.js).
  const level = firstLevel(sex);
  for (const href of [bodyUrl(sex, level), moreUrl(sex, level)]) {
    const link = document.createElement('link');
    Object.assign(link, { rel: 'preload', as: 'fetch', crossOrigin: 'anonymous', href });
    document.head.append(link);
  }
  // Lỗi mạng được báo ở chỗ màn hình tự import thư viện. Hai tệp lớn nhất được xin luôn, khỏi đợi bodyViewer3d.js về.
  for (const lib of [import('./bodyViewer3d.js'), import('three'), import('three/addons/loaders/GLTFLoader.js')]) lib.catch(() => {});
}

const LIBRARY_LIMIT_MS = 30_000;
// import() không có cách hủy và có thể treo mãi khi mạng di động đứt: quá giờ thì báo lỗi để màn hình hiện nút "Thử lại".
export function loadLibrary(loading) {
  let timer = 0;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Chờ thư viện 3D quá lâu')), LIBRARY_LIMIT_MS); });
  return Promise.race([loading, limit]).finally(() => clearTimeout(timer));
}
