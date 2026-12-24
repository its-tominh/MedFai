// Quả tim đang đập của tab Mô phỏng. Dựng một bản sao các lưới tim, tính sẵn vài dáng (morph target) rồi chỉ đổi tỉ lệ
// trộn mỗi khung hình. Chỗ của trục, vòng van, lá van đều đo từ chính các lưới, nên dùng được cho mọi mô hình.
import * as THREE from 'three';
import { CYCLE_SECONDS, heartAt } from './simHeartCycle.js';

const DESCENT_M = 0.013;         // mặt van nhĩ thất hạ về phía mỏm tim (MAPSE bình thường 12 đến 17 mm)
const ABOVE_M = 0.045;           // trên mặt van, chuyển động tắt dần trong khoảng này
const SQUEEZE = { lv: 0.34, rv: 0.3 };   // lòng thất co lại bao nhiêu phần về trục của nó khi bóp hết
const EPICARDIUM = 0.07;         // mặt ngoài tim chỉ co nhẹ, nên thành thất dày lên
const ATRIUM = 0.13;
const LEAFLET_OPEN = THREE.MathUtils.degToRad(68);
const CUSP_LEFT = 0.12;          // lá van bán nguyệt ép sát thành khi mở, còn chừa lại chừng này
const SHEET_M = 0.004;           // dày hơn mức này tính từ mặt vòng van là dây chằng, không phải lá van
const MIN_PIECE = 30;            // mảnh vụn ít đỉnh hơn thì bỏ
const WALLS = ['ventricle_wall', 'left_atrium', 'right_atrium', 'ascending_aorta', 'pulmonary_trunk'];
const INLETS = { mitral_valve: ['la', 'lv'], tricuspid_valve: ['ra', 'rv'] };
const OUTLETS = { aortic_valve: 'lv', pulmonary_valve: 'rv' };
const SOLID_VIEW = ['circumflex_artery', 'anterior_interventricular_artery', 'right_coronary_artery'];

const { clamp, smoothstep, lerp } = THREE.MathUtils;

// Các mảnh liền nhau của một lưới: mỗi lá van là một mảnh.
function piecesOf(points, index) {
  const ids = new Map();
  const of = points.map((p) => {
    const key = `${p.x.toFixed(5)} ${p.y.toFixed(5)} ${p.z.toFixed(5)}`;
    if (!ids.has(key)) ids.set(key, ids.size);
    return ids.get(key);
  });
  const up = [...ids.values()];
  const find = (x) => {
    while (up[x] !== x) x = up[x] = up[up[x]];
    return x;
  };
  for (let t = 0; t < index.length; t += 3) {
    up[find(of[index[t]])] = find(of[index[t + 1]]);
    up[find(of[index[t + 1]])] = find(of[index[t + 2]]);
  }
  const pieces = new Map();
  points.forEach((_, i) => {
    const root = find(of[i]);
    if (!pieces.has(root)) pieces.set(root, []);
    pieces.get(root).push(i);
  });
  return [...pieces.values()].filter((piece) => piece.length >= MIN_PIECE);
}

// Điểm gần nhất trên đường gấp khúc line.
const near = new THREE.Vector3();
function closestOn(line, p, out) {
  let best = Infinity;
  for (let i = 1; i < line.length; i += 1) {
    new THREE.Line3(line[i - 1], line[i]).closestPointToPoint(p, true, near);
    const d = near.distanceToSquared(p);
    if (d < best) {
      best = d;
      out.copy(near);
    }
  }
  return Math.sqrt(best);
}

export function createHeart({ rig, points, colors }) {
  const shift = rig.model.children[0].position;
  const at = Object.fromEntries(Object.entries(points).map(([key, p]) => [key, new THREE.Vector3(...p).add(shift)]));
  const group = new THREE.Group();
  const source = new Map();      // khóa bộ phận -> { points, normals, index, scale, color }
  const meshes = new Map();      // khóa -> lưới đang đập
  const valves = {};             // khóa van -> { center, axis, radius }

  for (const key of [...WALLS, ...Object.keys(INLETS), ...Object.keys(OUTLETS), ...SOLID_VIEW]) {
    const mesh = rig.parts.get(key)?.meshes[0];
    if (!mesh) continue;
    const { attributes: { position, normal, color }, index, userData: { far } } = mesh.geometry;
    const home = mesh.userData.home.clone().add(shift);
    const scale = mesh.userData.homeScale;
    const at3 = (i) => new THREE.Vector3().fromBufferAttribute(position, i).multiplyScalar(scale).add(home);
    source.set(key, {
      key, scale, home, color,
      points: Array.from({ length: position.count }, (_, i) => at3(i)),
      normals: Array.from({ length: position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(normal, i).normalize()),
      index: Array.from(index.array.subarray(0, far || index.count)),
    });
  }

  // ---------- Đo van ----------

  // Mặt phẳng vòng van nhĩ thất: trung bình có trọng số của các tam giác quay về phía nhĩ.
  function measureInlet(key) {
    const { points: p, index } = source.get(key);
    const [from, to] = INLETS[key];
    const down = at[to].clone().sub(at[from]).normalize();
    const axis = new THREE.Vector3();
    const center = new THREE.Vector3();
    const n = new THREE.Vector3();
    const e = new THREE.Vector3();
    let total = 0;
    for (let t = 0; t < index.length; t += 3) {
      const [a, b, c] = [p[index[t]], p[index[t + 1]], p[index[t + 2]]];
      n.subVectors(b, a).cross(e.subVectors(c, a));
      const area = n.length();
      if (n.dot(down) > -0.6 * area) continue;
      axis.sub(n);
      center.addScaledVector(a, area).addScaledVector(b, area).addScaledVector(c, area);
      total += area * 3;
    }
    center.divideScalar(total);
    axis.normalize();
    let radius = 0;
    for (const q of p) if (Math.abs(e.subVectors(q, center).dot(axis)) < SHEET_M) radius = Math.max(radius, e.length());
    valves[key] = { center, axis, radius };
  }

  // Van bán nguyệt có ba túi: trục vuông góc với mặt phẳng qua tâm ba túi.
  function measureOutlet(key) {
    const { points: p, index } = source.get(key);
    const middle = (list) => list.reduce((sum, i) => sum.add(p[i]), new THREE.Vector3()).divideScalar(list.length);
    const cusps = piecesOf(p, index).sort((a, b) => b.length - a.length).slice(0, 3);
    const [a, b, c] = cusps.map(middle);
    const center = a.clone().add(b).add(c).divideScalar(3);
    const axis = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    if (axis.dot(center.clone().sub(at[OUTLETS[key]])) < 0) axis.negate();
    let radius = 0;
    for (const q of p) radius = Math.max(radius, q.clone().sub(center).projectOnPlane(axis).length());
    valves[key] = { center, axis, radius, cusps };
  }
  Object.keys(INLETS).forEach(measureInlet);
  Object.keys(OUTLETS).forEach(measureOutlet);

  // ---------- Chuyển động của khối cơ ----------

  const mitral = valves.mitral_valve;
  const tricuspid = valves.tricuspid_valve;
  const longAxis = mitral.center.clone().sub(at.apex);
  const length = longAxis.length();
  longAxis.normalize();
  const spines = {
    lv: [mitral.center.clone().lerp(at.apex, 0.1), at.lv.clone(), mitral.center.clone().lerp(at.apex, 0.78)],
    rv: [tricuspid.center.clone().lerp(at.rv, 0.3), at.rv.clone(), valves.pulmonary_valve.center.clone().addScaledVector(valves.pulmonary_valve.axis, -0.012)],
  };

  // Mặt van hạ về mỏm tim: mỏm đứng yên, đáy đi nhiều nhất, phía trên tắt dần.
  function descend(p, out) {
    const high = out.copy(p).sub(at.apex).dot(longAxis);
    const move = high < length ? smoothstep(high / length, 0, 1) : 1 - smoothstep(high - length, 0.008, ABOVE_M);
    return out.copy(longAxis).multiplyScalar(-DESCENT_M * move);
  }

  // Khoảng cách tới bờ vòng van gần nhất: quanh đó mô xơ không co.
  const toRing = (p) => Math.min(...Object.values(valves).map((v) => p.distanceTo(v.center) - v.radius));

  // Mức thuộc về mặt trong của từng thất, 0..1, làm trơn trên lưới để vành miệng van không bị gấp.
  function insideOf({ points: p, normals, index }) {
    const inside = { lv: new Float32Array(p.length), rv: new Float32Array(p.length) };
    const to = new THREE.Vector3();
    p.forEach((q, i) => {
      const facing = {};
      for (const id of ['lv', 'rv']) {
        const far = closestOn(spines[id], q, to);
        facing[id] = far < 0.045 ? to.sub(q).normalize().dot(normals[i]) - far * 6 : -1;
      }
      const id = facing.lv > facing.rv ? 'lv' : 'rv';
      if (facing[id] > 0) inside[id][i] = 1;
    });
    const sum = new Float32Array(p.length);
    const count = new Float32Array(p.length);
    // Đỉnh trùng chỗ nhưng khác pháp tuyến phải đi cùng nhau, nếu không lưới sẽ hở.
    const twin = new Map();
    const lead = p.map((q, i) => {
      const key = `${q.x.toFixed(5)} ${q.y.toFixed(5)} ${q.z.toFixed(5)}`;
      if (!twin.has(key)) twin.set(key, i);
      return twin.get(key);
    });
    for (const weight of [inside.lv, inside.rv]) {
      for (let round = 0; round < 3; round += 1) {
        sum.fill(0);
        count.fill(0);
        for (let t = 0; t < index.length; t += 3) {
          const total = weight[index[t]] + weight[index[t + 1]] + weight[index[t + 2]];
          for (let k = 0; k < 3; k += 1) {
            sum[lead[index[t + k]]] += total;
            count[lead[index[t + k]]] += 3;
          }
        }
        for (let i = 0; i < weight.length; i += 1) weight[i] = count[lead[i]] ? sum[lead[i]] / count[lead[i]] : weight[i];
      }
    }
    return inside;
  }

  const aim = new THREE.Vector3();
  function squeezed(p, inside, i, out) {
    descend(p, out);
    const free = smoothstep(toRing(p), 0.001, 0.016);
    const left = inside.lv[i] * free;
    const right = inside.rv[i] * free;
    for (const [id, weight] of [['lv', left], ['rv', right]]) {
      if (!weight) continue;
      closestOn(spines[id], p, aim);
      out.addScaledVector(aim.sub(p), SQUEEZE[id] * weight);
    }
    const outer = Math.max(0, 1 - inside.lv[i] - inside.rv[i]) * free;
    if (outer) {
      // Co quanh trục dài của cả hai thất.
      aim.copy(at.apex).lerp(mitral.center.clone().lerp(tricuspid.center, 0.4), clamp(p.clone().sub(at.apex).dot(longAxis) / length, 0, 1));
      const base = 1 - smoothstep(p.clone().sub(at.apex).dot(longAxis) / length, 0.75, 1.05);
      out.addScaledVector(aim.sub(p), EPICARDIUM * outer * base);
    }
    return out;
  }

  // ---------- Dáng mở của van ----------

  // Lá van gập quanh bờ vòng van; dây chằng nối từ mép lá xuống cơ nhú nên đầu dưới đứng yên.
  function openLeaflets(key, angle) {
    const { points: p, index } = source.get(key);
    const { center, axis } = valves[key];
    const moves = p.map(() => new THREE.Vector3());
    const pieces = piecesOf(p, index);
    for (const piece of pieces) {
      const rel = piece.map((i) => p[i].clone().sub(center));
      const sheet = rel.filter((q) => q.dot(axis) < SHEET_M);
      const out = sheet.reduce((sum, q) => sum.add(q), new THREE.Vector3()).projectOnPlane(axis).normalize();
      const side = axis.clone().cross(out);
      // Bờ vòng van tại từng vị trí dọc theo lá.
      const bins = 14;
      const across = sheet.map((q) => q.dot(side));
      const low = Math.min(...across);
      const wide = Math.max(...across) - low;
      const rim = new Array(bins + 1).fill(null);
      sheet.forEach((q, i) => {
        const b = Math.round(((across[i] - low) / wide) * bins);
        if (!rim[b] || q.dot(out) > rim[b].u) rim[b] = { u: q.dot(out), z: q.dot(axis) };
      });
      for (let b = 0; b <= bins; b += 1) rim[b] ??= rim[b - 1] || rim.find(Boolean);
      const rimAt = (w, what) => {
        const b = clamp(((w - low) / wide) * bins, 0, bins - 1e-4);
        return lerp(rim[Math.floor(b)][what], rim[Math.floor(b) + 1][what], b % 1);
      };
      const deep = Math.max(...rel.map((q) => q.dot(axis)));
      piece.forEach((i, j) => {
        const q = rel[j];
        const u = q.dot(out);
        const z = q.dot(axis);
        const w = q.dot(side);
        const d = Math.max(0, rimAt(w, 'u') - u);
        const flat = Math.min(z, SHEET_M) - rimAt(w, 'z');
        // Sát bờ vòng van lá van uốn dần chứ không gãy góc, nên không đâm ra ngoài thành tim.
        const bend = angle * smoothstep(d, 0, SHEET_M);
        const inward = d * Math.cos(bend) - flat * Math.sin(bend);
        const depth = d * Math.sin(bend) + flat * Math.cos(bend);
        const keep = z > SHEET_M ? 1 - (z - SHEET_M) / Math.max(0.001, deep - SHEET_M) : 1;
        moves[i].addScaledVector(out, (d - inward) * keep).addScaledVector(axis, (depth - flat) * keep);
      });
    }
    return moves;
  }

  // Túi van bán nguyệt xẹp ra sát thành mạch.
  function openCusps(key) {
    const { points: p } = source.get(key);
    const { center, axis, radius, cusps } = valves[key];
    const moves = p.map(() => new THREE.Vector3());
    // Thành mạch không tròn hẳn: đo bán kính ngoài theo từng hướng.
    const ahead = new THREE.Vector3(1, 0, 0).projectOnPlane(axis).normalize();
    const beside = axis.clone().cross(ahead);
    const sectors = 24;
    const edge = new Array(sectors).fill(0);
    const sectorOf = (q) => ((Math.atan2(q.dot(beside), q.dot(ahead)) / (2 * Math.PI) + 1) * sectors) % sectors;
    for (const i of cusps.flat()) {
      const q = p[i].clone().sub(center).projectOnPlane(axis);
      const b = Math.round(sectorOf(q)) % sectors;
      edge[b] = Math.max(edge[b], q.length());
    }
    const edgeAt = (q) => {
      const b = sectorOf(q);
      return lerp(edge[Math.floor(b)], edge[(Math.floor(b) + 1) % sectors], b % 1);
    };
    for (const cusp of cusps) {
      const out = cusp.reduce((sum, i) => sum.add(p[i]), new THREE.Vector3()).divideScalar(cusp.length).sub(center).projectOnPlane(axis).normalize();
      const side = axis.clone().cross(out);
      for (const i of cusp) {
        const q = p[i].clone().sub(center);
        const z = q.dot(axis);
        q.addScaledVector(axis, -z);
        const r = q.length();
        // Bờ tự do chạy từ mép túi vào tâm van; khi mở nó trải dọc thành mạch, tâm van thành giữa cung.
        const turn = Math.atan2(q.dot(side), q.dot(out)) * Math.min(1, r / (radius * 0.8));
        const spot = out.clone().multiplyScalar(Math.cos(turn)).addScaledVector(side, Math.sin(turn));
        moves[i].copy(spot).multiplyScalar(lerp(edgeAt(spot) * 0.95, Math.min(r, edgeAt(spot)), CUSP_LEFT)).sub(q);
      }
    }
    return moves;
  }

  // ---------- Dựng lưới ----------

  function add(key, targets, spin = false) {
    const { points: p, normals, index, scale, home, color } = source.get(key);
    const geometry = new THREE.BufferGeometry();
    const flat = (list, k = 1) => new THREE.Float32BufferAttribute(list.flatMap((q) => [q.x * k, q.y * k, q.z * k]), 3);
    geometry.setAttribute('position', flat(p.map((q) => q.clone().sub(home)), 1 / scale));
    geometry.setAttribute('normal', flat(normals));
    if (color) geometry.setAttribute('color', color);
    geometry.setIndex(index);
    geometry.morphTargetsRelative = true;
    geometry.morphAttributes.position = targets.map((moves) => flat(moves, 1 / scale));
    if (spin) {
      // Lá van xoay nhiều nên pháp tuyến cũng phải đổi theo.
      geometry.morphAttributes.normal = targets.map((moves) => {
        const posed = new THREE.BufferGeometry();
        posed.setAttribute('position', flat(p.map((q, i) => q.clone().add(moves[i]))));
        posed.setIndex(index);
        posed.computeVertexNormals();
        const fresh = posed.attributes.normal;
        posed.dispose();
        return flat(normals.map((n, i) => new THREE.Vector3().fromBufferAttribute(fresh, i).sub(n)));
      });
    }
    const mesh = new THREE.Mesh(geometry);
    mesh.position.copy(home);
    mesh.scale.setScalar(scale);
    mesh.raycast = () => {};
    mesh.frustumCulled = false;
    mesh.morphTargetInfluences = targets.map(() => 0);
    meshes.set(key, mesh);
    group.add(mesh);
  }

  const wall = source.get('ventricle_wall');
  add('ventricle_wall', [(() => {
    const inside = insideOf(wall);
    return wall.points.map((p, i) => squeezed(p, inside, i, new THREE.Vector3()));
  })()]);
  for (const [key, id] of [['left_atrium', 'la'], ['right_atrium', 'ra']]) {
    const { points: p } = source.get(key);
    const middle = p.reduce((sum, q) => sum.add(q), new THREE.Vector3()).divideScalar(p.length).lerp(at[id], 0.5);
    add(key, [
      p.map((q) => descend(q, new THREE.Vector3())),
      // Chỗ tĩnh mạch đổ vào và bờ vòng van gần như đứng yên khi nhĩ co.
      p.map((q) => middle.clone().sub(q).multiplyScalar(ATRIUM * smoothstep(toRing(q), -0.002, 0.014))),
    ]);
  }
  for (const key of ['ascending_aorta', 'pulmonary_trunk', ...SOLID_VIEW]) {
    if (source.has(key)) add(key, [source.get(key).points.map((p) => descend(p, new THREE.Vector3()))]);
  }
  for (const key of Object.keys(INLETS)) {
    // Đầu dây chằng gắn vào cơ nhú, đi theo thành thất; mép trên đi theo vòng van.
    const id = INLETS[key][1];
    const { center, axis } = valves[key];
    const { points: p } = source.get(key);
    const deep = Math.max(...p.map((q) => q.clone().sub(center).dot(axis)));
    const follow = p.map((q) => {
      const move = descend(q, new THREE.Vector3());
      const down = smoothstep(q.clone().sub(center).dot(axis), SHEET_M, deep);
      closestOn(spines[id], q, aim);
      return move.addScaledVector(aim.sub(q), SQUEEZE[id] * 0.6 * down);
    });
    add(key, [follow, openLeaflets(key, LEAFLET_OPEN / 2), openLeaflets(key, LEAFLET_OPEN)], true);
  }
  for (const key of Object.keys(OUTLETS)) {
    add(key, [source.get(key).points.map((p) => descend(p, new THREE.Vector3())), openCusps(key)], true);
  }
  rig.model.add(group);

  // ---------- Cách xem ----------

  // Mặt cắt bốn buồng: đi qua mỏm tim và hai vòng van nhĩ thất, dời ra trước để không chạm lá van.
  const front = mitral.center.clone().sub(at.apex).cross(tricuspid.center.clone().sub(at.apex)).normalize();
  if (front.z < 0) front.negate();
  const plane = new THREE.Plane();
  let view = '';

  function setView(next) {
    if (next === view) return;
    view = next;
    const cut = view === 'cut';
    plane.setFromNormalAndCoplanarPoint(front.clone().negate(), at.apex.clone().addScaledVector(front, 0.004));
    for (const [key, mesh] of meshes) {
      const walled = WALLS.includes(key);
      mesh.visible = !(cut && (SOLID_VIEW.includes(key) || key === 'pulmonary_valve')) && !(view === 'top' && walled && key !== 'ventricle_wall');
      mesh.material?.dispose();
      mesh.material = rig.material(key, cut && walled ? plane : null, colors.cut);
    }
    rig.changed();
  }

  let now = heartAt(0);
  function setTime(t) {
    now = heartAt(t % CYCLE_SECONDS);
    for (const [key, mesh] of meshes) {
      const to = mesh.morphTargetInfluences;
      to[0] = now.systole;
      if (key.endsWith('_atrium')) to[1] = now.atria;
      else if (key in OUTLETS) to[1] = now.outlet;
      else if (key in INLETS) {
        to[1] = 1 - Math.abs(now.inlet * 2 - 1);
        to[2] = Math.max(0, now.inlet * 2 - 1);
      }
    }
    rig.changed();
    return now;
  }

  return {
    setView, setTime,
    get view() { return view; },
    get now() { return now; },
    valves, front,
    points: at,
    box() {
      const box = new THREE.Box3();
      for (const key of view === 'top' ? Object.keys(valves) : ['ventricle_wall', 'left_atrium', 'right_atrium']) box.setFromPoints([...source.get(key).points, ...(box.isEmpty() ? [] : [box.min.clone(), box.max.clone()])]);
      return box;
    },
    dispose() {
      rig.model?.remove(group);
      for (const mesh of meshes.values()) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
