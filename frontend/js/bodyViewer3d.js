// Khung cơ thể người 3D dùng chung cho Guessing (guessing.js) và Study (studyBody3d.js). Chỉ được import() động.
// Mô hình ở frontend/models/: hình khối BodyParts3D (CC BY 4.0), màu và bóng khe đã tính sẵn vào từng đỉnh.
// Chỉ vẽ khi có thay đổi (không có vòng lặp nền). dispose() cất khung đi một lúc để màn 3D kế tiếp dùng lại (xem parked).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ANATOMY_BY_KEY, jointAnchor, structuresFor } from 'open-anatomy-3d';
import { EXTRA_GROUPS, SYSTEM_META, correctMeshKey, formatAnatomyInfo, formatUnitInfo, isRestKey, isUnitKey } from './anatomyVi.js';
import { createStillRender, SOLID_LAYER } from './stillRender.js';
import { clusterRaycast, prepareRaycast } from './fastRaycast.js';
import { canBatch, createPartBatches } from './partBatch.js';
import { createGestures } from './viewGestures.js';
import { download, evict, isDownloaded } from './modelDownload.js';
import { bodyPieces, moreUrl } from './modelFiles.js';
import { MAX_STRAIN, firstLevel, gpuStrain, rememberModel, saveStrain } from './modelQuality.js';

export const ATTRIBUTION = 'Mô hình: BodyParts3D © The Database Center for Life Science (CC BY 4.0), qua Human Atlas, Dagno Anatomy Model và open-anatomy-3d; cơ quan nữ: Human Reference Atlas, HuBMAP (CC BY 4.0); thân nữ: MakeHuman (CC0); cơ lưng rộng, cơ thành bụng, cơ nhai, cơ mặt, vài cơ nhỏ ở lưng và mu chân, dây chằng, sụn khớp, tủy sống và thần kinh ngoại biên: Z-Anatomy (CC BY-SA 4.0). MedFai đã chỉnh màu, bóng, dựng thêm khối phổi mô phỏng và co giãn các lớp bên trong theo tỉ lệ cơ thể nữ.';

const entryOf = (key) => ANATOMY_BY_KEY[key] || EXTRA_GROUPS[key];
// Tấm mỏng che kín các cơ cần học: chỉ hiện khi được chọn hoặc được gọi đích danh, gọi cả nhóm thì không kéo theo.
const VEILS = new Set(['rectus_sheath', 'platysma', 'temporoparietalis', 'shoulder_capsule', 'elbow_capsule', 'wrist_capsule', 'hip_capsule',
  'knee_capsule', 'temporomandibular_capsule'].flatMap((name) => [`${name}_l`, `${name}_r`]));
const TAP_MAX_MOVE_PX = 7;
const GLIDE_MS = 520;
const SWAP_REST_MS = 600;       // tay rời khung chừng này mới thay bản nét
const SWAP_RETRY_MS = 250;
const RETRY_MS = [4000, 10_000, 30_000];
const EXPLODE_METERS = 0.32;
const SPREAD_MARGIN = 1.25;
const TABLE_MARGIN = 1.04;
const TABLE_PAGES = 2.5;        // bảng dài gấp mấy lần khung nhìn (setExplode với wide)
const TABLE_PAGES_PHONE = 5;
const TABLE_DEPTH = 0.1;
const MIN_FRAME_DISTANCE = 0.5;
const EXPLODE_TALL = 0.2;       // các chuỗi xương giãn thêm theo chiều dọc để hở từng khớp
const TABLE_FROM = 0.45;        // quá mốc này của thanh kéo, các bộ phận rời cơ thể và xếp thành bảng
const TABLE_STAGGER = 0.55;     // bộ phận lớn bay trước, nhỏ bay sau
const TABLE_GAP = 0.016;
const TABLE_MIN_SIZE = 0.065;    // bộ phận nhỏ hơn được phóng to trong bảng để nhìn rõ và bấm được
const TABLE_MAX_ZOOM = 4;
const CAPTION_PX = 34;          // chỗ cho tên dưới mỗi mẫu vật (hai dòng chữ) và bề rộng tối thiểu của một tên
const CAPTION_MIN_PX = 78;
const CAPTION_CHAR_PX = 6.4;    // bề rộng trung bình của một chữ: tên dài được chừa rộng hơn để đủ hai dòng, không bị cắt mất chữ cuối
const CAPTION_MAX_SHRINK = 1.5; // chừa chỗ cho tên làm mẫu vật nhỏ đi quá mức này thì thôi không ghi tên
const SPREAD_EASE_MS = 110;
const SHARPEN_DELAY_MS = 180;
// Trần số điểm ảnh của canvas: khung phóng to trên màn lớn vẫn mượt và không cạn bộ nhớ đồ họa.
const SHARP_PIXELS = 6e6;
const MOVING_PIXELS = 3.2e6;
// Đang xoay mà phải chờ lâu hơn SLOW_WAIT_MS mới tới lượt vẽ kế tiếp (tính trung vị của PACE_FRAMES lượt) là card đồ họa đuối.
// Để trên 33 ms, vì iPhone ở chế độ tiết kiệm pin chỉ vẽ 30 khung một giây.
const SLOW_WAIT_MS = 40;
const PACE_FRAMES = 8;
const STRAIN_RATIO = [1, 0.75, 0.5];   // phần độ phân giải lúc xoay còn giữ ở mỗi mức đuối
const DAMPING = 0.1;                   // phần quán tính tiêu đi sau mỗi 1/60 giây
const FRAME_60_MS = 1000 / 60;
const VIEW_DIR = { front: [0, 0, 1], back: [0, 0, -1], left: [1, 0, 0], right: [-1, 0, 0] };
const GLOW_MS = 160;
const RELEASE_DELAY_MS = 600;
const PARK_MS = 60_000;         // khung vừa rời màn được giữ lại chừng này
// line: viền quanh bộ phận, để dấu đỏ vẫn thấy rõ trên cơ vốn cũng màu đỏ.
const MARKS = {
  hover: { color: 0x7a2a14, power: 0.45 },
  select: { color: 0xc81e3a, power: 0.55, line: 0x0f3b66 },
  good: { color: 0x1f9d4d, power: 0.85, line: 0x0b5c2a },
  bad: { color: 0xb91c1c, power: 0.7, line: 0x4a0505 },
  hint: { color: 0xf0a51e, power: 0.7, line: 0x8a5200 },
  focus: { color: 0xc81e3a, power: 0.12 },
};
const WARM_FIRST = ['muscles', 'skeleton'];                                        // lớp hiện ra đầu tiên ở Study và Guessing
const WARM_LATER = ['organs', 'vessels', 'nerves', 'skin'];
const WARM_PAUSE_MS = 30;
const WARM_WAIT_MS = 4000;      // máy biên dịch quá chậm thì cứ hiện mô hình, phần thiếu sẽ biên dịch lúc vẽ
const KEY_POWER = 1.75;         // đèn chính, cũng là đèn đổ bóng khi đứng yên (stillRender.js)
const OUTLINE_PX = 2.5;
const OUTLINE_LIFT_M = 0.002;   // kéo viền về phía mắt để không chìm vào cơ kề bên
// Sắc độ riêng cho từng nhóm cơ (nhân với màu đỉnh, trái và phải như nhau) để thấy ranh giới giữa các nhóm cạnh nhau.
const MUSCLE_TONES = {
  light: [1.14, 1.5, 1.38], warm: [1.1, 1.75, 1.3], rose: [1.08, 1.15, 1.4], deep: [0.9, 0.95, 1.0],
};
const MUSCLE_TONE_OF = {
  neck_muscles: 'warm', shoulder_muscles: 'light', chest_muscles: 'rose', back_muscles: 'deep',
  upper_arm_muscles: 'rose', forearm_muscles: 'warm', hand_muscles: 'light', abdominal_muscles: 'light',
  intercostals: 'deep', head_muscles: 'rose', diaphragm: 'rose', pelvic_floor: 'deep', gluteal: 'warm', quadriceps: 'light',
  hamstrings: 'rose', shin_muscles: 'warm', calf: 'light', foot_muscles: 'rose',
};
// Các cơ trong cùng một nhóm sáng tối xen kẽ để thấy ranh giới từng cơ.
const UNIT_SHADES = [1, 0.8, 1.14, 0.9, 1.06];
// Nhiễu mượt 3D (đơn vị mét) và ba kiểu vân bề mặt; mỗi tầng vân tắt dần khi nhỏ hơn khoảng 2 điểm ảnh.
const GRAIN_GLSL = `
#define GRAIN_TINT 0.34
#define GRAIN_BUMP 0.0005
uniform float opened;
varying vec3 vGrain;
vec3 grainBase;   // màu gốc của bề mặt tại điểm đang vẽ
float grainHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float grainNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  vec2 e = vec2(0.0, 1.0);
  return mix(
    mix(mix(grainHash(i), grainHash(i + e.yxx), f.x), mix(grainHash(i + e.xyx), grainHash(i + e.yyx), f.x), f.y),
    mix(mix(grainHash(i + e.xxy), grainHash(i + e.yxy), f.x), mix(grainHash(i + e.xyy), grainHash(i + e.yyy), f.x), f.y),
    f.z) - 0.5;
}
float grainLayer(vec3 p, float freq) {
  float fade = 1.0 - smoothstep(0.25, 0.7, length(fwidth(p)) * freq);
  return fade > 0.0 ? grainNoise(p * freq) * fade : 0.0;
}
#if GRAIN_KIND == 1
float grainMuscle(float meat) {
  vec3 p = vGrain;
  // Co tọa độ dọc theo thớ cơ: nhiễu bị kéo dài thành từng thớ. w = 1: thớ thẳng theo trục,
  // 2: thớ hình quạt hội tụ về chỗ bám tận (grainFlat = pháp tuyến tấm cơ, để thớ không đứt chỗ cơ phồng), 3: thớ chéo quấn quanh thân (xyz = tâm x, tâm z, độ xoắn).
  // 4: thớ ngang quanh bụng, 5: thớ vòng quanh mắt và miệng (xyz = tâm x, tâm y, tỉ lệ cao trên rộng).
  if (grainFiber.w > 4.5) {
    vec2 q = vec2(p.x - grainFiber.x, (p.y - grainFiber.y) / grainFiber.z);
    float r = max(length(q), 0.0001);
    p = vec3(r, q / r * 0.012);
  } else if (grainFiber.w > 3.5) {
    p = vec3(p.x * 0.035, p.y, p.z * 0.035);
  } else if (grainFiber.w > 2.5) {
    vec2 q = p.xz - grainFiber.xy;
    q = normalize(q) * 0.13 + q * 0.05;
    float turn = p.y * grainFiber.z;
    p = vec3(cos(turn) * q.x - sin(turn) * q.y, p.y * 0.035, sin(turn) * q.x + cos(turn) * q.y);
  } else if (grainFiber.w > 1.5) {
    vec3 ray = p - grainFiber.xyz;
    ray -= grainFlat.xyz * dot(ray, grainFlat.xyz) * 0.92;
    p = normalize(ray) * 0.14 + ray * 0.035;
  } else if (grainFiber.w > 0.5) {
    p -= grainFlat.xyz * dot(p, grainFlat.xyz) * 0.92;
    p -= grainFiber.xyz * dot(p, grainFiber.xyz) * 0.965;
  }
  float bundle = grainLayer(p, 420.0) + 0.7 * grainLayer(p + 7.1, 1100.0);
  return bundle * mix(0.35, 1.0, meat) * (grainFiber.w > 0.5 ? 1.0 : 0.45);
}
#endif
float grainBone(float meat) {
  return 0.3 * grainLayer(vGrain, 260.0) + 0.34 * grainLayer(vGrain, 1500.0);
}
float grainOrgan(float meat) {
  return 0.22 * grainLayer(vGrain, 380.0) + 0.24 * grainLayer(vGrain, 1700.0);
}
// Lỗ chân lông và nếp mịn của da; tóc (màu tối) có sợi chạy dọc.
float grainSkin(float meat) {
  // Tóc: màu tối ngả nâu; tròng mắt (đỏ hơn) và đồng tử (đen xám) thì không có sợi.
  float hair = (1.0 - smoothstep(0.12, 0.26, grainBase.r)) * (1.0 - smoothstep(0.07, 0.13, abs(grainBase.g / max(grainBase.r, 0.001) - 0.6)));
  float strand = hair > 0.0 ? grainLayer(vGrain * vec3(1.0, 0.12, 0.45), 900.0) + 0.6 * grainLayer(vGrain * vec3(1.0, 0.16, 0.5) + 4.0, 2600.0) : 0.0;
  float fine = 0.13 * grainLayer(vGrain, 700.0) + 0.2 * grainLayer(vGrain, 2300.0);
  return mix(fine * smoothstep(0.22, 0.4, grainBase.r) * (1.0 - smoothstep(0.45, 0.6, grainBase.g)), strand * 1.6, hair);
}
// Mạng mạch nhỏ: chỗ nhiễu đổi dấu là một đường mảnh; bẻ cong tọa độ để đường không thẳng.
float grainVessels(vec3 p, float freq, float width) {
  float fade = 1.0 - smoothstep(0.3, 0.9, length(fwidth(p)) * freq / width * 0.5);
  if (fade <= 0.0) return 0.0;
  vec3 bend = vec3(grainNoise(p * freq * 2.3), grainNoise(p * freq * 2.3 + 5.2), grainNoise(p * freq * 2.3 + 9.7));
  vec3 q = p * freq + bend * 0.7;
  float line = 1.0 - smoothstep(0.0, width, abs(grainNoise(q)));
  return line * fade * smoothstep(-0.2, 0.25, grainNoise(p * freq * 0.45 + 3.0));
}
// Ranh giới các ô nhỏ (tiểu thùy phổi, gan): khoảng cách tới cạnh ô Voronoi.
float grainCells(vec3 p, float freq) {
  float fade = 1.0 - smoothstep(0.15, 0.5, length(fwidth(p)) * freq);
  if (fade <= 0.0) return 0.0;
  vec3 q = p * freq + 0.45 * vec3(grainNoise(p * freq * 0.7), grainNoise(p * freq * 0.7 + 9.0), grainNoise(p * freq * 0.7 + 21.0));
  vec3 cell = floor(q);
  float first = 9.0;
  float second = 9.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
    vec3 at = cell + vec3(float(x), float(y), float(z));
    vec3 seed = at + vec3(grainHash(at), grainHash(at + 17.3), grainHash(at + 41.9)) - q;
    float d = dot(seed, seed);
    if (d < first) { second = first; first = d; } else if (d < second) second = d;
  }
  return (1.0 - smoothstep(0.0, 0.3, sqrt(second) - sqrt(first))) * fade;
}
// Màu loang và chi tiết màu. look = (loang, mạch nhỏ, tiểu thùy, số ô mỗi mét).
vec3 grainColor(vec3 color, float meat, float grain) {
#if GRAIN_KIND == 1
  float tone = 1.5 * grainNoise(vGrain * 44.0);
  color *= 1.0 + meat * vec3(0.16, 0.34, 0.34) * tone;
  // Vách mô liên kết nhạt màu giữa các bó cơ: chỗ vân thớ nổi cao nhất.
  float septum = smoothstep(0.2, 0.55, grain) * (grainFiber.w > 0.5 ? 1.0 : 0.3);
  return mix(color, color * vec3(1.25, 2.3, 2.1) + vec3(0.02), meat * septum * 0.55);
#elif GRAIN_KIND == 2
  float stain = grainNoise(vGrain * 26.0) + 0.5 * grainNoise(vGrain * 75.0 + 2.0);
  float pores = smoothstep(0.16, 0.44, grainLayer(vGrain + 1.3, 900.0)) * smoothstep(-0.05, 0.3, grainNoise(vGrain * 60.0 + 8.0));
  // Sụn (màu ngả xanh trong mô hình) nhẵn: không có lỗ và vết ố như xương.
  float bone = 1.0 - smoothstep(0.0, 0.1, color.b - color.r);
  color *= 1.0 + bone * vec3(0.1, 0.16, 0.3) * stain;
  return color * (1.0 - 0.26 * pores * bone);
#elif GRAIN_KIND == 4
  // Da loang nhẹ giữa hồng và vàng như da thật.
  float blush = grainNoise(vGrain * 14.0) + 0.7 * grainNoise(vGrain * 48.0 + 3.0) + 0.35 * grainNoise(vGrain * 160.0 + 6.0);
  // Vải áo quần (màu lạnh) thì giữ màu phẳng.
  return color * (1.0 + smoothstep(0.2, 0.4, color.r) * step(color.b, color.r) * vec3(0.05, 0.13, 0.17) * blush);
#else
  float tone = grainNoise(vGrain * 30.0) + 0.6 * grainNoise(vGrain * 85.0 + 4.0);
  color *= 1.0 + grainLook.x * vec3(0.5, 0.9, 0.8) * tone;
  if (grainLook.y > 0.0) {
    float veins = max(grainVessels(vGrain, 42.0, 0.045), 0.7 * grainVessels(vGrain + 0.7, 130.0, 0.07));
    color = mix(color, color * vec3(0.62, 0.24, 0.25), veins * grainLook.y);
  }
  if (grainLook.z > 0.0) color *= 1.0 - grainLook.z * vec3(0.8, 1.0, 0.9) * grainCells(vGrain, grainLook.w);
  return color;
#endif
}
vec3 grainNormal(vec3 n, float height) {
  vec3 dx = dFdx(-vViewPosition);
  vec3 dy = dFdy(-vViewPosition);
  vec3 r1 = cross(dy, n);
  vec3 r2 = cross(n, dx);
  float det = dot(dx, r1);
  vec3 slope = sign(det) * (dFdx(height) * r1 + dFdy(height) * r2);
  return normalize(abs(det) * n - slope);
}`;
// Mức tỏa của từng bộ phận khỏi tâm nhóm chứa nó: cơ tỏa ngang, xương và nội tạng tỏa đều.
const SPREAD_OF = {
  muscles: new THREE.Vector3(1.4, 0.3, 1.4), skeleton: new THREE.Vector3(0.7, 0.45, 0.7), organs: new THREE.Vector3(1, 1, 1),
  vessels: new THREE.Vector3(0.6, 0.25, 0.6),
};
// Độ sáng (kênh đỏ) của bề mặt không bị che: bóng khe tính sẵn được gỡ dần khi bộ phận rời chỗ.
const LIT_OF = { muscles: '0.38', skeleton: '0.8' };
// Bề mặt từng cơ quan: [màu loang, mạch nhỏ, vách tiểu thùy, số ô mỗi mét, độ ướt].
const ORGAN_LOOK = {
  liver: [0.2, 0, 0.16, 520, 0.6], lung: [0.26, 0.12, 0.2, 120, 0.22], heart: [0.2, 0.45, 0, 0, 0.6],
  brain: [0.14, 0.6, 0, 0, 0.5], cerebellum: [0.14, 0.5, 0, 0, 0.5], stomach: [0.16, 0.5, 0, 0, 0.6],
  small_intestine: [0.18, 0.7, 0, 0, 0.6], colon: [0.18, 0.6, 0, 0, 0.6], bladder: [0.14, 0.55, 0, 0, 0.5],
  spleen: [0.3, 0, 0.1, 420, 0.6], kidney: [0.22, 0.25, 0, 0, 0.6], pancreas: [0.16, 0.15, 0.32, 260, 0.4],
};
const ORGAN_PLAIN = [0.12, 0, 0, 0, 0.35];
const VESSEL_WET = 0.4;
const SKIN_GHOST = [0.6, 0.335, 0.215];
const KIND_OF = { muscles: 1, joints: 1, skeleton: 2, organs: 3, skin: 4 };
// Màu trí nhớ (Study) thay màu thật của bộ phận nhưng giữ bóng khe và vân; mức trộn 0 là màu thật.
const TINT_MS = 320;
const TINT_FLASH = 0.9;
const tintMix = (shade) => `diffuseColor.rgb = mix(diffuseColor.rgb, memTint.rgb * ${shade}, memTint.a);`;
const GRAIN_OF = { muscles: 'Muscle', joints: 'Muscle', skeleton: 'Bone', organs: 'Organ', skin: 'Skin' };
// Thứ tự vẽ từ ngoài vào trong; lớp mờ thì ngược lại, để lớp ngoài phủ lên lớp trong.
const DEPTH_ORDER = ['skin', 'muscles', 'joints', 'organs', 'vessels', 'nerves', 'skeleton'];
const orderOf = (system, ghost) => (ghost ? 1.1 - DEPTH_ORDER.indexOf(system) / 100 : DEPTH_ORDER.indexOf(system) / 100);
const OUTLINED_ORDER = 0.4;     // bộ phận có viền vẽ sau các bộ phận đặc khác, để viền chỉ ôm phần nhìn thấy
const SURVEY_PX = 260;          // cạnh dài của ảnh nhỏ dùng để dò bộ phận đang nhìn thấy

// callbacks: onPick(key, x, y, pointerType), onHover(info | null, x, y), onProgress(loaded, total), onFrame(), onLost()
// barHeight(): chiều cao (px) hàng nút nằm đè ở đáy khung lúc này, hình được dời lên để không bị che.
// sideWidth(): bề rộng (px) dành cho cột chữ ở mỗi bên khi phóng tới bộ phận. Bảng mẫu vật không dùng hai cột này.
// tableTop(): chiều cao hàng nút phía trên mà bảng mẫu vật phải tránh.
// Khóa bộ phận là khóa trong catalog open-anatomy-3d hoặc khóa của từng cơ riêng (MUSCLE_VI). Khóa của nhóm cơ
// (upper_arm_muscles_l...) vẫn dùng được ở mọi hàm và nghĩa là tất cả cơ trong nhóm.
export function createBodyViewer(host, callbacks, layout = {}) {
  const reusable = parked;
  parked = null;
  clearTimeout(parkTimer);
  let body = reusable;
  if (!reusable?.lend(host, callbacks, layout)) {
    reusable?.destroy();
    body = buildViewer(host, callbacks, layout);
  }
  // Mỗi màn nhận một bộ hàm riêng: trả khung rồi thì lệnh tới muộn của màn cũ không chạm vào hình của màn mới.
  let mine = true;
  let opened = false;
  const lease = {};
  for (const [name, { value, get }] of Object.entries(Object.getOwnPropertyDescriptors(body.api))) {
    if (get) Object.defineProperty(lease, name, { configurable: true, get: () => (mine ? get.call(body.api) : undefined) });
    else lease[name] = typeof value === 'function' ? (...args) => (mine ? value.apply(body.api, args) : undefined) : value;
  }
  // Mô hình còn lại của màn trước chỉ được coi là có sau khi màn này gọi load().
  Object.defineProperty(lease, 'sex', { get: () => (mine && opened ? body.api.sex : null) });
  lease.load = async (...args) => {
    const ready = mine && await body.api.load(...args) && mine;
    if (ready) opened = true;
    return ready;
  };
  lease.dispose = () => {
    if (!mine) return;
    mine = false;
    if (!body.park()) {
      body.destroy();
      return;
    }
    parked = body;
    parkTimer = setTimeout(dropParked, PARK_MS);
  };
  return lease;
}

// Khung của màn vừa rời. Dựng lại từ đầu (WebGL, shader, giải nén, gộp lưới) làm điện thoại đứng hình hơn một giây.
let parked = null;
let parkTimer = 0;
function dropParked() {
  clearTimeout(parkTimer);
  parked?.destroy();
  parked = null;
}
// Trang bị cất xuống nền thì trả bộ nhớ đồ họa, để điện thoại đỡ phải đóng cả trang.
document.addEventListener('visibilitychange', () => { if (document.hidden) dropParked(); });

const PARKED_CALLBACKS = {};
const LAYOUT = { barHeight: () => 0, sideWidth: () => 0, tableTop: () => 0, waitForTwice: () => false };

function buildViewer(host, callbacks, layout) {
  let { barHeight, sideWidth, tableTop, waitForTwice } = { ...LAYOUT, ...layout };
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let strain = gpuStrain();
  const isLowPower = () => gpuStrain() === MAX_STRAIN || document.documentElement.classList.contains('is-low-power');
  const lowPower = isLowPower();
  const abort = new AbortController();
  const on = (target, type, fn, options) => target.addEventListener(type, fn, { ...options, signal: abort.signal });

  const renderer = new THREE.WebGLRenderer({
    alpha: true, antialias: true, stencil: true, powerPreference: lowPower ? 'default' : 'high-performance',
  });
  // Đứng yên thì vẽ ở tỉ lệ 2 rồi thu nhỏ để cạnh không bị răng cưa.
  const dpr = window.devicePixelRatio || 1;
  const bestSharp = lowPower ? Math.min(dpr, 1.5) : 2;
  const bestMoving = lowPower ? 1 : Math.min(Math.max(dpr, 1.5), 2);
  const capRatio = (best, pixels) => Math.min(best, Math.max(1, Math.sqrt(pixels / Math.max(1, host.clientWidth * host.clientHeight))));
  let sharpRatio = capRatio(bestSharp, SHARP_PIXELS);
  const movingNow = () => Math.max(1, capRatio(bestMoving, MOVING_PIXELS) * STRAIN_RATIO[strain]);
  let movingRatio = movingNow();
  renderer.setPixelRatio(sharpRatio);
  // Đọc nhật ký lỗi shader bắt trình duyệt đứng chờ biên dịch xong. Chỉ kiểm tra khi chạy trên máy lập trình.
  renderer.debug.checkShaderErrors = location.hostname === 'localhost';
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  const canvas = renderer.domElement;
  host.replaceChildren(canvas);

  const scene = new THREE.Scene();
  scene.matrixAutoUpdate = false;   // gốc không bao giờ dời; để bật thì mỗi khung hình tính lại chỗ đứng của cả nghìn bộ phận
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const envTarget = pmrem.fromScene(room, 0.04);
  scene.environment = envTarget.texture;
  scene.environmentIntensity = 0.5;
  room.dispose();
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(30, 1, 0.02, 30);
  camera.position.set(0, 0, 3.6);
  scene.add(camera);
  const still = lowPower ? null : createStillRender(renderer, scene, camera, {
    drawSolids: (draw) => drawFlat('depth', (mesh) => (mesh.layers.isEnabled(SOLID_LAYER) ? depthOnly : null), draw),
  });
  // Đèn gắn theo camera: xoay phía nào thì bề mặt đang nhìn cũng nổi khối như nhau.
  for (const [color, power, x, y, z] of [[0xfff4e6, KEY_POWER, -1.4, 1.8, 1.2], [0xe4eeff, 0.7, 2.2, 0.2, 0.6], [0xffffff, 1.1, 0.6, 1.6, -4]]) {
    const light = new THREE.DirectionalLight(color, power);
    light.position.set(x, y, z);
    camera.add(light, light.target);
    light.target.position.set(0, 0, -3);
    if (power === KEY_POWER) still?.useKey(light);
  }

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = !reduceMotion.matches;
  controls.dampingFactor = DAMPING;
  controls.maxDistance = 14;
  controls.zoomToCursor = true;

  let model = null;
  let batches = null;             // phần vẽ gộp của mô hình đang có (partBatch.js)
  let batched = new Set();        // các lưới nằm trong đó
  let floor = null;
  let bodyBox = new THREE.Box3();
  let sex = null;
  let liteLoaded = false;        // người xem chọn bản nhẹ: vẽ theo lối của máy yếu
  let level = '';                // bản đang hiện: 'mini', 'lite' hoặc 'full'
  let upgrading = null;          // { target, rush, detailed }: đang tải các bản nặng hơn để thay vào
  let touchedAt = 0;
  let rich = false;               // có vân bề mặt và lớp ướt trên nội tạng
  let parts = new Map();          // key -> { info, meshes, center, offset, glow... }
  let partList = [];              // danh sách [key, part] khớp số thứ tự id của partBatch.js
  let partIds = new Map();        // key -> id (1-based) để tra O(1) khi dò bộ phận đang thấy
  let groups = new Map();         // khóa nhóm cơ -> { info, keys, center }
  let look = { solid: new Set(), ghost: new Map(), extra: new Set(), faint: new Map(), hidden: new Set(), pickGhost: false, prefer: new Set() };
  let marks = new Map();
  let hoverKey = null;
  const glowParts = new Set();    // bộ phận đang chuyển màu
  let glowAt = 0;
  const tintParts = new Set();    // bộ phận đang chuyển màu trí nhớ
  let trace = null;               // lượt vẽ viền đang chờ khung hình kế tiếp
  const opened = { value: 0 };    // 0: nằm trong cơ thể, 1: đã tách rời hẳn
  const outlineSize = { value: new THREE.Vector2(1, 1) };
  let spread = { apart: 0, table: 0 };         // trạng thái đang vẽ: tách tại chỗ và xếp bảng, mỗi thứ 0..1
  let spreadTo = { apart: 0, table: 0 };       // trạng thái đích của thanh kéo
  let spreadAt = 0;
  let tableBox = new THREE.Box3();
  let tableWide = false;                       // bảng dài hơn khung nhìn, kéo ngang để lướt xem (Khám phá)
  let tableStamp = '';     // các bộ phận đang có trong bảng, để bấm chọn không làm bảng xếp lại
  let tableNamed = false;
  let tableNames = [];
  let spreadKeys = null;   // tách rời một bài học: camera chỉ ôm các bộ phận này
  let coarse = false;
  let thin = false;               // lưới đang vẽ là mức thưa
  let askedAt = 0;                // lúc xin lượt vẽ kế tiếp
  let drawnAt = 0;
  let waits = [];                 // các lần chờ gần đây lúc hình đang chuyển động
  let shownStamp = 0;
  let glide = null;
  let framed = null;              // hộp vừa đóng khung gần nhất: { size, center, across, margin, nearest }
  let heldDistance = 0;           // khoảng cách vừa khung trước khi khung đổi cỡ (keepView)
  let frame = 0;
  let hoverFrame = 0;
  let sharpTimer = 0;
  let warmTimer = 0;
  let warmIdle = 0;
  let pickingWarmed = false;      // đã lập xong hộp bao dò tia cho mô hình đang giữ
  let surveyTarget = null;        // render target dùng lại giữa các lần visibleSpots()
  let surveyPixels = null;
  let surveySize = '';
  let warmed = null;              // { rich, lite, ready, dispose } của shader biên dịch sẵn
  let loadSeq = 0;
  let dragging = false;
  let live = false;               // mô phỏng đang chạy: vẽ liên tục ở mức thưa
  let slice = null;               // { plane, cap, keyAt } khi cơ thể đang bị cắt bởi một mặt phẳng (setSlice)
  let posed = false;              // cơ thể đang tạo dáng (simPose.js): không dò bộ phận dưới con trỏ
  let disposed = false;
  let resting = false;            // đang được cất, chưa màn nào dùng
  let lost = false;               // trình duyệt đã thu lại WebGL context
  let ownNodes = 0;               // số nút con của model lúc vừa dựng

  const expand = (keys) => [...keys].flatMap((key) => groups.get(key)?.keys.filter((unit) => !VEILS.has(unit)) || [key]);

  // ---------- Vẽ theo nhu cầu ----------

  const azimuth = () => Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);

  // Có thay đổi trên hình: vẽ lại ngay, ảnh đứng yên đang dựng dở thì bỏ.
  function invalidate() {
    still?.stop();
    if (frame || disposed || resting) return;
    askedAt = performance.now();
    frame = requestAnimationFrame(render);
  }

  // Bóng đã dựng còn dùng được khi góc nhìn, độ tách rời và các bộ phận đang hiện chưa đổi.
  const stillStamp = () => `${renderer.getPixelRatio()}|${host.clientWidth}x${host.clientHeight}|${shownStamp}|${spread.apart}|${spread.table}|${camera.matrixWorld.elements.map((v) => v.toFixed(5))}`;

  function render(now) {
    frame = 0;
    if (disposed) return;
    if (glide) {
      const t = Math.min(1, Math.max(0, now - glide.startedAt) / GLIDE_MS);
      const eased = 1 - (1 - t) ** 3;
      camera.position.lerpVectors(glide.fromPos, glide.toPos, eased);
      controls.target.lerpVectors(glide.fromTarget, glide.toTarget, eased);
      if (t >= 1) glide = null;
    }
    watchPace();
    const spreading = stepSpread(now);
    // Quán tính tính theo thời gian: máy vẽ được 10 khung một giây thì hình cũng dừng nhanh như máy vẽ được 60.
    const passed = now - drawnAt;
    drawnAt = now;
    controls.dampingFactor = 1 - (1 - DAMPING) ** (passed > 0 && passed < 400 ? Math.max(0.25, passed / FRAME_60_MS) : 1);
    controls.update();   // còn quán tính thì phát "change", tự gọi lại invalidate()
    const glowing = stepGlow(now);
    const tinting = stepTint(now);
    // Môi trường xoay theo góc nhìn như ba đèn, nếu không lưng và hai bên sẽ tối hơn mặt trước.
    scene.environmentRotation.y = azimuth();
    if (trace && !glide && !dragging && !spreading) drawTrace();
    batches?.flush();
    renderer.render(scene, camera);
    callbacks.onFrame?.();
    const moving = glide || glowing || tinting || spreading || dragging || coarse || frame || live;
    if (still && parts.size && !(moving && liteLoaded)) still.afterRender(stillStamp(), controls.target, !moving && !slice, !liteLoaded);
    if (glide || glowing || tinting || spreading) invalidate();
    else if (coarse && !dragging && !live && !sharpTimer) sharpenSoon();
  }

  // Mỗi lưới của bản nét có sẵn hai mức chi tiết dùng chung đỉnh: xoay hoặc bay thì vẽ mức thưa cho mượt,
  // đứng yên thì vẽ đủ.
  function setCoarse(on) {
    if (coarse === on) return;
    coarse = on;
    pickMesh();
    if (on && strain) setRatio(movingRatio);
    invalidate();
  }

  // Mức thưa của bản nhẹ thô hơn hẳn nên chỉ dùng khi card đồ họa đuối.
  function pickMesh() {
    const next = coarse && (level === 'full' || strain > 0);
    if (thin === next) return;
    thin = next;
    batches?.setCoarse(thin);
    for (const part of parts.values()) for (const { geometry } of part.meshes) {
      const { far } = geometry.userData;
      if (far) geometry.setDrawRange(thin ? far : 0, thin ? Infinity : far);
    }
  }

  // Gọi ở mỗi lượt vẽ: hình đang chuyển động mà lượt vẽ tới chậm mãi thì vẽ nhẹ đi, và nhớ cho lần mở sau.
  function watchPace() {
    if (strain === MAX_STRAIN || !coarse) return;
    waits.push(performance.now() - askedAt);
    if (waits.length < PACE_FRAMES) return;
    const middle = waits.sort((a, b) => a - b)[PACE_FRAMES / 2];
    waits = [];
    if (middle < SLOW_WAIT_MS) return;
    strain += 1;
    saveStrain(strain);
    movingRatio = movingNow();
    pickMesh();
    renderer.setPixelRatio(movingRatio);
  }

  function sharpenSoon() {
    clearTimeout(sharpTimer);
    sharpTimer = setTimeout(() => {
      sharpTimer = 0;
      if (glide || dragging || live) return;
      setCoarse(false);
      setRatio(sharpRatio);
    }, SHARPEN_DELAY_MS * (1 + strain));   // máy đuối: vuốt liền mấy cái thì đừng vẽ nét ở giữa
  }

  function setRatio(ratio) {
    if (renderer.getPixelRatio() === ratio) return;
    renderer.setPixelRatio(ratio);
    invalidate();
  }

  function resize() {
    const width = Math.max(1, Math.round(host.clientWidth));
    const height = Math.max(1, Math.round(host.clientHeight));
    camera.aspect = width / height;
    centerView();
    const held = heldDistance;
    heldDistance = 0;
    if (held && !spreadTo.table) rescaleView(fitDistance() / held);
    sharpRatio = capRatio(bestSharp, SHARP_PIXELS);
    movingRatio = movingNow();
    renderer.setPixelRatio(dragging ? movingRatio : sharpRatio);
    renderer.setSize(width, height, false);
    outlineSize.value.set(width, height);
    if (spreadTo.table) {
      layTable();
      applySpread();
      if (held) frameSpread('front', true);   // bảng vừa xếp lại theo tỉ lệ khung mới
    }
    invalidate();
  }
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);

  // ---------- Góc nhìn ----------

  function moveCamera(toPos, toTarget, immediate) {
    if (immediate || reduceMotion.matches) {
      glide = null;
      camera.position.copy(toPos);
      controls.target.copy(toTarget);
    } else {
      glide = {
        startedAt: performance.now(),
        fromPos: camera.position.clone(), toPos,
        fromTarget: controls.target.clone(), toTarget,
      };
      setCoarse(true);
    }
    invalidate();
  }

  // Tâm hình nằm giữa phần khung còn trống, giữa hàng nút phía trên và thanh nút phía dưới.
  function centerView() {
    const width = Math.max(1, Math.round(host.clientWidth));
    const height = Math.max(1, Math.round(host.clientHeight));
    const shift = (barHeight() - tableTop() * spread.table) / 2;
    if (shift) camera.setViewOffset(width, height, 0, shift, width, height);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }

  const usableHeight = () => Math.max(0.5, 1 - (barHeight() + (spreadTo.table ? tableTop() : 0)) / Math.max(1, host.clientHeight));

  // Khoảng cách để hộp đang đóng khung vừa với cỡ khung hiện tại.
  function fitDistance({ size, across, margin, nearest = MIN_FRAME_DISTANCE } = framed) {
    // Đo thẳng từ khung: camera.aspect còn là tỉ lệ cũ khi bảng bên vừa mở mà resize() chưa chạy.
    const aspect = Math.max(1, host.clientWidth) / Math.max(1, host.clientHeight);
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const usableX = spreadTo.table ? 1 : Math.max(0.4, 1 - (2 * sideWidth()) / Math.max(1, host.clientWidth));
    return Math.max(nearest, Math.max(size.y / (2 * tan * usableHeight()), across / (2 * tan * aspect * usableX)) * margin + Math.min(size.x, size.z) / 2);
  }

  // Giữ hướng nhìn và mức phóng người dùng đang chọn, chỉ bù phần khung vừa to ra hoặc nhỏ lại.
  function rescaleView(ratio) {
    const pull = (position, target) => position.sub(target).multiplyScalar(ratio).add(target);
    pull(camera.position, controls.target);
    if (glide) {
      pull(glide.fromPos, glide.fromTarget);
      pull(glide.toPos, glide.toTarget);
    }
  }

  function frameBox(box, view, immediate, margin = 1.1, nearest = MIN_FRAME_DISTANCE) {
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const dir = VIEW_DIR[view] || Array.isArray(view)
      ? new THREE.Vector3(...(VIEW_DIR[view] || view)).normalize()
      : camera.position.clone().sub(controls.target).normalize();
    const across = Math.abs(dir.x) > 0.7 ? size.z : size.x;
    framed = { size, center, across, margin, nearest };
    moveCamera(center.clone().addScaledVector(dir, fitDistance()), center, immediate);
    if (heldDistance) heldDistance = fitDistance();
  }

  function boxOf(keys) {
    const box = new THREE.Box3();
    atSpread(spreadTo, () => {
      for (const key of expand(keys)) for (const mesh of parts.get(key)?.meshes || []) box.expandByObject(mesh);
    });
    return box;
  }

  // ---------- Lớp, độ mờ và đánh dấu ----------

  // Giá trị riêng của từng bộ phận đi vào shader theo tên, dạng vec4: partTone (sắc độ; a: độ ướt), memTint (màu trí nhớ),
  // partGlow (màu tự sáng; a: độ mờ của lớp mờ), grainFiber, grainFlat, grainLook (vân bề mặt).
  // Vẽ gộp thì partBatch.js cấp các giá trị này, vẽ riêng thì ownMaterial() cấp.

  // Lớp mờ kiểu X-quang: viền đậm, giữa trong, nên vẫn thấy hình khối mà không che bộ phận bên trong.
  function ghostShader(shader) {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>\n${tintMix('1.0')}`
    ).replace(
      '#include <opaque_fragment>',
      'float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));\n'
      + 'diffuseColor.a = partGlow.a * (0.28 + 1.9 * rim * rim);\n#include <opaque_fragment>'
    );
  }

  // Tối nhẹ ở rìa mỗi khối, nên từng bó cơ và mạch máu tách khỏi bó nằm sau nó.
  // partTone chỉ nhuộm phần đỏ của cơ, gân và cân mạc giữ nguyên màu ngà.
  // grain: vân bề mặt tính ngay trong shader (thớ cơ dọc theo trục, lỗ xốp của xương, hạt mịn của nội tạng),
  // tự mờ đi khi nhìn xa nên không bị nhiễu; không cần tải thêm ảnh nào.
  function solidShader(shader, system, grain) {
    if (grain) {
      shader.uniforms.opened = opened;
      shader.vertexShader = `varying vec3 vGrain;\n${shader.vertexShader}`.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\nvGrain = position * grainSize;'
      );
    }
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>', `#include <common>${grain ? `\n#define GRAIN_KIND ${KIND_OF[system]}\n${GRAIN_GLSL}` : ''}`
    ).replace(
      '#include <color_fragment>',
      '#include <color_fragment>\n'
      + 'float red = 1.0 - diffuseColor.g / max(diffuseColor.r, 0.001);\n'
      + 'float meat = smoothstep(0.55, 0.85, red);\n'
      + `diffuseColor.rgb *= mix(vec3(1.0), partTone.rgb, meat);\n${tintMix(LIT_OF[system] ? `clamp(diffuseColor.r / ${LIT_OF[system]}, 0.4, 1.2)` : '1.0')}${grain ? `\ngrainBase = diffuseColor.rgb;\nfloat grain = grain${grain}(meat);${LIT_OF[system] ? `\ndiffuseColor.rgb *= mix(1.0, clamp(${LIT_OF[system]} / max(diffuseColor.r, 0.01), 1.0, 4.0), opened * 0.8);` : ''}\ndiffuseColor.rgb = mix(grainColor(diffuseColor.rgb, meat, grain), diffuseColor.rgb, memTint.a * 0.7) * (1.0 + grain * GRAIN_TINT);` : ''}`
    ).replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>${grain ? '\nnormal = grainNormal(normal, grain * GRAIN_BUMP);' : ''}`
    ).replace(
      '#include <opaque_fragment>',
      'float edge = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));\n'
      + 'outgoingLight *= 1.0 - 0.5 * edge * edge * edge;\n#include <opaque_fragment>'
    );
  }

  // Vật liệu của một lớp, dùng cho cả phần gộp lẫn bộ phận vẽ riêng. names: các giá trị riêng mà shader đọc.
  function surface(system, ghost, base = {}) {
    const wet = system === 'organs' || system === 'vessels';
    const coated = rich && wet;
    const material = new (coated ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial)({
      vertexColors: true, metalness: 0, roughness: wet ? 0.42 : system === 'skeleton' ? 0.66 : 0.55,
      transparent: ghost, depthWrite: !ghost, ...base,
    });
    // Lớp ướt mỏng trên nội tạng và mạch máu: đốm sáng gọn nằm trên bề mặt có vân.
    if (coated) Object.assign(material, { clearcoat: 1, clearcoatRoughness: 0.24 });
    const grain = rich && !ghost ? GRAIN_OF[system] || '' : '';
    material.onBeforeCompile = (shader) => {
      if (ghost) ghostShader(shader);
      else solidShader(shader, system, grain);
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += partGlow.rgb;'
      );
      if (coated) {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat = partTone.a;'
        );
      }
    };
    material.customProgramCacheKey = () => (ghost ? 'medfai-ghost' : `medfai-solid-${grain}-${LIT_OF[system] || ''}`);
    const names = ['partTone', 'memTint', 'partGlow'];
    if (grain === 'Muscle') names.push('grainFiber', 'grainFlat');
    if (grain === 'Organ') names.push('grainLook');
    return { material, names };
  }

  // Bộ phận vẽ riêng: da, khớp, bộ phận có viền hoặc đang mang tổn thương. Cần tới mới tạo vật liệu.
  function ownMaterial(mesh, ghost) {
    const slot = ghost ? 'ghostMaterial' : 'solidMaterial';
    if (mesh.userData[slot]) return mesh.userData[slot];
    const { system, size, values, base } = mesh.userData.look;
    // Da mờ chỉ để thấy dáng người: một màu da, không hiện tóc và áo quần đè lên cơ quan bên trong.
    const { material, names } = surface(system, ghost, ghost && system === 'skin' ? { vertexColors: false, color: new THREE.Color(...SKIN_GHOST) } : base);
    const paint = material.onBeforeCompile;
    material.onBeforeCompile = (shader) => {
      paint(shader);
      shader.uniforms.grainSize = { value: size };
      for (const name of names) shader.uniforms[name] = { value: values[name] };
      shader.vertexShader = `uniform float grainSize;\n${shader.vertexShader}`;
      shader.fragmentShader = `${names.map((name) => `uniform vec4 ${name};\n`).join('')}${shader.fragmentShader}`;
    };
    material.stencilRef = 1;
    material.stencilZPass = THREE.ReplaceStencilOp;
    mesh.userData[slot] = material;
    return material;
  }

  // Biên dịch shader trong lúc còn chờ tải mô hình, bằng một hình tam giác tí hon cho mỗi lớp. Để tới lúc vẽ mới biên dịch
  // thì điện thoại đứng hình vài trăm mili giây ở lần đầu hiện một lớp, mở một bài hoặc chọn một bộ phận.
  // ready: xong các lớp hiện ra đầu tiên; các lớp còn lại biên dịch tiếp, mỗi lần một nhóm để không chặn thao tác.
  function warmShaders(lite) {
    if (warmed?.rich === rich && warmed.lite === lite) return warmed.ready;
    warmed?.dispose();
    const dummies = [...WARM_FIRST, ...WARM_LATER].map((system) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(new Int16Array(12), 4, true));
      geometry.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(12), 4, true));
      geometry.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(12), 4, true));
      geometry.setIndex([0, 1, 2]);
      const mesh = new THREE.Mesh(geometry, null);
      const zero = new THREE.Vector4();
      const values = { partTone: zero, memTint: zero, partGlow: zero, grainFiber: zero, grainFlat: zero, grainLook: zero };
      mesh.receiveShadow = true;
      mesh.userData.look = { system, size: 1, values };
      return mesh;
    });
    const bulks = createPartBatches(dummies.filter((mesh) => mesh.userData.look.system !== 'skin')
      .map((mesh, i) => ({ mesh, id: i + 1, ...mesh.userData.look })), { surface, orderOf });
    for (const mesh of dummies) bulks.show(mesh, 1);
    bulks.flush();
    const line = new THREE.Mesh(dummies[0].geometry, outlineMaterial(0));
    const ground = new THREE.Mesh(dummies[0].geometry, floorMaterial(new THREE.Texture()));
    const own = (ghost) => (mesh) => new THREE.Mesh(mesh.geometry, ownMaterial(mesh, ghost));
    const [skin] = dummies.filter((mesh) => mesh.userData.look.system === 'skin');
    const isFirst = (mesh) => WARM_FIRST.some((system) => mesh.renderOrder === orderOf(system, false));
    const layers = [...bulks.group.children];
    const queue = [
      ...layers.filter((mesh) => !isFirst(mesh)), own(true)(skin), line, ...dummies.map(own(false)),
    ];
    let timer = 0;
    const run = { rich, lite, ready: null, dispose: null };
    // Hỏi trạng thái thay vì chờ: three.js có compileAsync() nhưng nó báo lỗi khi khung 3D bị đóng giữa chừng.
    const compile = (meshes) => {
      const batch = new THREE.Group();
      batch.children = meshes;   // không dùng add(): lưới vẫn thuộc nhóm cũ
      const waiting = [...renderer.compile(batch, camera, scene)];
      return new Promise((resolve) => {
        const check = () => {
          if (disposed || warmed !== run || waiting.every((material) => renderer.properties.get(material).currentProgram?.isReady() !== false)) resolve();
          else timer = setTimeout(check, 16);
        };
        check();
      });
    };
    const next = () => {
      const mesh = queue.shift();
      if (!mesh || disposed || warmed !== run) return;
      compile([mesh]).then(() => { if (warmed === run) timer = setTimeout(next, WARM_PAUSE_MS); });
    };
    run.dispose = () => {
      clearTimeout(timer);
      if (warmed === run) warmed = null;
      bulks.dispose();
      line.material.dispose();
      ground.material.dispose();
      dummies.forEach(disposeTree);
    };
    warmed = run;
    run.ready = compile([...layers.filter(isFirst), ground]).then(() => { if (warmed === run) timer = setTimeout(next, WARM_PAUSE_MS); });
    return run.ready;
  }

  // Viền dày đều theo pixel: vẽ mặt sau của chính bộ phận, nới ra theo pháp tuyến. Stencil chặn viền ở phần
  // bộ phận đã vẽ, nên chỉ còn đường bao ngoài mà không lem vào các nếp cơ bên trong.
  function outlineMaterial(color) {
    const material = new THREE.MeshBasicMaterial({
      color, side: THREE.BackSide, toneMapped: false,
      stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc,
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.outlineSize = outlineSize;
      shader.vertexShader = `uniform vec2 outlineSize;\n${shader.vertexShader}`.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n'
        + `gl_Position = projectionMatrix * vec4(mvPosition.xyz * (1.0 - ${OUTLINE_LIFT_M.toFixed(3)} / length(mvPosition.xyz)), 1.0);\n`
        + 'vec2 away = (projectionMatrix * vec4(normalMatrix * normal, 0.0)).xy;\n'
        + `gl_Position.xy += away / max(length(away), 1e-5) * ${(OUTLINE_PX * 2).toFixed(1)} / outlineSize * gl_Position.w;`
      );
    };
    material.customProgramCacheKey = () => 'medfai-outline';
    return material;
  }

  function outlineOf(mesh, color) {
    let line = mesh.userData.outline;
    if (!line) {
      line = new THREE.Mesh(mesh.geometry, outlineMaterial(color));
      line.raycast = () => {};
      line.renderOrder = 0.5;   // sau mọi bộ phận đặc, trước các lớp mờ
      mesh.userData.outline = line;
      mesh.add(line);
    }
    line.material.color.set(color);
    line.visible = true;
    return line;
  }

  // opacity: 1 = đặc, dưới 1 = lớp mờ, 0 = ẩn; line: màu viền. Bộ phận nằm trong phần gộp, chỉ tách ra vẽ riêng khi có
  // viền, khi đang mang hình khác (tổn thương) hoặc khi không gộp được.
  function dressMesh(mesh, opacity, line = 0) {
    const alone = opacity > 0 && Boolean(line || !batches.holds(mesh));
    batches.show(mesh, alone ? 0 : opacity);
    mesh.visible = alone;
    if (!alone) return;
    const ghost = opacity < 1;
    mesh.material = ownMaterial(mesh, ghost);
    mesh.material.stencilWrite = Boolean(line);
    mesh.renderOrder = line ? OUTLINED_ORDER : orderOf(mesh.userData.look.system, ghost);
    mesh.castShadow = !ghost;
    if (ghost) mesh.layers.disable(SOLID_LAYER);
    else mesh.layers.enable(SOLID_LAYER);
    if (line) outlineOf(mesh, line);
    else if (mesh.userData.outline) mesh.userData.outline.visible = false;
  }

  const lineOf = (key, part) => (marks.has(key) && part.opacity === 1 ? MARKS[marks.get(key)]?.line : 0);
  const dressPart = (key, part) => { for (const mesh of part.meshes) dressMesh(mesh, part.opacity, lineOf(key, part)); };

  // Vẽ các bộ phận đặc bằng vật liệu phụ trong lúc chạy draw(): pass cho phần gộp ('depth' hoặc 'ids'),
  // materialOf(mesh) cho từng lưới vẽ riêng (null = không vẽ).
  const depthOnly = new THREE.MeshBasicMaterial({ colorWrite: false });
  function drawFlat(pass, materialOf, draw) {
    const before = [];
    model.traverseVisible((mesh) => { if (mesh.isMesh && !mesh.userData.bulk) before.push([mesh, mesh.material]); });
    for (const [mesh] of before) {
      const material = materialOf(mesh);
      if (material) mesh.material = material;
      else mesh.visible = false;
    }
    batches.drawAs(pass, draw);
    for (const [mesh, material] of before) {
      mesh.material = material;
      mesh.visible = true;
    }
  }

  // Vẽ riêng đường bao của các bộ phận keys (phần bị che thì không có) rồi chép sang canvas 2D của người gọi.
  // Nhờ vậy viền nhấp nháy bằng CSS mà mô hình không phải vẽ lại liên tục.
  const traceMask = new THREE.MeshBasicMaterial({ colorWrite: false, stencilWrite: true, stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp });

  function drawTrace() {
    const { target, keys, color, done } = trace;
    trace = null;
    const traced = [...keys].filter((key) => parts.get(key)?.opacity === 1);
    const kept = new Map();   // lưới hoặc viền của nó -> vật liệu dùng khi dò viền
    for (const mesh of traced.flatMap((key) => parts.get(key).meshes)) {
      batches.show(mesh, 0);
      mesh.visible = true;
      mesh.renderOrder = OUTLINED_ORDER;
      kept.set(mesh, traceMask);
      const line = outlineOf(mesh, color);
      kept.set(line, line.material);
    }
    drawFlat('depth', (mesh) => kept.get(mesh) || (mesh.layers.isEnabled(SOLID_LAYER) ? depthOnly : null), () => renderer.render(scene, camera));
    target.width = canvas.width;
    target.height = canvas.height;
    target.getContext('2d').drawImage(canvas, 0, 0);
    for (const key of traced) dressPart(key, parts.get(key));
    done?.();
  }

  // Màu đánh dấu hiện và tắt dần; trả về true khi còn phải vẽ tiếp.
  function stepGlow(now) {
    if (!glowParts.size) return false;
    const step = glowAt ? Math.min(1, Math.max(0, now - glowAt) / GLOW_MS) : 0;
    glowAt = now;
    for (const part of glowParts) {
      const gap = part.glowTo - part.glow;
      const move = part.glowSpan * step;
      part.glow = Math.abs(gap) <= move ? part.glowTo : part.glow + Math.sign(gap) * move;
      applyGlow(part);
      if (part.glow === part.glowTo) glowParts.delete(part);
    }
    if (!glowParts.size) glowAt = 0;
    return glowParts.size > 0;
  }

  // Màu tự sáng của bộ phận; w giữ độ mờ của lớp mờ.
  function lightUp(part, { r, g, b }, power) {
    part.light.set(r * power, g * power, b * power, part.opacity);
    for (const mesh of part.meshes) batches.set(mesh, 'partGlow', part.light);
  }

  const glowColor = new THREE.Color();
  const applyGlow = (part) => lightUp(part, glowColor.setHex(part.glowColor), part.glow);

  function setGlow(part, mark) {
    const power = mark ? mark.power : 0;
    if (mark) part.glowColor = mark.color;
    if (reduceMotion.matches || lowPower) part.glow = power;
    part.glowTo = power;
    part.glowSpan = Math.abs(power - part.glow);
    if (part.glowSpan) glowParts.add(part);
    else glowParts.delete(part);
    applyGlow(part);
  }

  // ---------- Màu trí nhớ ----------

  // colors: Map(khóa bộ phận hoặc khóa nhóm -> màu CSS); null trả lại màu thật. flash: bộ phận đổi màu lóe sáng lên.
  // delayOf(key): số ms chờ trước khi đổi, để nhiều vùng lần lượt chuyển màu.
  function tint(colors, { ms = TINT_MS, flash = false, delayOf = () => 0 } = {}) {
    const start = performance.now();
    for (const [key, part] of parts) {
      const color = colors?.get(key) ?? colors?.get(part.info.groupKey);
      const to = new THREE.Vector4(0, 0, 0, 0);
      if (color) {
        const { r, g, b } = new THREE.Color(color);
        to.set(r, g, b, 1);
      }
      if (to.equals(part.tintTo)) continue;
      const now = part.tint;
      if (!to.w) to.set(now.x, now.y, now.z, 0);
      else if (!now.w) now.set(to.x, to.y, to.z, 0);
      part.tintTo = to;
      part.tintFrom = now.clone();
      part.tintAt = start + delayOf(key, part.info.groupKey);
      part.tintMs = reduceMotion.matches ? 0 : ms;
      part.tintFlash = flash && !reduceMotion.matches;
      tintParts.add(part);
    }
    if (tintParts.size && !reduceMotion.matches) setCoarse(true);
    invalidate();
  }

  function stepTint(now) {
    for (const part of tintParts) {
      const t = part.tintMs ? THREE.MathUtils.clamp((now - part.tintAt) / part.tintMs, 0, 1) : 1;
      part.tint.lerpVectors(part.tintFrom, part.tintTo, t * t * (3 - 2 * t));
      for (const mesh of part.meshes) batches.set(mesh, 'memTint', part.tint);
      if (part.tintFlash && t < 1) lightUp(part, { r: part.tintTo.x, g: part.tintTo.y, b: part.tintTo.z }, Math.sin(Math.PI * t) * TINT_FLASH);
      else if (part.tintFlash) applyGlow(part);
      if (t === 1) tintParts.delete(part);
    }
    return tintParts.size > 0;
  }

  // Da hiện rõ thì che kín bên trong: khỏi vẽ, và chỗ nằm sát da (mi mắt, cánh mũi, thái dương) không lộ ra ngoài.
  const skinCovers = () => look.solid.has('skin') && !look.hidden.has('skin') && !spreadTo.apart && !spreadTo.table;

  function opacityOf(key, system) {
    if (look.hidden.has(key)) return 0;
    if (system !== 'skin' && skinCovers()) return 0;
    // Da là một tấm liền, không tách theo được; bảng chỉ xếp bộ phận có tên riêng.
    if (system === 'skin' && (spreadTo.apart || spreadTo.table)) return 0;
    if (spreadTo.table && isRestKey(key)) return 0;
    if (VEILS.has(key) && !look.extra.has(key) && !marks.has(key)) return 0;
    if (look.faint.has(key)) return look.faint.get(key);
    if (look.solid.has(system) || look.extra.has(key) || marks.has(key)) return 1;
    return look.ghost.get(system) || 0;
  }

  function paint() {
    let changed = false;
    for (const [key, part] of parts) {
      const opacity = opacityOf(key, part.info.systemKey);
      if (part.opacity !== opacity) changed = true;
      part.opacity = opacity;
      dressPart(key, part);
      setGlow(part, MARKS[marks.get(key)] || (key === hoverKey && !still ? MARKS.hover : null));
    }
    if (changed) shownStamp += 1;
    invalidate();
    lightHover();
  }

  // Có ảnh đứng yên thì bộ phận đang trỏ vào sáng lên bằng lớp phủ trên ảnh đó, không vẽ lại cả mô hình.
  // Bộ phận đã có dấu (đang chọn, đúng, sai...) giữ nguyên màu dấu.
  function lightHover() {
    const part = parts.get(hoverKey);
    still?.highlight(part && part.opacity > 0 && !marks.has(hoverKey) && !slice ? part.meshes : null, reduceMotion.matches);
  }

  // ---------- Tách rời và xếp bảng ----------

  const inTable = () => [...parts].filter(([key, part]) => opacityOf(key, part.info.systemKey) > 0);

  // Xếp các bộ phận đang hiện thành từng hàng quay mặt ra trước, lớn trước nhỏ sau, vừa khít tỉ lệ khung hình.
  // Bên phải và bên trái của cùng một bộ phận luôn đứng cạnh nhau, đúng phía khi nhìn từ trước.
  function layTable() {
    const shown = inTable();
    tableStamp = shown.map(([key]) => key).join();
    const pairs = new Map();
    for (const [key, part] of shown) {
      const size = Math.max(part.size.x, part.size.y);
      const zoom = THREE.MathUtils.clamp(TABLE_MIN_SIZE / size, 1, TABLE_MAX_ZOOM);
      const base = key.replace(/_[lr]$/, '');
      if (!pairs.has(base)) pairs.set(base, { items: [], w: 0, h: 0 });
      const pair = pairs.get(base);
      const item = { part, zoom, w: part.size.x * zoom + TABLE_GAP };
      if (key.endsWith('_r')) pair.items.unshift(item);
      else pair.items.push(item);
      pair.w += item.w;
      pair.h = Math.max(pair.h, part.size.y * zoom + TABLE_GAP);
    }
    const cells = [...pairs.values()].sort((a, b) => b.h - a.h);
    for (const cell of cells) {
      const name = cell.items[0].part.info.viName.replace(/ \(.*\)$/, '');
      cell.name = Math.max(CAPTION_MIN_PX, (name.length / 2 + 2) * CAPTION_CHAR_PX);
    }
    for (const part of parts.values()) part.slot = null;
    tableBox.makeEmpty();
    tableNames = [];
    if (!cells.length) return;
    // px: bề rộng thật (mét) của một điểm ảnh, để chừa chỗ cho tên ở chân mỗi hàng; 0 = không ghi tên.
    const pack = (limit, px) => {
      const rows = [];
      let row = null;
      for (const cell of cells) {
        const w = Math.max(cell.w, cell.name * px);
        if (!row || row.w + w > limit) rows.push(row = { w: 0, h: cell.h + CAPTION_PX * px, items: [] });
        row.items.push({ cell, w });
        row.w += w;
      }
      return { rows, caption: CAPTION_PX * px, width: Math.max(...rows.map((r) => r.w)), height: rows.reduce((sum, r) => sum + r.h, 0) };
    };
    const aspect = (camera.aspect / usableHeight()) * (tableWide ? tablePages() : 1);
    const best = (px) => {
      let low = Math.max(...cells.map((cell) => cell.w));
      let high = cells.reduce((sum, cell) => sum + Math.max(cell.w, cell.name * px), 0);
      for (let i = 0; i < 24; i += 1) {
        const mid = (low + high) / 2;
        const { width, height } = pack(mid, px);
        if (width / height < aspect) low = mid;
        else high = mid;
      }
      return pack(high, px);
    };
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const distanceOf = ({ width, height }) => fitDistance({ size: new THREE.Vector3(width, height, TABLE_DEPTH), across: width, margin: TABLE_MARGIN });
    let table = best(0);
    if (tableNamed) {
      // Có tên thì bảng to ra, camera lùi lại, chữ lại chiếm nhiều chỗ hơn: lặp vài lần là ổn định.
      const plain = distanceOf(table);
      let named = table;
      for (let i = 0; i < 6; i += 1) named = best((distanceOf(named) * 2 * tan) / Math.max(1, host.clientHeight));
      if (distanceOf(named) < plain * CAPTION_MAX_SHRINK) table = named;
    }
    const { rows, caption, width, height } = table;
    let order = 0;
    let y = height / 2;
    for (const row of rows) {
      let left = -row.w / 2;
      for (const { cell, w } of row.items) {
        let x = left + (w - cell.w) / 2;
        for (const { part, zoom, w: own } of cell.items) {
          part.slot = { center: new THREE.Vector3(x + own / 2, y - (row.h - caption) / 2, 0), zoom, delay: (order / shown.length) * TABLE_STAGGER };
          x += own;
          order += 1;
        }
        if (caption) tableNames.push({ info: cell.items[0].part.info, point: new THREE.Vector3(left + w / 2, y - row.h + caption, 0), width: w });
        left += w;
      }
      y -= row.h;
    }
    tableBox.set(new THREE.Vector3(-width / 2, -height / 2, -TABLE_DEPTH / 2), new THREE.Vector3(width / 2, height / 2, TABLE_DEPTH / 2));
  }

  const tablePages = () => (host.clientWidth < 700 ? TABLE_PAGES_PHONE : TABLE_PAGES);

  // Phần bảng mà camera ôm: cả bảng, hoặc trang đầu bên trái của bảng dài.
  function firstPage() {
    if (!tableWide || tableBox.isEmpty()) return tableBox;
    const page = tableBox.clone();
    const { x, y } = tableBox.getSize(new THREE.Vector3());
    page.max.x = page.min.x + Math.min(x, (y * camera.aspect) / usableHeight());
    return page;
  }

  const placed = new THREE.Vector3();
  // Chỗ của tâm bộ phận ở trạng thái đang vẽ; trả về hệ số phóng to.
  function placePart(part) {
    placed.copy(part.center).addScaledVector(part.offset, spread.apart);
    if (!spread.table || !part.slot) return 1;
    const t = THREE.MathUtils.clamp(spread.table * (1 + TABLE_STAGGER) - part.slot.delay, 0, 1);
    const eased = t * t * (3 - 2 * t);
    placed.lerp(part.slot.center, eased);
    return 1 + (part.slot.zoom - 1) * eased;
  }

  function applySpread() {
    opened.value = Math.max(spread.apart * 0.6, spread.table);
    if (floor) floor.material.opacity = 1 - Math.min(1, spread.table * 3);
    if (tableTop()) centerView();
    for (const part of parts.values()) {
      const zoom = placePart(part);
      for (const mesh of part.meshes) {
        const { home, homeScale, fromCenter } = mesh.userData;
        mesh.position.copy(home).add(placed).sub(part.center).addScaledVector(fromCenter, zoom - 1);
        mesh.scale.setScalar(homeScale * zoom);
        mesh.updateMatrix();
        mesh.matrixWorldNeedsUpdate = true;
        batches.place(mesh);
      }
    }
  }

  // Lớp hoặc bộ phận hiện ra đã đổi: xếp lại bảng và đưa camera về vừa khung.
  function relayTable() {
    if (!spreadTo.table || tableStamp === inTable().map(([key]) => key).join()) return;
    layTable();
    applySpread();
    if (spreadTo.table === 1) frameBox(firstPage(), 'front', false, TABLE_MARGIN);
  }

  // Chạy fn như thể thanh kéo đã tới trạng thái state, rồi trả hình về đúng chỗ đang bay.
  function atSpread(state, fn) {
    if (state.apart === spread.apart && state.table === spread.table) return fn();
    const now = spread;
    spread = state;
    applySpread();
    const result = fn();
    spread = now;
    applySpread();
    return result;
  }

  function stepSpread(now) {
    if (spread.apart === spreadTo.apart && spread.table === spreadTo.table) {
      spreadAt = 0;
      return false;
    }
    const step = spreadAt ? 1 - Math.exp(-Math.min(80, now - spreadAt) / SPREAD_EASE_MS) : 0;
    spreadAt = now;
    const ease = (from, to) => (Math.abs(to - from) < 0.002 ? to : from + (to - from) * step);
    // Kéo về thì ghép bảng lại trước rồi mới khép vào cơ thể.
    spread = { apart: ease(spread.apart, spreadTo.apart), table: ease(spread.table, spreadTo.table) };
    applySpread();
    return true;
  }

  // amount 0..1. table: nửa sau của thanh kéo đưa các bộ phận ra xếp thành bảng và camera tự lùi cho vừa khung.
  // keys: camera chỉ ôm các bộ phận này (một bài học), không ôm cả cơ thể. named: ghi tên dưới từng mẫu vật nếu đủ chỗ.
  // wide: bảng dài nhiều trang, mẫu vật to hơn; ở 100% kéo ngang là lướt bảng chứ không xoay.
  function setExplode(amount, { table = false, frame: follow = table, keys = null, named = false, wide = false } = {}) {
    const wasTable = spreadTo.table > 0 && tableNamed === named && tableWide === wide;
    const wasApart = spreadTo.apart > 0;
    spreadKeys = keys;
    tableNamed = named;
    tableWide = wide;
    spreadTo = table
      ? { apart: Math.min(1, amount / TABLE_FROM), table: Math.max(0, (amount - TABLE_FROM) / (1 - TABLE_FROM)) }
      : { apart: amount, table: 0 };
    if (spreadTo.table && !wasTable) {
      layTable();
      applySpread();
    }
    if (wasTable !== spreadTo.table > 0 || wasApart !== spreadTo.apart > 0) paint();
    if (reduceMotion.matches) {
      spread = spreadTo;
      applySpread();
    } else {
      setCoarse(true);
    }
    if (follow && parts.size) frameSpread(spreadTo.table || wasTable ? 'front' : null);
    invalidate();
  }

  // Đưa cả hình vào khung theo trạng thái đích của thanh kéo.
  function frameSpread(view, immediate = false) {
    if (!spreadTo.apart && !spreadTo.table) {
      frameBox(bodyBox, view, immediate);
    } else if (spreadKeys) {
      frameBox(spreadTo.table === 1 ? tableBox : boxOf(spreadKeys), view, immediate, spreadTo.table === 1 ? TABLE_MARGIN : SPREAD_MARGIN);
    } else {
      const box = bodyBox.clone();
      for (const part of parts.values()) {
        if (part.info.systemKey !== 'skin') box.expandByPoint(part.center.clone().addScaledVector(part.offset, spreadTo.apart));
      }
      const page = firstPage();
      box.min.lerp(page.isEmpty() ? box.min : page.min, spreadTo.table);
      box.max.lerp(page.isEmpty() ? box.max : page.max, spreadTo.table);
      frameBox(box, view, immediate, spreadTo.table ? TABLE_MARGIN : 1.1);
    }
  }

  // ---------- Nạp mô hình ----------

  function disposeTree(root) {
    root?.traverse((obj) => {
      obj.geometry?.dispose();   // viền dùng chung geometry với bộ phận, dispose lặp lại không sao
      for (const mat of [obj.material, obj.userData.solidMaterial, obj.userData.ghostMaterial, obj.userData.idMaterial].flat()) {
        mat?.map?.dispose();
        mat?.dispose();
      }
    });
  }

  // groupKey khác key khi mesh là một bộ phận riêng nằm trong nhóm. base: thuộc tính vật liệu của lưới không có màu đỉnh.
  function register(mesh, key, groupKey, base) {
    const baseInfo = groups.get(groupKey)?.info || formatAnatomyInfo(groupKey, entryOf(groupKey));
    let shade = 1;
    if (key !== groupKey) {
      if (!groups.has(groupKey)) groups.set(groupKey, { info: baseInfo, keys: [], center: null });
      const { keys } = groups.get(groupKey);
      shade = UNIT_SHADES[keys.length % UNIT_SHADES.length];
      if (!keys.includes(key)) keys.push(key);
    }
    if (!parts.has(key)) {
      parts.set(key, {
        info: key === groupKey ? baseInfo : formatUnitInfo(key, baseInfo), meshes: [], center: null, offset: null, opacity: 0,
        glow: 0, glowTo: 0, glowSpan: 0, glowColor: 0, light: new THREE.Vector4(0, 0, 0, 0), tint: new THREE.Vector4(0, 0, 0, 0), tintTo: new THREE.Vector4(0, 0, 0, 0),
      });
    }
    const part = parts.get(key);
    part.meshes.push(mesh);
    const name = groupKey.replace(/_[lr]$/, '');
    const system = baseInfo.systemKey;
    const [r, g, b] = MUSCLE_TONES[MUSCLE_TONE_OF[name]] || [1, 1, 1];
    const organ = ORGAN_LOOK[name] || ORGAN_PLAIN;
    const { fiber, flat } = mesh.userData;
    mesh.userData.key = key;
    mesh.userData.look = {
      system, base, size: mesh.scale.x,
      values: {
        partTone: new THREE.Vector4(r * shade, g * shade, b * shade, system === 'organs' ? organ[4] : VESSEL_WET),
        memTint: part.tint,
        partGlow: part.light,
        grainFiber: new THREE.Vector4(...(fiber || [0, 1, 0]).slice(0, 3), fiber ? fiber[3] || 1 : 0),
        grainFlat: new THREE.Vector4(...(flat || [0, 0, 0]), 0),
        grainLook: new THREE.Vector4(...organ.slice(0, 4)),
      },
    };
    mesh.userData.home = mesh.position.clone();
    mesh.userData.homeScale = mesh.scale.x;
    mesh.raycast = clusterRaycast;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;   // chỗ đứng chỉ đổi trong applySpread()
  }

  // Mọi bộ phận dùng cùng kiểu số được dồn vào phần vẽ gộp; da và khớp luôn vẽ riêng.
  function batchParts() {
    const units = [...parts.values()].flatMap((part, i) => part.meshes.map((mesh) => ({ mesh, id: i + 1, ...mesh.userData.look })));
    const joined = units.filter(({ mesh, system }) => system !== 'skin' && canBatch(mesh.geometry));
    batched = new Set(joined.map(({ mesh }) => mesh));
    return createPartBatches(joined, { surface, orderOf });
  }

  const floorMaterial = (map) => new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false });

  function addFloor() {
    const size = 256;
    const shade = document.createElement('canvas');
    shade.width = shade.height = size;
    const ctx = shade.getContext('2d');
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(15, 59, 102, 0.34)');
    gradient.addColorStop(0.45, 'rgba(15, 59, 102, 0.13)');
    gradient.addColorStop(1, 'rgba(15, 59, 102, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    floor = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 0.75),
      floorMaterial(new THREE.CanvasTexture(shade))
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = bodyBox.min.y - 0.004;
    model.add(floor);
  }

  const inMemory = (sexKey, wanted) => [...bodyPieces(sexKey, wanted), moreUrl(sexKey, wanted)].every(isDownloaded);

  // Tải và giải nén một bản mô hình, chưa đụng tới hình đang hiện. strict: thiếu tệp cơ bổ sung cũng là lỗi.
  async function fetchBody(sexKey, wanted, { onProgress, strict = false } = {}) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const got = new Map();
    const grab = (url) => download(url, (loaded, total) => {
      got.set(url, [loaded, total]);
      const sum = (i) => [...got.values()].reduce((all, pair) => all + pair[i], 0);
      onProgress?.(sum(0), [...got.values()].every(([, total]) => total) ? sum(1) : 0);
    });
    const whole = async () => {
      const pieces = await Promise.all(bodyPieces(sexKey, wanted).map(grab));
      return loader.parseAsync(pieces.length > 1 ? await new Blob(pieces).arrayBuffer() : pieces[0], '');
    };
    const [gltf, more] = await Promise.all([
      whole(),
      // Thiếu tệp này thì cơ thể vẫn dùng được, chỉ không có các cơ bổ sung.
      download(moreUrl(sexKey, wanted)).then((file) => loader.parseAsync(file, '')).catch((err) => {
        if (strict) throw err;
        console.warn('[bodyViewer3d] Không tải được các cơ bổ sung:', err.message);
        return null;
      }),
    ]);
    if (more) {
      // Bộ phận có trong cả hai tệp (cơ chéo bụng ngoài đã mở bao cơ thẳng bụng) thì dùng bản trong tệp bổ sung.
      more.scene.traverse((obj) => {
        const old = obj.isMesh && gltf.scene.getObjectByName(obj.name);
        if (!old) return;
        old.removeFromParent();
        disposeTree(old);
      });
      gltf.scene.add(...more.scene.children);
    }
    return gltf.scene;
  }

  // Trả về false khi bị một lần nạp mới hơn (hoặc dispose) thay thế. plain: bỏ vân bề mặt để vẽ nhanh hơn.
  // Bản cần dùng chưa có trong bộ nhớ thì hiện bản nhẹ hơn trước (firstLevel), rồi upgrade() thay dần lên.
  // detail: màn gọi cần lưới đủ chi tiết (mô phỏng) nên không dùng bản rất nhẹ.
  async function load(nextSex, { lite = false, plain = lite, detail = false } = {}) {
    const target = lite ? 'lite' : 'full';
    const nextRich = !plain && !lowPower;
    // Tăng số thứ tự cả khi mô hình đã có sẵn, để lượt tải đang chờ của giới tính kia không thay nó.
    const seq = ++loadSeq;
    if (model && nextSex === sex && rich === nextRich && (target === level || target === upgrading?.target)) {
      if (detail) await detailed();
      return seq === loadSeq && !disposed;
    }
    upgrading = null;
    let start = target;
    if ((!model || nextSex !== sex) && !inMemory(nextSex, target)) start = detail || inMemory(nextSex, 'lite') ? 'lite' : firstLevel(nextSex);
    if (!model) {
      rich = nextRich;
      still?.setShadows(!lite);
    }
    const shadersReady = model ? null : warmShaders(lite);
    const [root] = await Promise.all([
      fetchBody(nextSex, start, { onProgress: (loaded, total) => { if (seq === loadSeq && !disposed) callbacks.onProgress?.(loaded, total); } }),
      Promise.race([shadersReady, new Promise((resolve) => { setTimeout(resolve, WARM_WAIT_MS); })]),
    ]);
    if (seq !== loadSeq || disposed) {
      disposeTree(root);
      return false;
    }
    marks = new Map();
    trace = null;
    sex = nextSex;
    liteLoaded = lite;
    rich = nextRich;
    still?.setShadows(!lite);
    install(root, start);
    warmShaders(lite);
    if (start !== target) upgrade(target);
    return true;
  }

  const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

  // Tải các bản nặng hơn phía sau rồi thay lưới vào lúc không ai chạm tới hình. Mất mạng thì thử lại vài lần, sau đó
  // cứ dùng tiếp bản đang có.
  function upgrade(target) {
    const mine = upgrading = { target, rush: false, detailed: null };
    const stale = () => disposed || upgrading !== mine;
    const busy = () => resting || glide || dragging || coarse || slice || glowParts.size || tintParts.size
      || spread.apart !== spreadTo.apart || spread.table !== spreadTo.table
      || (!mine.rush && (live || posed || document.hidden || performance.now() - touchedAt < SWAP_REST_MS || callbacks.canSwap?.() === false));
    const step = async (wanted) => {
      let root = null;
      for (let i = 0; !root; i += 1) {
        try {
          root = await fetchBody(sex, wanted, { strict: true });
        } catch (err) {
          if (stale()) return;
          if (i === RETRY_MS.length) throw err;
          await wait(RETRY_MS[i]);
          if (stale()) return;
        }
      }
      while (!stale() && busy()) await wait(SWAP_RETRY_MS);
      if (stale()) disposeTree(root);
      else install(root, wanted, parts);
    };
    const run = async () => {
      if (level === 'mini') await (mine.detailed = step('lite'));
      if (target === 'full' && !stale()) await step('full');
    };
    run().catch((err) => console.warn('[bodyViewer3d] Không tải được bản nét hơn:', err.message))
      .then(() => { if (upgrading === mine) upgrading = null; });
  }

  // Chờ tới khi lưới đang hiện đủ chi tiết để cắt lát, tạo dáng hoặc gắn tổn thương. Lỗi khi không tải được.
  async function detailed() {
    if (level !== 'mini') return;
    if (!upgrading) upgrade(liteLoaded ? 'lite' : 'full');
    upgrading.rush = true;
    await upgrading.detailed;
  }

  // Đưa mô hình vừa tải vào khung. before: bộ phận của bản đang hiện khi chỉ thay độ nét, để giữ màu trí nhớ và chỗ trên bảng của chúng.
  function install(root, nextLevel, before = null) {
    level = nextLevel;
    if (level === 'lite') {
      rememberModel(sex);
      // Bản rất nhẹ không bao giờ dùng lại trong phiên này: giải phóng ArrayBuffer khỏi bộ nhớ trên điện thoại.
      for (const url of [...bodyPieces(sex, 'mini'), moreUrl(sex, 'mini')]) evict(url);
    }
    if (model) {
      batches.dispose();
      scene.remove(model);
      disposeTree(model);
    }
    parts = new Map();
    partList = [];
    partIds = new Map();
    groups = new Map();
    glowParts.clear();
    tintParts.clear();
    hoverKey = null;
    coarse = thin = false;
    root.updateMatrixWorld(true);
    const middle = new THREE.Box3().setFromObject(root).getCenter(new THREE.Vector3());
    root.position.sub(middle);
    model = new THREE.Group();
    model.add(root);

    const found = [];
    root.traverse((obj) => { if (obj.isMesh) found.push(obj); });
    for (const mesh of found) {
      const rawGroup = entryOf(mesh.name) ? mesh.name : mesh.parent?.name;
      if (!entryOf(rawGroup)) continue;
      const box = mesh.geometry.boundingBox || (mesh.geometry.computeBoundingBox(), mesh.geometry.boundingBox);
      const centerX = box ? ((box.min.x + box.max.x) / 2) * mesh.scale.x + mesh.position.x : 0;
      const fixed = correctMeshKey(mesh.name, rawGroup, centerX);
      const groupKey = entryOf(fixed.groupKey) ? fixed.groupKey : rawGroup;
      const unitKey = fixed.key !== groupKey && isUnitKey(fixed.key) ? fixed.key : groupKey;
      register(mesh, unitKey, groupKey);
    }

    // Không tải được dây chằng và sụn thì khớp chỉ còn là tọa độ trong catalog: dựng một quả cầu nhỏ để thấy và bấm được.
    const ballShape = new THREE.SphereGeometry(0.022, 24, 16);
    for (const entry of structuresFor(sex)) {
      const anchor = entry.system === 'joints' && !groups.has(entry.key) ? jointAnchor(entry, sex) : null;
      if (!anchor) continue;
      const ball = new THREE.Mesh(ballShape, null);
      ball.position.set(...anchor).sub(middle);
      model.add(ball);
      register(ball, entry.key, entry.key, { vertexColors: false, color: 0xe0532c, roughness: 0.4 });
    }
    scene.add(model);
    model.updateMatrixWorld(true);
    model.traverse((node) => { node.matrixAutoUpdate = false; });   // như trên; applySpread() tự báo khi một bộ phận dời chỗ
    for (const part of parts.values()) for (const { geometry } of part.meshes) {
      if (geometry.userData.far) geometry.setDrawRange(0, geometry.userData.far);
    }
    const target = spreadTo;
    spread = spreadTo = { apart: 0, table: 0 };
    bodyBox = new THREE.Box3().setFromObject(root);

    for (const group of groups.values()) group.center = boxOf(group.keys).getCenter(new THREE.Vector3());

    // Hướng tách rời: đẩy ngang khỏi trục cơ thể, lớp ngoài đi xa hơn lớp trong.
    for (const part of parts.values()) {
      const box = new THREE.Box3();
      for (const mesh of part.meshes) box.expandByObject(mesh);
      part.center = box.getCenter(new THREE.Vector3());
      part.size = box.getSize(new THREE.Vector3());
      for (const mesh of part.meshes) mesh.userData.fromCenter = mesh.getWorldPosition(new THREE.Vector3()).sub(part.center);
      const dir = new THREE.Vector3(part.center.x, part.center.y * 0.08, part.center.z);
      if (dir.length() < 0.02) dir.set(0, 0, part.info.systemKey === 'organs' ? 1 : -1);
      const worldShift = dir.normalize().multiplyScalar(EXPLODE_METERS * (SYSTEM_META[part.info.systemKey]?.explodeRank ?? 0.5));
      // Mesh nén có tỉ lệ riêng nhưng nút cha không xoay hay co giãn, nên dùng thẳng độ dời theo mét.
      // Từng bộ phận còn tỏa ra khỏi tâm nhóm để lộ phần nằm sâu.
      const group = groups.get(part.info.groupKey);
      if (group) worldShift.add(part.center.clone().sub(group.center).multiply(SPREAD_OF[part.info.systemKey] || SPREAD_OF.organs));
      worldShift.y += part.center.y * EXPLODE_TALL;
      part.offset = worldShift;
    }
    for (const [key, old] of before || []) {
      const part = parts.get(key);
      if (!part) continue;
      part.tint.copy(old.tint);
      part.tintTo.copy(old.tintTo);
      part.size.copy(old.size);   // lệch vài phần mười milimét là bảng đã đổi thứ tự
    }
    partList = [...parts.entries()];
    partIds = new Map(partList.map(([key], i) => [key, i + 1]));
    batches = batchParts();
    root.add(batches.group);
    addFloor();
    ownNodes = model.children.length;
    spreadTo = target;
    if (target.table) layTable();
    spread = spreadTo;
    applySpread();
    paint();
    pickingWarmed = false;
    warmPicking();
  }

  // ---------- Rê chuột và chọn bộ phận ----------

  // Dừng công việc lập hộp bao dò tia đang chạy dở (khi đổi màn hoặc nạp mô hình mới).
  function stopWarmPicking() {
    clearTimeout(warmTimer);
    warmTimer = 0;
    if (warmIdle && typeof cancelIdleCallback === 'function') cancelIdleCallback(warmIdle);
    warmIdle = 0;
  }

  // Lập sẵn hộp bao từng bộ phận theo từng lát thời gian rảnh, giảm hàng nghìn lần đánh thức bộ hẹn giờ trên điện thoại.
  function warmPicking() {
    if (pickingWarmed) return;
    const waiting = [...parts.values()].flatMap((part) => part.meshes);
    if (!waiting.length) { pickingWarmed = true; return; }
    stopWarmPicking();
    const budgetMs = 6;
    const schedule = () => {
      if (disposed || resting) return;
      if (!waiting.length) { pickingWarmed = true; return; }
      if (typeof requestIdleCallback === 'function') warmIdle = requestIdleCallback(runSlice, { timeout: 200 });
      else warmTimer = setTimeout(() => runSlice(), 16);
    };
    const runSlice = (deadline) => {
      warmIdle = warmTimer = 0;
      if (disposed || resting) return;
      const start = performance.now();
      while (waiting.length) {
        prepareRaycast(waiting.pop().geometry);
        if (performance.now() - start >= budgetMs || (deadline && deadline.timeRemaining() <= 1)) break;
      }
      schedule();
    };
    warmTimer = setTimeout(schedule, 300);
  }

  const raycaster = new THREE.Raycaster();
  const projected = new THREE.Vector3();
  const ndc = new THREE.Vector2();
  const hitAt = (clientX, clientY, reach) => surfaceAt(clientX, clientY, reach)?.key || null;

  // Bề mặt tại một điểm trên màn hình: { key, point }.
  function surfaceAt(clientX, clientY, reach = 0) {
    const rect = canvas.getBoundingClientRect();
    if (posed || !rect.width || !rect.height || !parts.size) return null;
    const targets = [];
    for (const [key, part] of parts) {
      const opacity = opacityOf(key, part.info.systemKey);
      const ghostPick = look.pickGhost && part.info.systemKey !== 'skin';
      if (opacity === 1 || (opacity > 0 && ghostPick)) targets.push(...part.meshes);
    }
    const cast = (dx, dy) => {
      ndc.set(
        ((clientX + dx - rect.left) / rect.width) * 2 - 1,
        -((clientY + dy - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      raycaster.near = 0;
      raycaster.far = Infinity;
      if (slice) {
        // Tia đi qua nửa cơ thể đã bỏ: chạm ảnh cắt thì lấy bộ phận trên ảnh, không thì dò tiếp phần còn lại.
        const { ray } = raycaster;
        const wall = ray.distanceToPlane(slice.plane);
        if (slice.plane.distanceToPoint(ray.origin) < 0) {
          if (wall === null) return null;
          const key = slice.keyAt(ray.at(wall, projected));
          if (key !== null) return key ? { key, point: projected.clone() } : null;
          raycaster.near = wall;
        } else if (wall !== null) {
          raycaster.far = wall;
        }
      }
      const hits = raycaster.intersectObjects(targets, false);
      // Bộ phận đang học nằm sau lớp mờ vẫn phải bấm trúng được.
      const hit = hits.find((h) => look.prefer.has(h.object.userData.key)) || hits[0];
      return hit ? { key: hit.object.userData.key, point: hit.point } : null;
    };
    const direct = cast(0, 0);
    if (direct || !reach) return direct;
    // Mạch máu và dây thần kinh rất mảnh: bấm trượt vài px thì lấy bộ phận gần nhất quanh điểm bấm.
    for (const radius of [reach / 2, reach]) {
      for (let i = 0; i < 8; i += 1) {
        const found = cast(radius * Math.cos((i * Math.PI) / 4), radius * Math.sin((i * Math.PI) / 4));
        if (found) return found;
      }
    }
    return null;
  }

  function setHover(key, x, y) {
    if (key !== hoverKey) {
      hoverKey = key;
      host.classList.toggle('is-hovering', Boolean(key));
      if (still) lightHover();
      else paint();
    }
    callbacks.onHover?.(key ? parts.get(key).info : null, x, y);
  }

  // ---------- Dò bộ phận đang nhìn thấy (cho nhãn tên) ----------

  // Màu ghi số thứ tự của bộ phận vẽ riêng, cùng cách ghi với lượt 'ids' của partBatch.js.
  function idMaterial(mesh) {
    const { key } = mesh.userData;
    if (!key || parts.get(key).opacity !== 1) return null;
    if (!mesh.userData.idMaterial) {
      const id = partIds.get(key) || 0;
      mesh.userData.idMaterial = new THREE.MeshBasicMaterial({ toneMapped: false });
      mesh.userData.idMaterial.color.setRGB(...[id % 16, Math.floor(id / 16) % 16, Math.floor(id / 256)].map((digit) => (digit * 16 + 8) / 255));
    }
    return mesh.userData.idMaterial;
  }

  // Vẽ một ảnh nhỏ, mỗi bộ phận một màu số thứ tự, rồi đếm điểm ảnh: biết bộ phận nào không bị che, chiếm
  // bao nhiêu diện tích và đặt đầu đường chỉ ở đâu. Một lần vẽ rẻ hơn hàng trăm lần dò tia.
  function visibleSpots() {
    const { clientWidth, clientHeight } = host;
    if (!parts.size || !clientWidth || !clientHeight) return [];
    const scale = Math.min(1, SURVEY_PX / Math.max(clientWidth, clientHeight));
    const width = Math.max(1, Math.round(clientWidth * scale));
    const height = Math.max(1, Math.round(clientHeight * scale));
    const sizeKey = `${width}x${height}`;
    if (!surveyTarget || surveySize !== sizeKey) {
      surveyTarget?.dispose();
      surveyTarget = new THREE.WebGLRenderTarget(width, height);
      surveyPixels = new Uint8Array(width * height * 4);
      surveySize = sizeKey;
    }
    const list = partList;
    const pixels = surveyPixels;
    drawFlat('ids', idMaterial, () => {
      renderer.setRenderTarget(surveyTarget);
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(surveyTarget, 0, 0, width, height, pixels);
      renderer.setRenderTarget(null);
    });

    const idAt = (x, y) => {
      const p = (y * width + x) * 4;
      return pixels[p + 3] ? Math.floor(pixels[p + 2] / 16) * 256 + Math.floor(pixels[p + 1] / 16) * 16 + Math.floor(pixels[p] / 16) : 0;
    };
    const spots = new Map();
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const id = idAt(x, y);
        if (!id || id > list.length) continue;
        let spot = spots.get(id);
        if (!spot) spots.set(id, spot = { count: 0, sumX: 0, sumY: 0, best: Infinity });
        spot.count += 1;
        spot.sumX += x;
        spot.sumY += y;
      }
    }
    // Điểm đặt chỉ: gần tâm phần nhìn thấy nhất, ưu tiên điểm không nằm sát mép.
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const id = idAt(x, y);
        const spot = spots.get(id);
        if (!spot) continue;
        const inner = idAt(x - 1, y) === id && idAt(x + 1, y) === id && idAt(x, y - 1) === id && idAt(x, y + 1) === id;
        const far = (x - spot.sumX / spot.count) ** 2 + (y - spot.sumY / spot.count) ** 2 + (inner ? 0 : 1e5);
        if (far < spot.best) Object.assign(spot, { best: far, x, y });
      }
    }
    return [...spots].filter(([, spot]) => spot.best < Infinity).map(([id, spot]) => ({
      key: list[id - 1][0],
      info: list[id - 1][1].info,
      share: spot.count / (width * height),
      x: ((spot.x + 0.5) / width) * clientWidth,
      y: (1 - (spot.y + 0.5) / height) * clientHeight,
    }));
  }

  // Phía nhìn thấy bộ phận rõ nhất; share là phần khung hình nó chiếm (0 = bị che kín ở cả bốn phía).
  function bestView(key, margin = 1.1) {
    const position = camera.position.clone();
    const target = controls.target.clone();
    const savedFrame = framed;
    const wanted = new Set(expand([key]));
    const box = boxOf([key]);
    let best = { view: 'front', share: 0 };
    if (!box.isEmpty()) {
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      atSpread(spreadTo, () => {
        for (const [view, rawDir] of Object.entries(VIEW_DIR)) {
          const dir = new THREE.Vector3(...rawDir).normalize();
          const across = Math.abs(dir.x) > 0.7 ? size.z : size.x;
          const distance = fitDistance({ size, across, margin, nearest: MIN_FRAME_DISTANCE });
          camera.position.copy(center).addScaledVector(dir, distance);
          controls.target.copy(center);
          camera.lookAt(center);
          camera.updateMatrixWorld();
          const share = visibleSpots().reduce((sum, spot) => sum + (wanted.has(spot.key) ? spot.share : 0), 0);
          if (share > best.share * 1.15) best = { view, share };
        }
      });
    }
    framed = savedFrame;
    camera.position.copy(position);
    controls.target.copy(target);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    return best;
  }

  // Điểm 3D trên bề mặt bộ phận key tại vị trí (x, y) của khung hình.
  function pin(key, x, y) {
    ndc.set((x / host.clientWidth) * 2 - 1, 1 - (y / host.clientHeight) * 2);
    raycaster.setFromCamera(ndc, camera);
    const part = parts.get(key);
    const hit = part && raycaster.intersectObjects(part.meshes, false)[0];
    return hit ? hit.point.clone() : (part ? (placePart(part), placed.clone()) : null);
  }

  function toScreen(point) {
    projected.copy(point).project(camera);
    return {
      x: ((projected.x + 1) / 2) * host.clientWidth,
      y: ((1 - projected.y) / 2) * host.clientHeight,
      inside: Math.abs(projected.x) < 1 && Math.abs(projected.y) < 1 && projected.z < 1,
    };
  }

  // ---------- Lát cắt (sliceView.js) ----------

  // Lưới của mọi bộ phận ở vị trí trong cơ thể, dạng bodySlice.js cần.
  const sliceUnits = () => atSpread({ apart: 0, table: 0 }, () => {
    model.updateMatrixWorld(true);
    return [...parts].filter(([, part]) => part.info.systemKey !== 'joints').map(([key, part]) => ({
      key,
      group: part.info.groupKey,
      system: part.info.systemKey,
      meshes: part.meshes.map(({ geometry, matrixWorld: { elements } }) => {
        const { index, attributes: { position } } = geometry;
        return {
          array: position.array, stride: position.data?.stride || position.itemSize, offset: position.offset || 0,
          index: index.array, count: geometry.userData.far || index.count, boxes: prepareRaycast(geometry),
          unit: position.normalized ? 1 / 32767 : 1, scale: elements[0], move: [elements[12], elements[13], elements[14]],
        };
      }),
    }));
  });

  // Có mặt phẳng cắt thì mọi vật liệu dùng một bộ shader khác. Biên dịch xong rồi mới cắt, mỗi lượt một vật liệu
  // để trang không đứng hình: thứ đang hiện trước (ready), lớp đang ẩn biên dịch tiếp sau đó.
  function compileCut(plane, isCurrent) {
    const target = new THREE.WebGLRenderTarget(1, 1);
    const blank = new THREE.Scene();
    const shown = new Map([[slice.cap.material, slice.cap]]);
    const all = new Map();
    const collect = (found) => (mesh) => { if (mesh.isMesh && mesh.material && !found.has(mesh.material)) found.set(mesh.material, mesh); };
    scene.traverseVisible(collect(shown));
    scene.traverse(collect(all));
    const until = performance.now() + WARM_WAIT_MS;
    const start = (mesh) => {
      const { clippingPlanes } = renderer;
      // compile() lấy số mặt phẳng cắt của lần vẽ gần nhất, nên vẽ một cảnh trống ra ngoài màn hình trước.
      renderer.clippingPlanes = [plane];
      renderer.setRenderTarget(target);
      renderer.render(blank, camera);
      renderer.setRenderTarget(null);
      const batch = new THREE.Group();
      batch.children = [mesh];   // không dùng add(): lưới vẫn thuộc nhóm cũ
      const programs = [...renderer.compile(batch, camera, scene)].map((material) => renderer.properties.get(material).currentProgram);
      renderer.clippingPlanes = clippingPlanes;
      return programs;
    };
    const pause = () => new Promise((resolve) => { setTimeout(resolve); });
    const run = async (meshes, inTime) => {
      const programs = new Set();
      for (const mesh of meshes) {
        if (disposed || !isCurrent()) return;
        for (const program of start(mesh)) if (program) programs.add(program);
        await pause();
      }
      for (const program of programs) {
        while (!disposed && isCurrent() && inTime() && !program.isReady()) await new Promise((resolve) => { setTimeout(resolve, 16); });
        if (disposed || !isCurrent()) return;
        program.getUniforms();   // hỏi danh sách biến ngay ở đây, nếu không lần vẽ đầu tiên phải hỏi hết một lượt
        await pause();
      }
    };
    const ready = run(shown.values(), () => performance.now() < until);
    ready.then(() => run([...all].filter(([material]) => !shown.has(material)).map(([, mesh]) => mesh), () => true))
      .finally(() => target.dispose());
    return ready;
  }

  // Cắt cơ thể tại tọa độ at của trục axis (0 = x, 1 = y, 2 = z), bỏ nửa phía dương và dán ảnh lát cắt lên mặt vừa lộ ra.
  // image: canvas; u, v, width, height: tâm và cỡ của ảnh (mét, theo chiều của ảnh, xem PLANES trong bodySlice.js).
  function setSlice(next) {
    if (!next) {
      if (!slice) return;
      scene.remove(slice.cap);
      slice.cap.material.map.dispose();
      slice.cap.material.dispose();
      slice.cap.geometry.dispose();
      slice = null;
      renderer.clippingPlanes = [];
      if (floor) floor.visible = true;
      invalidate();
      return;
    }
    const { axis, at, image, u, v, width, height, keyAt } = next;
    if (!slice) {
      const map = new THREE.CanvasTexture(image);
      map.colorSpace = THREE.SRGBColorSpace;
      map.generateMipmaps = false;
      map.minFilter = THREE.LinearFilter;
      const cap = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide, alphaTest: 0.5, toneMapped: false }));
      slice = { plane: new THREE.Plane(), cap, keyAt };
      cap.visible = false;
      scene.add(cap);
      const mine = slice;
      compileCut(slice.plane, () => slice === mine).then(() => {
        if (slice !== mine) return;
        renderer.clippingPlanes = [mine.plane];
        cap.visible = true;
        invalidate();
      });
    }
    const { plane, cap } = slice;
    plane.normal.set(axis === 0 ? -1 : 0, axis === 1 ? -1 : 0, axis === 2 ? -1 : 0);
    plane.constant = at;
    const inside = at - 0.0004;
    cap.position.set(axis === 0 ? inside : u, axis === 1 ? inside : -v, axis === 2 ? inside : axis === 0 ? -u : -v);
    cap.rotation.set(axis === 1 ? Math.PI / 2 : 0, axis === 0 ? Math.PI / 2 : 0, 0);
    cap.scale.set(width, height, 1);
    // Kích thước ảnh đổi theo hướng cắt nên phải cấp lại texture.
    if (cap.userData.size !== `${image.width}x${image.height}`) cap.material.map.dispose();
    cap.userData.size = `${image.width}x${image.height}`;
    cap.material.map.needsUpdate = true;
    slice.keyAt = keyAt;
    if (floor) floor.visible = axis === 1;
    invalidate();
  }

  controls.addEventListener('change', invalidate);
  controls.addEventListener('start', () => {
    glide = null;
    dragging = true;
    host.classList.add('is-dragging');
    setHover(null);
    clearTimeout(sharpTimer);
    sharpTimer = 0;
    setCoarse(true);
    setRatio(movingRatio);
  });
  controls.addEventListener('end', () => {
    dragging = false;
    host.classList.remove('is-dragging');
    sharpenSoon();
  });

  let pointer = null;
  const touched = () => { touchedAt = performance.now(); };
  on(canvas, 'pointerdown', touched);
  on(canvas, 'wheel', touched, { passive: true });
  on(canvas, 'pointermove', (e) => {
    touched();
    if (dragging || e.pointerType === 'touch') return;
    pointer = [e.clientX, e.clientY];
    still?.hold();
    if (hoverFrame) return;
    hoverFrame = requestAnimationFrame(() => {
      hoverFrame = 0;
      if (!disposed && pointer && !dragging) setHover(hitAt(...pointer), ...pointer);
    });
  });
  on(canvas, 'pointerleave', () => { pointer = null; setHover(null); });
  // Góc nhìn đầu để thu nhỏ hết cỡ thì về: cả cơ thể hoặc cả bảng mẫu vật. Quả tim đang đập (simHeart.js) giấu hết
  // bộ phận của cơ thể thì về hộp nó vừa đóng khung.
  function homeBox() {
    if (spreadTo.apart || spreadTo.table) return null;
    return [...parts.values()].some((part) => part.opacity > 0) ? bodyBox : null;
  }
  // Nửa bề rộng và nửa bề cao của phần khung không bị nút che, đo ở mặt bảng cách camera ngần ấy.
  function seenHalf(depth) {
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    return { x: (depth * tan * camera.aspect) / TABLE_MARGIN, y: (depth * tan * usableHeight()) / TABLE_MARGIN };
  }
  const gestures = createGestures({
    canvas, camera, controls, on,
    tapPx: TAP_MAX_MOVE_PX,
    hit: surfaceAt,
    home() {
      const box = homeBox();
      if (!box) return { center: framed.center, distance: fitDistance() };
      const size = box.getSize(new THREE.Vector3());
      return { center: box.getCenter(new THREE.Vector3()), distance: fitDistance({ size, across: size.x, margin: 1.1 }) };
    },
    framed: () => ({ center: framed.center, distance: fitDistance() }),
    fit(key) {
      const size = boxOf([key]).getSize(new THREE.Vector3());
      return fitDistance({ size, across: Math.max(size.x, size.z), margin: 1.25, nearest: 0 });
    },
    fly: (position, target) => moveCamera(position, target),
    room: () => (homeBox() || new THREE.Box3().setFromCenterAndSize(framed.center, framed.size)).clone().expandByScalar(0.1),
    board: () => (tableWide && spreadTo.table === 1 ? { box: tableBox, half: seenHalf, far: fitDistance({ size: tableBox.getSize(new THREE.Vector3()), across: tableBox.max.x - tableBox.min.x, margin: TABLE_MARGIN }) } : null),
    pick: (x, y, pointerType) => callbacks.onPick?.(hitAt(x, y, pointerType === 'touch' ? 14 : 8), x, y, pointerType),
    isFlying: () => Boolean(glide),
    isAlive: () => !disposed,
    waitForTwice: () => waitForTwice(),
    changed: invalidate,
  });
  on(canvas, 'webglcontextlost', (e) => {
    e.preventDefault();
    lost = true;
    if (resting) dropParked();
    else if (!disposed) callbacks.onLost?.();
  });

  const viewStamp = (digits) => `${host.clientWidth}x${host.clientHeight}|${spread.apart.toFixed(3)}|${spread.table.toFixed(3)}|${camera.matrixWorld.elements.map((v) => v.toFixed(digits))}`;

  // Trả mọi thứ màn trước đã đổi về như lúc vừa tải xong, trừ mô hình và shader.
  function park() {
    // Còn ngón tay trên khung, còn tổn thương, dáng hay quả tim đang gắn vào mô hình thì không dùng lại được.
    const clean = () => model.children.length === ownNodes
      && [...parts.values()].every((part) => part.meshes.every((mesh) => !batched.has(mesh) || batches.holds(mesh)));
    if (!model || lost || posed || live || dragging || gestures.busy || !clean()) return false;
    setHover(null);
    setSlice(null);
    resting = true;
    loadSeq += 1;
    callbacks = PARKED_CALLBACKS;
    if (upgrading) upgrading.rush = false;
    still?.stop();
    still?.highlight(null, true);
    gestures.stop();
    cancelAnimationFrame(frame);
    cancelAnimationFrame(hoverFrame);
    clearTimeout(sharpTimer);
    stopWarmPicking();
    frame = hoverFrame = sharpTimer = 0;
    pointer = null;
    glide = framed = trace = null;
    heldDistance = 0;
    resizeObserver.disconnect();
    canvas.remove();
    return true;
  }

  // Đưa khung đang cất vào màn mới. Trả về false khi cách vẽ đã khác (máy vừa bị xếp vào loại yếu).
  function lend(nextHost, nextCallbacks, nextLayout) {
    if (lost || lowPower !== isLowPower()) return false;
    resting = false;
    host = nextHost;
    callbacks = nextCallbacks;
    ({ barHeight, sideWidth, tableTop, waitForTwice } = { ...LAYOUT, ...nextLayout });
    host.classList.remove('is-hovering', 'is-dragging');
    look = { solid: new Set(), ghost: new Map(), extra: new Set(), faint: new Map(), hidden: new Set(), pickGhost: false, prefer: new Set() };
    marks = new Map();
    glowParts.clear();
    tintParts.clear();
    glowAt = spreadAt = 0;
    for (const part of parts.values()) {
      part.glow = part.glowTo = 0;
      part.tint.set(0, 0, 0, 0);
      part.tintTo.set(0, 0, 0, 0);
      for (const mesh of part.meshes) batches.set(mesh, 'memTint', part.tint);
    }
    spreadKeys = null;
    tableWide = tableNamed = false;
    tableNames = [];
    tableStamp = '';
    spreadTo = { apart: 0, table: 0 };
    if (spread.apart || spread.table) {
      spread = spreadTo;
      applySpread();
    }
    waits = [];
    setCoarse(false);
    // Tiêu hết quán tính xoay còn lại rồi mới đặt camera về chỗ đầu.
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = !reduceMotion.matches;
    controls.enableRotate = true;
    controls.rotateSpeed = 1;
    camera.position.set(0, 0, 3.6);
    controls.target.set(0, 0, 0);
    camera.lookAt(controls.target);
    host.replaceChildren(canvas);
    resizeObserver.observe(host);
    resize();
    if (parts.size) warmPicking();
    return true;
  }

  resize();

  const api = {
    load,
    get sex() { return sex; },
    get lite() { return level !== 'full'; },
    get rough() { return level === 'mini'; },
    detailed,
    get wantsLite() { return liteLoaded; },
    infos: () => [...parts.values()].map((part) => part.info),
    groupInfos: () => [...groups.values()].map((group) => group.info),
    info: (key) => (parts.get(key) || groups.get(key))?.info || null,
    isShown: (key) => expand([key]).some((unit) => parts.has(unit) && opacityOf(unit, parts.get(unit).info.systemKey) === 1),
    visibleSpots,
    bestView,
    // Các bộ phận nằm ở lớp ngoài hơn và chồng lên một trong các bộ phận keys khi nhìn từ trước hoặc sau.
    inFrontOf(keys, depthOf) {
      const targets = expand(keys).map((key) => parts.get(key)).filter(Boolean);
      const overlaps = (a, b, axis) => Math.abs(a.center[axis] - b.center[axis]) * 2 < a.size[axis] + b.size[axis];
      return [...parts.values()].filter((part) => targets.some((target) =>
        depthOf(part.info) < depthOf(target.info) && overlaps(part, target, 'x') && overlaps(part, target, 'y'))).map((part) => part.info);
    },
    pin,
    toScreen,
    // Đổi khi góc nhìn hoặc cỡ khung đổi.
    get viewStamp() { return viewStamp(4); },
    // Như viewStamp nhưng bỏ qua phần trôi dưới một điểm ảnh ở cuối quán tính xoay.
    get restStamp() { return viewStamp(3); },
    // solid: lớp hiện rõ; ghost: { lớp: độ mờ }; extra: bộ phận hiện thêm; pickGhost: bấm được cả lớp mờ
    // (trừ da); faint: Map(bộ phận -> độ mờ) thắng solid và extra; prefer: bộ phận được ưu tiên khi nhiều lớp chồng lên nhau.
    show({ solid = [], ghost = {}, extra = [], faint = new Map(), pickGhost = false, prefer = [] }) {
      look = { solid: new Set(solid), ghost: new Map(Object.entries(ghost)), extra: new Set(expand(extra)), faint, hidden: new Set(), pickGhost, prefer: new Set(expand(prefer)) };
      hoverKey = null;
      relayTable();
      paint();
    },
    hide(key) {
      for (const unit of expand([key])) look.hidden.add(unit);
      if (look.hidden.has(hoverKey)) hoverKey = null;
      paint();
    },
    unhideAll() {
      look.hidden.clear();
      paint();
    },
    get hiddenCount() { return look.hidden.size; },
    // entries: { key: 'select' | 'good' | 'bad' | 'hint' | 'focus' }
    mark(entries) {
      // Dấu của một cơ riêng thắng dấu của cả nhóm chứa nó.
      marks = new Map(Object.entries(entries).sort(([a], [b]) => groups.has(b) - groups.has(a))
        .flatMap(([key, kind]) => expand([key]).map((unit) => [unit, kind])));
      paint();
    },
    tint,
    // Vẽ đường bao của keys vào canvas 2D target ở lần vẽ kế tiếp khi camera đứng yên, xong thì gọi done().
    traceOutline(target, keys, color, done) {
      trace = keys.length ? { target, keys: new Set(expand(keys)), color, done } : null;
      if (trace) invalidate();
    },
    setExplode,
    sliceUnits,
    setSlice,
    get bodyBox() { return bodyBox; },
    get inTable() { return spreadTo.table > 0; },
    // Tên dưới từng mẫu vật khi bảng đã xếp xong: [{ info, point, width (mét) }]; rỗng khi bảng quá dày.
    get tableNames() { return spread.table === 1 ? tableNames : []; },
    refit: resize,
    // Gọi ngay trước khi khung đổi cỡ: lần đo lại kế tiếp giữ nguyên phần mô hình đang thấy (modelFocus.js).
    keepView() {
      if (!framed) return;
      heldDistance = fitDistance();
      // Khung rốt cuộc không đổi cỡ thì bỏ, để lần đổi cỡ cửa sổ sau này không bị tính nhầm.
      requestAnimationFrame(() => requestAnimationFrame(() => { heldDistance = 0; }));
    },
    look(view, immediate = false) {
      frameSpread(view === 'reset' ? 'front' : view, immediate);
    },
    focus(keys, { view = null, margin = 2.2, immediate = false } = {}) {
      frameBox(boxOf(keys), view, immediate, margin);
    },
    // Điểm cố định trên cơ thể ghép kín, tọa độ của tệp mô hình tính bằng mm (mốc xương của partGame.js).
    spotAt: (mm) => new THREE.Vector3(...mm).divideScalar(1000).add(model.children[0].position),
    spotOf: (point) => point.clone().sub(model.children[0].position).multiplyScalar(1000).toArray(),
    centerOf: (key) => (parts.get(key) || groups.get(key)).center,
    focusSpot(point, { view = null, radius = 100, immediate = false } = {}) {
      const size = (radius * 2) / 1000;
      frameBox(new THREE.Box3().setFromCenterAndSize(point, new THREE.Vector3(size, size, size)), view, immediate, 1);
    },
    // Vị trí trên khung hình (px) của tâm bộ phận, để đặt nút dấu hiệu lên trên canvas.
    locate(key) {
      const part = parts.get(key);
      if (part) placePart(part);
      const center = part ? placed : groups.get(key)?.center;
      return center ? toScreen(center) : null;
    },
    // Móc nối cho tab Mô phỏng (simPose.js, simFlow.js): đọc lưới, góc nhìn và báo hình đã đổi.
    rig: {
      get model() { return model; },
      get parts() { return parts; },
      camera,
      frame: frameBox,
      setLive(on) {
        live = on;
        if (on) {
          setCoarse(true);
          setRatio(movingRatio);
        }
        invalidate();
      },
      setPosed(on) {
        posed = on;
        if (on) setHover(null);
      },
      // skeleton + weigh(mesh) -> { index, weight }: cơ thể theo bộ xương ẩn của simPose.js; null = trở lại tư thế gốc.
      setBones(next) {
        batches.setBones(next);
      },
      // Vật liệu của bộ phận key cho một lưới do nơi khác tự dựng (simHeart.js). plane: cắt bỏ phần ở mặt dương của nó
      // và tô mặt trong của thành bằng màu cut, nên chỗ cắt trông đặc.
      material(key, plane = null, cut = 0) {
        const [mesh] = parts.get(key).meshes;
        const like = { userData: { look: mesh.userData.look } };
        const material = ownMaterial(like, false);
        if (!plane) return material;
        renderer.localClippingEnabled = true;
        const paint = material.onBeforeCompile;
        material.onBeforeCompile = (shader) => {
          paint(shader);
          shader.uniforms.cutColor = { value: new THREE.Color(cut) };
          shader.fragmentShader = `uniform vec3 cutColor;\n${shader.fragmentShader}`.replace(
            '#include <opaque_fragment>', '#include <opaque_fragment>\nif (!gl_FrontFacing) gl_FragColor = vec4(cutColor, 1.0);'
          );
        };
        const program = material.customProgramCacheKey;
        material.customProgramCacheKey = () => `${program()}-cut`;
        material.side = THREE.DoubleSide;
        material.clippingPlanes = [plane];
        return material;
      },
      // Màu nhuộm đặt thẳng, không chuyển dần (tint() ở trên thì có). color: { r, g, b } tuyến tính.
      stain(key, { r, g, b }, amount) {
        const part = parts.get(key);
        if (!part) return;
        part.tint.set(r, g, b, amount);
        for (const mesh of part.meshes) batches.set(mesh, 'memTint', part.tint);
      },
      // swapped: các lưới vừa thay hình (lesionView.js).
      changed(swapped = []) {
        for (const mesh of swapped) dressPart(mesh.userData.key, parts.get(mesh.userData.key));
        shownStamp += 1;
        invalidate();
      },
    },
  };

  return {
    api,
    park,
    lend,
    destroy() {
      callbacks = PARKED_CALLBACKS;
      setSlice(null);
      disposed = true;
      loadSeq += 1;
      still?.dispose();
      warmed?.dispose();
      cancelAnimationFrame(frame);
      cancelAnimationFrame(hoverFrame);
      clearTimeout(sharpTimer);
      stopWarmPicking();
      surveyTarget?.dispose();
      surveyTarget = surveyPixels = null;
      surveySize = '';
      abort.abort();
      resizeObserver.disconnect();
      controls.dispose();
      batches?.dispose();
      disposeTree(model);
      depthOnly.dispose();
      traceMask.dispose();
      parts = new Map();
      partList = [];
      partIds = new Map();
      envTarget.dispose();
      renderer.dispose();
      // Phải trả context: trình duyệt chỉ cho một số ít context WebGL, chuyển màn nhiều lần sẽ cạn. Việc này bắt trang chờ
      // card đồ họa làm xong, nên để sau khi màn mới đã hiện.
      setTimeout(() => renderer.forceContextLoss(), RELEASE_DELAY_MS);
      canvas.remove();
    },
  };
}
