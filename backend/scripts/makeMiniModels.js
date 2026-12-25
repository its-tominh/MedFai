// Tạo các tệp frontend/models/*-mini.glb từ bản nhẹ *-lite.glb: ít tam giác hơn nhiều, cùng tên bộ phận, để điện thoại mạng yếu
// thấy và xoay được mô hình sớm (load() trong frontend/js/bodyViewer3d.js). Chạy lại mỗi khi bản nhẹ đổi, rồi sửa MINI_VERSION:
//   npm install --no-save meshoptimizer
//   node scripts/makeMiniModels.js
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MODELS = fileURLToPath(new URL('../../frontend/models/', import.meta.url));
// Sai lệch cho phép, tính bằng mét. Các lớp hiện ra đầu tiên (da, cơ, xương) giữ hình kỹ hơn các lớp nằm sâu.
const FIRST_ERROR = 0.0022;
const DEEP_ERROR = 0.005;
const SKIN_COLOR = 0.4;         // màu lệch hết cỡ tính như lệch ngần này mét
const GRID = 8;                 // làm tròn tọa độ về bội số này của int16 cho dễ nén
const NORMAL_BITS = 6;
const COLOR_STEP = 8;
const FIRST = /muscle|_m_|skin|bone|skull|rib|vertebra|femur|tibia|fibula|humerus|radius|ulna|scapula|clavicle|sternum|sacrum|hip|pelvis|mandible|patella|foot|hand|deltoid|biceps|triceps|gluteus|rectus|oblique|latissimus|trapezius|pectoralis/;

const { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } = await import('meshoptimizer').catch(() => {
  console.error('Chưa có meshoptimizer. Chạy: npm install --no-save meshoptimizer');
  process.exit(1);
});
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);

const EXT = 'EXT_meshopt_compression';

function readGlb(file) {
  const bytes = readFileSync(file);
  const jsonLength = bytes.readUInt32LE(12);
  return { json: JSON.parse(bytes.subarray(20, 20 + jsonLength)), bin: bytes.subarray(28 + jsonLength) };
}

function writeGlb(file, json, chunks) {
  const pad = (buffer, fill) => Buffer.concat([buffer, Buffer.alloc((4 - (buffer.length % 4)) % 4, fill)]);
  const text = pad(Buffer.from(JSON.stringify(json)), 0x20);
  const head = Buffer.alloc(20);
  const bin = Buffer.concat(chunks);
  [0x46546c67, 2, 28 + text.length + bin.length, text.length, 0x4e4f534a].forEach((value, i) => head.writeUInt32LE(value, i * 4));
  const binHead = Buffer.alloc(8);
  binHead.writeUInt32LE(bin.length, 0);
  binHead.writeUInt32LE(0x004e4942, 4);
  writeFileSync(file, Buffer.concat([head, text, binHead, bin]));
}

function shrink(name) {
  const { json, bin } = readGlb(`${MODELS}${name}-lite.glb`);
  const { accessors } = json;
  const views = json.bufferViews.map(({ extensions: { [EXT]: view } }) => {
    const out = new Uint8Array(view.count * view.byteStride);
    const from = view.byteOffset || 0;
    MeshoptDecoder.decodeGltfBuffer(out, view.count, view.byteStride, bin.subarray(from, from + view.byteLength), view.mode, view.filter);
    return out;
  });
  const slice = (accessor, Type, perItem) => new Type(views[accessor.bufferView].buffer, accessor.byteOffset || 0, accessor.count * perItem);
  const parentOf = new Map(json.nodes.flatMap((node) => (node.children || []).map((child) => [child, node.name])));
  const nodeOf = new Map(json.nodes.map((node, i) => [node.mesh, i]));

  const indices = [];
  const points = [];
  const normals = [];
  const colors = [];
  let before = 0;
  json.meshes.forEach((mesh, at) => {
    const node = json.nodes[nodeOf.get(at)];
    const [{ attributes, indices: indexAt }] = mesh.primitives;
    const index = Uint32Array.from(slice(accessors[indexAt], Uint16Array, 1));
    const position = slice(accessors[attributes.POSITION], Int16Array, 4);
    const normal = slice(accessors[attributes.NORMAL], Int8Array, 4);
    const color = slice(accessors[attributes.COLOR_0], Uint8Array, 4);
    const meters = Float32Array.from(position, (value) => (value / 32767) * node.scale[0]);
    const first = FIRST.test(`${node.name} ${parentOf.get(nodeOf.get(at))}`) || name.startsWith('more');
    const error = first ? FIRST_ERROR : DEEP_ERROR;
    // Da còn mang màu quần áo, tóc: giữ cả ranh giới màu, không thì áo bị rách.
    let [kept] = node.name.startsWith('skin') || parentOf.get(nodeOf.get(at))?.startsWith('skin')
      ? MeshoptSimplifier.simplifyWithAttributes(index, meters, 4, Float32Array.from(color, (value) => value / 255), 4, [SKIN_COLOR, SKIN_COLOR, SKIN_COLOR], null, 12, error, ['ErrorAbsolute'])
      : MeshoptSimplifier.simplify(index, meters, 4, 12, error, ['ErrorAbsolute']);
    if (!kept.length) kept = index;
    before += index.length;

    const [remap, count] = MeshoptEncoder.reorderMesh(kept, true, true);
    const start = points.length / 4;
    points.length += count * 4;
    normals.length += count * 4;
    colors.length += count * 4;
    remap.forEach((to, from) => {
      if (to === 0xffffffff) return;
      const size = Math.hypot(normal[from * 4], normal[from * 4 + 1], normal[from * 4 + 2]) || 1;
      for (let k = 0; k < 4; k += 1) {
        const value = k < 3 ? Math.round(position[from * 4 + k] / GRID) * GRID : 0;
        const slot = (start + to) * 4 + k;
        points[slot] = value;
        normals[slot] = k < 3 ? normal[from * 4 + k] / size : 0;
        colors[slot] = Math.min(255, Math.round(color[from * 4 + k] / COLOR_STEP) * COLOR_STEP);
      }
    });
    Object.assign(accessors[indexAt], { count: kept.length, byteOffset: indices.length * 2, bufferView: 0 });
    // Giữ min, max của bản nhẹ: hộp bao từng bộ phận (chỗ trên bảng tách rời) không đổi khi thay bản, dù bản này mất vài nhánh mạch nhỏ.
    Object.assign(accessors[attributes.POSITION], { count, byteOffset: start * 8, bufferView: 1 });
    Object.assign(accessors[attributes.NORMAL], { count, byteOffset: start * 4, bufferView: 2 });
    Object.assign(accessors[attributes.COLOR_0], { count, byteOffset: start * 4, bufferView: 3 });
    for (const value of kept) indices.push(value);
  });
  for (const node of json.nodes) for (const key of ['translation', 'scale']) if (node[key]) node[key] = node[key].map((value) => Number(value.toFixed(key === 'scale' ? 6 : 4)));

  const vertices = points.length / 4;
  const bytesOf = (array) => new Uint8Array(array.buffer);
  const streams = [
    { data: bytesOf(Uint16Array.from(indices)), count: indices.length, byteStride: 2, mode: 'TRIANGLES' },
    { data: bytesOf(Int16Array.from(points)), count: vertices, byteStride: 8, mode: 'ATTRIBUTES' },
    { data: MeshoptEncoder.encodeFilterOct(Float32Array.from(normals), vertices, 4, NORMAL_BITS), count: vertices, byteStride: 4, mode: 'ATTRIBUTES', filter: 'OCTAHEDRAL' },
    { data: Uint8Array.from(colors), count: vertices, byteStride: 4, mode: 'ATTRIBUTES' },
  ];
  const chunks = [];
  let packed = 0;
  let raw = 0;
  streams.forEach(({ data, count, byteStride, mode, filter }, i) => {
    const encoded = MeshoptEncoder.encodeGltfBuffer(data, count, byteStride, mode);
    const chunk = Buffer.alloc(Math.ceil(encoded.length / 4) * 4);
    chunk.set(encoded);
    const view = json.bufferViews[i];
    Object.assign(view, { byteOffset: raw, byteLength: count * byteStride });
    view.extensions[EXT] = { buffer: 0, byteOffset: packed, byteLength: encoded.length, mode, byteStride, count, ...(filter && { filter }) };
    chunks.push(chunk);
    packed += chunk.length;
    raw += Math.ceil((count * byteStride) / 4) * 4;
  });
  json.buffers[0].byteLength = packed;
  if (json.buffers[1]) json.buffers[1].byteLength = raw;
  writeGlb(`${MODELS}${name}-mini.glb`, json, chunks);
  console.log(`${name}: ${Math.round(before / 3)} -> ${Math.round(indices.length / 3)} tam giác`);
}

for (const name of ['body-male', 'more-male', 'body-female', 'more-female']) shrink(name);
