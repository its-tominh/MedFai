// Khung cơ thể người 3D của trang Study. Chỉ được import() động từ study.js, nên Guessing và Quiz không phải tải file này.
// Dùng lại Three.js, open-anatomy-3d (importmap trong index.html) và từ điển anatomyVi.js của Guessing.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { ANATOMY_BY_KEY, ATTRIBUTION, jointAnchor, modelUrl, structuresFor } from 'open-anatomy-3d';
import { formatAnatomyInfo } from './anatomyVi.js';

const TAP_MAX_MOVE_PX = 6;
const GLIDE_MS = 520;
const GHOST_OPACITY = 0.13;
const VIEW_BAR_PX = 52;
const SKIN_OPACITY = 0.35;
const VIEW_DIR = { front: [0, 0, 1], back: [0, 0, -1], left: [1, 0, 0], right: [-1, 0, 0] };

export { ATTRIBUTION };

// callbacks: onPick(key), onHover(info | null, clientX, clientY), onProgress(loaded, total), onLost()
export function createBodyViewer(host, callbacks) {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const lowPower = document.documentElement.classList.contains('is-low-power');
  const abort = new AbortController();
  const on = (target, type, fn) => target.addEventListener(type, fn, { signal: abort.signal });

  const renderer = new THREE.WebGLRenderer({
    alpha: true, antialias: !lowPower, powerPreference: lowPower ? 'low-power' : 'high-performance',
  });
  renderer.setPixelRatio(lowPower ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  const canvas = renderer.domElement;
  host.replaceChildren(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(36, 1, 0.02, 30);
  camera.position.set(0, 0, 3);
  scene.add(new THREE.HemisphereLight(0xfffaf2, 0x9aa3b2, 1.15));
  for (const [color, power, x, y, z] of [[0xfff7ea, 1.35, 2.2, 3, 3.2], [0xdbe8ff, 0.65, -2.5, 1.2, -2], [0xffe7d1, 0.45, 0, 2.4, -3]]) {
    const light = new THREE.DirectionalLight(color, power);
    light.position.set(x, y, z);
    scene.add(light);
  }

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = !reduceMotion.matches;
  controls.dampingFactor = 0.08;
  controls.minDistance = 0.18;
  controls.maxDistance = 5.5;

  const hoverColor = new THREE.Color(0x552212);
  const selectColor = new THREE.Color(0x6e2a14);
  const pickedColor = new THREE.Color(0xa8431f);

  let model = null;
  let bodyBox = new THREE.Box3();
  let sex = null;
  let meshes = [];
  let layers = new Set();
  let focusKeys = new Set();
  let pickedKey = null;
  let hoverKey = null;
  let glide = null;
  let frame = 0;
  let hoverFrame = 0;
  let loadSeq = 0;
  let dragging = false;
  let disposed = false;

  // ---------- Vẽ theo nhu cầu: đứng yên thì không tốn GPU ----------

  function invalidate() {
    if (!frame && !disposed) frame = requestAnimationFrame(render);
  }

  function render(now) {
    frame = 0;
    if (disposed) return;
    if (glide) {
      const t = Math.min(1, Math.max(0, now - glide.startedAt) / GLIDE_MS);
      const eased = 1 - (1 - t) ** 3;
      camera.position.lerpVectors(glide.fromPos, glide.toPos, eased);
      controls.target.lerpVectors(glide.fromTarget, glide.toTarget, eased);
      if (t >= 1) glide = null;
    }
    controls.update();   // còn quán tính thì phát "change", tự gọi lại invalidate()
    renderer.render(scene, camera);
    if (glide) invalidate();
  }

  function resize() {
    const width = Math.max(1, Math.round(host.clientWidth));
    const height = Math.max(1, Math.round(host.clientHeight));
    camera.aspect = width / height;
    // Dời hình lên một chút để hàng nút góc nhìn ở đáy khung không che bộ phận đang xem.
    camera.setViewOffset(width, height, 0, VIEW_BAR_PX / 2, width, height);
    renderer.setSize(width, height, false);
    invalidate();
  }
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);

  // ---------- Góc nhìn ----------

  function moveCamera(toPos, toTarget, immediate) {
    if (immediate || reduceMotion.matches) {
      glide = null;
      camera.position.copy(toPos);
      controls.target.copy(toTarget);
    } else {
      glide = {
        startedAt: performance.now(),
        fromPos: camera.position.clone(), toPos,
        fromTarget: controls.target.clone(), toTarget,
      };
    }
    invalidate();
  }

  function frameBox(box, view, immediate) {
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const dir = new THREE.Vector3(...(VIEW_DIR[view] || VIEW_DIR.front));
    const across = Math.abs(dir.x) > 0.5 ? size.z : size.x;
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const usable = Math.max(0.5, 1 - VIEW_BAR_PX / Math.max(1, host.clientHeight));
    const dist = Math.max(size.y / (2 * tan * usable), across / (2 * tan * camera.aspect)) * 1.22 + Math.max(size.x, size.z) / 2;
    moveCamera(center.clone().addScaledVector(dir, Math.max(0.42, dist)), center, immediate);
  }

  function focusBox() {
    const box = new THREE.Box3();
    for (const mesh of meshes) if (focusKeys.has(mesh.userData.key)) box.expandByObject(mesh);
    return box.isEmpty() ? bodyBox.clone() : box;
  }

  // ---------- Màu, độ mờ và lớp ----------

  const materialsOf = (mesh) => (Array.isArray(mesh.material) ? mesh.material : [mesh.material]);

  function paint() {
    const onlySkin = layers.size === 1 && layers.has('skin');
    for (const mesh of meshes) {
      const { key, system } = mesh.userData;
      const focused = focusKeys.has(key);
      const ghost = focusKeys.size > 0 && !focused;
      mesh.visible = layers.has(system) || focused;
      for (const mat of materialsOf(mesh)) {
        const opacity = ghost ? GHOST_OPACITY : system === 'skin' && !onlySkin ? SKIN_OPACITY : mat.userData.opacity;
        const transparent = opacity < 1 || mat.userData.transparent;
        if (mat.transparent !== transparent) mat.needsUpdate = true;
        mat.transparent = transparent;
        mat.opacity = opacity;
        mat.depthWrite = !(system === 'skin' && transparent);
        if (!mat.emissive) continue;
        if (key === pickedKey) mat.emissive.copy(pickedColor);
        else if (key === hoverKey) mat.emissive.copy(hoverColor);
        else if (focused && system !== 'skin') mat.emissive.copy(selectColor);
        else mat.emissive.copy(mat.userData.emissive);
      }
    }
    invalidate();
  }

  // ---------- Nạp mô hình ----------

  function disposeTree(root) {
    root?.traverse((obj) => {
      obj.geometry?.dispose();
      if (!obj.material) return;
      for (const mat of materialsOf(obj)) {
        for (const value of Object.values(mat)) if (value?.isTexture) value.dispose();
        mat.dispose();
      }
    });
  }

  function register(mesh, key) {
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => m.clone()) : mesh.material.clone();
    for (const mat of materialsOf(mesh)) {
      // Tệp GLB không kèm màu nên mặc định ra màu xám đen: lấy màu gợi ý trong catalog của bộ mô hình.
      mat.color.set(ANATOMY_BY_KEY[key].color);
      mat.metalness = 0;
      mat.roughness = 0.62;
      mat.userData = { opacity: mat.opacity, transparent: mat.transparent, emissive: mat.emissive?.clone() };
    }
    mesh.userData.key = key;
    mesh.userData.system = ANATOMY_BY_KEY[key].system;
    meshes.push(mesh);
  }

  function keyOf(obj) {
    for (let cur = obj; cur; cur = cur.parent) if (ANATOMY_BY_KEY[cur.name]) return cur.name;
    return null;
  }

  // Trả về false khi bị một lần nạp mới hơn (hoặc dispose) thay thế.
  async function load(nextSex) {
    if (nextSex === sex && model) return true;
    const seq = ++loadSeq;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(modelUrl(nextSex), (e) => {
      if (seq === loadSeq && !disposed) callbacks.onProgress?.(e.loaded, e.total);
    });
    if (seq !== loadSeq || disposed) {
      disposeTree(gltf.scene);
      return false;
    }

    if (model) {
      scene.remove(model);
      disposeTree(model);
    }
    meshes = [];
    hoverKey = null;
    sex = nextSex;
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const offset = new THREE.Box3().setFromObject(root).getCenter(new THREE.Vector3());
    root.position.sub(offset);
    model = new THREE.Group();
    model.add(root);
    const found = [];
    root.traverse((obj) => { if (obj.isMesh) found.push(obj); });
    for (const mesh of found) {
      const key = keyOf(mesh);
      if (key) register(mesh, key);
    }

    // Khớp trong bộ mô hình chỉ là tọa độ, nên dựng một quả cầu nhỏ để thấy và bấm được.
    const jointShape = new THREE.SphereGeometry(0.024, 20, 14);
    const jointMaterial = new THREE.MeshStandardMaterial({ color: 0xe0532c, roughness: 0.4 });
    for (const entry of structuresFor(sex)) {
      const anchor = entry.system === 'joints' ? jointAnchor(entry, sex) : null;
      if (!anchor) continue;
      const ball = new THREE.Mesh(jointShape, jointMaterial);
      ball.position.set(...anchor).sub(offset);
      model.add(ball);
      register(ball, entry.key);
    }
    jointMaterial.dispose();
    scene.add(model);
    model.updateMatrixWorld(true);
    bodyBox = new THREE.Box3().setFromObject(root);
    return true;
  }

  // ---------- Rê chuột và chọn bộ phận ----------

  const raycaster = new THREE.Raycaster();
  function hitAt(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height || !meshes.length) return null;
    raycaster.setFromCamera(new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    ), camera);
    const onlySkin = layers.size === 1 && layers.has('skin');
    const targets = meshes.filter((m) => m.visible && (onlySkin || m.userData.system !== 'skin'));
    const hits = raycaster.intersectObjects(targets, false);
    // Bộ phận đang học nằm sau lớp làm mờ vẫn phải bấm trúng được.
    const hit = hits.find((h) => focusKeys.has(h.object.userData.key)) || hits[0];
    return hit?.object.userData.key || null;
  }

  function setHover(key, x, y) {
    if (key !== hoverKey) {
      hoverKey = key;
      host.classList.toggle('is-hovering', Boolean(key));
      paint();
    }
    callbacks.onHover?.(key ? formatAnatomyInfo(key, ANATOMY_BY_KEY[key]) : null, x, y);
  }

  controls.addEventListener('change', invalidate);
  controls.addEventListener('start', () => {
    glide = null;
    dragging = true;
    host.classList.add('is-dragging');
    setHover(null);
  });
  controls.addEventListener('end', () => {
    dragging = false;
    host.classList.remove('is-dragging');
  });

  let pointer = null;
  let press = null;
  on(canvas, 'pointermove', (e) => {
    if (dragging || e.pointerType === 'touch') return;
    pointer = [e.clientX, e.clientY];
    if (hoverFrame) return;
    hoverFrame = requestAnimationFrame(() => {
      hoverFrame = 0;
      if (!disposed && pointer && !dragging) setHover(hitAt(...pointer), ...pointer);
    });
  });
  on(canvas, 'pointerleave', () => { pointer = null; setHover(null); });
  on(canvas, 'pointerdown', (e) => { press = e.isPrimary ? [e.clientX, e.clientY] : null; });
  on(canvas, 'pointerup', (e) => {
    if (!press) return;
    const moved = Math.hypot(e.clientX - press[0], e.clientY - press[1]);
    press = null;
    if (moved > TAP_MAX_MOVE_PX) return;
    const key = hitAt(e.clientX, e.clientY);
    if (key) callbacks.onPick?.(key);
  });
  on(canvas, 'webglcontextlost', (e) => {
    e.preventDefault();
    if (!disposed) callbacks.onLost?.();
  });

  resize();

  return {
    load,
    get sex() { return sex; },
    get layers() { return new Set(layers); },
    // target = { layers, meshes, view } trong study-mesh-map.json. keepCamera: người dùng vừa bấm trên mô hình.
    show(target, { picked = null, keepCamera = false, immediate = false } = {}) {
      layers = new Set(target.layers);
      focusKeys = new Set(target.meshes);
      pickedKey = picked;
      paint();
      if (!keepCamera) frameBox(focusBox(), target.view, immediate);
    },
    setLayer(name, visible) {
      if (visible) layers.add(name);
      else layers.delete(name);
      paint();
    },
    look(view) {
      frameBox(view === 'reset' ? bodyBox : focusBox(), view, false);
    },
    dispose() {
      disposed = true;
      loadSeq += 1;
      cancelAnimationFrame(frame);
      cancelAnimationFrame(hoverFrame);
      abort.abort();
      resizeObserver.disconnect();
      controls.dispose();
      disposeTree(model);
      meshes = [];
      renderer.dispose();
      // Trả context ngay: trình duyệt chỉ cho một số ít context WebGL, chuyển màn nhiều lần sẽ cạn.
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
