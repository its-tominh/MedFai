// Vẽ tổn thương minh hoạ bằng cách sửa lưới của bộ phận: đổi màu, phình, nổi cục, rãnh nứt, gãy hoặc đứt rời,
// mở một ô nhìn vào lòng, và thêm khối mới (sỏi, u, máu tụ). Mô tả từng tổn thương nằm ở /data/case-lesions.json.
// Chỉ tính trên mảng số, không dùng Three.js, nên kiểm tra được bằng node (backend/test/lesions.test.js).
//
// shape = { points, normals, colors, faces, inner }: ba mảng số nối tiếp theo đỉnh (mét; màu tuyến tính 0..1),
// faces là chỉ số đỉnh của từng tam giác, inner đánh dấu đỉnh thuộc mặt trong sau khi mở ô.
// Trục cơ thể: +x bên trái, +y phía đầu, +z phía trước.

const MM = 0.001;
const WELD = 50000;            // đỉnh cách nhau dưới 0,02 mm là một điểm
const MAX_PASSES = 7;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (from, to, value) => {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};
const unit = ([x, y, z]) => {
  const size = Math.hypot(x, y, z) || 1;
  return [x / size, y / size, z / size];
};

// ---------- Nhiễu ----------

function hash(x, y, z) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Nhiễu mượt -1..1.
function noise(x, y, z) {
  const [ix, iy, iz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const [fx, fy, fz] = [smooth(0, 1, x - ix), smooth(0, 1, y - iy), smooth(0, 1, z - iz)];
  const row = (j, k) => mix(hash(ix, iy + j, iz + k), hash(ix + 1, iy + j, iz + k), fx);
  return mix(mix(row(0, 0), row(1, 0), fy), mix(row(0, 1), row(1, 1), fy), fz) * 2 - 1;
}
const cloud = (x, y, z) => (noise(x, y, z) + 0.5 * noise(x * 2.1 + 5, y * 2.1, z * 2.1) + 0.25 * noise(x * 4.3, y * 4.3 + 9, z * 4.3)) / 1.75;

// Khoảng cách tới hai tâm ô gần nhất (Voronoi), để tạo các cục tròn sát nhau.
function cells(x, y, z) {
  const [ix, iy, iz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  let first = 9;
  let second = 9;
  for (let i = ix - 1; i <= ix + 1; i += 1) for (let j = iy - 1; j <= iy + 1; j += 1) for (let k = iz - 1; k <= iz + 1; k += 1) {
    const d = Math.hypot(i + hash(i, j, k) - x, j + hash(i + 31, j, k) - y, k + hash(i, j + 57, k) - z);
    if (d < first) {
      second = first;
      first = d;
    } else if (d < second) second = d;
  }
  return [first, second];
}

// ---------- Vùng và lưới ----------

// Độ mạnh 0..1 tại một điểm: 1 ở giữa vùng, về 0 ở mép. mm: bán kính (một số hoặc [x, y, z]), rag: mép lồi lõm.
function weightOf({ at, mm = 10, soft = 0.5, rag = 0 }) {
  if (!at) return () => 1;
  const [rx, ry, rz] = (Array.isArray(mm) ? mm : [mm, mm, mm]).map((v) => v * MM);
  const grain = 0.5 / Math.min(rx, ry, rz);
  return (x, y, z) => {
    let d = Math.hypot((x - at[0]) / rx, (y - at[1]) / ry, (z - at[2]) / rz);
    if (rag && d < 1 + rag * 2) d += rag * cloud(x * grain, y * grain, z * grain);
    return soft ? 1 - smooth(1 - soft, 1, d) : Number(d < 1);
  };
}

// Chẻ nhỏ các cạnh dài hơn edge (mét) có trung điểm nằm trong vùng. Hai tam giác chung cạnh luôn chẻ giống nhau nên không hở.
function refine(shape, inside, edge, passes = MAX_PASSES) {
  const { points, normals, colors, inner } = shape;
  for (let pass = 0; pass < passes; pass += 1) {
    // Danh sách cạnh đã xét, móc nối theo đỉnh có số nhỏ hơn: nhanh hơn Map nhiều lần khi lưới có hàng trăm nghìn cạnh.
    const first = new Int32Array(points.length / 3).fill(-1);
    const after = [];
    const other = [];
    const middle = [];
    const middleOf = (a, b) => {
      const low = Math.min(a, b);
      const high = Math.max(a, b);
      for (let e = first[low]; e >= 0; e = after[e]) if (other[e] === high) return middle[e];
      const i = low * 3;
      const j = high * 3;
      const x = (points[i] + points[j]) / 2;
      const y = (points[i + 1] + points[j + 1]) / 2;
      const z = (points[i + 2] + points[j + 2]) / 2;
      let made = -1;
      if (Math.hypot(points[i] - points[j], points[i + 1] - points[j + 1], points[i + 2] - points[j + 2]) > edge && inside(x, y, z)) {
        made = points.length / 3;
        points.push(x, y, z);
        normals.push(...unit([normals[i] + normals[j], normals[i + 1] + normals[j + 1], normals[i + 2] + normals[j + 2]]));
        colors.push((colors[i] + colors[j]) / 2, (colors[i + 1] + colors[j + 1]) / 2, (colors[i + 2] + colors[j + 2]) / 2);
        inner?.push(inner[low] && inner[high]);
      }
      after.push(first[low]);
      other.push(high);
      middle.push(made);
      first[low] = middle.length - 1;
      return made;
    };
    const next = [];
    const { faces } = shape;
    for (let f = 0; f < faces.length; f += 3) {
      const [a, b, c] = [faces[f], faces[f + 1], faces[f + 2]];
      const [ab, bc, ca] = [middleOf(a, b), middleOf(b, c), middleOf(c, a)];
      const split = (ab >= 0) + (bc >= 0) + (ca >= 0);
      if (!split) next.push(a, b, c);
      else if (split === 3) next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
      else if (split === 1) {
        if (ab >= 0) next.push(a, ab, c, ab, b, c);
        else if (bc >= 0) next.push(b, bc, a, bc, c, a);
        else next.push(c, ca, b, ca, a, b);
      } else if (ca < 0) next.push(ab, b, bc, a, ab, bc, a, bc, c);
      else if (ab < 0) next.push(bc, c, ca, b, bc, ca, b, ca, a);
      else next.push(ca, a, ab, c, ca, ab, c, ab, b);
    }
    const grown = next.length > faces.length;
    shape.faces = next;
    if (!grown) return;
  }
}

// Số thứ tự điểm trong không gian của từng đỉnh: các đỉnh trùng chỗ (khác pháp tuyến) có cùng số.
function weld({ points }) {
  const ids = new Int32Array(points.length / 3);
  const seen = new Map();
  for (let v = 0; v < ids.length; v += 1) {
    const name = (Math.round(points[v * 3] * WELD) * 131072 + Math.round(points[v * 3 + 1] * WELD)) * 131072 + Math.round(points[v * 3 + 2] * WELD);
    let id = seen.get(name);
    if (id === undefined) seen.set(name, id = seen.size);
    ids[v] = id;
  }
  return ids;
}

// Pháp tuyến hình học của từng điểm, tính từ các tam giác quanh nó.
function faceNormals({ points, faces }, ids) {
  const sum = new Float64Array(points.length);
  for (let f = 0; f < faces.length; f += 3) {
    const [a, b, c] = [faces[f] * 3, faces[f + 1] * 3, faces[f + 2] * 3];
    const [ux, uy, uz] = [points[b] - points[a], points[b + 1] - points[a + 1], points[b + 2] - points[a + 2]];
    const [vx, vy, vz] = [points[c] - points[a], points[c + 1] - points[a + 1], points[c + 2] - points[a + 2]];
    const cross = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const v of [faces[f], faces[f + 1], faces[f + 2]]) for (let k = 0; k < 3; k += 1) sum[ids[v] * 3 + k] += cross[k];
  }
  for (let i = 0; i < sum.length; i += 3) {
    const size = Math.hypot(sum[i], sum[i + 1], sum[i + 2]) || 1;
    for (let k = 0; k < 3; k += 1) sum[i + k] /= size;
  }
  return sum;
}

// Hướng ra ngoài chung cho các đỉnh trùng chỗ, để chúng luôn đi cùng nhau và lưới không bị rách.
function outward({ normals }, ids) {
  const sum = new Float64Array(normals.length);
  for (let v = 0; v < ids.length; v += 1) for (let k = 0; k < 3; k += 1) sum[ids[v] * 3 + k] += normals[v * 3 + k];
  return (v) => unit(sum.subarray(ids[v] * 3, ids[v] * 3 + 3));
}

// Dời đỉnh theo move(v, normal) -> [dx, dy, dz] | null. Bóng sáng đổi theo độ dốc mới, chỗ không dời giữ nguyên.
function displace(shape, move) {
  const { points, normals } = shape;
  const ids = weld(shape);
  const out = outward(shape, ids);
  const before = faceNormals(shape, ids);
  const moved = [];
  for (let v = 0; v < ids.length; v += 1) {
    const shift = move(v, out(v));
    if (shift) moved.push(v, ...shift);
  }
  for (let i = 0; i < moved.length; i += 4) for (let k = 0; k < 3; k += 1) points[moved[i] * 3 + k] += moved[i + 1 + k];
  const after = faceNormals(shape, ids);
  for (let v = 0; v < ids.length; v += 1) {
    const at = ids[v] * 3;
    const turn = [0, 1, 2].map((k) => after[at + k] - before[at + k]);
    if (Math.hypot(...turn) < 1e-4) continue;
    const next = unit([0, 1, 2].map((k) => normals[v * 3 + k] + turn[k]));
    for (let k = 0; k < 3; k += 1) normals[v * 3 + k] = next[k];
  }
}

function paint(shape, v, color, amount) {
  for (let k = 0; k < 3; k += 1) shape.colors[v * 3 + k] = mix(shape.colors[v * 3 + k], color[k], amount);
}

const spot = ({ points }, v) => [points[v * 3], points[v * 3 + 1], points[v * 3 + 2]];
const blend = (a, b, t) => [0, 1, 2].map((k) => mix(a[k], b[k], t));

// Cạnh hở của lưới, nối thành từng vòng: [[đỉnh, đỉnh, ...], ...] theo chiều đi của tam giác giữ lại.
function openLoops(shape, faces) {
  const ids = weld(shape);
  const size = ids.length;
  const seen = new Set();
  for (let f = 0; f < faces.length; f += 3) for (let k = 0; k < 3; k += 1) seen.add(ids[faces[f + k]] * size + ids[faces[f + ((k + 1) % 3)]]);
  const next = new Map();
  for (let f = 0; f < faces.length; f += 3) {
    for (let k = 0; k < 3; k += 1) {
      const [a, b] = [faces[f + k], faces[f + ((k + 1) % 3)]];
      if (ids[a] === ids[b] || seen.has(ids[b] * size + ids[a])) continue;
      if (next.has(ids[a])) next.get(ids[a]).push([a, b]);
      else next.set(ids[a], [[a, b]]);
    }
  }
  const loops = [];
  while (next.size) {
    const loop = [];
    let [at] = next.keys();
    while (next.has(at)) {
      const ways = next.get(at);
      const [a, b] = ways.pop();
      if (!ways.length) next.delete(at);
      loop.push(a);
      at = ids[b];
    }
    if (loop.length > 2) loops.push(loop);
  }
  return loops;
}

function addVertex(shape, point, normal, color) {
  shape.points.push(...point);
  shape.normals.push(...normal);
  shape.colors.push(...color);
  return shape.points.length / 3 - 1;
}

// ---------- Các kiểu tổn thương ----------

// power(v): độ mạnh 0..1 tại một đỉnh, 0 khi đỉnh thuộc mặt khác với effect.layer ('inner' = mặt trong sau khi mở ô).
const EFFECTS = {
  // Đổi màu, giữ bóng khe có sẵn. color2: màu loang thứ hai; patchy 0..1: chừa lại từng mảng màu lành; grain: cỡ mảng (mm);
  // rare 0..0,5: mảng đổi màu càng thưa.
  stain(shape, { color, color2 = color, amount = 1, patchy = 0, grain = 12, rare = 0 }, power) {
    const { colors } = shape;
    const lightOf = (v) => colors[v * 3] * 0.3 + colors[v * 3 + 1] * 0.6 + colors[v * 3 + 2] * 0.1;
    const count = colors.length / 3;
    let mean = 0;
    for (let v = 0; v < count; v += 1) mean += lightOf(v) / count;
    const scale = 1 / (grain * MM);
    for (let v = 0; v < count; v += 1) {
      let strength = power(v) * amount;
      if (!strength) continue;
      const [x, y, z] = spot(shape, v);
      if (patchy) strength *= 1 - patchy * (1 - smooth(rare - 0.12, rare + 0.16, cloud(x * scale + 40, y * scale, z * scale)));
      const tone = smooth(-0.35, 0.35, cloud(x * scale, y * scale + 17, z * scale));
      const shade = clamp(lightOf(v) / mean, 0.5, 1.1);
      paint(shape, v, blend(color, color2, tone).map((c) => c * shade), strength);
    }
  },

  // Phình ra theo pháp tuyến by mm (âm là xẹp lại).
  swell(shape, { by }, power) {
    displace(shape, (v, normal) => {
      const far = power(v) * by * MM;
      return far ? normal.map((n) => n * far) : null;
    });
  },

  // Bề mặt nổi cục: size: bề ngang một cục (mm), by: độ nhô, dark: độ tối của khe giữa hai cục.
  lumps(shape, { size = 9, by = 2, dark = 0.35 }, power) {
    const scale = 1 / (size * MM);
    const height = new Float32Array(shape.points.length / 3);
    for (let v = 0; v < height.length; v += 1) {
      const strength = power(v);
      if (!strength) continue;
      const [first, second] = cells(...spot(shape, v).map((c) => c * scale));
      height[v] = strength * (0.75 - first * first * 1.6) * by * MM;
      paint(shape, v, [0, 0, 0], (1 - smooth(0.02, 0.22, second - first)) * dark * strength);
    }
    displace(shape, (v, normal) => (height[v] ? normal.map((n) => n * height[v]) : null));
  },

  // Đẩy một vùng theo hướng cố định by = [x, y, z] mm.
  push(shape, { by }, power) {
    displace(shape, (v) => {
      const far = power(v) * MM;
      return far ? by.map((n) => n * far) : null;
    });
  },

  // Rãnh nứt chạy theo giao tuyến của bề mặt với mặt phẳng (at, normal), uốn lượn wave mm.
  groove(shape, { at, normal, width = 1.5, depth = 2, wave = 3, color }, power) {
    const n = unit(normal);
    const lineOf = (x, y, z) => {
      const d = (x - at[0]) * n[0] + (y - at[1]) * n[1] + (z - at[2]) * n[2];
      return Math.abs(d + wave * MM * cloud(x * 110, y * 110, z * 110)) / (width * MM);
    };
    const deep = new Float32Array(shape.points.length / 3);
    for (let v = 0; v < deep.length; v += 1) {
      deep[v] = power(v) * (1 - smooth(0.35, 1.2, lineOf(...spot(shape, v))));
      if (deep[v]) paint(shape, v, color, Math.min(1, deep[v] * 1.3));
    }
    displace(shape, (v, out) => (deep[v] ? out.map((c) => -c * deep[v] * depth * MM) : null));
  },

  // Cắt rời theo mặt phẳng (at, normal): gãy xương, đứt gân. gap: khe hở (mm), jag và fray: mép răng cưa và mép tơi thành sợi.
  // Nửa phía normal chỉ tới được dời theo move = { mm: [x, y, z], turn: độ, axis: [x, y, z] }.
  cut(shape, { at, normal, gap = 1, jag = 0.6, fray = 0, dome = 0, inside, inside2 = inside, rim = inside, move }) {
    const n = unit(normal);
    const side = (x, y, z) => {
      const d = (x - at[0]) * n[0] + (y - at[1]) * n[1] + (z - at[2]) * n[2];
      let bend = jag * cloud(x * 420, y * 420, z * 420) * 2;
      if (fray) bend += fray * noise((x - n[0] * d) * 750, (y - n[1] * d) * 750, (z - n[2] * d) * 750);
      return d + bend * MM;
    };
    const half = (gap * MM) / 2;
    const pieces = { '-1': [], 1: [] };
    for (let f = 0; f < shape.faces.length; f += 3) {
      const trio = shape.faces.slice(f, f + 3);
      const [x, y, z] = [0, 1, 2].map((k) => trio.reduce((sum, v) => sum + shape.points[v * 3 + k], 0) / 3);
      const d = side(x, y, z);
      if (Math.abs(d) >= half) pieces[d > 0 ? 1 : -1].push(...trio);
    }
    // Hai mảnh không được dùng chung đỉnh, vì một mảnh sẽ dời đi.
    const twin = new Map();
    pieces[1] = pieces[1].map((v) => {
      if (!twin.has(v)) twin.set(v, addVertex(shape, spot(shape, v), shape.normals.slice(v * 3, v * 3 + 3), shape.colors.slice(v * 3, v * 3 + 3)));
      return twin.get(v);
    });
    const moving = [...twin.values()];
    let from = 0;
    for (const sign of [-1, 1]) {
      from = shape.points.length / 3;
      const out = n.map((c) => -c * sign);
      const kept = pieces[sign];
      for (const loop of openLoops(shape, kept)) {
        const ring = loop.map((v) => spot(shape, v));
        const middle = [0, 1, 2].map((k) => ring.reduce((sum, p) => sum + p[k], 0) / ring.length + out[k] * dome * MM);
        const tint = (p, t) => blend(rim, blend(inside, inside2, smooth(-0.3, 0.3, cloud(p[0] * 500, p[1] * 500, p[2] * 500))), t).map((c) => c * (0.86 + 0.2 * hash(Math.round(p[0] * 9000), Math.round(p[1] * 9000), Math.round(p[2] * 9000))));
        // Vòng ngoài là vỏ, các vòng trong là ruột; mép ngả dần theo mặt bên nên bắt sáng, không bị tối thành răng cưa.
        const lean = (i, much) => unit(out.map((c, k) => c + shape.normals[loop[i] * 3 + k] * much));
        let last = ring.map((p, i) => addVertex(shape, p, lean(i, 1.6), tint(p, 0)));
        for (const [reach, core, much] of [[0.16, 0.15, 0.8], [0.24, 1, 0.3], [0.6, 1, 0]]) {
          const now = ring.map((p, i) => {
            const q = blend(p, middle, reach);
            return addVertex(shape, q, lean(i, much), tint(q, core));
          });
          for (let i = 0; i < last.length; i += 1) {
            const j = (i + 1) % last.length;
            kept.push(last[j], last[i], now[i], last[j], now[i], now[j]);
          }
          last = now;
        }
        const tip = addVertex(shape, middle, out, tint(middle, 1));
        for (let i = 0; i < last.length; i += 1) kept.push(last[(i + 1) % last.length], last[i], tip);
      }
    }
    for (let v = from; v < shape.points.length / 3; v += 1) moving.push(v);
    shape.faces = pieces[-1].concat(pieces[1]);
    if (move) rigid(shape, moving, rigidOf(move, at));
  },

  // Mở một ô trên thành để nhìn vào lòng: thành dày wall mm, mặt trong màu lining. Hiệu ứng sau có layer 'inner' chỉ tác động mặt trong.
  window(shape, { wall = 2.5, lining, lining2 = lining }, power, weight) {
    const kept = [];
    for (let f = 0; f < shape.faces.length; f += 3) {
      const trio = shape.faces.slice(f, f + 3);
      const middle = [0, 1, 2].map((k) => trio.reduce((sum, v) => sum + shape.points[v * 3 + k], 0) / 3);
      if (weight(...middle) < 0.5) kept.push(...trio);
    }
    const count = shape.points.length / 3;
    const loops = openLoops(shape, kept);
    const out = outward(shape, weld(shape));
    const deep = Array.from({ length: count }, (_, v) => {
      const normal = out(v);
      return spot(shape, v).map((c, k) => c - normal[k] * wall * MM);
    });
    for (let v = 0; v < count; v += 1) {
      const p = deep[v];
      const fold = smooth(-0.3, 0.3, cloud(p[0] * 160, p[1] * 160, p[2] * 160));
      addVertex(shape, p, shape.normals.slice(v * 3, v * 3 + 3).map((c) => -c), blend(lining, lining2, fold));
    }
    shape.inner = Array.from({ length: count * 2 }, (_, v) => v >= count);
    const faces = [...kept];
    for (let f = 0; f < kept.length; f += 3) faces.push(kept[f] + count, kept[f + 2] + count, kept[f + 1] + count);
    // Mép cắt của thành: dải nối vỏ ngoài với mặt trong.
    for (const loop of loops) {
      const facing = loop.map((a, i) => {
        const from = spot(shape, loop.at(i - 1));
        const along = spot(shape, loop[(i + 1) % loop.length]).map((c, k) => c - from[k]);
        const down = deep[a].map((c, k) => c - shape.points[a * 3 + k]);
        return unit([down[1] * along[2] - down[2] * along[1], down[2] * along[0] - down[0] * along[2], down[0] * along[1] - down[1] * along[0]]);
      });
      const [top, bottom] = [spot.bind(null, shape), (a) => deep[a]].map((place, row) => loop.map((a, i) => {
        shape.inner.push(row === 1);
        return addVertex(shape, place(a), facing[i], lining);
      }));
      for (let i = 0; i < loop.length; i += 1) {
        const j = (i + 1) % loop.length;
        faces.push(top[j], top[i], bottom[i], top[j], bottom[i], bottom[j]);
      }
    }
    shape.faces = faces;
  },

  // Dời nguyên cả bộ phận (xương phía dưới chỗ gãy đi theo mảnh gãy) hoặc thu nhỏ quanh điểm at (cơ quan bị teo).
  move(shape, { at, ...move }) {
    rigid(shape, Array.from({ length: shape.points.length / 3 }, (_, v) => v), rigidOf(move, at));
  },
};

// { mm, turn, axis, scale } quanh điểm pivot -> hàm đổi [điểm, là hướng hay không].
function rigidOf({ mm = [0, 0, 0], turn = 0, axis = [0, 1, 0], scale = 1 }, pivot) {
  const [x, y, z] = unit(axis);
  const angle = (turn * Math.PI) / 180;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const t = 1 - c;
  const rows = [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ];
  return (p, isDirection) => {
    const from = isDirection ? p : p.map((n, k) => (n - pivot[k]) * scale);
    return rows.map((row, k) => row[0] * from[0] + row[1] * from[1] + row[2] * from[2] + (isDirection ? 0 : pivot[k] + mm[k] * MM));
  };
}

function rigid(shape, vertices, change) {
  for (const v of vertices) {
    const p = change(spot(shape, v), false);
    const n = change(shape.normals.slice(v * 3, v * 3 + 3), true);
    for (let k = 0; k < 3; k += 1) {
      shape.points[v * 3 + k] = p[k];
      shape.normals[v * 3 + k] = n[k];
    }
  }
}

// Cạnh tam giác (mm) đủ mịn cho từng hiệu ứng; 0 = giữ nguyên lưới.
function edgeFor(effect) {
  if (effect.edge) return effect.edge;
  const size = Array.isArray(effect.mm) ? Math.min(...effect.mm) : effect.mm;
  if (effect.do === 'move') return 0;
  if (effect.do === 'cut') return 0.7;
  if (effect.do === 'groove') return Math.max(0.5, (effect.width || 1.5) / 2);
  if (effect.do === 'lumps') return (effect.size || 9) / 3.2;
  if (effect.do === 'window') return clamp(size / 14, 0.6, 1.4);
  if (effect.at) return clamp(size / 9, 0.5, 2.5);
  return effect.patchy || effect.color2 ? clamp((effect.grain || 12) / 5, 1, 3) : effect.do === 'swell' ? 4 : 0;
}

// Chẻ nhỏ lưới quanh chỗ sắp sửa. Lượt đầu lấy rộng và thô, vì trung điểm của một cạnh dài cắt ngang vùng nhỏ có thể nằm ngoài vùng.
function refineFor(shape, effect, weight, coarse) {
  const edge = edgeFor(effect) * coarse * MM;
  if (!edge) return;
  const { at, normal, mm = 10, do: kind } = effect;
  const size = (Array.isArray(mm) ? Math.max(...mm) : mm) * MM;
  const n = normal && unit(normal);
  const far = (x, y, z) => Math.abs((x - at[0]) * n[0] + (y - at[1]) * n[1] + (z - at[2]) * n[2]);
  if (kind === 'cut') {
    const band = ((effect.gap || 1) / 2 + (effect.jag ?? 0.6) * 2 + (effect.fray || 0) + 2) * MM;
    refine(shape, (x, y, z) => far(x, y, z) < band * 3, band);
    refine(shape, (x, y, z) => far(x, y, z) < band, edge);
    return;
  }
  // Ô mở: mịn cả một dải ngoài mép, không thì mép cắt lởm chởm. Lượt thô đầu cho mô hình nhẹ, vì tam giác của nó to hơn cả ô.
  if (kind === 'window') {
    const wide = weightOf({ ...effect, soft: 0, mm: (Array.isArray(mm) ? mm : [mm, mm, mm]).map((v) => v * 1.12 + 2) });
    refine(shape, (x, y, z) => Math.hypot(x - at[0], y - at[1], z - at[2]) < size * 1.5, size / 5);
    refine(shape, (x, y, z) => wide(x, y, z) > 0, edge);
    return;
  }
  const band = kind === 'groove' ? ((effect.wave ?? 3) + (effect.width || 1.5) * 2) * MM : Infinity;
  if (at) refine(shape, (x, y, z) => Math.hypot(x - at[0], y - at[1], z - at[2]) < size * 1.7, Math.min(size / 2.5, band * 1.5));
  refine(shape, (x, y, z) => weight(x, y, z) > 0 && (band === Infinity || far(x, y, z) < band), edge);
}

// Sửa shape tại chỗ theo danh sách hiệu ứng. Mọi at đã là tọa độ mét, mọi màu đã là [r, g, b] tuyến tính.
export function reshape(shape, effects, coarse = 1) {
  for (const effect of effects) {
    const weight = weightOf(effect);
    refineFor(shape, effect, weight, coarse);
    const isInner = effect.layer === 'inner';
    EFFECTS[effect.do](shape, effect, (v) => (Boolean(shape.inner?.[v]) === isInner ? weight(...spot(shape, v)) : 0), weight);
  }
  return shape;
}

// Khối thêm vào: sỏi, khối u, máu tụ. mm: bán kính [x, y, z]; bumps 0..1: độ gồ ghề; grain: số gò trên một bán kính.
export function blob({ at, mm, bumps = 0.12, grain = 1.6, color, color2 = color, detail = 4, seed = 0 }) {
  const g = (1 + Math.sqrt(5)) / 2;
  const ball = {
    points: [-1, g, 0, 1, g, 0, -1, -g, 0, 1, -g, 0, 0, -1, g, 0, 1, g, 0, -1, -g, 0, 1, -g, g, 0, -1, g, 0, 1, -g, 0, -1, -g, 0, 1],
    faces: [0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11, 1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8, 3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9, 4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1],
    normals: Array(36).fill(0), colors: Array(36).fill(0),
  };
  const onSphere = () => {
    for (let v = 0; v < ball.points.length; v += 3) {
      const p = unit(ball.points.slice(v, v + 3));
      for (let k = 0; k < 3; k += 1) ball.points[v + k] = p[k];
    }
  };
  onSphere();
  for (let level = 0; level < detail; level += 1) {
    refine(ball, () => true, 0, 1);
    onSphere();
  }
  const [rx, ry, rz] = (Array.isArray(mm) ? mm : [mm, mm, mm]).map((v) => v * MM);
  for (let v = 0; v < ball.points.length; v += 3) {
    const [x, y, z] = ball.points.slice(v, v + 3);
    const rough = (noise(x * grain + seed, y * grain, z * grain) + 0.4 * noise(x * grain * 2.2, y * grain * 2.2 + seed, z * grain * 2.2)) / 1.4;
    const size = 1 + bumps * 2 * rough;
    ball.points[v] = at[0] + x * rx * size;
    ball.points[v + 1] = at[1] + y * ry * size;
    ball.points[v + 2] = at[2] + z * rz * size;
    const tone = smooth(-0.3, 0.3, cloud(x * grain * 1.7 + 9, y * grain * 1.7 + seed, z * grain * 1.7));
    const color3 = blend(color, color2, tone).map((c) => c * (1 + 0.5 * bumps * rough));
    for (let k = 0; k < 3; k += 1) ball.colors[v + k] = color3[k];
  }
  ball.normals = [...faceNormals(ball, Int32Array.from({ length: ball.points.length / 3 }, (_, v) => v))];
  return ball;
}

// Trọng số [a, b, c] của điểm trên tam giác abc gần p nhất.
function closestOn(p, a, b, c) {
  const to = (q, from) => q.map((n, k) => n - from[k]);
  const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const [ab, ac, ap, bp, cp] = [to(b, a), to(c, a), to(p, a), to(p, b), to(p, c)];
  const [d1, d2, d3, d4, d5, d6] = [dot(ab, ap), dot(ac, ap), dot(ab, bp), dot(ac, bp), dot(ab, cp), dot(ac, cp)];
  if (d1 <= 0 && d2 <= 0) return [1, 0, 0];
  if (d3 >= 0 && d4 <= d3) return [0, 1, 0];
  if (d6 >= 0 && d5 <= d6) return [0, 0, 1];
  const [va, vb, vc] = [d3 * d6 - d5 * d4, d5 * d2 - d1 * d6, d1 * d4 - d3 * d2];
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return [1 - d1 / (d1 - d3), d1 / (d1 - d3), 0];
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return [1 - d2 / (d2 - d6), 0, d2 / (d2 - d6)];
  if (va <= 0 && d4 >= d3 && d5 >= d6) return [0, 1 - (d4 - d3) / (d4 - d3 + d5 - d6), (d4 - d3) / (d4 - d3 + d5 - d6)];
  const sum = va + vb + vc;
  return sum ? [va / sum, vb / sum, vc / sum] : [1, 0, 0];
}

// Điểm gần p nhất trên bề mặt các shape: { point, normal }. Tính trên tam giác, vì đỉnh của mô hình nhẹ cách nhau cả chục mm.
function nearest(shapes, p) {
  let best = null;
  let far = Infinity;
  for (const { points, normals, faces } of shapes) {
    for (let f = 0; f < faces.length; f += 3) {
      let gap = 0;    // bình phương khoảng cách tới hộp bao của tam giác
      for (let k = 0; k < 3; k += 1) {
        const [a, b, c] = [points[faces[f] * 3 + k], points[faces[f + 1] * 3 + k], points[faces[f + 2] * 3 + k]];
        gap += Math.max(Math.min(a, b, c) - p[k], 0, p[k] - Math.max(a, b, c)) ** 2;
      }
      if (gap >= far) continue;
      const at = (list, i) => list.slice(faces[f + i] * 3, faces[f + i] * 3 + 3);
      const weights = closestOn(p, at(points, 0), at(points, 1), at(points, 2));
      const sum = (list) => [0, 1, 2].map((k) => weights.reduce((total, w, i) => total + w * list[faces[f + i] * 3 + k], 0));
      const point = sum(points);
      const d = point.reduce((total, n, k) => total + (n - p[k]) ** 2, 0);
      if (d >= far) continue;
      far = d;
      best = { point, normal: unit(sum(normals)) };
    }
  }
  return best;
}

const HEX = /^#[\da-f]{6}$/i;
// '#rrggbb' -> [r, g, b] tuyến tính, cùng thang với màu đỉnh của mô hình.
export const linear = (hex) => [1, 3, 5].map((i) => {
  const c = parseInt(hex.slice(i, i + 2), 16) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

// Dựng cả tổn thương. shapesOf(key) -> Map(khóa bộ phận -> shape gốc) của một bộ phận hoặc cả nhóm.
// at trong dữ liệu là tỉ lệ 0..1 trong hộp bao của bộ phận of (mặc định chính bộ phận đang sửa): [phải -> trái, dưới -> trên, sau -> trước];
// snap: hút vào bề mặt gần nhất, out: nhô khỏi bề mặt mấy mm.
// coarse > 1: chẻ lưới thưa hơn chừng đó lần, cho máy yếu.
export function buildLesion({ shapes = [], masses = [], camera }, shapesOf, { coarse = 1 } = {}) {
  const boxes = new Map();
  const boxOf = (key) => {
    if (!boxes.has(key)) {
      const box = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
      for (const { points } of shapesOf(key).values()) {
        for (let i = 0; i < points.length; i += 1) {
          box.min[i % 3] = Math.min(box.min[i % 3], points[i]);
          box.max[i % 3] = Math.max(box.max[i % 3], points[i]);
        }
      }
      boxes.set(key, box);
    }
    return boxes.get(key);
  };
  const settle = (item, key) => {
    const out = { ...item };
    for (const [name, value] of Object.entries(item)) if (HEX.test(value)) out[name] = linear(value);
    if (!item.at) return out;
    const { min, max } = boxOf(item.of || key);
    out.at = item.at.map((t, k) => mix(min[k], max[k], t));
    if (item.snap) {
      const { point, normal } = nearest(shapesOf(item.of || key).values(), out.at);
      out.at = point.map((n, k) => n + normal[k] * (item.out || 0) * MM);
    }
    return out;
  };
  const parts = new Map();
  for (const { key, effects } of shapes) {
    const ready = effects.map((effect) => settle(effect, key));
    for (const [unitKey, shape] of shapesOf(key)) {
      const copy = parts.get(unitKey) || { points: [...shape.points], normals: [...shape.normals], colors: [...shape.colors], faces: [...shape.faces] };
      parts.set(unitKey, reshape(copy, ready, coarse));
    }
  }
  return { parts, masses: masses.map((mass) => blob(settle(mass, mass.of))), center: settle(camera, camera.of).at };
}
