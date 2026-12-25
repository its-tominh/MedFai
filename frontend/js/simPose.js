// Tạo dáng cho mô hình cơ thể: gắn một bộ khung xương ẩn vào các lưới sẵn có của bodyViewer3d.js để diễn động tác.
// Mỗi đỉnh theo tối đa 4 khúc xương (skinning có sẵn của three.js) ngay trong phần vẽ gộp (partBatch.js), nên bóng tự chạy đúng.
// Cơ đang làm việc ngắn lại thì phồng lên, dài ra thì thon đi; chiều dài đo theo đường đi của cơ trên mô hình.
// Đây là hình minh hoạ động tác, không phải mô hình cơ sinh học đo trên người thật.
import * as THREE from 'three';
import { SOLID_LAYER } from './stillRender.js';

const DEG = Math.PI / 180;
const SIDES = ['l', 'r'];
const X = new THREE.Vector3(1, 0, 0);
const LEG_GROUPS = /^(femur|patella|lower_leg|foot|foot_muscles|quadriceps|hamstrings|adductors|shin_muscles|calf|gluteal|arteries_leg|veins_leg)_/;
const ARM_GROUPS = /^(humerus|forearm|hand|upper_arm_muscles|forearm_muscles|hand_muscles|arteries_arm|veins_arm)_/;
const GIRDLE_MUSCLES = /^(deltoid|chest_muscles|rotator_cuff|shoulder_muscles|trapezius)_/;

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const ramp = (from, to, v) => {
  const t = clamp01((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};

// Xương: tên -> vị trí trong mảng. *Half là khúc trung gian xoay nửa góc, để nếp gấp ở khớp không bị bẹp.
const BONES = ['pelvis', 'lumbar1', 'lumbar2', 'lumbar3', 'thorax', 'neckHalf', 'head'];
for (const s of SIDES) {
  for (const name of ['clavicle', 'scapula', 'shoulderHalf', 'upperArm', 'elbowHalf', 'forearm', 'wristHalf', 'hand',
    'hipHalf', 'thigh', 'kneeHalf', 'shank', 'ankleHalf', 'foot', 'toeHalf', 'toes']) BONES.push(`${name}_${s}`);
}
const BONE = Object.fromEntries(BONES.map((name, i) => [name, i]));
const weightsOf = new WeakMap();   // lưới của bộ phận -> trọng số đã tính, để mở lại tab không phải tính lại
const SLICES = 10;                 // số lát cắt ngang của một cơ, tâm các lát nối lại thành đường đi của cơ
const BELLY_GAIN = 2;            // gân gần như không co nên bụng cơ phồng nhiều hơn mức ngắn lại của cả cơ
const BELLY_RANGE = [0.82, 1.32];
const FLAT_LIFT = 0.055;           // cơ dẹt nhô ra bao nhiêu mét khi ngắn lại hết một chiều dài
const CALF = /^(soleus|gastrocnemius)_/;
const TENSE = 0.05;                // cơ gồng mà không đổi chiều dài thì vẫn căng hơn một chút

// bellies: tên các cơ có bụng cơ phồng lên, xẹp xuống theo chiều dài. Mỗi cơ có thêm một xương ẩn riêng, và danh sách
// này phải giống nhau ở mọi lần gọi vì số thứ tự xương nằm trong trọng số đã lưu.
export function createPose(rig, bellies = []) {
  const { model, parts } = rig;
  const bellyBone = new Map(bellies.filter((key) => parts.has(key)).map((key, i) => [key, BONES.length + i]));
  model.updateMatrixWorld(true);
  const points = (key) => {
    const list = [];
    const v = new THREE.Vector3();
    for (const mesh of parts.get(key)?.meshes || []) {
      const pos = mesh.geometry.attributes.position;
      const step = Math.max(1, Math.floor(pos.count / 1500));
      for (let i = 0; i < pos.count; i += step) list.push(v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).clone());
    }
    return list;
  };
  const middle = (list) => list.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(Math.max(1, list.length));
  // Trung điểm phần đầu mút của một xương: score lớn nhất, lấy trong khoảng depth mét.
  const tip = (key, score, depth) => {
    const list = points(key);
    const best = Math.max(...list.map(score));
    const near = list.filter((p) => score(p) > best - depth);
    const box = new THREE.Box3().setFromPoints(near);
    return box.getCenter(new THREE.Vector3());
  };
  const up = (p) => p.y;
  const down = (p) => -p.y;

  // ---------- Tâm khớp ở tư thế gốc ----------

  const J = {
    lumbar1: middle(points('disc_l5')),
    lumbar2: middle(points('disc_l3')),
    lumbar3: middle(points('disc_l1')),
    thorax: middle(points('disc_t12')),
    neck: middle(points('disc_c7')),
    head: middle(points('vertebra_c1')),
  };
  for (const s of SIDES) {
    const out = s === 'l' ? 1 : -1;
    J[`sc_${s}`] = tip(`clavicle_${s}`, (p) => -p.x * out, 0.02);
    J[`ac_${s}`] = tip(`clavicle_${s}`, (p) => p.x * out, 0.02);
    J[`shoulder_${s}`] = tip(`humerus_${s}`, (p) => p.y - p.x * out * 0.6, 0.03);
    J[`elbow_${s}`] = tip(`humerus_${s}`, down, 0.02);
    J[`wrist_${s}`] = tip(`radius_${s}`, down, 0.012).lerp(tip(`ulna_${s}`, down, 0.012), 0.5);
    J[`knuckle_${s}`] = middle(points(`metacarpal_3_${s}`)).lerp(tip(`metacarpal_3_${s}`, down, 0.01), 0.8);
    J[`hip_${s}`] = tip(`femur_${s}`, (p) => p.y - p.x * out * 1.1, 0.035);
    J[`knee_${s}`] = tip(`femur_${s}`, down, 0.03);
    J[`ankle_${s}`] = tip(`talus_${s}`, up, 0.012);
    const toe = middle(points(`metatarsal_1_${s}`)).lerp(middle(points(`metatarsal_4_${s}`)), 0.4);
    toe.z = tip(`metatarsal_2_${s}`, (p) => p.z, 0.012).z;
    toe.y = tip(`metatarsal_2_${s}`, (p) => p.z, 0.012).y;
    J[`toe_${s}`] = toe;
    J[`heel_${s}`] = tip(`calcaneus_${s}`, down, 0.008);
    J[`tiptoe_${s}`] = tip(`phalanx_distal_toe2_${s}`, (p) => p.z, 0.006);
  }
  const axisOf = (from, to) => J[to].clone().sub(J[from]).normalize();
  const rest = {};
  for (const s of SIDES) {
    rest[`upperArm_${s}`] = axisOf(`shoulder_${s}`, `elbow_${s}`);
    rest[`forearm_${s}`] = axisOf(`elbow_${s}`, `wrist_${s}`);
    rest[`thigh_${s}`] = axisOf(`hip_${s}`, `knee_${s}`);
    rest[`shank_${s}`] = axisOf(`knee_${s}`, `ankle_${s}`);
  }

  // ---------- Đỉnh nào theo xương nào ----------

  const seg = new THREE.Line3();
  const near = new THREE.Vector3();
  const rel = new THREE.Vector3();
  const along = (p, from, axis) => rel.subVectors(p, from).dot(axis);
  const distTo = (p, a, b) => {
    seg.set(a, b).closestPointToPoint(p, true, near);
    return near.distanceTo(p);
  };

  // chain: [[xương nửa góc, xương con, phần đã sang con 0..1], ...] tính từ xương gốc root.
  function blend(root, chain, out) {
    let left = 1;
    let bone = root;
    for (const [half, child, c] of chain) {
      if (c <= 0) break;
      const keep = c < 0.5 ? 1 - 2 * c : 0;
      const mid = half ? (c < 0.5 ? 2 * c : 2 - 2 * c) : 0;
      if (half) {
        if (keep > 0) out.push([bone, left * keep]);
        if (mid > 0) out.push([half, left * mid]);
        left *= c < 0.5 ? 0 : 2 * c - 1;
      } else {
        if (c < 1) out.push([bone, left * (1 - c)]);
        left *= c;
      }
      bone = child;
      if (left <= 0) return;
    }
    out.push([bone, left]);
  }

  const spineSteps = [['lumbar1', J.lumbar1], ['lumbar2', J.lumbar2], ['lumbar3', J.lumbar3], ['thorax', J.thorax]];
  function trunk(p, out, soft) {
    const chain = spineSteps.map(([name, at]) => [null, name, ramp(-soft, soft, p.y - at.y)]);
    chain.push(['neckHalf', 'head', ramp(J.neck.y - 0.01, J.head.y + 0.01, p.y)]);
    blend('pelvis', chain, out);
  }

  function armChain(p, s, shoulderPart, clavicle = true) {
    const elbow = J[`elbow_${s}`];
    const wrist = J[`wrist_${s}`];
    const bend = rest[`forearm_${s}`].clone().add(rest[`upperArm_${s}`]).normalize();
    return [
      ...(clavicle ? [[null, `scapula_${s}`, 1]] : []),
      [`shoulderHalf_${s}`, `upperArm_${s}`, shoulderPart],
      [`elbowHalf_${s}`, `forearm_${s}`, shoulderPart >= 1 ? ramp(-0.035, 0.035, along(p, elbow, bend)) : 0],
      [`wristHalf_${s}`, `hand_${s}`, shoulderPart >= 1 ? ramp(-0.02, 0.02, along(p, wrist, rest[`forearm_${s}`])) : 0],
    ];
  }

  function legChain(p, s, hipPart) {
    const knee = J[`knee_${s}`];
    const ankle = J[`ankle_${s}`];
    const toe = J[`toe_${s}`];
    const below = ramp(-0.055, 0.045, along(p, knee, rest[`shank_${s}`]));
    // Cổ chân: phần trước và dưới khớp sên là bàn chân.
    const foot = ramp(-0.03, 0.012, (ankle.y - p.y) + Math.max(0, p.z - ankle.z - 0.03) * 0.8);
    return [
      [`hipHalf_${s}`, `thigh_${s}`, hipPart],
      [`kneeHalf_${s}`, `shank_${s}`, hipPart >= 1 ? below : 0],
      [`ankleHalf_${s}`, `foot_${s}`, below >= 1 ? foot : 0],
      [`toeHalf_${s}`, `toes_${s}`, foot >= 1 ? ramp(-0.012, 0.012, p.z - toe.z) : 0],
    ];
  }

  const rigidOf = (key, group, s) => {
    const base = group.replace(/_[lr]$/, '');
    if (base === 'head_muscles') return key.startsWith('platysma') ? null : 'head';
    if (base === 'skull' || base === 'mandible' || base === 'teeth' || base === 'brain' || base === 'cerebellum' || base === 'eye') return 'head';
    if (base === 'pelvis' || base === 'pelvic_floor') return 'pelvis';
    if (base === 'ribs' || base === 'sternum' || base === 'spine_thoracic') return 'thorax';
    if (!s) return null;
    const direct = { clavicle: 'clavicle', scapula: 'scapula', humerus: 'upperArm', forearm: 'forearm', hand: 'hand', femur: 'thigh', patella: 'kneeHalf', lower_leg: 'shank' }[base];
    if (direct) return `${direct}_${s}`;
    if (base === 'foot') return `${key.startsWith('phalanx') || key.startsWith('sesamoid') ? 'toes' : 'foot'}_${s}`;
    return null;
  };

  function assign(p, info, out) {
    const group = info.groupKey || info.key;
    const s = /_[lr]$/.test(info.key) ? info.key.slice(-1) : /_[lr]$/.test(group) ? group.slice(-1) : p.x > 0 ? 'l' : 'r';
    const shoulder = J[`shoulder_${s}`];
    const hipPoint = J[`hip_${s}`];
    if (ARM_GROUPS.test(group)) {
      // Gân nguyên uỷ của cơ nhị đầu, tam đầu bám xương vai; phần còn lại theo xương cánh tay.
      blend('thorax', armChain(p, s, ramp(-0.015, 0.045, along(p, shoulder, rest[`upperArm_${s}`]))), out);
      return;
    }
    if (info.key.startsWith('latissimus')) {
      // Cơ lưng rộng nằm yên theo thân, chỉ dải gân ở nách kéo dần theo chỗ bám trên xương cánh tay.
      const end = near.copy(shoulder).addScaledVector(rest[`upperArm_${s}`], 0.06);
      const onArm = ramp(0.15, 0.03, end.distanceTo(p));
      const still = [];
      trunk(p, still, 0.03);
      for (const [bone, w] of still) out.push([bone, w * (1 - onArm)]);
      if (onArm > 0) out.push([`upperArm_${s}`, onArm]);
      return;
    }
    if (GIRDLE_MUSCLES.test(group)) {
      const humerus = distTo(p, shoulder, shoulder.clone().lerp(J[`elbow_${s}`], 0.55));
      const base = group.replace(/_[lr]$/, '');
      const onArm = base === 'deltoid'
        ? ramp(-0.03, 0.07, along(p, shoulder, rest[`upperArm_${s}`]))
        : base === 'trapezius' ? 0 : ramp(0.062, 0.022, humerus);
      // Phần gần cột sống và xương sườn theo lồng ngực, phần gần xương vai theo xương vai.
      const blade = J[`ac_${s}`];
      const inward = Math.abs(p.x) / Math.abs(blade.x);
      let onBlade = ramp(0.25, 0.6, inward);
      if (base === 'deltoid' || base === 'rotator_cuff' || info.key.startsWith('teres')) onBlade = 1;
      else if (base === 'chest_muscles') onBlade = ramp(0.35, 0.95, inward);
      else if (info.key.startsWith('serratus_posterior')) onBlade = 0;
      else if (info.key.startsWith('serratus_anterior')) onBlade = ramp(-0.055, -0.085, p.z);
      if (onBlade < 1) {
        const still = [];
        trunk(p, still, 0.03);
        for (const [bone, w] of still) out.push([bone, w * (1 - onBlade)]);
      }
      const arm = [];
      blend(`scapula_${s}`, armChain(p, s, onArm, false).slice(0, 1), arm);
      for (const [bone, w] of arm) out.push([bone, w * onBlade]);
      return;
    }
    if (LEG_GROUPS.test(group)) {
      const base = group.replace(/_[lr]$/, '');
      const thighAxis = rest[`thigh_${s}`];
      const reach = along(p, hipPoint, thighAxis);
      const hip = base === 'gluteal' && !info.key.startsWith('iliotibial')
        ? ramp(0.1, 0.03, distTo(p, hipPoint.clone().addScaledVector(thighAxis, 0.02), hipPoint.clone().addScaledVector(thighAxis, 0.2)))
        // Nhóm gân kheo và cơ khép bám ụ ngồi, xương mu: đầu trên phải đi theo khung chậu.
        : base === 'hamstrings' ? ramp(0.05, 0.17, reach) : base === 'adductors' ? ramp(0.02, 0.13, reach) : ramp(-0.045, 0.06, reach);
      blend('pelvis', legChain(p, s, hip), out);
      return;
    }
    if (info.systemKey === 'skin') {
      const armGap = distTo(p, shoulder, J[`elbow_${s}`]);
      const onArm = p.y < shoulder.y + 0.06 && Math.abs(p.x) > Math.abs(shoulder.x) - 0.02 && (armGap < 0.09 || distTo(p, J[`elbow_${s}`], J[`knuckle_${s}`]) < 0.13);
      if (onArm) {
        blend('thorax', armChain(p, s, ramp(-0.05, 0.07, along(p, shoulder, rest[`upperArm_${s}`]))), out);
        return;
      }
    }
    // Phần còn lại của thân; đi xuống quá khớp háng thì theo đùi. Cơ thành bụng bám vào xương mu nên không theo.
    const reach = along(p, hipPoint, rest[`thigh_${s}`]);
    if (reach > -0.03 && p.y < hipPoint.y + 0.03 && group !== 'reproductive' && group !== 'abdominal_muscles') {
      blend('pelvis', legChain(p, s, ramp(-0.03, 0.09, reach)), out);
      return;
    }
    trunk(p, out, info.systemKey === 'skeleton' ? 0.004 : 0.03);
  }

  // ---------- Gắn vào lưới ----------

  const bones = Array.from({ length: BONES.length + bellyBone.size }, () => {
    const bone = new THREE.Bone();
    bone.matrixAutoUpdate = false;
    bone.matrixWorldAutoUpdate = false;
    return bone;
  });
  const skeleton = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()));

  // Trọng số của từng đỉnh: { index, weight }, mỗi đỉnh bốn xương.
  function weigh(mesh) {
    const { geometry } = mesh;
    if (weightsOf.has(geometry)) return weightsOf.get(geometry);
    const { info } = parts.get(mesh.userData.key);
    const { count } = geometry.attributes.position;
    const index = new Uint8Array(count * 4);
    const weight = new Uint8Array(count * 4);
    const p = new THREE.Vector3();
    const group = info.groupKey || info.key;
    const s = /_[lr]$/.test(info.key) ? info.key.slice(-1) : /_[lr]$/.test(group) ? group.slice(-1) : '';
    const fixed = rigidOf(info.key, group, s);
    // Đốt sống, đĩa đệm: cả khối theo một tỉ lệ chung, không bị bẻ cong.
    const solid = !fixed && info.systemKey === 'skeleton';
    if (solid) middleOf(mesh, p);
    let shared = null;
    if (solid) assign(p, info, shared = []);
    for (let i = 0; i < count; i += 1) {
      let list = shared;
      if (fixed) list = [[fixed, 1]];
      else if (!solid) {
        p.fromBufferAttribute(geometry.attributes.position, i).applyMatrix4(mesh.matrixWorld);
        assign(p, info, list = []);
      }
      if (list.length > 4) list = list.sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = list.reduce((total, [, w]) => total + w, 0) || 1;
      let spare = 255;
      list.forEach(([bone, w], k) => {
        const value = k === list.length - 1 ? spare : Math.min(spare, Math.round((w / sum) * 255));
        spare -= value;
        index[i * 4 + k] = BONE[bone];
        weight[i * 4 + k] = value;
      });
    }
    const own = { index, weight, belly: null };
    weightsOf.set(geometry, own);
    if (bellyBone.has(info.key)) own.belly = addBelly(mesh, own, bellyBone.get(info.key));
    return own;
  }

  // Đường đi của cơ (tâm từng lát dọc theo thớ, kèm phần theo mỗi xương) và phần bụng cơ được giao cho xương riêng bone.
  function addBelly(mesh, { index, weight }, bone) {
    const { position } = mesh.geometry.attributes;
    const { fiber, flat } = mesh.userData;
    const { count } = position;
    const p = new THREE.Vector3();
    const center = new THREE.Vector3();
    const at = (i) => p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
    for (let i = 0; i < count; i += 1) center.add(at(i));
    center.divideScalar(count);
    const axis = new THREE.Vector3(...(fiber || [0, 1, 0])).normalize();
    const run = Float32Array.from({ length: count }, (_, i) => at(i).sub(center).dot(axis));
    const order = Float32Array.from(run).sort();
    const low = order[Math.floor(count * 0.01)];
    const high = order[Math.floor(count * 0.99)];
    const slices = Array.from({ length: SLICES }, () => ({ center: new THREE.Vector3(), count: 0, share: new Map() }));
    const sliceOf = (i) => slices[Math.min(SLICES - 1, Math.max(0, Math.floor(((run[i] - low) / (high - low)) * SLICES)))];
    const total = new Map();
    for (let i = 0; i < count; i += 1) {
      const slice = sliceOf(i);
      slice.center.add(at(i));
      slice.count += 1;
      for (let k = i * 4; k < i * 4 + 4; k += 1) {
        if (!weight[k]) continue;
        slice.share.set(index[k], (slice.share.get(index[k]) || 0) + weight[k]);
        total.set(index[k], (total.get(index[k]) || 0) + weight[k]);
      }
    }
    const path = slices.filter((slice) => slice.count).map((slice) => ({
      center: slice.center.divideScalar(slice.count),
      bones: [...slice.share].map(([b, sum]) => [b, sum / (slice.count * 255)]),
    }));
    const base = [...total].sort((a, b) => b[1] - a[1])[0][0];
    const middle = path[Math.floor(path.length / 2)].center;
    // Cơ dẹt nhô ra phía ngoài thân, cơ hình thoi nở đều quanh trục. Cơ bao quanh thân (mode từ 3) thì để yên.
    const kind = (fiber?.[3] || 1) >= 3 || /tendon|tract/.test(mesh.userData.key) ? 'none' : flat ? 'flat' : 'round';
    const normal = flat ? new THREE.Vector3(...flat).normalize() : null;
    if (normal && normal.x * center.x + normal.z * center.z < 0) normal.negate();
    let wide = 0;
    const across = flat ? new THREE.Vector3().crossVectors(axis, normal).normalize() : null;
    const off = (i) => Math.abs(at(i).sub(center).dot(across));
    if (flat) for (let i = 0; i < count; i += 1) wide = Math.max(wide, off(i));
    for (let i = 0; kind !== 'none' && i < count; i += 1) {
      const u = clamp01((run[i] - low) / (high - low));
      const part = Math.sin(Math.PI * u) ** 2 * (flat ? 1 - clamp01(off(i) / wide) ** 2 : 1);
      let main = -1;
      let spare = -1;
      for (let k = i * 4; k < i * 4 + 4; k += 1) {
        if (index[k] === base && weight[k]) main = k;
        else if (!weight[k]) spare = k;
      }
      if (main < 0 || spare < 0) continue;
      const moved = Math.round(weight[main] * part);
      index[spare] = bone;
      weight[spare] = moved;
      weight[main] -= moved;
    }
    return { bone, base, axis, middle, normal, kind, path, rest: 0 };
  }

  const at = new THREE.Vector3();
  const sum = new THREE.Vector3();
  // Các điểm của đường đi của một cơ ở tư thế đang diễn (toạ độ thế giới).
  function course(belly, target = belly.path.map(() => new THREE.Vector3())) {
    belly.path.forEach(({ center, bones: shares }, i) => {
      sum.set(0, 0, 0);
      for (const [bone, share] of shares) sum.addScaledVector(at.copy(center).applyMatrix4(bones[bone].matrixWorld), share);
      target[i].copy(sum);
    });
    return target;
  }
  const lengthOf = (points) => points.reduce((total, point, i) => (i ? total + point.distanceTo(points[i - 1]) : 0), 0);
  const known = new Map();           // tên cơ -> dữ liệu bụng cơ, points: đường đi lúc này, ratio: chiều dài so với tư thế giải phẫu
  function bellyOf(key) {
    if (known.has(key)) return known.get(key);
    const mesh = bellyBone.has(key) ? parts.get(key).meshes[0] : null;
    const shape = mesh ? weigh(mesh).belly : null;
    const belly = shape && { ...shape, points: shape.path.map(() => new THREE.Vector3()), ratio: 1, rest: lengthOf(shape.path.map(({ center }) => center)) };
    known.set(key, belly);
    return belly;
  }
  function measure(key) {
    const belly = bellyOf(key);
    if (belly) belly.ratio = lengthOf(course(belly, belly.points)) / belly.rest;
    // Gân gót là lưới riêng và gần như không co giãn, nên phần dài ngắn của nó là của cơ dép và cơ bụng chân.
    if (belly && CALF.test(key)) {
      const tendon = measure(`calcaneal_tendon_${key.slice(-1)}`);
      if (tendon) belly.ratio += ((tendon.ratio - 1) * tendon.rest) / belly.rest;
    }
    return belly;
  }

  const swell = new THREE.Matrix4();
  const move = new THREE.Matrix4();
  // Xương riêng của mỗi cơ đi theo xương nền, cộng thêm phần phồng. tense(tên cơ): 0..1, chỉ gọi cho các cơ trong active.
  function shapeBellies(active, tense) {
    for (const [key, bone] of bellyBone) {
      const belly = bellyOf(key);
      if (belly) bones[bone].matrixWorld.copy(bones[belly.base].matrixWorld);
      if (!belly || !active.includes(key) || belly.kind === 'none') continue;
      measure(key);
      const { axis, middle, normal, ratio, kind } = belly;
      if (kind === 'flat') {
        swell.makeTranslation(at.copy(normal).multiplyScalar(Math.max(-0.008, Math.min(0.014, (1 - ratio) * FLAT_LIFT + tense(key) * 0.004))));
      } else {
        const size = Math.min(BELLY_RANGE[1], Math.max(BELLY_RANGE[0], ratio ** -BELLY_GAIN + tense(key) * TENSE));
        // Nở quanh trục: size * I + (1 - size) * trục * trục^T, tâm ở giữa bụng cơ.
        const { x, y, z } = axis;
        const k = 1 - size;
        swell.set(size + k * x * x, k * x * y, k * x * z, 0, k * x * y, size + k * y * y, k * y * z, 0, k * x * z, k * y * z, size + k * z * z, 0, 0, 0, 0, 1);
        swell.multiply(move.makeTranslation(-middle.x, -middle.y, -middle.z)).premultiply(move.makeTranslation(middle));
      }
      bones[bone].matrixWorld.multiply(swell);
    }
  }

  function middleOf(mesh, target) {
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    return mesh.geometry.boundingBox.getCenter(target).applyMatrix4(mesh.matrixWorld);
  }

  // ---------- Đặt tư thế ----------

  const turn = Object.fromEntries(BONES.map((name) => [name, new THREE.Quaternion()]));
  const posed = {};
  const pitch = (deg) => new THREE.Quaternion().setFromAxisAngle(X, deg * DEG);
  // Hướng của một khúc chi: flex = đưa ra trước, open = dạng ra ngoài (độ, tính từ phương thẳng đứng xuống).
  const limb = (s, flex, open) => {
    const out = s === 'l' ? 1 : -1;
    return new THREE.Vector3(Math.sin(open * DEG) * out, -Math.cos(open * DEG) * Math.cos(flex * DEG), Math.cos(open * DEG) * Math.sin(flex * DEG));
  };
  const aim = (from, to) => new THREE.Quaternion().setFromUnitVectors(from, to);

  // pose: góc của từng khúc so với phương đứng, đơn vị độ (xem frontend/data/sim-forces.json).
  // root: khớp được giữ nguyên chỗ (bàn chân trụ).
  // active, tense: các cơ được phồng lên theo chiều dài và mức gồng của chúng (xem shapeBellies).
  function set(pose, root = 'ankle_l', active = [], tense = () => 0) {
    const value = (name, s) => pose[`${name}_${s}`] ?? pose[name];
    const pelvis = pitch(pose.pelvis || 0).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (pose.pelvisDrop || 0) * DEG));
    turn.pelvis.copy(pelvis);
    const chest = pitch(pose.trunk ?? pose.pelvis ?? 0).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (pose.lean || 0) * DEG));
    turn.thorax.copy(chest);
    for (const [i, name] of ['lumbar1', 'lumbar2', 'lumbar3'].entries()) turn[name].slerpQuaternions(pelvis, chest, (i + 1) / 4);
    turn.head.copy(pitch(pose.head ?? pose.trunk ?? 0));
    turn.neckHalf.slerpQuaternions(chest, turn.head, 0.5);
    for (const s of SIDES) {
      const out = s === 'l' ? 1 : -1;
      const [armFlex, armOpen] = value('upperArm', s) || [0, 8];
      const lift = Math.max(0, Math.max(armOpen, Math.abs(armFlex)) - 25);
      const roll = (deg) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), deg * DEG * out);
      const side = armOpen / Math.max(1, armOpen + Math.abs(armFlex));
      turn[`clavicle_${s}`].copy(chest).multiply(roll(lift * 0.12));
      turn[`scapula_${s}`].copy(chest).multiply(roll(lift * 0.34 * (0.4 + 0.6 * side)));
      turn[`upperArm_${s}`].copy(aim(rest[`upperArm_${s}`], limb(s, armFlex, armOpen)));
      const [foreFlex, foreOpen] = value('forearm', s) || [armFlex, armOpen];
      turn[`forearm_${s}`].copy(aim(rest[`forearm_${s}`], limb(s, foreFlex, foreOpen)));
      const twist = value('foreTwist', s);
      if (twist) turn[`forearm_${s}`].multiply(new THREE.Quaternion().setFromAxisAngle(rest[`forearm_${s}`], twist * DEG * out));
      // Cổ tay: góc duỗi so với cẳng tay, quanh trục ngang của bàn tay.
      turn[`hand_${s}`].copy(turn[`forearm_${s}`]).multiply(pitch(value('wrist', s) || 0));
      turn[`shoulderHalf_${s}`].slerpQuaternions(turn[`scapula_${s}`], turn[`upperArm_${s}`], 0.5);
      turn[`elbowHalf_${s}`].slerpQuaternions(turn[`upperArm_${s}`], turn[`forearm_${s}`], 0.5);
      turn[`wristHalf_${s}`].slerpQuaternions(turn[`forearm_${s}`], turn[`hand_${s}`], 0.5);

      // thigh: + là gối đưa ra trước; shank: + là cẳng chân ngả ra trước; foot: + là nhấc gót.
      const inward = (deg) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -deg * DEG * out);
      turn[`thigh_${s}`].copy(inward(value('kneeIn', s) || 0)).multiply(pitch(-(value('thigh', s) || 0)));
      turn[`shank_${s}`].copy(inward(-(value('kneeIn', s) || 0) * 0.9)).multiply(pitch(value('shank', s) || 0));
      turn[`foot_${s}`].copy(pitch(value('foot', s) || 0));
      turn[`toes_${s}`].copy(pitch(value('toes', s) ?? 0));
      turn[`hipHalf_${s}`].slerpQuaternions(pelvis, turn[`thigh_${s}`], 0.5);
      turn[`kneeHalf_${s}`].slerpQuaternions(turn[`thigh_${s}`], turn[`shank_${s}`], 0.5);
      turn[`ankleHalf_${s}`].slerpQuaternions(turn[`shank_${s}`], turn[`foot_${s}`], 0.5);
      turn[`toeHalf_${s}`].slerpQuaternions(turn[`foot_${s}`], turn[`toes_${s}`], 0.5);
    }

    // Vị trí khớp đi từ khung chậu ra ngọn chi.
    const at = {};
    const step = (name, from, bone) => { at[name] = J[name].clone().sub(J[from]).applyQuaternion(turn[bone]).add(at[from]); };
    at.lumbar1 = J.lumbar1.clone();
    step('lumbar2', 'lumbar1', 'lumbar1');
    step('lumbar3', 'lumbar2', 'lumbar2');
    step('thorax', 'lumbar3', 'lumbar3');
    step('neck', 'thorax', 'thorax');
    step('head', 'neck', 'neckHalf');
    for (const s of SIDES) {
      step(`sc_${s}`, 'thorax', 'thorax');
      step(`ac_${s}`, `sc_${s}`, `clavicle_${s}`);
      step(`shoulder_${s}`, `ac_${s}`, `scapula_${s}`);
      step(`elbow_${s}`, `shoulder_${s}`, `upperArm_${s}`);
      step(`wrist_${s}`, `elbow_${s}`, `forearm_${s}`);
      step(`knuckle_${s}`, `wrist_${s}`, `hand_${s}`);
      step(`hip_${s}`, 'lumbar1', 'pelvis');
      step(`knee_${s}`, `hip_${s}`, `thigh_${s}`);
      step(`ankle_${s}`, `knee_${s}`, `shank_${s}`);
      step(`toe_${s}`, `ankle_${s}`, `foot_${s}`);
      step(`heel_${s}`, `ankle_${s}`, `foot_${s}`);
      step(`tiptoe_${s}`, `toe_${s}`, `toes_${s}`);
    }
    const shift = J[root].clone().sub(at[root]);
    shift.y += pose.rise || 0;
    for (const point of Object.values(at)) point.add(shift);
    Object.assign(posed, at);

    const pivot = {
      pelvis: 'lumbar1', lumbar1: 'lumbar1', lumbar2: 'lumbar2', lumbar3: 'lumbar3', thorax: 'thorax', neckHalf: 'neck', head: 'head',
    };
    for (const s of SIDES) {
      Object.assign(pivot, {
        [`clavicle_${s}`]: `sc_${s}`, [`scapula_${s}`]: `ac_${s}`, [`shoulderHalf_${s}`]: `shoulder_${s}`, [`upperArm_${s}`]: `shoulder_${s}`,
        [`elbowHalf_${s}`]: `elbow_${s}`, [`forearm_${s}`]: `elbow_${s}`, [`wristHalf_${s}`]: `wrist_${s}`, [`hand_${s}`]: `wrist_${s}`,
        [`hipHalf_${s}`]: `hip_${s}`, [`thigh_${s}`]: `hip_${s}`, [`kneeHalf_${s}`]: `knee_${s}`, [`shank_${s}`]: `knee_${s}`,
        [`ankleHalf_${s}`]: `ankle_${s}`, [`foot_${s}`]: `ankle_${s}`, [`toeHalf_${s}`]: `toe_${s}`, [`toes_${s}`]: `toe_${s}`,
      });
    }
    const one = new THREE.Vector3(1, 1, 1);
    BONES.forEach((name, i) => {
      const joint = pivot[name];
      const move = at[joint].clone().sub(J[joint].clone().applyQuaternion(turn[name]));
      bones[i].matrixWorld.compose(move, turn[name], one);
    });
    shapeBellies(active, tense);
    placeProps();
    rig.changed();
  }

  // ---------- Vật cầm tay ----------

  const props = [];
  const PAINT = { metal: 0x3f6285, card: 0xd9a066, bag: 0x9a3412, dark: 0x0f3b66 };
  function piece(shape, color, x = 0, y = 0, z = 0) {
    const mesh = new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ color, roughness: 0.6 }));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.layers.enable(SOLID_LAYER);
    return mesh;
  }
  const rod = (radius, length) => new THREE.CylinderGeometry(radius, radius, length, 20).rotateZ(Math.PI / 2);
  // hang: vật treo theo phương thẳng đứng; còn lại xoay theo bàn tay.
  const SHAPES = {
    dumbbell: () => [piece(rod(0.012, 0.15), PAINT.metal), piece(rod(0.042, 0.045), PAINT.dark, 0.085), piece(rod(0.042, 0.045), PAINT.dark, -0.085)],
    bar: () => [piece(new THREE.CylinderGeometry(0.013, 0.016, 0.2, 20).rotateZ(Math.PI / 2), PAINT.dark, 0.01)],
    phone: () => [piece(new THREE.BoxGeometry(0.075, 0.15, 0.009), PAINT.dark, 0, -0.03, 0.012)],
    box: () => [piece(new THREE.BoxGeometry(0.3, 0.24, 0.24), PAINT.card, 0, -0.06), piece(new THREE.BoxGeometry(0.302, 0.03, 0.242), PAINT.bag, 0, 0)],
    bag: () => [piece(new THREE.BoxGeometry(0.1, 0.26, 0.3), PAINT.bag, 0, -0.3), piece(new THREE.TorusGeometry(0.085, 0.008, 10, 28, Math.PI).rotateY(Math.PI / 2).scale(1, 2, 1), PAINT.dark, 0, -0.17)],
  };
  const HANGING = ['box', 'bag'];

  // kind: tên trong SHAPES hoặc null; hands: các tay cầm, cầm chung một thùng thì đặt giữa hai tay.
  function hold(kind, hands = []) {
    for (const { group } of props.splice(0)) {
      group.removeFromParent();
      for (const mesh of group.children) { mesh.geometry.dispose(); mesh.material.dispose(); }
    }
    if (!kind || !hands.length) return;
    for (const at of kind === 'box' ? ['load'] : hands.map((s) => `load_${s}`)) {
      const group = new THREE.Group();
      group.add(...SHAPES[kind]());
      model.add(group);
      props.push({ group, at, bone: HANGING.includes(kind) ? null : `hand_${at.slice(-1)}` });
    }
    if (posed.head) placeProps();
  }

  function placeProps() {
    for (const { group, at, bone } of props) {
      group.position.copy(point(at));
      if (bone) group.quaternion.copy(turn[bone]);
      group.updateMatrixWorld(true);
    }
  }

  // ---------- Điểm neo của mũi tên và vùng dễ đau ----------

  const OFFSET = { back: [0, 0, -1], front: [0, 0, 1], top: [0, 1, 0], side: [1, 0, 0], in: [-1, 0, 0] };
  const boneAt = (name) => {
    const [base, s] = name.split('_');
    const bone = { neck: 'thorax', hip: 'pelvis', knee: 'kneeHalf', elbow: 'upperArm', wrist: 'forearm', shoulder: 'scapula', ac: 'scapula', heel: 'foot', ankle: 'foot', toe: 'foot' }[base] || base;
    return s && bone !== 'pelvis' ? `${bone}_${s}` : bone;
  };
  // spec: tên khớp, 'load_l' (giữa lòng bàn tay), 'load' (giữa hai tay), 'skull',
  // [khớp, khớp, tỉ lệ] hoặc [khớp, hướng, số mét] tính theo khúc xương đang nghiêng.
  function point(spec) {
    if (Array.isArray(spec)) {
      const [from, to, amount] = spec;
      if (!OFFSET[to]) return point(from).clone().lerp(point(to), amount);
      const dir = new THREE.Vector3(...OFFSET[to]);
      if (from.endsWith('_r')) dir.x *= -1;
      if (to !== 'top') dir.applyQuaternion(turn[boneAt(from)]);   // 'top' luôn là phía trên của không gian
      return point(from).clone().addScaledVector(dir, amount);
    }
    if (spec === 'load') return point('load_l').clone().lerp(point('load_r'), 0.5);
    if (spec === 'skull') return new THREE.Vector3(0, 0.09, 0.02).applyQuaternion(turn.head).add(posed.head);
    if (spec.startsWith('load_')) {
      const s = spec.slice(-1);
      const grip = rest[`forearm_${s}`].clone().multiplyScalar(0.02).add(new THREE.Vector3(0, 0, 0.028));
      return grip.applyQuaternion(turn[`hand_${s}`]).add(posed[`knuckle_${s}`]);
    }
    return posed[spec] || J[spec];
  }

  rig.setBones({ skeleton, weigh });

  return {
    set,
    hold,
    point,
    // Chiều dài lúc này so với tư thế giải phẫu (1 = bằng), và các điểm dọc theo thân cơ; null nếu cơ không có trong bellies.
    muscle: measure,
    dispose() {
      hold(null);
      rig.setBones(null);
      skeleton.dispose();
    },
  };
}
