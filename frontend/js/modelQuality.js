// Chọn bản mô hình 3D: "full" (nét) hoặc "lite" (nhẹ, khoảng 2 MB). Dùng chung cho Guessing, Study và Ca trực.
import { storage } from './app.js';
import { bodyUrl, moreUrl } from './modelFiles.js';

const KEY = 'qlv_model_quality';   // 'full' | 'lite' khi người dùng tự chọn; không có = tự chọn theo máy
const PHONE_MAX_PX = 600;          // cạnh ngắn của màn hình; lớn hơn là máy tính bảng

// Trên màn điện thoại bản nhẹ trông gần như bản nét mà tải ít hơn khoảng 5 lần.
function prefersLite() {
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

let preloaded = false;

// Tải mô hình cùng lúc với thư viện 3D thay vì chờ thư viện xong. Chỉ cần cho lần mở màn 3D đầu tiên.
export function preloadBody(sex = 'male') {
  if (preloaded) return;
  preloaded = true;
  // Mọi máy đều hiện bản nhẹ trước; bản nét tải sau khi đã thấy mô hình (load() trong bodyViewer3d.js).
  for (const href of [bodyUrl(sex, true), moreUrl(sex, true)]) {
    const link = document.createElement('link');
    Object.assign(link, { rel: 'preload', as: 'fetch', crossOrigin: 'anonymous', href });
    document.head.append(link);
  }
  // Lỗi mạng được báo ở chỗ màn hình tự import thư viện.
  import('./bodyViewer3d.js').catch(() => {});
}
