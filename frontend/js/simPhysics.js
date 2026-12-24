// Phép tính cân bằng tĩnh của phần "Phân tích lực": hàm thuần, không đụng tới giao diện (kiểm tra bằng simData.test.js).
// Mỗi động tác là một đòn bẩy phẳng: mô men của trọng lực = lực cơ × tay đòn của cơ. Bỏ qua gia tốc, dây chằng,
// áp lực ổ bụng và cơ đối kháng cùng co, nên số liệu chỉ để so sánh tư thế, không dùng để chẩn đoán hay kê bài tập.
export const G = 9.81;
const rad = (deg) => (deg * Math.PI) / 180;
const sin = (deg) => Math.sin(rad(deg));
const cos = (deg) => Math.cos(rad(deg));

// Phần khối lượng cơ thể (Dempster, theo Winter 2009). above: phần thân trên L5/S1 (đầu, hai tay, ngực và bụng).
export const MASS = { forearmHand: 0.022, arm: 0.05, head: 0.081, leg: 0.161, shankFoot: 0.061, above: 0.54 };
// Chiều dài khúc so với chiều cao (Drillis và Contini).
export const LENGTH = { trunk: 0.288, thigh: 0.245, shank: 0.246 };
// Tay đòn của cơ (mét). Nguồn của từng số ghi trong sim-forces.json.
export const LEVER = { elbowFlexors: 0.04, abductors: 0.03, erector: 0.05, patellar: 0.045, hipAbductors: 0.05, achilles: 0.05, neckExtensors: 0.04, wristExtensors: 0.015 };
export const DISC_LIMIT_N = 3400;     // ngưỡng nén L5/S1 của NIOSH

const FOREARM_CM = 0.16;
const HAND_AT = 0.38;
const ARM_CM = 0.32;
const ARM_HAND = 0.62;
const MID_FOOT = 0.05;                // điểm đặt phản lực sàn, trước khớp cổ chân
const HIP_TO_CENTER = 0.1;
const BAG_AT = 0.3;                   // túi xách cách khớp háng chân trụ theo chiều ngang, tính từ trọng tâm thân
const FOREFOOT = 0.13;
const HEAD_CM = 0.18;                 // trọng tâm đầu tới C7
const WRIST_TO_HAND = 0.07;
const HAND_MASS = 0.006;

const hypot = Math.hypot;
const flexOf = (angles) => (Array.isArray(angles) ? angles : [angles || 0, 0]);
// Góc riêng của tay trái (tay đang tập) thắng góc chung cho cả hai bên.
const partOf = (pose, name) => pose[`${name}_l`] ?? pose[name];
const reach = (angles) => { const [flex, open] = flexOf(angles); return hypot(sin(open), cos(open) * sin(flex)); };

// Trả về lực tính bằng N. pose: góc của tư thế đang diễn; mass: cân nặng (kg); load: vật mang (kg); height: chiều cao (m).
const MODELS = {
  // Bài mẫu của OpenStax College Physics: cẳng tay 2,5 kg, sách 4 kg, tay đòn cơ 4 cm cho khoảng 470 N.
  curl(pose, { mass, load, armMass = MASS.forearmHand * mass }) {
    const across = reach(partOf(pose, 'forearm'));
    const flexors = ((armMass * FOREARM_CM + load * HAND_AT) * G * across) / LEVER.elbowFlexors;
    return { flexors, elbow: Math.abs(flexors - (armMass + load) * G), weight: load * G };
  },
  abduct(pose, { mass, load }) {
    const across = reach(partOf(pose, 'upperArm'));
    const abductors = ((MASS.arm * mass * ARM_CM + load * ARM_HAND) * G * across) / LEVER.abductors;
    return { abductors, shoulder: abductors, weight: (MASS.arm * mass + load) * G };
  },
  lift(pose, { mass, load, height }) {
    const { upper, hand } = trunkArms(pose, height);
    const body = MASS.above * mass * G;
    const erector = Math.max(0, body * upper + load * G * hand) / LEVER.erector;
    const disc = erector + (body + load * G) * Math.max(0, cos(pose.trunk ?? 0));
    return { erector, disc, weight: load * G, arm: hand };
  },
  squat(pose, { mass, load, height }) {
    // Trọng lượng phần trên gối của mỗi chân dồn qua giữa bàn chân; gối càng đưa ra trước thì tay đòn càng dài.
    const ground = ((mass * (1 - 2 * MASS.shankFoot) + load) * G) / 2;
    const knee = sin(pose.shank ?? 0) * LENGTH.shank * height;
    const lever = Math.max(0, knee - MID_FOOT);
    const quadriceps = (ground * lever) / LEVER.patellar;
    const bend = (pose.thigh ?? 0) + (pose.shank ?? 0);
    const patella = 2 * quadriceps * sin(bend / 2);
    const { upper } = trunkArms(pose, height);
    const erector = (MASS.above * mass * G * upper + load * G * sin(pose.trunk ?? 0) * LENGTH.trunk * height) / LEVER.erector;
    const disc = erector + (MASS.above * mass + load) * G * cos(pose.trunk ?? 0);
    return { quadriceps, patella, disc, weight: ground * 2 };
  },
  // side: vật xách ở bên chân nhấc (1), bên chân trụ (-1) hoặc không xách (0). lifted: 0..1, phần đã dồn sang một chân.
  stance(pose, { mass, load, side = 0 }) {
    const lifted = pose.lifted ?? 1;
    const body = mass * (1 - MASS.leg) * G;
    const bag = side ? load * G : 0;
    const moment = body * HIP_TO_CENTER + bag * (side > 0 ? HIP_TO_CENTER + BAG_AT : HIP_TO_CENTER - BAG_AT);
    const abductors = (Math.max(0, moment) * lifted) / LEVER.hipAbductors;
    const hip = abductors + (body + bag) * (0.5 + 0.5 * lifted);
    return { abductors, hip, weight: body + bag };
  },
  heel(pose, { mass, load, legs = 1 }) {
    const raised = Math.min(1, (pose.foot ?? 0) / 8);
    const ground = ((mass + load) * G) / legs;
    // Mới đứng cả bàn chân: tải nằm giữa bàn chân; nhấc gót: tải dồn ra đầu xương bàn chân.
    const lever = MID_FOOT + (FOREFOOT * cos(pose.foot ?? 0) - MID_FOOT) * raised;
    const achilles = (ground * lever) / LEVER.achilles;
    return { achilles, ankle: achilles + ground, weight: ground };
  },
  neck(pose, { mass, load = 0 }) {
    const head = (MASS.head * mass + load) * G;
    const tilt = pose.head ?? 0;
    const extensors = (head * HEAD_CM * sin(tilt)) / LEVER.neckExtensors;
    return { extensors, c7: extensors + head * cos(tilt), weight: head };
  },
  wrist(pose, { mass, load }) {
    const tilt = pose.wristLoad ?? 0;
    const extensors = ((HAND_MASS * mass + load) * G * WRIST_TO_HAND * cos(tilt)) / LEVER.wristExtensors;
    return { extensors, weight: (HAND_MASS * mass + load) * G };
  },
};

// Khoảng cách ngang từ L5/S1 tới trọng tâm thân trên và tới bàn tay đang cầm vật.
function trunkArms(pose, height) {
  const tilt = sin(pose.trunk ?? 0);
  const [flex] = flexOf(partOf(pose, 'upperArm'));
  return { upper: tilt * 0.17 * height, hand: Math.max(0.12, tilt * LENGTH.trunk * height + sin(flex) * 0.35 * height) };
}

export const forcesOf = (model, pose, input) => (MODELS[model] ? MODELS[model](pose, input) : {});

const ease = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => {
  if (Array.isArray(a) || Array.isArray(b)) return flexOf(a).map((v, i) => v + (flexOf(b)[i] - v) * t);
  return (a ?? 0) + ((b ?? 0) - (a ?? 0)) * t;
};

// frames: [{ t: 0..1, pose, cap }]. Góc nào khung sau không ghi thì giữ theo khung trước.
export function fillFrames(frames, base = {}) {
  let last = base;
  return frames.map((frame) => ({ ...frame, pose: (last = { ...last, ...frame.pose }) }));
}

export function poseAt(frames, t) {
  let i = frames.findIndex((frame) => frame.t > t);
  if (i < 0) i = frames.length - 1;
  const to = frames[i];
  const from = frames[Math.max(0, i - 1)];
  const part = to.t > from.t ? ease(Math.min(1, Math.max(0, (t - from.t) / (to.t - from.t)))) : 1;
  const pose = {};
  for (const name of new Set([...Object.keys(from.pose), ...Object.keys(to.pose)])) pose[name] = mix(from.pose[name], to.pose[name], part);
  return { pose, cap: (part > 0.5 ? to : from).cap || to.cap };
}
