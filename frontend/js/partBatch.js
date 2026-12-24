// Vẽ gộp cho khung 3D (bodyViewer3d.js): các bộ phận cùng lớp được dồn vào một lưới chung, còn trạng thái riêng của
// từng bộ phận (chỗ đứng, ẩn hiện, màu, vân) nằm trong một ảnh số nhỏ mà shader đọc theo số thứ tự bộ phận.
// Một khung hình nhờ vậy chỉ còn vài lệnh vẽ thay vì cả nghìn, nên điện thoại và máy yếu xoay mượt.
// Lưới riêng của từng bộ phận vẫn còn để dò tia, cắt lát, đo hộp bao và để vẽ riêng khi cần (có viền, có tổn thương).
import * as THREE from 'three';

// Mỗi bộ phận là một hàng, mỗi cột bốn số.
const STATE = 0;                // x: 1 = đặc, số âm = độ mờ của lớp mờ, 0 = không vẽ; y: tỉ lệ gốc của lưới; z: số thứ tự khi dò
const PLACE = 1;                // xyz: chỗ đứng, w: tỉ lệ
const COLUMN_OF = { partTone: 2, memTint: 3, partGlow: 4, grainFiber: 5, grainFlat: 6, grainLook: 7 };
const COLUMNS = 8;
const MAX_RUNS = 24;            // số đoạn vẽ nhiều nhất của một lớp
const SHORT_GAP = 6000;         // hai đoạn cách nhau ít hơn mức này (chỉ mục) thì vẽ liền
const SHOWN = { solid: 'partState.x > 0.5', ghost: 'partState.x < 0.0' };

// Đặt mỗi đỉnh vào chỗ của bộ phận chứa nó và chuyển các giá trị names sang fragment shader.
// Bộ phận không vẽ ở lượt này thì mọi đỉnh dồn về một điểm ngoài khung.
function placeVertices(shader, data, shown, names) {
  const flats = names.map((name) => `flat varying vec4 ${name};\n`).join('');
  shader.uniforms.partData = { value: data };
  shader.fragmentShader = flats + shader.fragmentShader;
  shader.vertexShader = `attribute float partId;\nuniform highp sampler2D partData;\n${flats}`
    + `vec4 partRow(int column) { return texelFetch(partData, ivec2(column, int(partId)), 0); }\n${shader.vertexShader.replace(
      '#include <begin_vertex>',
      `vec4 partState = partRow(${STATE});\nfloat grainSize = partState.y;\n${names.map((name) => `${name} = partRow(${COLUMN_OF[name]});\n`).join('')}`
      + '#include <begin_vertex>'
    ).replace(
      '#include <begin_vertex>',
      `vec4 partPlace = partRow(${PLACE});\nvec3 transformed = position * partPlace.w + partPlace.xyz;`
    ).replace(
      '#include <project_vertex>',
      `#include <project_vertex>\nif (!(${SHOWN[shown]})) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);`
    )}`;
}

// Mảng số gốc của một thuộc tính, bước nhảy và chỗ bắt đầu.
const rawOf = (attribute) => (attribute.isInterleavedBufferAttribute
  ? { array: attribute.data.array, stride: attribute.data.stride, offset: attribute.offset }
  : { array: attribute.array, stride: attribute.itemSize, offset: 0 });

// Chỉ gộp được lưới nén theo đúng kiểu số của các tệp trong frontend/models/.
export function canBatch({ index, attributes: { position, normal, color } }) {
  return Boolean(index && position && normal && color)
    && rawOf(position).array instanceof Int16Array && rawOf(normal).array instanceof Int8Array && rawOf(color).array instanceof Uint8Array;
}

function copyInto(target, attribute, at, size) {
  const { array, stride, offset } = rawOf(attribute);
  const { count } = attribute;
  if (stride === 4 && !offset) {
    target.set(array.subarray(0, count * 4), at * 4);
    return;
  }
  for (let v = 0; v < count; v += 1) for (let k = 0; k < size; k += 1) target[(at + v) * 4 + k] = array[v * stride + offset + k];
}

const nearCount = ({ index, userData: { far } }) => far || index.count;

// Dồn các lưới vào một: đỉnh nối tiếp nhau, chỉ mục gồm toàn bộ mức đủ rồi tới toàn bộ mức thưa (dùng khi xoay).
function merge(meshes, rowOf) {
  const shapes = meshes.map((mesh) => mesh.geometry);
  const hasFar = shapes.some((geometry) => geometry.userData.far);
  const farCount = (geometry) => (geometry.userData.far ? geometry.index.count - geometry.userData.far : geometry.index.count);
  const total = (of) => shapes.reduce((sum, geometry) => sum + of(geometry), 0);
  const vertices = total((geometry) => geometry.attributes.position.count);
  const near = total(nearCount);
  const points = new Int16Array(vertices * 4);
  const normals = new Int8Array(vertices * 4);
  const colors = new Uint8Array(vertices * 4);
  const index = new Uint32Array(near + (hasFar ? total(farCount) : 0));
  const spans = new Map();   // mesh -> đỉnh đầu tiên và đoạn chỉ mục ở hai mức
  const copyIndex = (source, from, size, at, base) => { for (let i = 0; i < size; i += 1) index[at + i] = source[from + i] + base; };
  let base = 0;
  let nearAt = 0;
  let farAt = near;
  for (const mesh of meshes) {
    const { geometry } = mesh;
    const { index: { array: source }, attributes: { position, normal, color }, userData: { far = 0 } } = geometry;
    const row = rowOf(mesh);
    copyInto(points, position, base, 3);
    copyInto(normals, normal, base, 3);
    copyInto(colors, color, base, 4);
    for (let v = base; v < base + position.count; v += 1) points[v * 4 + 3] = row;
    const full = nearCount(geometry);
    const span = { base, near: [nearAt, nearAt + full] };
    copyIndex(source, 0, full, nearAt, base);
    nearAt += full;
    if (hasFar) {
      const size = farCount(geometry);
      span.far = [farAt, farAt + size];
      copyIndex(source, far, size, farAt, base);
      farAt += size;
    }
    spans.set(mesh, span);
    base += position.count;
  }
  // Card đồ họa giữ bản của nó rồi thì bỏ bản trong bộ nhớ máy.
  const once = (buffer) => { buffer.onUpload(() => { buffer.array = null; }); return buffer; };
  const place = once(new THREE.InterleavedBuffer(points, 4));
  return {
    vertices, spans,
    index: once(new THREE.BufferAttribute(index, 1)),
    attributes: {
      position: new THREE.InterleavedBufferAttribute(place, 3, 0, true),
      partId: new THREE.InterleavedBufferAttribute(place, 1, 3, false),
      normal: new THREE.InterleavedBufferAttribute(once(new THREE.InterleavedBuffer(normals, 4)), 3, 0, true),
      color: once(new THREE.BufferAttribute(colors, 4, true)),
    },
  };
}

// Các đoạn chỉ mục phải vẽ, gộp những đoạn nằm sát nhau.
function joinRuns(spans) {
  const runs = [];
  for (const [from, to] of spans.sort((a, b) => a[0] - b[0])) {
    const last = runs.at(-1);
    if (last && from - last[1] <= SHORT_GAP) last[1] = Math.max(last[1], to);
    else runs.push([from, to]);
  }
  while (runs.length > MAX_RUNS) {
    let tight = 1;
    for (let i = 2; i < runs.length; i += 1) if (runs[i][0] - runs[i - 1][1] < runs[tight][0] - runs[tight - 1][1]) tight = i;
    runs[tight - 1][1] = runs[tight][1];
    runs.splice(tight, 1);
  }
  return runs;
}

// units: [{ mesh, system, id, size, values: { partTone, memTint... } }], values là Vector4 theo tên trong COLUMN_OF.
// surface(system, ghost): { material, names } của một lớp; names là các giá trị riêng mà mặt ngoài của lớp đó dùng.
// orderOf(system, ghost): thứ tự vẽ.
export function createPartBatches(units, { surface, orderOf }) {
  const group = new THREE.Group();
  const rows = new Map(units.map(({ mesh }, row) => [mesh, row]));
  const shapes = new Map(units.map(({ mesh }) => [mesh, mesh.geometry]));
  const values = new Float32Array(Math.max(1, units.length) * COLUMNS * 4);
  const data = new THREE.DataTexture(values, COLUMNS, Math.max(1, units.length), THREE.RGBAFormat, THREE.FloatType);
  let dirty = true;
  let rangesOld = true;
  let coarse = false;
  let bones = null;              // { skeleton, weigh } khi cơ thể đang tạo dáng

  function write(mesh, column, x, y, z, w) {
    const row = rows.get(mesh);
    if (row === undefined) return;
    const at = (row * COLUMNS + column) * 4;
    values[at] = x;
    values[at + 1] = y;
    values[at + 2] = z;
    values[at + 3] = w;
    dirty = true;
  }
  const set = (mesh, name, { x, y, z, w }) => write(mesh, COLUMN_OF[name], x, y, z, w);
  const place = (mesh) => write(mesh, PLACE, mesh.position.x, mesh.position.y, mesh.position.z, mesh.scale.x);
  const stateAt = (mesh) => (rows.get(mesh) * COLUMNS + STATE) * 4;

  for (const { mesh, id, size, values: own } of units) {
    write(mesh, STATE, 0, size, id, 0);
    place(mesh);
    for (const name of Object.keys(own)) set(mesh, name, own[name]);
  }

  function dress(material, shown, names = []) {
    const own = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
      own.call(material, shader, renderer);
      placeVertices(shader, data, shown, names);
    };
    material.customProgramCacheKey = () => `medfai-batch-${shown}-${key}`;
    return material;
  }
  // Vật liệu phụ dùng chung cho mọi lớp: chỉ độ sâu (che khuất), màu số thứ tự (dò bộ phận đang thấy), bóng đổ.
  const named = (material, name) => { material.customProgramCacheKey = () => name; return material; };
  const ids = named(new THREE.MeshBasicMaterial({ toneMapped: false }), 'ids');
  ids.onBeforeCompile = (shader) => {
    shader.vertexShader = `flat varying vec3 idColor;\n${shader.vertexShader}`.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\nidColor = (vec3(mod(partState.z, 16.0), mod(floor(partState.z / 16.0), 16.0), floor(partState.z / 256.0)) * 16.0 + 8.0) / 255.0;'
    );
    shader.fragmentShader = `flat varying vec3 idColor;\n${shader.fragmentShader}`.replace(
      '#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = idColor;'
    );
  };
  const passes = {
    depth: dress(named(new THREE.MeshBasicMaterial({ colorWrite: false }), 'depth'), 'solid'),
    ids: dress(ids, 'solid'),
  };
  const shadow = dress(named(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), 'shadow'), 'solid');

  const systems = new Map();
  for (const { mesh, system } of units) {
    if (!systems.has(system)) systems.set(system, []);
    systems.get(system).push(mesh);
  }
  const bulks = [...systems].map(([system, meshes]) => {
    const make = (ghost) => {
      const { material, names } = surface(system, ghost);
      // Vật liệu để trong mảng thì three.js vẽ theo từng đoạn (geometry.groups).
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), [dress(material, ghost ? 'ghost' : 'solid', names)]);
      mesh.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2);
      mesh.renderOrder = orderOf(system, ghost);
      mesh.frustumCulled = mesh.visible = false;
      mesh.raycast = () => {};
      mesh.userData.bulk = true;
      if (!ghost) {
        mesh.castShadow = true;
        mesh.customDepthMaterial = shadow;
      }
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };
    return { meshes, solid: make(false), ghost: make(true), merged: null };
  });

  // Lớp nào hiện ra lần đầu thì mới dồn lưới của lớp đó. Lượt đặc và lượt mờ dùng chung đỉnh và chỉ mục.
  function build(bulk) {
    bulk.merged = merge(bulk.meshes, (mesh) => rows.get(mesh));
    for (const { geometry } of [bulk.solid, bulk.ghost]) {
      for (const [name, attribute] of Object.entries(bulk.merged.attributes)) geometry.setAttribute(name, attribute);
      geometry.setIndex(bulk.merged.index);
    }
    if (bones) addBones(bulk);
  }

  function setRanges() {
    rangesOld = false;
    for (const bulk of bulks) {
      const solid = bulk.meshes.filter((mesh) => values[stateAt(mesh)] > 0);
      const ghost = bulk.meshes.filter((mesh) => values[stateAt(mesh)] < 0);
      if (!bulk.merged && (solid.length || ghost.length)) build(bulk);
      for (const [target, shown] of [[bulk.solid, solid], [bulk.ghost, ghost]]) {
        target.visible = shown.length > 0;
        target.geometry.clearGroups();
        if (!shown.length) continue;
        const spans = shown.map((mesh) => { const span = bulk.merged.spans.get(mesh); return coarse && span.far ? span.far : span.near; });
        for (const [from, to] of joinRuns(spans)) target.geometry.addGroup(from, to - from, 0);
        if (bones) for (const mesh of shown) weigh(bulk, mesh);
      }
    }
  }

  // ---------- Tạo dáng (simPose.js) ----------

  function addBones(bulk) {
    const { vertices } = bulk.merged;
    bulk.skin = {
      done: new Set(),
      skinIndex: new THREE.BufferAttribute(new Uint8Array(vertices * 4), 4),
      skinWeight: new THREE.BufferAttribute(new Uint8Array(vertices * 4), 4, true),
    };
    for (const mesh of [bulk.solid, bulk.ghost]) {
      mesh.geometry.setAttribute('skinIndex', bulk.skin.skinIndex);
      mesh.geometry.setAttribute('skinWeight', bulk.skin.skinWeight);
      mesh.updateWorldMatrix(true, false);
      mesh.isSkinnedMesh = true;
      mesh.skeleton = bones.skeleton;
      mesh.bindMatrix = mesh.matrixWorld.clone();
      mesh.bindMatrixInverse = mesh.matrixWorld.clone().invert();
    }
  }

  // Bộ phận hiện ra tới đâu thì tính trọng số xương tới đó.
  function weigh(bulk, mesh) {
    const { done, skinIndex, skinWeight } = bulk.skin;
    if (done.has(mesh)) return;
    done.add(mesh);
    const at = bulk.merged.spans.get(mesh).base * 4;
    const own = bones.weigh(mesh);
    for (const [attribute, source] of [[skinIndex, own.index], [skinWeight, own.weight]]) {
      attribute.array.set(source, at);
      attribute.addUpdateRange(at, source.length);
      attribute.needsUpdate = true;
    }
  }

  function dropBones(bulk) {
    if (!bulk.skin) return;
    for (const mesh of [bulk.solid, bulk.ghost]) {
      mesh.geometry.deleteAttribute('skinIndex');
      mesh.geometry.deleteAttribute('skinWeight');
      for (const name of ['isSkinnedMesh', 'skeleton', 'bindMatrix', 'bindMatrixInverse']) delete mesh[name];
    }
    bulk.skin = null;
  }

  return {
    group,
    // Lưới đang nằm trong phần gộp. Lưới đã bị thay hình (tổn thương) thì phải vẽ riêng.
    holds: (mesh) => shapes.get(mesh) === mesh.geometry,
    // opacity: 1 = đặc, dưới 1 = lớp mờ, 0 = không vẽ ở phần gộp.
    show(mesh, opacity) {
      if (!rows.has(mesh)) return;
      const at = stateAt(mesh);
      const next = Math.fround(opacity > 0 && opacity < 1 ? -opacity : opacity);
      if (values[at] === next) return;
      values[at] = next;
      dirty = rangesOld = true;
    },
    place,
    set,
    setCoarse(on) {
      if (coarse === on) return;
      coarse = on;
      rangesOld = true;
    },
    // Gọi ngay trước mỗi lần vẽ.
    flush() {
      if (rangesOld) setRanges();
      if (dirty) data.needsUpdate = true;
      dirty = false;
    },
    // Vẽ phần đặc bằng một vật liệu phụ ('depth' hoặc 'ids') trong lúc chạy draw(); phần mờ tạm ẩn.
    drawAs(name, draw) {
      this.flush();
      const before = bulks.map(({ solid, ghost }) => [solid, solid.material, ghost, ghost.visible]);
      for (const [solid, , ghost] of before) {
        solid.material = [passes[name]];
        ghost.visible = false;
      }
      draw();
      for (const [solid, material, ghost, visible] of before) {
        solid.material = material;
        ghost.visible = visible;
      }
    },
    // next: { skeleton, weigh(mesh) -> { index, weight } } (4 xương mỗi đỉnh, trọng số 0..255); null = trở lại tư thế gốc.
    setBones(next) {
      if (!next) bulks.forEach(dropBones);
      bones = next;
      if (next) for (const bulk of bulks) if (bulk.merged) addBones(bulk);
      rangesOld = true;
    },
    dispose() {
      for (const { solid, ghost } of bulks) {
        for (const mesh of [solid, ghost]) {
          mesh.geometry.dispose();
          mesh.material[0].dispose();
        }
      }
      for (const material of [...Object.values(passes), shadow]) material.dispose();
      data.dispose();
      group.removeFromParent();
    },
  };
}
