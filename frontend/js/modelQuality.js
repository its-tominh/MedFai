// Chọn bản mô hình 3D: "full" (nét) hoặc "lite" (nhẹ, khoảng 2 MB). Dùng chung cho Guessing và Study.
import { storage } from './app.js';

const KEY = 'qlv_model_quality';   // 'full' | 'lite' khi người dùng tự chọn; không có = tự chọn theo máy

function isWeakPhone() {
  if (!window.matchMedia('(pointer: coarse)').matches) return false;
  // deviceMemory không có trên iPhone; khi đó chỉ dựa vào dấu máy yếu đặt ở đầu index.html.
  return document.documentElement.classList.contains('is-low-power') || (navigator.deviceMemory ?? 8) <= 4;
}

export function isLiteModel() {
  const saved = storage.get(KEY);
  return saved ? saved === 'lite' : isWeakPhone();
}

export const setModelQuality = (quality) => storage.set(KEY, quality);
