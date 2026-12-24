// Gắn tổn thương minh hoạ (lesionShape.js, /data/case-lesions.json) lên cơ thể 3D của Đoán bệnh và Ca trực.
// Chỉ thay lưới của vài bộ phận qua viewer.rig nên gỡ ra là trở lại mô hình gốc.
import * as THREE from 'three';
import { buildLesion } from './lesionShape.js';
import { SOLID_LAYER } from './stillRender.js';

const LESION_DISTANCE = 0.16;   // mét, gần hơn mức thường để thấy rõ xương nhỏ
const SIDES = { front: [0, 0, 1], back: [0, 0, -1], left: [1, 0, 0], right: [-1, 0, 0] };

// Mesh nén có tỉ lệ và vị trí riêng, nút cha chỉ dời chỗ (xem bodyViewer3d.js, register).
const originOf = (mesh) => mesh.parent.getWorldPosition(new THREE.Vector3()).add(mesh.userData.home);

function shapeOf(mesh) {
  const { index, attributes: { position, normal, color }, userData: { far } } = mesh.userData.healthy || mesh.geometry;
  const origin = originOf(mesh).toArray();
  const scale = mesh.userData.homeScale;
  const shape = { points: [], normals: [], colors: [], faces: [...index.array.subarray(0, far || index.count)] };
  for (let v = 0; v < position.count; v += 1) {
    shape.points.push(position.getX(v) * scale + origin[0], position.getY(v) * scale + origin[1], position.getZ(v) * scale + origin[2]);
    shape.normals.push(normal.getX(v), normal.getY(v), normal.getZ(v));
    shape.colors.push(color.getX(v), color.getY(v), color.getZ(v));
  }
  return shape;
}

function geometryOf({ points, normals, colors, faces }, origin = [0, 0, 0], scale = 1) {
  const count = points.length / 3;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(points, (p, i) => (p - origin[i % 3]) / scale), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from(normals), 3));
  // Bốn kênh như màu gốc của mô hình, để dùng lại đúng shader đã biên dịch.
  const paint = new Uint8Array(count * 4).fill(255);
  for (let i = 0; i < colors.length; i += 1) paint[Math.floor(i / 3) * 4 + (i % 3)] = Math.round(Math.min(1, Math.max(0, colors[i])) * 255);
  geometry.setAttribute('color', new THREE.BufferAttribute(paint, 4, true));
  geometry.setIndex(new THREE.BufferAttribute(count > 65535 ? Uint32Array.from(faces) : Uint16Array.from(faces), 1));
  return geometry;
}

// Viền đánh dấu dùng chung lưới với bộ phận nên phải đổi theo.
function wear(mesh, geometry) {
  mesh.geometry = geometry;
  if (mesh.userData.outline) mesh.userData.outline.geometry = geometry;
  const { far } = geometry.userData;
  if (far) geometry.setDrawRange(0, far);
}

export function createLesion(viewer) {
  let swaps = [];      // { mesh, healthy, sick }
  let masses = [];     // khối thêm vào: sỏi, u, cục máu đông
  let model = null;
  let spot = null;     // chỗ tổn thương để đưa camera tới: { box, reach, view }

  const { rig } = viewer;
  const partsOf = (key) => (rig.parts.has(key) ? [[key, rig.parts.get(key)]] : [...rig.parts].filter(([, part]) => part.info.groupKey === key));

  // on = false: trả bộ phận về hình lành để so sánh.
  function show(on) {
    for (const { mesh, healthy, sick } of swaps) wear(mesh, on ? sick : healthy);
    for (const mass of masses) mass.visible = on;
    rig.changed(swaps.map(({ mesh }) => mesh));
  }

  function clear() {
    // Mô hình đã bị thay (đổi giới tính, đổi độ nét) thì lưới cũ đi theo nó.
    if (swaps.length || masses.length) show(false);
    for (const { mesh, sick } of swaps) {
      delete mesh.userData.healthy;
      sick.dispose();
    }
    for (const mass of masses) {
      mass.removeFromParent();
      mass.geometry.dispose();
      mass.material.dispose();
    }
    swaps = [];
    masses = [];
    model = null;
    spot = null;
  }

  return {
    // Dựng tổn thương trên mô hình đang có mà chưa hiện. Mọi bộ phận phải có mặt, thiếu thì báo lỗi.
    build(lesion) {
      clear();
      model = rig.model;
      const meshOf = new Map();
      const shapes = new Map();
      const built = buildLesion(lesion, (key) => {
        if (!shapes.has(key)) {
          const found = partsOf(key).map(([unit, part]) => {
            meshOf.set(unit, part.meshes[0]);
            return [unit, shapeOf(part.meshes[0])];
          });
          if (!found.length) throw new Error(`Mô hình không có ${key}`);
          shapes.set(key, new Map(found));
        }
        return shapes.get(key);
      }, { coarse: viewer.lite ? 1.5 : 1 });
      for (const [unit, shape] of built.parts) {
        const mesh = meshOf.get(unit);
        const sick = geometryOf(shape, originOf(mesh).toArray(), mesh.userData.homeScale);
        mesh.userData.healthy = mesh.geometry;
        swaps.push({ mesh, healthy: mesh.geometry, sick });
      }
      masses = built.masses.map((shape, i) => {
        const { gloss = 0.4 } = lesion.masses[i];
        const mass = new THREE.Mesh(geometryOf(shape), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: gloss }));
        mass.castShadow = mass.receiveShadow = true;
        mass.layers.enable(SOLID_LAYER);
        mass.visible = false;
        model.add(mass);
        return mass;
      });
      const reach = lesion.camera.mm / 1000;
      spot = { box: new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(...built.center), new THREE.Vector3().setScalar(reach * 2)), reach, view: lesion.camera.view };
    },
    // Đưa camera tới chỗ tổn thương. side: 'front' | 'back' | 'left' | 'right', bỏ trống là góc nhìn rõ nhất;
    // covered: phần bề ngang khung (0..1) bị cột bên trái che, hình dời sang phải để tránh.
    frame({ side = null, immediate = false, covered = 0 } = {}) {
      const view = SIDES[side] || spot.view;
      const toLeft = new THREE.Vector3(-view[2], 0, view[0]).normalize();
      rig.frame(spot.box.clone().translate(toLeft.multiplyScalar(covered * spot.reach * 1.3)), view, immediate, 1, LESION_DISTANCE);
    },
    show,
    clear,
    // Mô hình đã bị thay thì phải dựng lại.
    get ready() { return model !== null && model === rig.model; },
  };
}
