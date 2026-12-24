// Chu chuyển tim lúc nghỉ, 70 nhịp/phút: pha, áp lực, thể tích, độ mở van theo thời gian. Hàm thuần, có kiểm thử (simData.test.js).
// Nhĩ thu 0,1 giây (OpenStax); hai pha đẳng tích và thời gian tống máu theo trị trung bình người khoẻ (Copenhagen City Heart Study).
export const CYCLE_SECONDS = 0.857;
export const EDV = 120;
export const ESV = 50;

export const PHASES = [
  { id: 'atrial', to: 0.1 },
  { id: 'squeeze', to: 0.14 },
  { id: 'eject', to: 0.43 },
  { id: 'relax', to: 0.52 },
  { id: 'fill', to: 0.66 },
  { id: 'rest', to: CYCLE_SECONDS },
];

// Các mốc [giây, trị số]; nối bằng đường cong trơn không vọt quá mốc.
const CURVES = {
  volume: [[0, 100], [0.03, 104], [0.09, 120], [0.14, 120], [0.17, 112], [0.25, 74], [0.34, 55], [0.43, 50], [0.52, 50], [0.55, 58], [0.62, 86], [0.68, 94], [0.857, 100]],
  lv: [[0, 6], [0.06, 9], [0.1, 9], [0.115, 24], [0.14, 80], [0.18, 108], [0.25, 120], [0.35, 113], [0.43, 95], [0.46, 62], [0.5, 16], [0.52, 8], [0.56, 3], [0.66, 5], [0.857, 6]],
  aorta: [[0, 85], [0.14, 80], [0.18, 105], [0.25, 118], [0.35, 111], [0.43, 95], [0.445, 91], [0.465, 96], [0.55, 93], [0.857, 85]],
  la: [[0, 7], [0.06, 11], [0.1, 9], [0.125, 11], [0.17, 5], [0.4, 9], [0.52, 11], [0.6, 6], [0.857, 7]],
  // Độ mở của van, 0 đóng kín, 1 mở hết.
  inlet: [[0, 0.5], [0.05, 0.85], [0.085, 0.4], [0.103, 0], [0.52, 0], [0.555, 1], [0.62, 0.85], [0.7, 0.5], [0.857, 0.5]],
  outlet: [[0, 0], [0.14, 0], [0.165, 1], [0.33, 0.95], [0.41, 0.6], [0.435, 0], [0.857, 0]],
  atria: [[0, 0.1], [0.07, 1], [0.12, 0.9], [0.24, 0], [0.8, 0], [0.857, 0.1]],
};

// Nội suy Hermite đơn điệu (Fritsch và Carlson): không tạo đỉnh giả giữa hai mốc.
function smooth(points) {
  const n = points.length;
  const gap = points.slice(1).map((p, i) => p[0] - points[i][0]);
  const rise = points.slice(1).map((p, i) => (p[1] - points[i][1]) / gap[i]);
  const slope = points.map((_, i) => {
    if (i === 0 || i === n - 1) return 0;
    const [a, b] = [rise[i - 1], rise[i]];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (t) => {
    let i = 0;
    while (i < n - 2 && t > points[i + 1][0]) i += 1;
    const u = Math.min(1, Math.max(0, (t - points[i][0]) / gap[i]));
    const v = u * u;
    const w = v * u;
    return (2 * w - 3 * v + 1) * points[i][1] + (w - 2 * v + u) * gap[i] * slope[i]
      + (3 * v - 2 * w) * points[i + 1][1] + (w - v) * gap[i] * slope[i + 1];
  };
}
const curve = Object.fromEntries(Object.entries(CURVES).map(([key, points]) => [key, smooth(points)]));

export const phaseAt = (t) => PHASES.findIndex((phase) => t < phase.to);
export const phaseStart = (index) => (index ? PHASES[index - 1].to : 0);

// t: giây trong một nhịp. systole 0..1: thất đã bóp được bao nhiêu, tính thẳng từ thể tích nên hình khớp với biểu đồ.
export function heartAt(t) {
  const volume = curve.volume(t);
  return {
    phase: phaseAt(t),
    volume,
    systole: (EDV - volume) / (EDV - ESV),
    atria: curve.atria(t),
    inlet: curve.inlet(t),
    outlet: curve.outlet(t),
    lv: curve.lv(t),
    aorta: curve.aorta(t),
    la: curve.la(t),
  };
}
