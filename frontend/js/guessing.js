// Luồng Guessing: mô hình cơ thể người 3D đa lớp tương tác (nạp lười Three.js + open-anatomy-3d trong enter(), dọn sạch trong leave()).
import { $, debounce, escapeHtml } from './app.js';

const GUESSING_PAGE_TITLE = 'Giải phẫu 3D — LaziFai';
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const SKIN_RAYCAST_THRESHOLD = 0.85;
const TAP_MAX_MOVE_PX = 6;
const GLIDE_MS = 420;
const LAYER_PRESETS = {
  all: ['skin', 'muscles', 'skeleton', 'organs', 'vessels', 'nerves'],
  musculoskeletal: ['muscles', 'skeleton', 'joints'],
  organs: ['skeleton', 'organs', 'vessels'],
  skeleton: ['skeleton', 'joints'],
};

let libs = null;              // giữ module 3D sau lần nạp động đầu tiên (không tải lại khi quay về Guessing)
let active = false;
let sessionSeq = 0;
let currentSex = 'male';
let skinOpacity = 0.35;
let explodeAmount = 0;
let activePreset = 'all';
let soloSystem = null;
let layerVisible = {
  skin: true,
  muscles: true,
  skeleton: true,
  organs: true,
  vessels: true,
  nerves: true,
  joints: false,
};

// Trạng thái WebGL — chỉ tồn tại trong lúc màn Guessing đang mở, bị hủy hoàn toàn trong leave().
let renderer = null;
let scene = null;
let camera = null;
let controls = null;
let modelGroup = null;
let resizeObserver = null;
let rafId = 0;
let raycastRaf = 0;
let draggingOrbit = false;
let pointerDownPos = null;
let pendingPointer = null;
let hoveredKey = null;
let selectedKey = null;
let cameraGlide = null;
let defaultCamDist = 2.45;
let bodyCenterOffset = null;

// Ánh xạ mesh theo khóa bộ phận & hệ cơ quan để bật/tắt lớp, highlight và tách lớp tức thì.
let systemMeshes = new Map();
let keyMeshes = new Map();
let keyInfo = new Map();
let allPickableMeshes = [];
let allItemsList = [];
let hoverColor = null;
let selectColor = null;
let cleanupEvents = [];

// ---------- Khởi tạo nhẹ (gọi 1 lần lúc boot, KHÔNG tải mã 3D) ----------

export function init() {
  $('#anatomy-sex-switch')?.addEventListener('change', (e) => {
    const nextSex = e.target?.value;
    if (!nextSex || nextSex === currentSex) return;
    currentSex = nextSex;
    if (active && libs && scene) loadBodyModel(currentSex);
  });

  $('.anatomy-camera-bar')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-cam]');
    if (btn && active) moveCameraPreset(btn.dataset.cam);
  });

  $('.anatomy-preset-row')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-layer-preset]');
    if (btn) applyLayerPreset(btn.dataset.layerPreset);
  });

  $('#anatomy-layers')?.addEventListener('change', (e) => {
    const cb = e.target.closest('input[data-layer]');
    if (!cb) return;
    soloSystem = null;
    activePreset = null;
    layerVisible[cb.dataset.layer] = cb.checked;
    if (cb.dataset.layer === 'skin' && cb.checked && skinOpacity <= 0) {
      setSkinOpacity(0.35);
    }
    applyVisibilityAndSyncUi();
  });

  $('#anatomy-layers')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-solo]');
    if (!btn) return;
    const sys = btn.dataset.solo;
    if (soloSystem === sys) {
      soloSystem = null;
      applyLayerPreset('all');
      return;
    }
    soloSystem = sys;
    activePreset = null;
    for (const k of Object.keys(layerVisible)) layerVisible[k] = k === sys;
    applyVisibilityAndSyncUi();
  });

  $('#anatomy-skin-opacity')?.addEventListener('input', (e) => {
    const pct = Number(e.target.value) || 0;
    skinOpacity = pct / 100;
    $('#anatomy-skin-opacity-val').textContent = `${pct}%`;
    applySkinMaterial();
  });

  $('#anatomy-explode')?.addEventListener('input', (e) => {
    const pct = Number(e.target.value) || 0;
    explodeAmount = pct / 100;
    $('#anatomy-explode-val').textContent = `${pct}%`;
    applyExplode();
  });

  $('#anatomy-search')?.addEventListener('input', onSearchInput);
  $('#anatomy-search-results')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-part-key]');
    if (!btn || !active) return;
    selectAndFocusPart(btn.dataset.partKey);
  });

  $('#anatomy-focus-btn')?.addEventListener('click', () => {
    if (active && selectedKey) focusPart(selectedKey);
  });

  $('#anatomy-retry-btn')?.addEventListener('click', () => {
    if (active) boot3D(++sessionSeq);
  });
}

export function enter() {
  document.title = GUESSING_PAGE_TITLE;
  active = true;
  const seq = ++sessionSeq;
  boot3D(seq);
}

export function leave() {
  active = false;
  sessionSeq += 1;
  onSearchInput.cancel();
  dispose3D();
}

// ---------- Nạp động Three.js + open-anatomy-3d ----------

function hasWebGL() {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

async function ensureLibs() {
  if (libs) return libs;
  const [THREE, orbitMod, gltfMod, meshoptMod, anatomyPkg, viMod] = await Promise.all([
    import('three'),
    import('three/addons/controls/OrbitControls.js'),
    import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/libs/meshopt_decoder.module.js'),
    import('open-anatomy-3d'),
    import('./anatomyVi.js'),
  ]);
  libs = {
    THREE,
    OrbitControls: orbitMod.OrbitControls,
    GLTFLoader: gltfMod.GLTFLoader,
    MeshoptDecoder: meshoptMod.MeshoptDecoder,
    anatomy: anatomyPkg,
    vi: viMod,
  };
  return libs;
}

function setLoadingState(visible, text = 'Đang tải mô hình 3D...', pct = 0.08) {
  const box = $('#anatomy-loading');
  if (!box) return;
  box.hidden = !visible;
  if (visible) {
    $('#anatomy-loading-text').textContent = text;
    $('#anatomy-progress-fill').style.transform = `scaleX(${Math.max(0.06, Math.min(1, pct))})`;
  }
}

function showErrorState(message) {
  setLoadingState(false);
  const errBox = $('#anatomy-error');
  if (!errBox) return;
  $('#anatomy-error-text').textContent = message;
  errBox.hidden = false;
}

function hideErrorState() {
  const errBox = $('#anatomy-error');
  if (errBox) errBox.hidden = true;
}

async function boot3D(seq) {
  dispose3D();
  hideErrorState();

  if (!hasWebGL()) {
    showErrorState('Trình duyệt hiện không hỗ trợ WebGL nên chưa hiển thị được mô hình 3D.');
    return;
  }

  setLoadingState(true, 'Đang nạp thư viện 3D...', 0.12);
  try {
    await ensureLibs();
  } catch {
    if (seq !== sessionSeq || !active) return;
    showErrorState('Không tải được thư viện 3D từ CDN. Kiểm tra kết nối mạng rồi bấm "Thử lại".');
    return;
  }
  if (seq !== sessionSeq || !active) return;

  $('#anatomy-attribution').textContent = libs.anatomy.ATTRIBUTION || '';
  setupScene();
  await loadBodyModel(currentSex, seq);
}

function setupScene() {
  const { THREE, OrbitControls } = libs;
  const host = $('#anatomy-canvas-host');
  const lowPower = document.documentElement.classList.contains('is-low-power');

  renderer = new THREE.WebGLRenderer({
    alpha: true,
    antialias: !lowPower,
    powerPreference: lowPower ? 'low-power' : 'high-performance',
  });
  renderer.setPixelRatio(lowPower ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const rect = host.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width));
  const height = Math.max(1, Math.round(rect.height));
  renderer.setSize(width, height, false);
  host.replaceChildren(renderer.domElement);

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(36, width / height, 0.05, 30);
  camera.position.set(0, 0.05, defaultCamDist);

  // Ánh sáng ban ngày 3 điểm để khối cơ, xương và nội tạng tách bạch rõ khối.
  const hemi = new THREE.HemisphereLight(0xfffaf2, 0x9aa3b2, 1.15);
  const key = new THREE.DirectionalLight(0xfff7ea, 1.35);
  key.position.set(2.2, 3.0, 3.2);
  const fill = new THREE.DirectionalLight(0xdbe8ff, 0.65);
  fill.position.set(-2.5, 1.2, -2.0);
  const rim = new THREE.DirectionalLight(0xffe7d1, 0.45);
  rim.position.set(0, 2.4, -3.0);
  scene.add(hemi, key, fill, rim);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = !reduceMotion.matches;
  controls.dampingFactor = 0.08;
  controls.enablePan = true;
  controls.enableZoom = true;
  controls.minDistance = 0.35;
  controls.maxDistance = 5.5;
  controls.target.set(0, 0, 0);
  controls.update();

  hoverColor = new THREE.Color(0x552212);
  selectColor = new THREE.Color(0x6e2a14);

  const onControlStart = () => {
    cameraGlide = null;
    draggingOrbit = true;
    host.classList.add('is-dragging');
    hideTooltip();
  };
  const onControlEnd = () => {
    draggingOrbit = false;
    host.classList.remove('is-dragging');
  };
  controls.addEventListener('start', onControlStart);
  controls.addEventListener('end', onControlEnd);

  const onPointerMove = (e) => {
    if (draggingOrbit || e.pointerType === 'touch') return;
    pendingPointer = { clientX: e.clientX, clientY: e.clientY };
    if (!raycastRaf) raycastRaf = requestAnimationFrame(flushHoverRaycast);
  };
  const onPointerLeave = () => {
    pendingPointer = null;
    setHoveredKey(null);
    hideTooltip();
  };
  const onPointerDown = (e) => {
    pointerDownPos = { x: e.clientX, y: e.clientY, type: e.pointerType };
  };
  const onPointerUp = (e) => {
    if (!pointerDownPos) return;
    const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
    const pType = pointerDownPos.type;
    pointerDownPos = null;
    if (dist > TAP_MAX_MOVE_PX) return;
    const hitKey = raycastAt(e.clientX, e.clientY);
    if (hitKey) {
      setSelectedKey(hitKey);
      if (pType === 'touch') showTooltipForKey(hitKey, e.clientX, e.clientY);
    } else if (pType === 'touch') {
      setSelectedKey(null);
      hideTooltip();
    }
  };

  const domEl = renderer.domElement;
  domEl.addEventListener('pointermove', onPointerMove);
  domEl.addEventListener('pointerleave', onPointerLeave);
  domEl.addEventListener('pointerdown', onPointerDown);
  domEl.addEventListener('pointerup', onPointerUp);
  cleanupEvents = [
    () => controls?.removeEventListener('start', onControlStart),
    () => controls?.removeEventListener('end', onControlEnd),
    () => domEl.removeEventListener('pointermove', onPointerMove),
    () => domEl.removeEventListener('pointerleave', onPointerLeave),
    () => domEl.removeEventListener('pointerdown', onPointerDown),
    () => domEl.removeEventListener('pointerup', onPointerUp),
  ];

  if ('ResizeObserver' in window) {
    resizeObserver = new ResizeObserver(() => resizeRenderer());
    resizeObserver.observe(host);
  }

  startRenderLoop();
}

function resizeRenderer() {
  if (!renderer || !camera) return;
  const host = $('#anatomy-canvas-host');
  if (!host) return;
  const rect = host.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width));
  const height = Math.max(1, Math.round(rect.height));
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
}

function startRenderLoop() {
  const tick = (now) => {
    if (!active || !renderer || !scene || !camera) return;
    if (cameraGlide) {
      const p = Math.min(1, (now - cameraGlide.startedAt) / cameraGlide.duration);
      const ease = 1 - Math.pow(1 - p, 3);
      camera.position.lerpVectors(cameraGlide.fromPos, cameraGlide.toPos, ease);
      controls.target.lerpVectors(cameraGlide.fromTarget, cameraGlide.toTarget, ease);
      if (p >= 1) cameraGlide = null;
    }
    controls?.update();
    renderer.render(scene, camera);
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
}

// ---------- Nạp & phân lớp mô hình GLB ----------

async function loadBodyModel(sex, seq = sessionSeq) {
  const { THREE, GLTFLoader, MeshoptDecoder, anatomy, vi } = libs;
  hideErrorState();
  setLoadingState(true, `Đang tải mô hình ${sex === 'female' ? 'nữ' : 'nam'}...`, 0.18);
  clearCurrentModel();

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const url = anatomy.modelUrl(sex);

  let gltf;
  try {
    gltf = await new Promise((resolve, reject) => {
      loader.load(
        url,
        resolve,
        (ev) => {
          if (seq !== sessionSeq || !active) return;
          if (ev.total > 0) {
            const pct = 0.18 + (ev.loaded / ev.total) * 0.78;
            const mb = (ev.loaded / 1048576).toFixed(1);
            const totalMb = (ev.total / 1048576).toFixed(1);
            setLoadingState(true, `Đang tải mô hình 3D (${mb} / ${totalMb} MB)...`, pct);
          }
        },
        reject
      );
    });
  } catch {
    if (seq !== sessionSeq || !active) return;
    showErrorState('Không tải được tệp mô hình 3D. Kiểm tra mạng rồi bấm "Thử lại".');
    return;
  }
  if (seq !== sessionSeq || !active) {
    disposeObjectTree(gltf.scene);
    return;
  }

  modelGroup = new THREE.Group();
  const root = gltf.scene;
  modelGroup.add(root);

  // Căn giữa toàn thân về gốc tọa độ (0,0,0) để xoay quanh trục cơ thể tự nhiên.
  root.updateMatrixWorld(true);
  const fullBox = new THREE.Box3().setFromObject(root);
  const fullCenter = fullBox.getCenter(new THREE.Vector3());
  const fullSize = fullBox.getSize(new THREE.Vector3());
  bodyCenterOffset = fullCenter.clone();
  root.position.sub(fullCenter);
  root.updateMatrixWorld(true);

  const maxDim = Math.max(fullSize.x, fullSize.y, fullSize.z, 1);
  const fovRad = (camera.fov * Math.PI) / 180;
  defaultCamDist = (maxDim / (2 * Math.tan(fovRad / 2))) * 1.24;

  indexModelMeshes(root, anatomy, vi);
  addJointHotspots(anatomy, vi, sex);
  scene.add(modelGroup);

  renderLayerControls();
  applyVisibilityAndSyncUi();
  applySkinMaterial();
  applyExplode();
  updatePartCard(null);
  renderSearchResults($('#anatomy-search')?.value || '');
  moveCameraPreset('front', true);
  setLoadingState(false);
}

function resolveCatalogKey(obj, byKey) {
  let cur = obj;
  while (cur) {
    if (cur.name && byKey[cur.name]) return cur.name;
    cur = cur.parent;
  }
  return obj.name || null;
}

function indexModelMeshes(root, anatomy, vi) {
  const { THREE } = libs;
  const byKey = anatomy.ANATOMY_BY_KEY;
  systemMeshes = new Map(vi.SYSTEM_ORDER.map((s) => [s, []]));
  keyMeshes = new Map();
  keyInfo = new Map();
  allPickableMeshes = [];

  root.traverse((obj) => {
    if (!obj.isMesh) return;
    const key = resolveCatalogKey(obj, byKey);
    if (!key) return;
    const entry = byKey[key];
    const info = keyInfo.get(key) || vi.formatAnatomyInfo(key, entry);
    keyInfo.set(key, info);

    // Nhân bản material theo từng mesh để highlight / chỉnh opacity không lan sang bộ phận khác.
    obj.material = Array.isArray(obj.material)
      ? obj.material.map((m) => m.clone())
      : obj.material.clone();
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    mats.forEach((m) => {
      if (m.emissive) m.userData.baseEmissive = m.emissive.clone();
      m.userData.baseOpacity = m.opacity ?? 1;
      m.userData.baseTransparent = Boolean(m.transparent);
    });

    const box = new THREE.Box3().setFromObject(obj);
    const center = box.getCenter(new THREE.Vector3());
    // Hướng tách lớp: đẩy ngang ra khỏi trục cột sống (x, z) kèm độ ưu tiên theo lớp.
    const radial = new THREE.Vector3(center.x, (center.y) * 0.08, center.z);
    if (radial.lengthSq() < 0.0004) radial.set(0, 0, info.systemKey === 'organs' ? 0.2 : -0.15);
    radial.normalize();
    const rank = vi.SYSTEM_META[info.systemKey]?.explodeRank ?? 0.5;
    const worldDelta = radial.multiplyScalar(0.32 * rank);
    let localDelta = worldDelta;
    if (obj.parent) {
      const localBase = obj.parent.worldToLocal(center.clone());
      const localMoved = obj.parent.worldToLocal(center.clone().add(worldDelta));
      localDelta = localMoved.sub(localBase);
    }

    obj.userData.anatomyKey = key;
    obj.userData.systemKey = info.systemKey;
    obj.userData.basePosition = obj.position.clone();
    obj.userData.explodeOffset = localDelta;
    obj.userData.worldCenter = center;

    if (!systemMeshes.has(info.systemKey)) systemMeshes.set(info.systemKey, []);
    systemMeshes.get(info.systemKey).push(obj);
    if (!keyMeshes.has(key)) keyMeshes.set(key, []);
    keyMeshes.get(key).push(obj);
    allPickableMeshes.push(obj);
  });

  allItemsList = [...keyInfo.values()].sort((a, b) => a.viName.localeCompare(b.viName, 'vi'));
}

// 12 khớp trong open-anatomy-3d là tọa độ điểm neo (anchor): dựng điểm cầu nhỏ để người dùng rê chuột & xem tên khớp.
function addJointHotspots(anatomy, vi, sex) {
  const { THREE } = libs;
  const joints = anatomy.structuresFor(sex).filter((s) => s.system === 'joints' && !keyMeshes.has(s.key));
  if (!joints.length || !bodyCenterOffset) return;

  const geo = new THREE.SphereGeometry(0.022, 18, 14);
  const jointsGroup = new THREE.Group();
  jointsGroup.name = 'joint_hotspots';

  for (const entry of joints) {
    const anchor = anatomy.jointAnchor(entry, sex);
    if (!Array.isArray(anchor) || anchor.length < 3) continue;
    const mat = new THREE.MeshStandardMaterial({
      color: 0xe0532c,
      roughness: 0.35,
      metalness: 0.05,
      transparent: true,
      opacity: 0.88,
    });
    mat.userData.baseEmissive = mat.emissive.clone();
    const sphere = new THREE.Mesh(geo, mat);
    sphere.position.set(
      anchor[0] - bodyCenterOffset.x,
      anchor[1] - bodyCenterOffset.y,
      anchor[2] - bodyCenterOffset.z
    );
    const info = vi.formatAnatomyInfo(entry.key, entry);
    keyInfo.set(entry.key, info);

    const radial = new THREE.Vector3(sphere.position.x, 0, sphere.position.z);
    if (radial.lengthSq() > 0.0001) radial.normalize();
    sphere.userData.anatomyKey = entry.key;
    sphere.userData.systemKey = 'joints';
    sphere.userData.basePosition = sphere.position.clone();
    sphere.userData.explodeOffset = radial.multiplyScalar(0.32 * (vi.SYSTEM_META.joints?.explodeRank ?? 0.55));
    sphere.userData.worldCenter = sphere.position.clone();

    jointsGroup.add(sphere);
    systemMeshes.get('joints').push(sphere);
    keyMeshes.set(entry.key, [sphere]);
    allPickableMeshes.push(sphere);
  }
  modelGroup.add(jointsGroup);
  allItemsList = [...keyInfo.values()].sort((a, b) => a.viName.localeCompare(b.viName, 'vi'));
}

// ---------- Điều khiển lớp, độ mờ da & tách lớp ----------

function renderLayerControls() {
  const box = $('#anatomy-layers');
  if (!box || !libs) return;
  const { vi } = libs;
  box.innerHTML = vi.SYSTEM_ORDER.map((sysKey) => {
    const meta = vi.SYSTEM_META[sysKey];
    const count = new Set((systemMeshes.get(sysKey) || []).map((m) => m.userData.anatomyKey)).size;
    if (count === 0) return '';
    return `
      <div class="anatomy-layer-row">
        <label class="anatomy-layer-toggle">
          <input type="checkbox" data-layer="${sysKey}" ${layerVisible[sysKey] ? 'checked' : ''}>
          <span>${escapeHtml(meta.label)}</span>
          <span class="anatomy-layer-count">${count}</span>
        </label>
        <button type="button" class="anatomy-solo-btn ${soloSystem === sysKey ? 'is-solo' : ''}" data-solo="${sysKey}" title="Chỉ hiện lớp ${escapeHtml(meta.label)}">Chỉ xem</button>
      </div>`;
  }).join('');
}

function applyLayerPreset(preset) {
  const list = LAYER_PRESETS[preset];
  if (!list) return;
  soloSystem = null;
  activePreset = preset;
  const allowed = new Set(list);
  for (const k of Object.keys(layerVisible)) layerVisible[k] = allowed.has(k);
  applyVisibilityAndSyncUi();
}

function setSkinOpacity(val) {
  skinOpacity = Math.max(0, Math.min(1, val));
  const pct = Math.round(skinOpacity * 100);
  const slider = $('#anatomy-skin-opacity');
  if (slider) slider.value = String(pct);
  const readout = $('#anatomy-skin-opacity-val');
  if (readout) readout.textContent = `${pct}%`;
  applySkinMaterial();
}

function applyVisibilityAndSyncUi() {
  let visibleParts = 0;
  const seenVisible = new Set();
  for (const [sysKey, meshes] of systemMeshes.entries()) {
    const show = sysKey === 'skin' ? Boolean(layerVisible.skin) && skinOpacity > 0 : Boolean(layerVisible[sysKey]);
    for (const m of meshes) {
      m.visible = show;
      if (show) seenVisible.add(m.userData.anatomyKey);
    }
  }
  visibleParts = seenVisible.size;

  const countEl = $('#anatomy-visible-count');
  if (countEl) countEl.textContent = `${visibleParts} bộ phận đang hiện`;

  document.querySelectorAll('#anatomy-layers input[data-layer]').forEach((cb) => {
    cb.checked = Boolean(layerVisible[cb.dataset.layer]);
  });
  document.querySelectorAll('#anatomy-layers button[data-solo]').forEach((btn) => {
    btn.classList.toggle('is-solo', soloSystem === btn.dataset.solo);
  });
  document.querySelectorAll('.anatomy-preset-row .preset-pill').forEach((btn) => {
    btn.classList.toggle('active', activePreset === btn.dataset.layerPreset);
  });

  if (hoveredKey && !isKeyVisible(hoveredKey)) {
    setHoveredKey(null);
    hideTooltip();
  }
}

function applySkinMaterial() {
  const meshes = systemMeshes.get('skin') || [];
  const translucent = skinOpacity < 0.99;
  for (const m of meshes) {
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    mats.forEach((mat) => {
      mat.transparent = translucent;
      mat.opacity = Math.max(0.02, skinOpacity);
      mat.depthWrite = skinOpacity >= 0.95;
      mat.needsUpdate = true;
    });
    m.visible = layerVisible.skin && skinOpacity > 0;
  }
}

function applyExplode() {
  for (const m of allPickableMeshes) {
    const base = m.userData.basePosition;
    const offset = m.userData.explodeOffset;
    if (!base || !offset) continue;
    m.position.copy(base).addScaledVector(offset, explodeAmount);
  }
}

// ---------- Rê chuột (Raycasting), highlight & Tooltip ----------

function isKeyVisible(key) {
  const meshes = keyMeshes.get(key);
  return Boolean(meshes && meshes.some((m) => m.visible));
}

function visiblePickables() {
  const onlySkin = layerVisible.skin && Object.entries(layerVisible).every(([k, v]) => k === 'skin' || !v);
  // Khi da đang để mờ (chế độ nhìn xuyên), cho con trỏ xuyên qua da để bắt thẳng cơ/xương/nội tạng bên trong.
  const skipSkin = !onlySkin && skinOpacity < SKIN_RAYCAST_THRESHOLD;
  return allPickableMeshes.filter((m) => m.visible && !(skipSkin && m.userData.systemKey === 'skin'));
}

function raycastAt(clientX, clientY) {
  if (!renderer || !camera || !allPickableMeshes.length) return null;
  const { THREE } = libs;
  const rect = renderer.domElement.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const ndc = new THREE.Vector2(
    ((clientX - rect.left) / rect.width) * 2 - 1,
    -((clientY - rect.top) / rect.height) * 2 + 1
  );
  const raycaster = new THREE.Raycaster();
  raycaster.setFromCamera(ndc, camera);
  const hits = raycaster.intersectObjects(visiblePickables(), false);
  return hits.length ? hits[0].object.userData.anatomyKey : null;
}

function flushHoverRaycast() {
  raycastRaf = 0;
  if (!active || !pendingPointer || draggingOrbit) return;
  const { clientX, clientY } = pendingPointer;
  const hitKey = raycastAt(clientX, clientY);
  setHoveredKey(hitKey);
  if (hitKey) {
    showTooltipForKey(hitKey, clientX, clientY);
  } else {
    hideTooltip();
  }
}

function paintKeyHighlight(key, mode) {
  const meshes = keyMeshes.get(key);
  if (!meshes) return;
  for (const m of meshes) {
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    mats.forEach((mat) => {
      if (!mat.emissive) return;
      if (mode === 'select') mat.emissive.copy(selectColor);
      else if (mode === 'hover') mat.emissive.copy(hoverColor);
      else if (mat.userData.baseEmissive) mat.emissive.copy(mat.userData.baseEmissive);
      else mat.emissive.setHex(0x000000);
    });
  }
}

function setHoveredKey(nextKey) {
  if (nextKey === hoveredKey) return;
  const prev = hoveredKey;
  hoveredKey = nextKey;
  if (prev) paintKeyHighlight(prev, prev === selectedKey ? 'select' : 'none');
  if (hoveredKey) paintKeyHighlight(hoveredKey, hoveredKey === selectedKey ? 'select' : 'hover');
  $('#anatomy-canvas-host')?.classList.toggle('is-hovering', Boolean(hoveredKey));
  updatePartCard(hoveredKey || selectedKey);
}

function setSelectedKey(nextKey) {
  if (nextKey === selectedKey) return;
  const prev = selectedKey;
  selectedKey = nextKey;
  if (prev) paintKeyHighlight(prev, prev === hoveredKey ? 'hover' : 'none');
  if (selectedKey) paintKeyHighlight(selectedKey, 'select');
  updatePartCard(selectedKey || hoveredKey);
}

function showTooltipForKey(key, clientX, clientY) {
  const info = keyInfo.get(key);
  const tip = $('#anatomy-tooltip');
  const stage = $('#anatomy-stage');
  if (!info || !tip || !stage) return;

  $('#anatomy-tooltip-vi').textContent = info.viName;
  $('#anatomy-tooltip-meta').textContent = info.enName !== info.viName
    ? `${info.systemVi} · ${info.enName}`
    : info.systemVi;
  tip.hidden = false;

  const sRect = stage.getBoundingClientRect();
  const tW = tip.offsetWidth || 180;
  const tH = tip.offsetHeight || 50;
  let x = clientX - sRect.left + 14;
  let y = clientY - sRect.top - tH - 12;
  if (x + tW > sRect.width - 10) x = Math.max(10, clientX - sRect.left - tW - 14);
  if (y < 10) y = Math.min(sRect.height - tH - 10, clientY - sRect.top + 18);
  tip.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
}

function hideTooltip() {
  const tip = $('#anatomy-tooltip');
  if (tip) tip.hidden = true;
}

function updatePartCard(key) {
  const viEl = $('#anatomy-part-vi');
  const enEl = $('#anatomy-part-en');
  const tagsEl = $('#anatomy-part-tags');
  const focusBtn = $('#anatomy-focus-btn');
  if (!viEl || !enEl || !tagsEl || !focusBtn) return;

  const info = key ? keyInfo.get(key) : null;
  if (!info) {
    viEl.textContent = 'Rê chuột vào mô hình';
    enEl.textContent = 'Chạm hoặc rê con trỏ lên bất kỳ bộ phận nào để xem tên tiếng Việt và phân lớp giải phẫu.';
    tagsEl.innerHTML = '';
    tagsEl.hidden = true;
    focusBtn.hidden = true;
    return;
  }

  viEl.textContent = info.viName;
  enEl.textContent = `Thuật ngữ quốc tế: ${info.enName}`;
  tagsEl.innerHTML = `<span class="chip">${escapeHtml(info.systemVi)}</span><span class="chip">${escapeHtml(info.categoryVi)}</span>`;
  tagsEl.hidden = false;
  focusBtn.hidden = !selectedKey;
}

// ---------- Góc nhìn nhanh & Tìm kiếm bộ phận ----------

function glideCameraTo(toPos, toTarget, immediate = false) {
  if (!camera || !controls) return;
  if (immediate || reduceMotion.matches) {
    cameraGlide = null;
    camera.position.copy(toPos);
    controls.target.copy(toTarget);
    controls.update();
    return;
  }
  cameraGlide = {
    startedAt: performance.now(),
    duration: GLIDE_MS,
    fromPos: camera.position.clone(),
    toPos: toPos.clone(),
    fromTarget: controls.target.clone(),
    toTarget: toTarget.clone(),
  };
}

function moveCameraPreset(preset, immediate = false) {
  if (!libs || !camera) return;
  const { THREE } = libs;
  const d = defaultCamDist;
  const target = new THREE.Vector3(0, 0, 0);
  const positions = {
    front: new THREE.Vector3(0, 0.05, d),
    back: new THREE.Vector3(0, 0.05, -d),
    left: new THREE.Vector3(d, 0.05, 0),
    right: new THREE.Vector3(-d, 0.05, 0),
    reset: new THREE.Vector3(0, 0.05, d),
  };
  glideCameraTo(positions[preset] || positions.front, target, immediate);
}

function focusPart(key) {
  const meshes = keyMeshes.get(key);
  if (!meshes?.length || !libs || !camera) return;
  const { THREE } = libs;
  const box = new THREE.Box3();
  meshes.forEach((m) => box.expandByObject(m));
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const radius = Math.max(0.18, Math.max(size.x, size.y, size.z) * 1.9);
  const dir = camera.position.clone().sub(controls.target).normalize();
  if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
  const dist = Math.min(defaultCamDist * 0.9, Math.max(0.55, radius * 2.1));
  glideCameraTo(center.clone().addScaledVector(dir, dist), center);
}

function selectAndFocusPart(key) {
  const info = keyInfo.get(key);
  if (!info) return;
  if (!layerVisible[info.systemKey] || (info.systemKey === 'skin' && skinOpacity <= 0)) {
    soloSystem = null;
    activePreset = null;
    layerVisible[info.systemKey] = true;
    if (info.systemKey === 'skin' && skinOpacity <= 0) setSkinOpacity(0.35);
    applyVisibilityAndSyncUi();
  }
  setSelectedKey(key);
  focusPart(key);
}

const onSearchInput = debounce((e) => {
  renderSearchResults(e.target.value);
}, 140);

function renderSearchResults(rawQuery) {
  const box = $('#anatomy-search-results');
  if (!box || !libs) return;
  const q = libs.vi.normalizeSearchText(rawQuery);
  if (!q) {
    box.innerHTML = '<p class="hint">Nhập tên tiếng Việt hoặc tiếng Anh để lọc và phóng tới bộ phận.</p>';
    return;
  }
  const matches = allItemsList.filter((item) => item.searchHaystack.includes(q)).slice(0, 12);
  if (!matches.length) {
    box.innerHTML = '<p class="hint">Không tìm thấy bộ phận khớp từ khóa này.</p>';
    return;
  }
  box.innerHTML = matches.map((item) => `
    <button type="button" class="anatomy-search-item" data-part-key="${escapeHtml(item.key)}">
      <span>${escapeHtml(item.viName)}</span>
      <small>${escapeHtml(item.systemVi)} · ${escapeHtml(item.enName)}</small>
    </button>`).join('');
}

// ---------- Dọn tài nguyên WebGL khi rời màn hoặc đổi giới tính ----------

function disposeObjectTree(root) {
  if (!root) return;
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((mat) => {
        for (const val of Object.values(mat)) {
          if (val && typeof val === 'object' && val.isTexture) val.dispose();
        }
        mat.dispose();
      });
    }
  });
}

function clearCurrentModel() {
  hoveredKey = null;
  selectedKey = null;
  hideTooltip();
  if (modelGroup && scene) {
    scene.remove(modelGroup);
    disposeObjectTree(modelGroup);
  }
  modelGroup = null;
  systemMeshes.clear();
  keyMeshes.clear();
  keyInfo.clear();
  allPickableMeshes = [];
  allItemsList = [];
}

function dispose3D() {
  cancelAnimationFrame(rafId);
  cancelAnimationFrame(raycastRaf);
  rafId = 0;
  raycastRaf = 0;
  cameraGlide = null;
  draggingOrbit = false;
  pendingPointer = null;
  pointerDownPos = null;

  resizeObserver?.disconnect();
  resizeObserver = null;

  cleanupEvents.forEach((fn) => fn());
  cleanupEvents = [];

  clearCurrentModel();

  controls?.dispose();
  controls = null;

  if (renderer) {
    renderer.dispose();
    renderer.domElement?.remove();
    renderer = null;
  }
  scene = null;
  camera = null;
}
