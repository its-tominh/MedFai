// Dòng máu của tab Mô phỏng: các chấm chạy theo đường tâm mạch (frontend/data/sim-paths.json) trên canvas 2D đè lên mô hình,
// nên khung 3D không phải vẽ lại. Tốc độ đã nén để nhìn được, chỉ giữ thứ tự nhanh chậm giữa các loại mạch.
import * as THREE from 'three';

const STEP_M = 0.008;
// Tốc độ hiển thị (m/giây) theo loại đoạn: a động mạch, v tĩnh mạch, p tĩnh mạch cửa, q động mạch phổi, w tĩnh mạch phổi, h buồng tim.
const SPEED = { a: 0.55, v: 0.36, p: 0.26, q: 0.32, w: 0.3, h: 0.14 };
const BED_SECONDS = 0.95;
const BED_SPREAD = { brain: 0.045, heart: 0.016, arm: 0.022, leg: 0.026, thigh: 0.05, liver: 0.05, spleen: 0.018, gut: 0.05, kidney: 0.02, lung: 0.045 };
const TOUR_SECONDS = 2.1;       // giọt máu được theo dõi ở lại mỗi chặng ít nhất từng này để kịp đọc
const TOUR_SLOW = 1.8;
const SYSTOLE = 0.34;
const LUNG_SHARE = [['lung_low_r', 0.3], ['lung_up_r', 0.25], ['lung_low_l', 0.25], ['lung_up_l', 0.2]];

const baseOf = (key) => key.replace(/_[lr]$/, '');
const pickBy = (list) => {
  let left = Math.random() * list.reduce((sum, [, weight]) => sum + weight, 0);
  return (list.find(([, weight]) => (left -= weight) <= 0) || list[list.length - 1])[0];
};

// paths: phần nam hoặc nữ của sim-paths.json. only: 'lung' chỉ vòng phổi, 'left' đi từ nhĩ trái. Trả về một vòng kín đã chia nhỏ, kèm thời gian và chặng của từng điểm.
export function buildCircuit(paths, loopId, lungId, only = '') {
  const { heart, loops } = paths;
  const xyz = [];
  const radius = [];
  const time = [];
  const color = [];       // 0 giàu oxy, 1 nghèo oxy, 2 máu tĩnh mạch cửa
  const mixed = [];       // phần đã đổi sang màu kế tiếp, chỉ khác 0 trong lưới mao mạch
  const spread = [];
  const station = [];
  const kinds = [];
  const missing = [];     // mô hình không có đoạn mạch này, đường đi là ước lượng
  const stations = [];
  let clock = 0;
  let last = null;
  const enter = (key) => { if (stations[stations.length - 1] !== key) stations.push(key); };
  let guessed = false;
  const push = (p, r, kind, tint, toTint, part, wide) => {
    xyz.push(...p);
    radius.push(r);
    time.push(clock);
    color.push(tint, toTint);
    mixed.push(part);
    spread.push(wide);
    station.push(stations.length - 1);
    kinds.push(kind);
    missing.push(guessed);
    last = p;
  };
  const run = (p, r, kind, tint) => {
    if (last) {
      const from = last;
      const length = Math.hypot(p[0] - from[0], p[1] - from[1], p[2] - from[2]);
      const count = Math.max(1, Math.ceil(length / STEP_M));
      for (let i = 1; i <= count; i += 1) {
        clock += length / count / SPEED[kind];
        push([0, 1, 2].map((k) => from[k] + ((p[k] - from[k]) * i) / count), r, kind, tint, tint, 0, 0);
      }
    } else push(p, r, kind, tint, tint, 0, 0);
  };
  const chamber = (key, names, tint) => {
    enter(key);
    for (const name of names) run(heart[name], 0.006, 'h', tint);
  };
  const vessel = (seg, kind, tint) => {
    seg.pts.forEach(([x, y, z, mm], i) => {
      const part = seg.parts.findLast(([at]) => at <= i);
      enter(part[1]);
      guessed = part[1].startsWith('~') || (part[0] === i && baseOf(part[1]) === 'internal_carotid');
      run([x, y, z], mm / 1000, kind, tint);
      guessed = false;
    });
  };
  const bed = (name, seg, tint, toTint, wide) => {
    enter(`bed:${name}`);
    const from = last;
    const to = seg.pts[0];
    for (let i = 1; i <= 14; i += 1) {
      const u = i / 14;
      clock += BED_SECONDS / 14;
      push([0, 1, 2].map((k) => from[k] + (to[k] - from[k]) * u), 0.0015, 'c', tint, toTint, u, wide * Math.sin(Math.PI * u));
    }
  };

  const loop = loops[loopId];
  const lung = loops[lungId];
  if (only === 'left') chamber('left_atrium', ['la'], 0);
  if (only !== 'lung') {
    chamber('left_ventricle', ['mv', 'lv', 'av'], 0);
    let tint = 0;
    loop.segs.forEach((seg, i) => {
      if (i) {
        const toTint = seg.kind === 'p' ? 2 : 1;
        const name = tint === 2 ? 'liver' : loop.bed;
        bed(name, seg, tint, toTint, BED_SPREAD[tint === 2 ? 'liver' : baseOf(loopId)] ?? BED_SPREAD[loop.bed]);
        tint = toTint;
      }
      vessel(seg, seg.kind, tint);
    });
  }
  chamber('right_atrium', ['ra', 'tv'], 1);
  chamber('right_ventricle', ['rv', 'pv'], 1);
  vessel(lung.segs[0], 'q', 1);
  bed('lung', lung.segs[1], 1, 0, BED_SPREAD.lung);
  vessel(lung.segs[1], 'w', 0);
  chamber('left_atrium', ['la', 'mv'], 0);

  // Thời gian của giọt máu được theo dõi: giãn từng chặng ngắn ra cho đủ TOUR_SECONDS.
  const count = time.length;
  const spans = stations.map(() => [Infinity, 0]);
  for (let i = 0; i < count; i += 1) {
    const span = spans[station[i]];
    span[0] = Math.min(span[0], time[Math.max(0, i - 1)]);
    span[1] = time[i];
  }
  const tour = [0];
  for (let i = 1; i < count; i += 1) {
    const [from, to] = spans[station[i]];
    const natural = Math.max(0.001, to - from);
    tour.push(tour[i - 1] + (time[i] - time[i - 1]) * (Math.max(TOUR_SECONDS, natural * TOUR_SLOW) / natural));
  }
  return { xyz: Float32Array.from(xyz), radius, time, tour, color, mixed, spread, station, kinds, missing, stations, count, seconds: clock, tourSeconds: tour[count - 1] };
}

// Vị trí trong mảng tăng dần values ứng với v.
const indexAt = (values, v) => {
  let low = 0;
  let high = values.length - 1;
  while (low < high - 1) {
    const mid = (low + high) >> 1;
    if (values[mid] <= v) low = mid;
    else high = mid;
  }
  return low;
};

export function createFlow({ rig, paths, organs, colors, crowd }) {
  const shift = rig.model.children[0].position.clone();
  const cache = new Map();
  const circuitOf = (loopId, lungId, only = '') => {
    const id = `${loopId}|${lungId}|${only}`;
    if (!cache.has(id)) cache.set(id, buildCircuit(paths, loopId, lungId, only));
    return cache.get(id);
  };
  let route = null;
  let state = null;
  let drops = [];
  let beat = 0;
  let main = null;        // vòng mà giọt máu đang theo dõi đi qua
  let window_ = [0, 0];   // đoạn thời gian (tour) được đi
  let at = 0;

  function choices() {
    if (route.only === 'lung') return LUNG_SHARE.map(([lung, weight]) => [[route.loop, lung, 'lung'], weight]);
    const list = [];
    const wanted = route.loop && baseOf(route.loop);
    for (const organ of organs) {
      for (const [loopId, share] of Object.entries(organ.loops)) {
        if (wanted && baseOf(loopId) !== wanted) continue;
        list.push([loopId, organ[state.id] * share]);
      }
    }
    return list;
  }

  function seed(drop, menu, anywhere) {
    const choice = pickBy(menu);
    drop.path = Array.isArray(choice) ? circuitOf(...choice) : circuitOf(choice, pickBy(LUNG_SHARE));
    drop.at = anywhere ? Math.random() * drop.path.seconds : 0;
    drop.i = indexAt(drop.path.time, drop.at);
  }

  function crowdUp() {
    const menu = choices();
    const total = Math.round(crowd * (route.id === 'all' ? 1 : 0.5) * (state.id === 'exercise' ? 1.5 : 1));
    drops = Array.from({ length: total }, () => {
      const drop = { off: new THREE.Vector3().randomDirection().multiplyScalar(Math.sqrt(Math.random())) };
      seed(drop, menu, true);
      return drop;
    });
  }

  const startsAt = (key) => main.tour[Math.max(0, main.station.findIndex((s) => baseOf(main.stations[s]) === baseOf(key)))];

  function setRoute(next) {
    route = next;
    main = route.loop ? circuitOf(route.loop, route.lung, route.only || '') : null;
    if (main) {
      window_ = [0, main.tourSeconds];
      if (route.clot) {
        const inside = [];
        main.station.forEach((s, i) => { if (baseOf(main.stations[s]) === route.stop) inside.push(i); });
        window_ = [startsAt(route.start), main.tour[inside[Math.floor((inside.length - 1) * route.stopAt)]]];
      }
      at = window_[0];
    }
    crowdUp();
  }

  function setState(next) {
    state = next;
    if (route) crowdUp();
  }

  // dt: giây theo đồng hồ mô phỏng. Trả về false khi giọt máu đã tới cuối (chỉ với cục máu đông, tuyến thường quay vòng).
  function step(dt) {
    beat = (beat + (dt * state.rate) / 60) % 1;
    const push = beat < SYSTOLE ? 0.3 + 3.4 * Math.sin((Math.PI * beat) / SYSTOLE) : 0.3;
    const pace = state.id === 'exercise' ? 1.7 : 1;
    const menu = choices();
    for (const drop of drops) {
      const kind = drop.path.kinds[drop.i];
      drop.at += dt * pace * (kind === 'a' || kind === 'q' ? push * 0.68 : 1);
      if (drop.at >= drop.path.seconds) seed(drop, menu, false);
      const { time } = drop.path;
      while (drop.i < time.length - 2 && time[drop.i + 1] <= drop.at) drop.i += 1;
    }
    if (!main) return true;
    at += dt;
    if (at < window_[1]) return true;
    at = route.clot ? window_[1] : window_[0];
    return !route.clot;
  }

  // ---------- Vẽ ----------

  const matrix = new THREE.Matrix4();
  const spot = new THREE.Vector4();
  let view = { w: 1, h: 1, scale: 1 };
  function project(path, i, t, off, room) {
    const j = Math.min(path.count - 1, i + 1);
    const { xyz } = path;
    const wide = path.spread[i] + (path.spread[j] - path.spread[i]) * t + path.radius[i] * 0.55 * room;
    const c = (k, o) => xyz[i * 3 + k] + (xyz[j * 3 + k] - xyz[i * 3 + k]) * t + o * wide;
    spot.set(c(0, off?.x || 0) + shift.x, c(1, off?.y || 0) + shift.y, c(2, off?.z || 0) + shift.z, 1).applyMatrix4(matrix);
    return { x: ((spot.x / spot.w + 1) / 2) * view.w, y: ((1 - spot.y / spot.w) / 2) * view.h, px: view.scale / spot.w };
  }

  const mainSpot = () => {
    const i = indexAt(main.tour, at);
    const span = main.tour[i + 1] - main.tour[i] || 1;
    return project(main, i, Math.min(1, (at - main.tour[i]) / span), null, 0);
  };

  function draw(ctx, w, h) {
    const { camera } = rig;
    camera.updateMatrixWorld();
    matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    view = { w, h, scale: (camera.projectionMatrix.elements[5] * h) / 2 };

    // Đoạn mạch mô hình không có: vẽ nét đứt để không lẫn với phần giải phẫu thật.
    if (main) {
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = colors.guess;
      ctx.beginPath();
      let pen = false;
      for (let i = 0; i < main.count; i += 1) {
        if (!main.missing[i]) { pen = false; continue; }
        const p = project(main, i, 0, null, 0);
        if (pen) ctx.lineTo(p.x, p.y);
        else ctx.moveTo(p.x, p.y);
        pen = true;
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const layers = [new Path2D(), new Path2D(), new Path2D()];
    for (const drop of drops) {
      const { path, i } = drop;
      const span = path.time[i + 1] - path.time[i] || 1;
      const p = project(path, i, Math.min(1, (drop.at - path.time[i]) / span), drop.off, 1);
      const r = Math.min(4.2, Math.max(1.7, 0.0032 * p.px));
      const tint = path.color[i * 2 + (Math.abs((drop.off.x * 7) % 1) < path.mixed[i] ? 1 : 0)];
      layers[tint].moveTo(p.x + r, p.y);
      layers[tint].arc(p.x, p.y, r, 0, Math.PI * 2);
    }
    ctx.lineWidth = 1.2;
    [['oxyCore', 'oxy'], ['deoxyCore', 'deoxy'], ['portalCore', 'portal']].forEach(([core, edge], i) => {
      ctx.fillStyle = colors[core];
      ctx.strokeStyle = colors[edge];
      ctx.fill(layers[i]);
      ctx.stroke(layers[i]);
    });

    if (!main) return null;
    const p = mainSpot();
    ctx.lineWidth = 3;
    ctx.strokeStyle = colors.paper;
    ctx.fillStyle = route.clot ? colors.clot : colors[['oxy', 'deoxy', 'portal'][main.color[indexAt(main.tour, at) * 2 + 1]]];
    ctx.beginPath();
    ctx.arc(p.x, p.y, route.clot ? 9 : 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    return p;
  }

  return {
    setRoute, setState, step, draw,
    get beat() { return beat; },
    get stationIndex() { return main ? main.station[indexAt(main.tour, at)] : -1; },
    get stations() {
      if (!main) return [];
      const from = main.station[indexAt(main.tour, window_[0] + 0.001)];
      const to = main.station[indexAt(main.tour, window_[1])];
      return main.stations.map((key, index) => ({ key, index })).slice(from, to + 1);
    },
    get progress() { return main ? (at - window_[0]) / (window_[1] - window_[0]) : 0; },
    set progress(v) { at = window_[0] + (window_[1] - window_[0]) * v; },
    get ended() { return Boolean(route?.clot) && at >= window_[1]; },
    restart() { at = window_[0]; },
    toStation(index) {
      const first = main.station.indexOf(index);
      at = Math.min(window_[1], Math.max(window_[0], main.tour[first] + 0.02));
    },
    // Hộp bao của tuyến đang xem, để đưa camera tới.
    box() {
      const box = new THREE.Box3();
      const add = (list) => { for (const [x, y, z] of list) box.expandByPoint(new THREE.Vector3(x, y, z)); };
      const ids = !route.loop ? Object.keys(paths.loops) : route.only === 'lung' ? LUNG_SHARE.map(([id]) => id) : [route.loop];
      for (const id of ids) for (const seg of paths.loops[id].segs) add(seg.pts);
      for (const point of Object.values(paths.heart)) box.expandByPoint(new THREE.Vector3(...point));
      return box.translate(shift);
    },
    vesselKeys(ids = [route.loop, route.lung]) {
      return [...new Set(ids.flatMap((id) => paths.loops[id].segs).flatMap((seg) => seg.parts.map(([, key]) => key)))].filter((key) => !key.startsWith('~'));
    },
    get loopIds() { return Object.keys(paths.loops); },
    get lungIds() { return LUNG_SHARE.map(([id]) => id); },
  };
}
