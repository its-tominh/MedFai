// Dò tia nhanh cho mô hình nhiều tam giác: chia mỗi lưới thành cụm 64 tam giác liền nhau, chỉ xét cụm có hộp bao bị tia cắt.
// geometry.userData.far: từ vị trí đó trở đi là chỉ mục của mức chi tiết thưa, không dò.
// Chỉ dùng cho mesh tĩnh, có chỉ mục và vật liệu một mặt; hình dời hay xoay cả mesh thì vẫn đúng.
import * as THREE from 'three';

const CLUSTER = 64 * 3;
const boxesOf = new WeakMap();   // geometry -> Float32Array [minX, minY, minZ, maxX, maxY, maxZ, ...]
const inverse = new THREE.Matrix4();
const ray = new THREE.Ray();
const sphere = new THREE.Sphere();
const a = new THREE.Vector3();
const b = new THREE.Vector3();
const c = new THREE.Vector3();
const point = new THREE.Vector3();

function buildBoxes(geometry) {
  const { index, attributes: { position } } = geometry;
  const count = geometry.userData.far || index.count;
  const boxes = new Float32Array(Math.ceil(count / CLUSTER) * 6);
  for (let start = 0, at = 0; start < count; start += CLUSTER, at += 6) {
    boxes.fill(Infinity, at, at + 3);
    boxes.fill(-Infinity, at + 3, at + 6);
    const end = Math.min(start + CLUSTER, count);
    for (let i = start; i < end; i += 1) {
      a.fromBufferAttribute(position, index.getX(i));
      boxes[at] = Math.min(boxes[at], a.x);
      boxes[at + 1] = Math.min(boxes[at + 1], a.y);
      boxes[at + 2] = Math.min(boxes[at + 2], a.z);
      boxes[at + 3] = Math.max(boxes[at + 3], a.x);
      boxes[at + 4] = Math.max(boxes[at + 4], a.y);
      boxes[at + 5] = Math.max(boxes[at + 5], a.z);
    }
  }
  return boxes;
}

export function prepareRaycast(geometry) {
  let boxes = boxesOf.get(geometry);
  if (!boxes) boxesOf.set(geometry, boxes = buildBoxes(geometry));
  return boxes;
}

// Khoảng cách từ gốc tia tới hộp, Infinity khi không cắt.
function boxEntry(boxes, at) {
  const { origin, direction } = ray;
  let near = 0;
  let far = Infinity;
  for (let axis = 0; axis < 3; axis += 1) {
    const from = origin.getComponent(axis);
    const step = direction.getComponent(axis);
    const low = boxes[at + axis];
    const high = boxes[at + 3 + axis];
    if (step === 0) {
      if (from < low || from > high) return Infinity;
      continue;
    }
    const t1 = (low - from) / step;
    const t2 = (high - from) / step;
    near = Math.max(near, Math.min(t1, t2));
    far = Math.min(far, Math.max(t1, t2));
    if (near > far) return Infinity;
  }
  return near;
}

// Gán vào mesh.raycast. Khác bản gốc của Three.js: chỉ trả về điểm chạm gần nhất của mesh, tính từ raycaster.near.
export function clusterRaycast(raycaster, hits) {
  const { geometry, matrixWorld } = this;
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  sphere.copy(geometry.boundingSphere).applyMatrix4(matrixWorld);
  if (!raycaster.ray.intersectsSphere(sphere)) return;

  ray.copy(raycaster.ray).applyMatrix4(inverse.copy(matrixWorld).invert());
  const boxes = prepareRaycast(geometry);
  const { index, attributes: { position } } = geometry;
  const count = geometry.userData.far || index.count;
  // Bỏ qua chỗ chạm gần hơn raycaster.near: phần đã bị mặt phẳng cắt đi (bodyViewer3d.js, setSlice).
  const from = raycaster.near / matrixWorld.getMaxScaleOnAxis();
  let best = Infinity;
  for (let at = 0, start = 0; at < boxes.length; at += 6, start += CLUSTER) {
    if (boxEntry(boxes, at) >= best) continue;
    const end = Math.min(start + CLUSTER, count);
    for (let i = start; i < end; i += 3) {
      a.fromBufferAttribute(position, index.getX(i));
      b.fromBufferAttribute(position, index.getX(i + 1));
      c.fromBufferAttribute(position, index.getX(i + 2));
      if (!ray.intersectTriangle(a, b, c, true, point)) continue;
      const reach = point.distanceTo(ray.origin);
      if (reach >= from && reach < best) best = reach;
    }
  }
  if (best === Infinity) return;
  const world = ray.at(best, new THREE.Vector3()).applyMatrix4(matrixWorld);
  const distance = raycaster.ray.origin.distanceTo(world);
  if (distance >= raycaster.near && distance <= raycaster.far) hits.push({ distance, point: world, object: this });
}
