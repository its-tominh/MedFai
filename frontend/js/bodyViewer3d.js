// Khung cơ thể người 3D dùng chung cho Guessing (guessing.js) và Study (studyBody3d.js). Chỉ được import() động.
// Mô hình ở frontend/models/: hình khối BodyParts3D (CC BY 4.0), màu và bóng khe đã tính sẵn vào từng đỉnh.
// Chỉ vẽ khi có thay đổi (không có vòng lặp nền); dispose() trả lại WebGL context ngay.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ANATOMY_BY_KEY, jointAnchor, structuresFor } from 'open-anatomy-3d';
import { EXTRA_GROUPS, SYSTEM_META, formatAnatomyInfo, formatUnitInfo, isRestKey, isUnitKey } from './anatomyVi.js';
import { createStillRender, SOLID_LAYER } from './stillRender.js';
import { clusterRaycast, prepareRaycast } from './fastRaycast.js';

// Giữ tệp mô hình đã tải trong bộ nhớ: chuyển qua lại Guessing và Study không phải tải lại.
THREE.Cache.enabled = true;

export const ATTRIBUTION = 'Mô hình: BodyParts3D © The Database Center for Life Science (CC BY 4.0), qua Human Atlas, Dagno Anatomy Model và open-anatomy-3d; cơ quan nữ: Human Reference Atlas, HuBMAP (CC BY 4.0); thân nữ: MakeHuman (CC0); cơ lưng rộng, cơ thành bụng, cơ nhai, cơ mặt, vài cơ nhỏ ở lưng và mu chân: Z-Anatomy (CC BY-SA 4.0). MedFai đã chỉnh màu, bóng, dựng thêm khối phổi mô phỏng và co giãn các lớp bên trong theo tỉ lệ cơ thể nữ.';

// Bản lite khoảng 1/3 số tam giác, cùng tên bộ phận, dành cho điện thoại yếu (modelQuality.js).
const modelUrl = (sex, lite) => `models/body-${sex}${lite ? '-lite' : ''}.glb`;
// Các cơ BodyParts3D không có (cơ lưng rộng, cơ thẳng bụng, cơ mặt...) nằm ở tệp riêng vì giấy phép khác (CC BY-SA 4.0).
const moreUrl = (sex, lite) => `models/more-${sex}${lite ? '-lite' : ''}.glb`;
const entryOf = (key) => ANATOMY_BY_KEY[key] || EXTRA_GROUPS[key];
// Tấm mỏng che kín các cơ cần học: chỉ hiện khi được chọn hoặc được gọi đích danh, gọi cả nhóm thì không kéo theo.
const VEILS = new Set(['rectus_sheath', 'platysma', 'temporoparietalis'].flatMap((name) => [`${name}_l`, `${name}_r`]));
const TAP_MAX_MOVE_PX = 7;
const GLIDE_MS = 520;
const EXPLODE_METERS = 0.32;
const SPREAD_MARGIN = 1.25;
const TABLE_MARGIN = 1.04;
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
const VIEW_DIR = { front: [0, 0, 1], back: [0, 0, -1], left: [1, 0, 0], right: [-1, 0, 0] };
const GLOW_MS = 160;
// line: viền quanh bộ phận, để dấu đỏ vẫn thấy rõ trên cơ vốn cũng màu đỏ.
const MARKS = {
  hover: { color: 0x7a2a14, power: 0.45 },
  select: { color: 0xc81e3a, power: 0.55, line: 0x0f3b66 },
  good: { color: 0x1f9d4d, power: 0.85, line: 0x0b5c2a },
  bad: { color: 0xb91c1c, power: 0.7, line: 0x4a0505 },
  hint: { color: 0xf0a51e, power: 0.7, line: 0x8a5200 },
  focus: { color: 0xc81e3a, power: 0.12 },
};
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
uniform vec4 grainFiber;
uniform vec3 grainFlat;
uniform vec4 grainLook;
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
    ray -= grainFlat * dot(ray, grainFlat) * 0.92;
    p = normalize(ray) * 0.14 + ray * 0.035;
  } else if (grainFiber.w > 0.5) {
    p -= grainFlat * dot(p, grainFlat) * 0.92;
    p -= grainFiber.xyz * dot(p, grainFiber.xyz) * 0.965;
  }
  float bundle = grainLayer(p, 420.0) + 0.7 * grainLayer(p + 7.1, 1100.0);
  return bundle * mix(0.35, 1.0, meat) * (grainFiber.w > 0.5 ? 1.0 : 0.45);
}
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
const KIND_OF = { muscles: 1, skeleton: 2, organs: 3, skin: 4 };
// Màu trí nhớ (Study) thay màu thật của bộ phận nhưng giữ bóng khe và vân; mức trộn 0 là màu thật.
const TINT_MS = 320;
const TINT_FLASH = 0.9;
const TINT_GLSL = 'uniform vec4 memTint;\n';
const tintMix = (shade) => `diffuseColor.rgb = mix(diffuseColor.rgb, memTint.rgb * ${shade}, memTint.a);`;
const GRAIN_OF = { muscles: 'Muscle', skeleton: 'Bone', organs: 'Organ', skin: 'Skin' };
const SURVEY_PX = 260;          // cạnh dài của ảnh nhỏ dùng để dò bộ phận đang nhìn thấy

// callbacks: onPick(key, x, y, pointerType), onHover(info | null, x, y), onProgress(loaded, total), onFrame(), onLost()
// barHeight(): chiều cao (px) hàng nút nằm đè ở đáy khung lúc này, hình được dời lên để không bị che.
// sideWidth(): bề rộng (px) dành cho cột chữ ở mỗi bên khi phóng tới bộ phận. Bảng mẫu vật không dùng hai cột này.
// tableTop(): chiều cao hàng nút phía trên mà bảng mẫu vật phải tránh.
// Khóa bộ phận là khóa trong catalog open-anatomy-3d hoặc khóa của từng cơ riêng (MUSCLE_VI). Khóa của nhóm cơ
// (upper_arm_muscles_l...) vẫn dùng được ở mọi hàm và nghĩa là tất cả cơ trong nhóm.
export function createBodyViewer(host, callbacks, { barHeight = () => 0, sideWidth = () => 0, tableTop = () => 0 } = {}) {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const lowPower = document.documentElement.classList.contains('is-low-power');
  const abort = new AbortController();
  const on = (target, type, fn) => target.addEventListener(type, fn, { signal: abort.signal });

  const renderer = new THREE.WebGLRenderer({
    alpha: true, antialias: true, stencil: true, powerPreference: lowPower ? 'default' : 'high-performance',
  });
  // Đứng yên thì vẽ ở tỉ lệ 2 rồi thu nhỏ để cạnh không bị răng cưa.
  const dpr = window.devicePixelRatio || 1;
  const bestSharp = lowPower ? Math.min(dpr, 1.5) : 2;
  const bestMoving = lowPower ? 1 : Math.min(Math.max(dpr, 1.5), 2);
  const capRatio = (best, pixels) => Math.min(best, Math.max(1, Math.sqrt(pixels / Math.max(1, host.clientWidth * host.clientHeight))));
  let sharpRatio = capRatio(bestSharp, SHARP_PIXELS);
  let movingRatio = capRatio(bestMoving, MOVING_PIXELS);
  renderer.setPixelRatio(sharpRatio);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  const canvas = renderer.domElement;
  host.replaceChildren(canvas);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const envTarget = pmrem.fromScene(room, 0.04);
  scene.environment = envTarget.texture;
  scene.environmentIntensity = 0.5;
  room.dispose();
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 30);
  camera.position.set(0, 0, 3.6);
  scene.add(camera);
  const still = lowPower ? null : createStillRender(renderer, scene, camera);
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
  controls.dampingFactor = 0.1;
  controls.minDistance = 0.14;
  controls.maxDistance = 14;
  controls.zoomToCursor = true;

  let model = null;
  let floor = null;
  let bodyBox = new THREE.Box3();
  let sex = null;
  let loadedUrl = '';
  let liteLoaded = false;
  let parts = new Map();          // key -> { info, meshes, center, offset, glow... }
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
  let tableStamp = '';     // các bộ phận đang có trong bảng, để bấm chọn không làm bảng xếp lại
  let tableNamed = false;
  let tableNames = [];
  let spreadKeys = null;   // tách rời một bài học: camera chỉ ôm các bộ phận này
  let coarse = false;
  let shownStamp = 0;
  let glide = null;
  let framed = null;              // hộp vừa đóng khung gần nhất: { size, across, margin, nearest }
  let heldDistance = 0;           // khoảng cách vừa khung trước khi khung đổi cỡ (keepView)
  let frame = 0;
  let hoverFrame = 0;
  let sharpTimer = 0;
  let warmTimer = 0;
  let loadSeq = 0;
  let dragging = false;
  let live = false;               // mô phỏng đang chạy: vẽ liên tục ở mức thưa
  let slice = null;               // { plane, cap, keyAt } khi cơ thể đang bị cắt bởi một mặt phẳng (setSlice)
  let posed = false;              // cơ thể đang tạo dáng (simPose.js): không dò bộ phận dưới con trỏ
  let disposed = false;

  const expand = (keys) => [...keys].flatMap((key) => groups.get(key)?.keys.filter((unit) => !VEILS.has(unit)) || [key]);

  // ---------- Vẽ theo nhu cầu ----------

  const azimuth = () => Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);

  // Có thay đổi trên hình: vẽ lại ngay, ảnh đứng yên đang dựng dở thì bỏ.
  function invalidate() {
    still?.stop();
    if (!frame && !disposed) frame = requestAnimationFrame(render);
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
    const spreading = stepSpread(now);
    controls.update();   // còn quán tính thì phát "change", tự gọi lại invalidate()
    const glowing = stepGlow(now);
    const tinting = stepTint(now);
    // Môi trường xoay theo góc nhìn như ba đèn, nếu không lưng và hai bên sẽ tối hơn mặt trước.
    scene.environmentRotation.y = azimuth();
    if (trace && !glide && !dragging && !spreading) drawTrace();
    renderer.render(scene, camera);
    callbacks.onFrame?.();
    const moving = glide || glowing || tinting || spreading || dragging || coarse || frame || live;
    if (still && parts.size) still.afterRender(stillStamp(), controls.target, !moving && !slice, !liteLoaded);
    if (glide || glowing || tinting || spreading) invalidate();
    else if (coarse && !dragging && !live && !sharpTimer) sharpenSoon();
  }

  // Mỗi lưới của bản nét có sẵn hai mức chi tiết dùng chung đỉnh: xoay hoặc bay thì vẽ mức thưa cho mượt,
  // đứng yên thì vẽ đủ.
  function setCoarse(on) {
    if (coarse === on) return;
    coarse = on;
    for (const part of parts.values()) for (const { geometry } of part.meshes) {
      const { far } = geometry.userData;
      if (far) geometry.setDrawRange(on ? far : 0, on ? Infinity : far);
    }
    invalidate();
  }

  function sharpenSoon() {
    clearTimeout(sharpTimer);
    sharpTimer = setTimeout(() => {
      sharpTimer = 0;
      if (glide || dragging || live) return;
      setCoarse(false);
      setRatio(sharpRatio);
    }, SHARPEN_DELAY_MS);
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
    movingRatio = capRatio(bestMoving, MOVING_PIXELS);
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
    framed = { size, across, margin, nearest };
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

  // Lớp mờ kiểu X-quang: viền đậm, giữa trong, nên vẫn thấy hình khối mà không che bộ phận bên trong.
  function ghostShader(shader, tint) {
    shader.uniforms.memTint = tint;
    shader.fragmentShader = (TINT_GLSL + shader.fragmentShader).replace(
      '#include <color_fragment>', `#include <color_fragment>\n${tintMix('1.0')}`
    ).replace(
      '#include <opaque_fragment>',
      'float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));\n'
      + 'diffuseColor.a = opacity * (0.28 + 1.9 * rim * rim);\n#include <opaque_fragment>'
    );
  }

  // Tối nhẹ ở rìa mỗi khối, nên từng bó cơ và mạch máu tách khỏi bó nằm sau nó.
  // tone chỉ nhuộm phần đỏ của cơ, gân và cân mạc giữ nguyên màu ngà.
  // grain: vân bề mặt tính ngay trong shader (thớ cơ dọc theo trục, lỗ xốp của xương, hạt mịn của nội tạng),
  // tự mờ đi khi nhìn xa nên không bị nhiễu; không cần tải thêm ảnh nào.
  function solidShader(shader, tone, { system, grain, fiber, flat, size, tint, look: organ }) {
    shader.uniforms.memTint = tint;
    shader.uniforms.muscleTone = { value: new THREE.Vector3(...tone) };
    if (grain) {
      shader.uniforms.grainFiber = { value: new THREE.Vector4(...(fiber || [0, 1, 0]).slice(0, 3), fiber ? fiber[3] || 1 : 0) };
      shader.uniforms.grainFlat = { value: new THREE.Vector3(...(flat || [0, 0, 0])) };
      shader.uniforms.grainSize = { value: size };
      shader.uniforms.grainLook = { value: new THREE.Vector4(...organ) };
      shader.uniforms.opened = opened;
      shader.vertexShader = `uniform float grainSize;\nvarying vec3 vGrain;\n${shader.vertexShader}`.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\nvGrain = position * grainSize;'
      );
    }
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>', `#include <common>\nuniform vec3 muscleTone;\n${TINT_GLSL}${grain ? `#define GRAIN_KIND ${KIND_OF[system]}\n${GRAIN_GLSL}` : ''}`
    ).replace(
      '#include <color_fragment>',
      '#include <color_fragment>\n'
      + 'float red = 1.0 - diffuseColor.g / max(diffuseColor.r, 0.001);\n'
      + 'float meat = smoothstep(0.55, 0.85, red);\n'
      + `diffuseColor.rgb *= mix(vec3(1.0), muscleTone, meat);\n${tintMix(LIT_OF[system] ? `clamp(diffuseColor.r / ${LIT_OF[system]}, 0.4, 1.2)` : '1.0')}${grain ? `\ngrainBase = diffuseColor.rgb;\nfloat grain = grain${grain}(meat);${LIT_OF[system] ? `\ndiffuseColor.rgb *= mix(1.0, clamp(${LIT_OF[system]} / max(diffuseColor.r, 0.01), 1.0, 4.0), opened * 0.8);` : ''}\ndiffuseColor.rgb = mix(grainColor(diffuseColor.rgb, meat, grain), diffuseColor.rgb, memTint.a * 0.7) * (1.0 + grain * GRAIN_TINT);` : ''}`
    ).replace(
      '#include <normal_fragment_maps>',
      `#include <normal_fragment_maps>${grain ? '\nnormal = grainNormal(normal, grain * GRAIN_BUMP);' : ''}`
    ).replace(
      '#include <opaque_fragment>',
      'float edge = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));\n'
      + 'outgoingLight *= 1.0 - 0.5 * edge * edge * edge;\n#include <opaque_fragment>'
    );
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

  function setOutline(mesh, color) {
    mesh.userData.solidMaterial.stencilWrite = Boolean(color);
    if (color) outlineOf(mesh, color);
    else if (mesh.userData.outline) mesh.userData.outline.visible = false;
  }

  // Vẽ riêng đường bao của các bộ phận keys (phần bị che thì không có) rồi chép sang canvas 2D của người gọi.
  // Nhờ vậy viền nhấp nháy bằng CSS mà mô hình không phải vẽ lại liên tục.
  const traceBlock = new THREE.MeshBasicMaterial({ colorWrite: false });
  const traceMask = new THREE.MeshBasicMaterial({ colorWrite: false, stencilWrite: true, stencilRef: 1, stencilZPass: THREE.ReplaceStencilOp });

  function drawTrace() {
    const { target, keys, color, done } = trace;
    trace = null;
    const before = [];
    const floorShown = floor?.visible;
    if (floor) floor.visible = false;
    for (const [key, part] of parts) {
      const solid = opacityOf(key, part.info.systemKey) === 1;
      for (const mesh of part.meshes) {
        const line = mesh.userData.outline;
        before.push([mesh, mesh.material, mesh.visible, line?.visible, line?.material.color.getHex()]);
        mesh.visible = solid;
        mesh.material = keys.has(key) ? traceMask : traceBlock;
        if (keys.has(key)) outlineOf(mesh, color);
        else if (line) line.visible = false;
      }
    }
    renderer.render(scene, camera);
    target.width = canvas.width;
    target.height = canvas.height;
    target.getContext('2d').drawImage(canvas, 0, 0);
    if (floor) floor.visible = floorShown;
    for (const [mesh, material, visible, lineShown, lineColor] of before) {
      mesh.material = material;
      mesh.visible = visible;
      const line = mesh.userData.outline;
      if (!line) continue;
      line.visible = Boolean(lineShown);
      if (lineColor !== undefined) line.material.color.setHex(lineColor);
    }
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

  function applyGlow(part) {
    for (const mesh of part.meshes) {
      mesh.material.emissive.setHex(part.glowColor);
      mesh.material.emissiveIntensity = part.glow;
    }
  }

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
      const now = part.tint.value;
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
      part.tint.value.lerpVectors(part.tintFrom, part.tintTo, t * t * (3 - 2 * t));
      if (part.tintFlash && t < 1) {
        const { x, y, z } = part.tintTo;
        for (const mesh of part.meshes) {
          mesh.material.emissive.setRGB(x, y, z);
          mesh.material.emissiveIntensity = Math.sin(Math.PI * t) * TINT_FLASH;
        }
      } else if (part.tintFlash) {
        applyGlow(part);
      }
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
      const mark = MARKS[marks.get(key)] || (key === hoverKey && !still ? MARKS.hover : null);
      for (const mesh of part.meshes) {
        mesh.visible = opacity > 0;
        if (!mesh.visible) continue;
        const ghost = opacity < 1;
        mesh.material = ghost ? mesh.userData.ghostMaterial : mesh.userData.solidMaterial;
        mesh.renderOrder = ghost ? 1 : 0;
        mesh.castShadow = !ghost;
        if (ghost) mesh.layers.disable(SOLID_LAYER);
        else mesh.layers.enable(SOLID_LAYER);
        if (ghost) mesh.material.opacity = opacity;
        setOutline(mesh, marks.has(key) && !ghost ? mark?.line : 0);
      }
      setGlow(part, mark);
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
    const aspect = camera.aspect / usableHeight();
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
      }
    }
  }

  // Lớp hoặc bộ phận hiện ra đã đổi: xếp lại bảng và đưa camera về vừa khung.
  function relayTable() {
    if (!spreadTo.table || tableStamp === inTable().map(([key]) => key).join()) return;
    layTable();
    applySpread();
    if (spreadTo.table === 1) frameBox(tableBox, 'front', false, TABLE_MARGIN);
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
  function setExplode(amount, { table = false, frame: follow = table, keys = null, named = false } = {}) {
    const wasTable = spreadTo.table > 0 && tableNamed === named;
    const wasApart = spreadTo.apart > 0;
    spreadKeys = keys;
    tableNamed = named;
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
      box.min.lerp(tableBox.isEmpty() ? box.min : tableBox.min, spreadTo.table);
      box.max.lerp(tableBox.isEmpty() ? box.max : tableBox.max, spreadTo.table);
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

  // groupKey khác key khi mesh là một bộ phận riêng nằm trong nhóm.
  function register(mesh, key, groupKey, material) {
    const baseInfo = groups.get(groupKey)?.info || formatAnatomyInfo(groupKey, entryOf(groupKey));
    let shade = 1;
    if (key !== groupKey) {
      if (!groups.has(groupKey)) groups.set(groupKey, { info: baseInfo, keys: [], center: null });
      const { keys } = groups.get(groupKey);
      shade = UNIT_SHADES[keys.length % UNIT_SHADES.length];
      keys.push(key);
    }
    mesh.userData.key = key;
    mesh.userData.solidMaterial = material;
    const tone = (MUSCLE_TONES[MUSCLE_TONE_OF[groupKey.replace(/_[lr]$/, '')]] || [1, 1, 1]).map((v) => v * shade);
    const system = baseInfo.systemKey;
    const grain = !lowPower && !liteLoaded && mesh.geometry.index && mesh.geometry.attributes.color ? GRAIN_OF[system] : '';
    const memTint = parts.get(key)?.tint || { value: new THREE.Vector4(0, 0, 0, 0) };
    const organ = ORGAN_LOOK[groupKey.replace(/_[lr]$/, '')] || ORGAN_PLAIN;
    const surface = { system, grain, fiber: mesh.userData.fiber, flat: mesh.userData.flat, size: mesh.scale.x, look: organ.slice(0, 4), tint: memTint };
    if (material.isMeshPhysicalMaterial) {
      material.clearcoat = system === 'organs' ? organ[4] : VESSEL_WET;
      material.clearcoatRoughness = 0.24;
    }
    material.onBeforeCompile = (shader) => solidShader(shader, tone, surface);
    material.customProgramCacheKey = () => `medfai-solid-${grain}-${LIT_OF[system] || ''}`;
    material.stencilRef = 1;
    material.stencilZPass = THREE.ReplaceStencilOp;
    mesh.raycast = clusterRaycast;
    const ghost = material.clone();
    ghost.transparent = true;
    ghost.depthWrite = false;
    if (system === 'skin') {
      // Da mờ chỉ để thấy dáng người: một màu da, không hiện tóc và áo quần đè lên cơ quan bên trong.
      ghost.vertexColors = false;
      ghost.color.setRGB(...SKIN_GHOST);
    }
    ghost.onBeforeCompile = (shader) => ghostShader(shader, memTint);
    ghost.customProgramCacheKey = () => 'medfai-ghost';
    mesh.userData.ghostMaterial = ghost;
    mesh.material = material;
    mesh.userData.home = mesh.position.clone();
    mesh.userData.homeScale = mesh.scale.x;
    mesh.receiveShadow = true;
    if (!parts.has(key)) parts.set(key, { info: key === groupKey ? baseInfo : formatUnitInfo(key, baseInfo), meshes: [], center: null, offset: null, glow: 0, glowTo: 0, glowSpan: 0, glowColor: 0, tint: memTint, tintTo: new THREE.Vector4(0, 0, 0, 0) });
    parts.get(key).meshes.push(mesh);
  }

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
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shade), transparent: true, depthWrite: false, toneMapped: false })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = bodyBox.min.y - 0.004;
    model.add(floor);
  }

  // Trả về false khi bị một lần nạp mới hơn (hoặc dispose) thay thế.
  async function load(nextSex, { lite = false } = {}) {
    const url = modelUrl(nextSex, lite);
    // Tăng số thứ tự cả khi mô hình đã có sẵn, để lượt tải đang chờ của giới tính kia không thay nó.
    const seq = ++loadSeq;
    if (url === loadedUrl && model) return true;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const [gltf, more] = await Promise.all([
      loader.loadAsync(url, (e) => {
        if (seq === loadSeq && !disposed) callbacks.onProgress?.(e.loaded, e.total);
      }),
      // Thiếu tệp này thì cơ thể vẫn dùng được, chỉ không có các cơ bổ sung.
      loader.loadAsync(moreUrl(nextSex, lite)).catch((err) => {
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
    if (seq !== loadSeq || disposed) {
      disposeTree(gltf.scene);
      return false;
    }

    if (model) {
      scene.remove(model);
      disposeTree(model);
    }
    parts = new Map();
    groups = new Map();
    marks = new Map();
    glowParts.clear();
    tintParts.clear();
    trace = null;
    hoverKey = null;
    coarse = false;
    sex = nextSex;
    loadedUrl = url;
    liteLoaded = lite;
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const middle = new THREE.Box3().setFromObject(root).getCenter(new THREE.Vector3());
    root.position.sub(middle);
    model = new THREE.Group();
    model.add(root);

    // Lớp ướt mỏng trên nội tạng và mạch máu: đốm sáng gọn nằm trên bề mặt có vân.
    const coated = !lite && !lowPower;
    const found = [];
    root.traverse((obj) => { if (obj.isMesh) found.push(obj); });
    for (const mesh of found) {
      const groupKey = entryOf(mesh.name) ? mesh.name : mesh.parent?.name;
      if (!entryOf(groupKey)) continue;
      const system = entryOf(groupKey).system;
      const wet = system === 'organs' || system === 'vessels';
      register(mesh, mesh.name !== groupKey && isUnitKey(mesh.name) ? mesh.name : groupKey, groupKey, new (coated && wet ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial)({
        vertexColors: true, metalness: 0, roughness: wet ? 0.42 : system === 'skeleton' ? 0.66 : 0.55,
      }));
    }

    // Khớp chỉ là tọa độ trong catalog, nên dựng một quả cầu nhỏ để thấy và bấm được.
    const ballShape = new THREE.SphereGeometry(0.022, 24, 16);
    for (const entry of structuresFor(sex)) {
      const anchor = entry.system === 'joints' ? jointAnchor(entry, sex) : null;
      if (!anchor) continue;
      const ball = new THREE.Mesh(ballShape, null);
      ball.position.set(...anchor).sub(middle);
      model.add(ball);
      register(ball, entry.key, entry.key, new THREE.MeshStandardMaterial({ color: 0xe0532c, roughness: 0.4 }));
    }
    scene.add(model);
    model.updateMatrixWorld(true);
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
    addFloor();
    spreadTo = target;
    if (target.table) layTable();
    spread = spreadTo;
    applySpread();
    paint();
    warmPicking();
    return true;
  }

  // ---------- Rê chuột và chọn bộ phận ----------

  // Lập sẵn hộp bao từng bộ phận trong các khoảng nghỉ, để lần rê chuột đầu tiên không bị khựng.
  function warmPicking() {
    const waiting = [...parts.values()].flatMap((part) => part.meshes);
    clearTimeout(warmTimer);
    const next = () => {
      const mesh = waiting.pop();
      if (!mesh) return;
      prepareRaycast(mesh.geometry);
      warmTimer = setTimeout(next);
    };
    warmTimer = setTimeout(next, 300);
  }

  const raycaster = new THREE.Raycaster();
  const projected = new THREE.Vector3();
  function hitAt(clientX, clientY, reach = 0) {
    const rect = canvas.getBoundingClientRect();
    if (posed || !rect.width || !rect.height || !parts.size) return null;
    const targets = [];
    for (const [key, part] of parts) {
      const opacity = opacityOf(key, part.info.systemKey);
      const ghostPick = look.pickGhost && part.info.systemKey !== 'skin';
      if (opacity === 1 || (opacity > 0 && ghostPick)) targets.push(...part.meshes);
    }
    const cast = (dx, dy) => {
      raycaster.setFromCamera(new THREE.Vector2(
        ((clientX + dx - rect.left) / rect.width) * 2 - 1,
        -((clientY + dy - rect.top) / rect.height) * 2 + 1
      ), camera);
      raycaster.near = 0;
      raycaster.far = Infinity;
      if (slice) {
        // Tia đi qua nửa cơ thể đã bỏ: chạm ảnh cắt thì lấy bộ phận trên ảnh, không thì dò tiếp phần còn lại.
        const { ray } = raycaster;
        const wall = ray.distanceToPlane(slice.plane);
        if (slice.plane.distanceToPoint(ray.origin) < 0) {
          if (wall === null) return null;
          const key = slice.keyAt(ray.at(wall, projected));
          if (key !== null) return key || null;
          raycaster.near = wall;
        } else if (wall !== null) {
          raycaster.far = wall;
        }
      }
      const hits = raycaster.intersectObjects(targets, false);
      // Bộ phận đang học nằm sau lớp mờ vẫn phải bấm trúng được.
      const hit = hits.find((h) => look.prefer.has(h.object.userData.key)) || hits[0];
      return hit?.object.userData.key || null;
    };
    const direct = cast(0, 0);
    if (direct || !reach) return direct;
    // Mạch máu và dây thần kinh rất mảnh: bấm trượt vài px thì lấy bộ phận gần nhất quanh điểm bấm.
    for (const radius of [reach / 2, reach]) {
      for (let i = 0; i < 8; i += 1) {
        const key = cast(radius * Math.cos((i * Math.PI) / 4), radius * Math.sin((i * Math.PI) / 4));
        if (key) return key;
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

  // Vẽ một ảnh nhỏ, mỗi bộ phận một màu số thứ tự, rồi đếm điểm ảnh: biết bộ phận nào không bị che, chiếm
  // bao nhiêu diện tích và đặt đầu đường chỉ ở đâu. Một lần vẽ rẻ hơn hàng trăm lần dò tia.
  function visibleSpots() {
    const { clientWidth, clientHeight } = host;
    if (!parts.size || !clientWidth || !clientHeight) return [];
    const scale = Math.min(1, SURVEY_PX / Math.max(clientWidth, clientHeight));
    const width = Math.max(1, Math.round(clientWidth * scale));
    const height = Math.max(1, Math.round(clientHeight * scale));
    const list = [...parts.entries()];
    const before = [];
    const floorShown = floor?.visible;
    if (floor) floor.visible = false;
    list.forEach(([key, part], i) => {
      const shown = opacityOf(key, part.info.systemKey) === 1;
      for (const mesh of part.meshes) {
        const line = mesh.userData.outline;
        before.push([mesh, mesh.material, mesh.visible, line, line?.visible]);
        mesh.visible = shown;
        if (line) line.visible = false;
        mesh.userData.idMaterial ??= new THREE.MeshBasicMaterial({ toneMapped: false });
        mesh.userData.idMaterial.color.setRGB((((i + 1) % 16) * 16 + 8) / 255, ((Math.floor((i + 1) / 16) % 16) * 16 + 8) / 255, (Math.floor((i + 1) / 256) * 16 + 8) / 255);
        mesh.material = mesh.userData.idMaterial;
      }
    });
    const target = new THREE.WebGLRenderTarget(width, height);
    const pixels = new Uint8Array(width * height * 4);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
    renderer.setRenderTarget(null);
    target.dispose();
    if (floor) floor.visible = floorShown;
    for (const [mesh, material, visible, line, lineShown] of before) {
      mesh.material = material;
      mesh.visible = visible;
      if (line) line.visible = lineShown;
    }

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
        const spot = spots.get(idAt(x, y));
        if (!spot) continue;
        const id = idAt(x, y);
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
  function bestView(key, margin) {
    const position = camera.position.clone();
    const target = controls.target.clone();
    const wanted = new Set(expand([key]));
    let best = { view: 'front', share: 0 };
    for (const view of Object.keys(VIEW_DIR)) {
      frameBox(boxOf([key]), view, true, margin);
      camera.lookAt(controls.target);
      camera.updateMatrixWorld();
      const share = atSpread(spreadTo, visibleSpots).reduce((sum, spot) => sum + (wanted.has(spot.key) ? spot.share : 0), 0);
      if (share > best.share * 1.15) best = { view, share };
    }
    camera.position.copy(position);
    controls.target.copy(target);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    return best;
  }

  // Điểm 3D trên bề mặt bộ phận key tại vị trí (x, y) của khung hình.
  function pin(key, x, y) {
    raycaster.setFromCamera(new THREE.Vector2((x / host.clientWidth) * 2 - 1, 1 - (y / host.clientHeight) * 2), camera);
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
      scene.add(cap);
      renderer.clippingPlanes = [slice.plane];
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
  let press = null;
  on(canvas, 'pointermove', (e) => {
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
  on(canvas, 'pointerdown', (e) => { press = e.isPrimary && e.button === 0 ? [e.clientX, e.clientY] : null; });
  on(canvas, 'pointerup', (e) => {
    if (!press) return;
    const moved = Math.hypot(e.clientX - press[0], e.clientY - press[1]);
    press = null;
    if (moved > TAP_MAX_MOVE_PX) return;
    const key = hitAt(e.clientX, e.clientY, e.pointerType === 'touch' ? 14 : 8);
    callbacks.onPick?.(key, e.clientX, e.clientY, e.pointerType);
  });
  on(canvas, 'webglcontextlost', (e) => {
    e.preventDefault();
    if (!disposed) callbacks.onLost?.();
  });

  const viewStamp = (digits) => `${host.clientWidth}x${host.clientHeight}|${spread.apart.toFixed(3)}|${spread.table.toFixed(3)}|${camera.matrixWorld.elements.map((v) => v.toFixed(digits))}`;

  resize();

  return {
    load,
    get sex() { return sex; },
    get lite() { return liteLoaded; },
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
      changed() {
        shownStamp += 1;
        invalidate();
      },
    },
    dispose() {
      setSlice(null);
      disposed = true;
      loadSeq += 1;
      still?.dispose();
      cancelAnimationFrame(frame);
      cancelAnimationFrame(hoverFrame);
      clearTimeout(sharpTimer);
      clearTimeout(warmTimer);
      abort.abort();
      resizeObserver.disconnect();
      controls.dispose();
      disposeTree(model);
      traceBlock.dispose();
      traceMask.dispose();
      parts = new Map();
      envTarget.dispose();
      renderer.dispose();
      // Trả context ngay: trình duyệt chỉ cho một số ít context WebGL, chuyển màn nhiều lần sẽ cạn.
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
