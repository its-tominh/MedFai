// Phân tích lực của tab Mô phỏng: diễn động tác trên mô hình (simPose.js), tính lực theo từng tư thế (simPhysics.js),
// nhuộm các cơ đang làm việc và vẽ mũi tên lực lên canvas 2D. Giao diện nằm ở simTab.js.
import * as THREE from 'three';
import { createPose } from './simPose.js';
import { DISC_LIMIT_N, fillFrames, forcesOf, poseAt } from './simPhysics.js';

export { DISC_LIMIT_N };
const CURVE_STEPS = 80;
const ARROW_MAX = 0.24;         // mũi tên dài nhất so với cạnh ngắn của khung hình
const ARROW_MIN_PX = 20;
const RISK_RADIUS = 13;
const RISK_HIT_PX = 24;
const NARROW_PX = 480;           // khung hẹp hơn mức này thì nhãn chỉ ghi con số, tên lực đọc ở cột bên theo màu
const MUSCLE_GHOST = 0.1;

export function createForce({ viewer, colors, height }) {
  const { rig } = viewer;
  const pose = createPose(rig);
  const low = new THREE.Color(colors.heatLow);
  const high = new THREE.Color(colors.heatHigh);
  let motion = null;
  let variant = null;
  let frames = [];
  let input = {};
  let peak = 1;             // lực chính lớn nhất giữa các cách làm, để so sánh độ dài mũi tên
  let now = { pose: {}, cap: '', forces: {} };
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
    for (const part of tinted) part.tint.value.set(0, 0, 0, 0);
    tinted = [];
  }

  function paintMuscles(effort) {
    clearTint();
    motion.muscles.forEach((muscle, i) => {
      const quiet = only !== null && only !== i;
      const heat = low.clone().lerp(high, quiet ? 0 : muscle.level * (0.25 + 0.75 * effort));
      for (const key of muscle.keys) {
        const part = rig.parts.get(key);
        if (!part) continue;
        part.tint.value.set(heat.r, heat.g, heat.b, quiet ? 0.75 : 0.92);
        tinted.push(part);
      }
    });
  }

  function setMotion(nextMotion, variantId, nextInput) {
    motion = nextMotion;
    only = null;
    viewer.show({ solid: ['skeleton'], ghost: { muscles: MUSCLE_GHOST }, extra: motion.muscles.flatMap((muscle) => muscle.keys) });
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
    now = at(variant, frames, t);
    pose.set(now.pose, variant.root || motion.root);
    paintMuscles(motion.model === 'none' ? 1 : (now.forces[motion.main] || 0) / peak);
    return now;
  }

  // Khung nhìn bao các khớp chính ở vài thời điểm, để mô hình không ra khỏi khung khi cử động.
  function box() {
    const area = new THREE.Box3();
    for (const v of motion.variants) {
      const list = fillFrames(v.frames, v.base);
      for (const t of [0, 0.3, 0.5]) {
        pose.set(at(v, list, t).pose, v.root || motion.root);
        for (const name of motion.frame) area.expandByPoint(pose.point(name));
      }
    }
    pose.set(now.pose, variant.root || motion.root);
    return area;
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
    const head = 13;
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
    ctx.lineWidth = 9;
    shape();
    ctx.stroke();
    const tip = new Path2D();
    tip.moveTo(to.x, to.y);
    tip.lineTo(...wing(0.46));
    tip.lineTo(...wing(-0.46));
    tip.closePath();
    ctx.lineWidth = 4;
    ctx.stroke(tip);
    ctx.strokeStyle = color;
    ctx.lineWidth = 5;
    shape();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fill(tip);
  }

  let riskSpots = [];
  // labels: gọi drawLabel(văn bản, điểm, màu) cho từng mũi tên; pulse 0..1: nhịp của vòng quanh vùng dễ đau.
  function draw(ctx, w, h, { pulse, activeRisk, format, drawLabel }) {
    const longest = Math.min(w, h) * ARROW_MAX;
    const labels = [];
    for (const arrow of motion.arrows) {
      const line = arrowLine(arrow);
      if (arrow.force && line.force < 1) continue;
      const base = viewer.toScreen(line.tail);
      const aim = viewer.toScreen(line.tail.clone().addScaledVector(line.dir, 0.1));
      const span = Math.hypot(aim.x - base.x, aim.y - base.y) || 1;
      const size = Math.max(ARROW_MIN_PX, line.length * longest);
      const step = { x: ((aim.x - base.x) / span) * size, y: ((aim.y - base.y) / span) * size };
      // Mũi tên ép vào khớp dừng trước số khoanh tròn đặt ngay tại khớp đó.
      const stop = { x: base.x - (step.x / size) * (RISK_RADIUS + 5), y: base.y - (step.y / size) * (RISK_RADIUS + 5) };
      const from = line.fromTail ? base : { x: stop.x - step.x, y: stop.y - step.y };
      const to = line.fromTail ? { x: base.x + step.x, y: base.y + step.y } : stop;
      drawArrow(ctx, from, to, colors[arrow.kind]);
      if (arrow.label) labels.push({ text: !arrow.force ? arrow.label : w < NARROW_PX ? format(line.force) : `${arrow.label} ${format(line.force)}`, spot: line.fromTail ? to : from, away: Math.sign(step.x) * (line.fromTail ? 1 : -1), color: colors[arrow.kind] });
    }

    riskSpots = motion.risks.map((risk) => viewer.toScreen(pose.point(risk.at)));
    // Hai vùng nằm sát nhau trên màn hình thì đẩy số sau ra xa để vẫn đọc và bấm được.
    riskSpots.forEach((spot, i) => {
      for (const other of riskSpots.slice(0, i)) {
        const gap = Math.hypot(spot.x - other.x, spot.y - other.y);
        if (gap < RISK_RADIUS * 2.2) {
          const angle = gap > 1 ? Math.atan2(spot.y - other.y, spot.x - other.x) : Math.PI / 2;
          spot.x = other.x + Math.cos(angle) * RISK_RADIUS * 2.2;
          spot.y = other.y + Math.sin(angle) * RISK_RADIUS * 2.2;
        }
      }
    });
    riskSpots.forEach((spot, i) => {
      const on = i === activeRisk;
      ctx.lineWidth = 2;
      ctx.strokeStyle = colors.risk;
      ctx.globalAlpha = 1 - pulse;
      ctx.beginPath();
      ctx.arc(spot.x, spot.y, RISK_RADIUS + 12 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = on ? colors.risk : colors.riskSoft;
      ctx.beginPath();
      ctx.arc(spot.x, spot.y, RISK_RADIUS, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = on ? colors.riskSoft : colors.risk;
      ctx.font = `800 14px ${colors.font}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), spot.x, spot.y + 0.5);
    });
    drawLabel(labels, riskSpots);
  }

  return {
    setMotion, setVariant, setInput, setTime, box, draw,
    curves: () => motion.variants.map((v) => ({ id: v.id, name: v.name, values: curveOf(v) })),
    focusMuscle(index) { only = only === index ? null : index; return only; },
    riskAt: (x, y) => riskSpots.findIndex((spot) => Math.hypot(spot.x - x, spot.y - y) < RISK_HIT_PX),
    dispose() {
      clearTint();
      pose.dispose();
      rig.setLive(false);
      rig.setPosed(false);
      rig.changed();
    },
  };
}
