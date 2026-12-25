// Phân tích lực của tab Mô phỏng: diễn động tác trên mô hình (simPose.js), cho thấy từng cơ co ngắn, dài ra hay giữ nguyên,
// nhuộm cơ theo lực tính được (simPhysics.js). Mũi tên lực và điểm dễ đau chỉ vẽ khi người học bật. Giao diện nằm ở simTab.js.
import * as THREE from 'three';
import { createPose } from './simPose.js';
import { DISC_LIMIT_N, fillFrames, forcesOf, poseAt } from './simPhysics.js';

export { DISC_LIMIT_N };
const CURVE_STEPS = 80;
const ARROW_MAX = 0.15;         // mũi tên dài nhất so với cạnh ngắn của khung hình
const ARROW_MIN_PX = 16;
const RISK_RADIUS = 5;
const TAP_PX = 26;              // chạm cách đường giữa của cơ bao xa thì vẫn tính là chọn cơ đó
const NARROW_PX = 480;           // khung hẹp hơn mức này thì nhãn chỉ ghi con số, tên lực đọc ở cột bên theo màu
const MUSCLE_GHOST = 0.08;
const TINT = 0.62;               // nhuộm vừa phải để còn thấy thớ cơ
const TRACK_STEPS = 48;          // số thời điểm đo chiều dài cơ trong một động tác
const STILL = 0.02;              // cơ đổi chiều dài ít hơn 2% trong cả động tác thì coi như giữ nguyên
const SLOW = 0.2;                // chậm hơn mức này so với tốc độ trung bình của chính cơ đó thì coi như đang giữ
const IDLE = 0.08;
const BODY_PAD = 0.05;           // đường đi nằm giữa thân cơ, nên nới khung thêm bề dày của cơ (mét)

// bellies: tên mọi cơ có trong các động tác.
export function createForce({ viewer, colors, height, bellies }) {
  const { rig } = viewer;
  const pose = createPose(rig, bellies);
  const low = new THREE.Color(colors.heatLow);
  const high = new THREE.Color(colors.heatHigh);
  const slack = new THREE.Color(colors.slack);
  const heat = new THREE.Color();
  let motion = null;
  let variant = null;
  let frames = [];
  let input = {};
  let peak = 1;             // lực chính lớn nhất giữa các cách làm, để so sánh độ dài mũi tên
  let now = { pose: {}, cap: '', forces: {} };
  let time = 0;
  let tracks = {};          // cách làm -> chiều dài từng cơ theo thời gian, so với tư thế giải phẫu
  let only = null;          // chỉ nhuộm một nhóm cơ (người học bấm trong danh sách)
  let tinted = [];

  rig.setPosed(true);

  const inputOf = (v) => ({ ...input, height, ...v.input });
  const at = (v, list, t) => {
    const { pose: angles, cap } = poseAt(list, t);
    return { pose: angles, cap, forces: forcesOf(motion.model, angles, inputOf(v)) };
  };
  const curveOf = (v) => {
    const list = fillFrames(v.frames, v.base);
    return Array.from({ length: CURVE_STEPS + 1 }, (_, i) => at(v, list, i / CURVE_STEPS).forces[motion.main] || 0);
  };

  function clearTint() {
    for (const key of tinted) rig.stain(key, heat.setRGB(0, 0, 0), 0);
    tinted = [];
  }

  const isPassive = (muscle) => muscle.level === 0;
  // 0..1: cơ đang kéo mạnh tới đâu. Cơ đối kháng coi như thả lỏng.
  const pullOf = (muscle, effort) => (isPassive(muscle) ? 0 : muscle.level * effort);
  const effortNow = () => (motion.model === 'none' ? 1 : (now.forces[motion.main] || 0) / peak);

  function paintMuscles() {
    clearTint();
    const effort = effortNow();
    motion.muscles.forEach((muscle, i) => {
      const quiet = only !== null && only !== i;
      heat.copy(slack);
      if (!isPassive(muscle)) heat.lerpColors(low, high, quiet ? 0 : 0.1 + 0.9 * pullOf(muscle, effort));
      for (const key of muscle.keys) {
        rig.stain(key, heat, isPassive(muscle) ? 0.8 : TINT);
        tinted.push(key);
      }
    });
  }

  // Cơ không được chọn lùi thành lớp mờ, để thấy rõ một cơ đang cử động ra sao.
  function showMuscles() {
    const picked = only === null ? null : motion.muscles[only].keys;
    const rest = picked ? motion.muscles.flatMap((muscle, i) => (i === only ? [] : muscle.keys)) : [];
    viewer.show({
      solid: ['skeleton'], ghost: { muscles: MUSCLE_GHOST }, extra: picked || motion.muscles.flatMap((muscle) => muscle.keys),
      faint: new Map(rest.map((key) => [key, 0.22])),
    });
  }

  // ---------- Cơ co ngắn hay dài ra ----------

  // track: cơ khác cùng chiều co giãn, dùng khi đường đi của chính cơ đó trên mô hình quá ngắn để đo cho đúng.
  const main = (muscle) => muscle.keys.filter((key) => !key.endsWith('_r'));   // hai bên làm như nhau, đo một bên là đủ
  const lengthOf = (muscle) => {
    const list = (muscle.track || main(muscle)).map((key) => pose.muscle(key)).filter(Boolean);
    return list.length ? list.reduce((sum, belly) => sum + belly.ratio, 0) / list.length : 1;
  };
  function trackOf(v) {
    if (tracks[v.id]) return tracks[v.id];
    const list = fillFrames(v.frames, v.base);
    const rows = motion.muscles.map(() => []);
    for (let i = 0; i <= TRACK_STEPS; i += 1) {
      pose.set(poseAt(list, i / TRACK_STEPS).pose, v.root || motion.root);
      motion.muscles.forEach((muscle, m) => rows[m].push(lengthOf(muscle)));
    }
    tracks[v.id] = rows.map((values) => {
      const travel = values.reduce((sum, value, i) => (i ? sum + Math.abs(value - values[i - 1]) : 0), 0);
      return { values, short: Math.min(...values), long: Math.max(...values), travel };
    });
    return tracks[v.id];
  }

  // Từng cơ lúc này: change 'shorter' | 'longer' | 'same'; idle: gần như không kéo; length 0..1 so với lúc dài nhất của động tác.
  function muscleStates() {
    const effort = effortNow();
    return trackOf(variant).map(({ values, short, long, travel }, i) => {
      const at = time * TRACK_STEPS;
      const near = (x) => { const k = Math.min(TRACK_STEPS - 1, Math.max(0, Math.floor(x))); return values[k] + (values[k + 1] - values[k]) * Math.min(1, Math.max(0, x - k)); };
      const before = Math.max(0, at - 2);
      const after = Math.min(TRACK_STEPS, at + 2);
      const speed = ((near(after) - near(before)) / (after - before)) * TRACK_STEPS;
      const muscle = motion.muscles[i];
      // steady: đường đi trên mô hình không phản ánh đúng cơ này (cơ qua hai khớp, cơ giữ vững), nên không nói co hay giãn.
      const steady = Array.isArray(muscle.steady) ? muscle.steady.includes(variant.id) : muscle.steady;
      const still = steady || long - short < STILL * long || Math.abs(speed) < SLOW * travel;
      const pull = pullOf(muscle, effort);
      return { change: still ? 'same' : speed < 0 ? 'shorter' : 'longer', passive: isPassive(muscle), tendon: Boolean(muscle.tendon), idle: !isPassive(muscle) && effort < IDLE, pull, length: near(at) / long };
    });
  }

  function setMotion(nextMotion, variantId, nextInput) {
    motion = nextMotion;
    only = null;
    tracks = {};
    showMuscles();
    setInput(nextInput);
    setVariant(variantId);
  }

  function setVariant(id) {
    variant = motion.variants.find((v) => v.id === id) || motion.variants[0];
    frames = fillFrames(variant.frames, variant.base);
    const bagSide = variant.input?.side;
    pose.hold(motion.prop && (input.load ?? 1) > 0 ? motion.prop : null, motion.hands || (bagSide ? [bagSide > 0 ? 'r' : 'l'] : []));
  }

  function setInput(next) {
    const held = (input.load ?? 1) > 0;
    input = next;
    peak = Math.max(1, ...motion.variants.flatMap(curveOf));
    if (variant && held !== (input.load ?? 1) > 0) setVariant(variant.id);
  }

  function setTime(t) {
    time = t;
    now = at(variant, frames, t);
    const effort = effortNow();
    const active = motion.muscles.flatMap((muscle) => muscle.keys);
    const pull = new Map(motion.muscles.flatMap((muscle) => muscle.keys.map((key) => [key, pullOf(muscle, effort)])));
    pose.set(now.pose, variant.root || motion.root, active, (key) => pull.get(key));
    paintMuscles();
    return now;
  }

  // Khung nhìn bao các cơ đang làm việc ở vài thời điểm, để cơ hiện to mà không ra khỏi khung khi cử động.
  // index: chỉ bao một nhóm cơ.
  function box(index = null) {
    const area = new THREE.Box3();
    const muscles = index === null ? motion.muscles : [motion.muscles[index]];
    for (const v of index === null ? motion.variants : [variant]) {
      const list = fillFrames(v.frames, v.base);
      for (const t of [0, 0.25, 0.5, 0.75]) {
        pose.set(poseAt(list, t).pose, v.root || motion.root);
        for (const muscle of muscles) for (const key of muscle.keys) for (const point of pose.muscle(key)?.points || []) area.expandByPoint(point);
        if (index === null) for (const name of motion.frame) area.expandByPoint(pose.point(name));
      }
    }
    setTime(time);
    return area.expandByScalar(BODY_PAD);
  }

  // Chỗ gắn tên cơ: điểm giữa bụng cơ của bên trái, theo px trên khung hình.
  function anchorOf(muscle) {
    const points = pose.muscle(main(muscle)[0])?.points;
    return points ? viewer.toScreen(points[Math.floor(points.length / 2)]) : null;
  }

  // Nhóm cơ nằm gần chỗ chạm nhất, -1 nếu chạm ra ngoài.
  function muscleAt(x, y) {
    let best = -1;
    let gap = TAP_PX;
    motion.muscles.forEach((muscle, i) => {
      for (const key of muscle.keys) {
        const line = (pose.muscle(key)?.points || []).map((point) => viewer.toScreen(point));
        for (const spot of line) {
          const far = Math.hypot(spot.x - x, spot.y - y);
          if (far < gap) { gap = far; best = i; }
        }
      }
    });
    return best;
  }

  // ---------- Vẽ mũi tên và vùng dễ đau ----------

  const DIRS = { down: [0, -1, 0], up: [0, 1, 0] };
  function arrowLine(arrow, reach) {
    const force = arrow.force ? now.forces[arrow.force] || 0 : (arrow.size || 0.2) * peak;
    const length = Math.min(1, force / peak);
    if (arrow.from) {
      const tail = pose.point(arrow.from);
      return { tail, dir: pose.point(arrow.to).clone().sub(tail).normalize(), length, force, fromTail: true };
    }
    const spot = pose.point(arrow.at);
    let dir;
    if (arrow.dir === 'spine') dir = (arrow.at === 'neck' ? pose.point('neck').clone().sub(pose.point('head')) : pose.point('lumbar1').clone().sub(pose.point('lumbar3'))).normalize();
    else if (DIRS[arrow.dir]) dir = new THREE.Vector3(...DIRS[arrow.dir]);
    else dir = pose.point([arrow.at, arrow.dir, 1]).clone().sub(spot).normalize();
    return { tail: spot, dir, length, force, fromTail: arrow.kind === 'load' && arrow.dir === 'down', reach };
  }

  function drawArrow(ctx, from, to, color) {
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    const head = 8;
    const neck = { x: to.x - Math.cos(angle) * head * 0.8, y: to.y - Math.sin(angle) * head * 0.8 };
    const wing = (side) => [to.x - Math.cos(angle + side) * head, to.y - Math.sin(angle + side) * head];
    const shape = () => {
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(neck.x, neck.y);
    };
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = colors.paper;
    ctx.lineWidth = 4.5;
    shape();
    ctx.stroke();
    const tip = new Path2D();
    tip.moveTo(to.x, to.y);
    tip.lineTo(...wing(0.46));
    tip.lineTo(...wing(-0.46));
    tip.closePath();
    ctx.lineWidth = 2;
    ctx.stroke(tip);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    shape();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fill(tip);
  }

  // arrows: có vẽ mũi tên lực không; risk: vùng dễ đau đang chọn trong danh sách (-1 = không vẽ); pulse 0..1: nhịp của vòng
  // quanh vùng đó. Trả về các nhãn chữ và chỗ nhãn không được đè lên.
  function draw(ctx, w, h, { arrows, risk, pulse, format }) {
    const longest = Math.min(w, h) * ARROW_MAX;
    const labels = [];
    const blocks = [];
    for (const arrow of arrows ? motion.arrows : []) {
      const line = arrowLine(arrow);
      if (arrow.force && line.force < 1) continue;
      const base = viewer.toScreen(line.tail);
      const aim = viewer.toScreen(line.tail.clone().addScaledVector(line.dir, 0.1));
      const span = Math.hypot(aim.x - base.x, aim.y - base.y) || 1;
      const size = Math.max(ARROW_MIN_PX, line.length * longest);
      const step = { x: ((aim.x - base.x) / span) * size, y: ((aim.y - base.y) / span) * size };
      const from = line.fromTail ? base : { x: base.x - step.x, y: base.y - step.y };
      const to = line.fromTail ? { x: base.x + step.x, y: base.y + step.y } : base;
      drawArrow(ctx, from, to, colors[arrow.kind]);
      if (arrow.label) labels.push({ text: !arrow.force ? arrow.label : w < NARROW_PX ? format(line.force) : `${arrow.label} ${format(line.force)}`, spot: line.fromTail ? to : from, away: Math.sign(step.x) * (line.fromTail ? 1 : -1), color: colors[arrow.kind] });
    }
    if (motion.risks[risk]) {
      const spot = viewer.toScreen(pose.point(motion.risks[risk].at));
      ctx.lineWidth = 2;
      ctx.strokeStyle = colors.risk;
      ctx.globalAlpha = 1 - pulse;
      ctx.beginPath();
      ctx.arc(spot.x, spot.y, RISK_RADIUS + 3 + 11 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = colors.risk;
      ctx.strokeStyle = colors.paper;
      ctx.beginPath();
      ctx.arc(spot.x, spot.y, RISK_RADIUS, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      labels.push({ text: motion.risks[risk].name, spot, away: 1, color: colors.risk });
      blocks.push({ ...spot, r: RISK_RADIUS + 3 });
    }
    return { labels, blocks };
  }

  return {
    setMotion, setVariant, setInput, setTime, box, draw, muscleStates, muscleAt,
    midline: () => viewer.toScreen(pose.point('lumbar1')).x,
    // Các chỗ tên cơ không được đè lên: tay, chân và vật đang cầm, theo px trên khung hình.
    limbSpots: () => ['l', 'r'].flatMap((s) => {
      const joints = ['elbow', 'wrist', 'knuckle'].map((name) => pose.point(`${name}_${s}`));
      const leg = ['hip', 'knee', 'ankle'].map((name) => pose.point(`${name}_${s}`));
      const between = (list) => list.flatMap((point, i) => (i ? [0.25, 0.5, 0.75, 1].map((part) => list[i - 1].clone().lerp(point, part)) : [point]));
      const line = [...between(joints), ...between(leg)].map((point) => ({ ...viewer.toScreen(point), r: 14 }));
      return motion.prop ? [...line, { ...viewer.toScreen(pose.point(`load_${s}`)), r: 28 }] : line;
    }),
    muscleSpot: (index) => anchorOf(motion.muscles[index]),
    curves: () => motion.variants.map((v) => ({ id: v.id, name: v.name, values: curveOf(v) })),
    focusMuscle(index) {
      only = only === index ? null : index;
      showMuscles();
      return only;
    },
    dispose() {
      clearTint();
      pose.dispose();
      rig.setLive(false);
      rig.setPosed(false);
      rig.changed();
    },
  };
}
