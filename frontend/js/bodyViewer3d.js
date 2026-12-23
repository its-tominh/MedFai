// Khung cơ thể người 3D dùng chung cho Guessing (guessing.js) và Study (studyBody3d.js). Chỉ được import() động.
// Mô hình ở frontend/models/: hình khối BodyParts3D (CC BY 4.0), màu và bóng khe đã tính sẵn vào từng đỉnh.
// Chỉ vẽ khi có thay đổi (không có vòng lặp nền); dispose() trả lại WebGL context ngay.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ANATOMY_BY_KEY, jointAnchor, structuresFor } from 'open-anatomy-3d';
import { SYSTEM_META, formatAnatomyInfo } from './anatomyVi.js';
import { clusterRaycast, prepareRaycast } from './fastRaycast.js';

// Giữ tệp mô hình đã tải trong bộ nhớ: chuyển qua lại Guessing và Study không phải tải lại.
THREE.Cache.enabled = true;

export const ATTRIBUTION = 'Mô hình: BodyParts3D © The Database Center for Life Science (CC BY 4.0), qua Human Atlas, Dagno Anatomy Model và open-anatomy-3d; cơ quan nữ: Human Reference Atlas, HuBMAP (CC BY 4.0); thân nữ: MakeHuman (CC0). MedFai đã chỉnh màu, bóng, dựng thêm khối phổi mô phỏng và co giãn các lớp bên trong theo tỉ lệ cơ thể nữ.';

const MODEL_URL = { male: 'models/body-male.glb', female: 'models/body-female.glb' };
const TAP_MAX_MOVE_PX = 7;
const GLIDE_MS = 520;
const EXPLODE_METERS = 0.32;
const SHARPEN_DELAY_MS = 180;
const VIEW_DIR = { front: [0, 0, 1], back: [0, 0, -1], left: [1, 0, 0], right: [-1, 0, 0] };
const GLOW_MS = 160;
// line: viền quanh bộ phận, để dấu đỏ vẫn thấy rõ trên cơ vốn cũng màu đỏ.
const MARKS = {
  hover: { color: 0x7a2a14, power: 0.45 },
  select: { color: 0xc81e3a, power: 0.55, line: 0x0f3b66 },
  good: { color: 0x1f9d4d, power: 0.85, line: 0x0b5c2a },
  bad: { color: 0xb91c1c, power: 0.7, line: 0x4a0505 },
  hint: { color: 0xf0a51e, power: 0.7, line: 0x8a5200 },
  focus: { color: 0xc81e3a, power: 0.12 },
};
const OUTLINE_PX = 2.5;
const OUTLINE_LIFT_M = 0.002;   // kéo viền về phía mắt để không chìm vào cơ kề bên
// Sắc độ riêng cho từng nhóm cơ (nhân với màu đỉnh, trái và phải như nhau) để thấy ranh giới giữa các nhóm cạnh nhau.
const MUSCLE_TONES = {
  light: [1.14, 1.5, 1.38], warm: [1.1, 1.75, 1.3], rose: [1.08, 1.15, 1.4], deep: [0.9, 0.95, 1.0],
};
const MUSCLE_TONE_OF = {
  neck_muscles: 'warm', shoulder_muscles: 'light', chest_muscles: 'rose', back_muscles: 'deep',
  upper_arm_muscles: 'rose', forearm_muscles: 'warm', hand_muscles: 'light', abdominal_muscles: 'light',
  intercostals: 'deep', diaphragm: 'rose', pelvic_floor: 'deep', gluteal: 'warm', quadriceps: 'light',
  hamstrings: 'rose', shin_muscles: 'warm', calf: 'light', foot_muscles: 'rose',
};

// callbacks: onPick(key, x, y, pointerType), onHover(info | null, x, y), onProgress(loaded, total), onFrame(), onLost()
// barHeight(): chiều cao (px) hàng nút nằm đè ở đáy khung lúc này, hình được dời lên để không bị che.
export function createBodyViewer(host, callbacks, { barHeight = () => 0 } = {}) {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const lowPower = document.documentElement.classList.contains('is-low-power');
  const abort = new AbortController();
  const on = (target, type, fn) => target.addEventListener(type, fn, { signal: abort.signal });

  const renderer = new THREE.WebGLRenderer({
    alpha: true, antialias: true, stencil: true, powerPreference: lowPower ? 'default' : 'high-performance',
  });
  // Màn hình thường (tỉ lệ 1) vẽ dư 1,5 lần rồi thu nhỏ để cạnh không bị răng cưa.
  const dpr = window.devicePixelRatio || 1;
  const sharpRatio = lowPower ? Math.min(dpr, 1.5) : Math.min(Math.max(dpr, 1.5), 2);
  const movingRatio = lowPower ? 1 : sharpRatio;
  renderer.setPixelRatio(sharpRatio);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  const canvas = renderer.domElement;
  host.replaceChildren(canvas);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const envTarget = pmrem.fromScene(room, 0.04);
  scene.environment = envTarget.texture;
  scene.environmentIntensity = 0.5;
  room.dispose();
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 30);
  camera.position.set(0, 0, 3.6);
  scene.add(camera);
  // Đèn gắn theo camera: xoay phía nào thì bề mặt đang nhìn cũng nổi khối như nhau.
  for (const [color, power, x, y, z] of [[0xfff4e6, 1.75, -1.4, 1.8, 1.2], [0xe4eeff, 0.7, 2.2, 0.2, 0.6], [0xffffff, 1.1, 0.6, 1.6, -4]]) {
    const light = new THREE.DirectionalLight(color, power);
    light.position.set(x, y, z);
    camera.add(light, light.target);
    light.target.position.set(0, 0, -3);
  }

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = !reduceMotion.matches;
  controls.dampingFactor = 0.1;
  controls.minDistance = 0.25;
  controls.maxDistance = 6;
  controls.zoomToCursor = true;

  let model = null;
  let floor = null;
  let bodyBox = new THREE.Box3();
  let sex = null;
  let parts = new Map();          // key -> { info, meshes, center, offset, glow... }
  let look = { solid: new Set(), ghost: new Map(), extra: new Set(), hidden: new Set(), pickGhost: false, prefer: new Set() };
  let marks = new Map();
  let hoverKey = null;
  const glowParts = new Set();    // bộ phận đang chuyển màu
  let glowAt = 0;
  const outlineSize = { value: new THREE.Vector2(1, 1) };
  let explode = 0;
  let glide = null;
  let frame = 0;
  let hoverFrame = 0;
  let sharpTimer = 0;
  let warmTimer = 0;
  let loadSeq = 0;
  let dragging = false;
  let disposed = false;

  // ---------- Vẽ theo nhu cầu ----------

  const azimuth = () => Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);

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
    const glowing = stepGlow(now);
    // Môi trường xoay theo góc nhìn như ba đèn, nếu không lưng và hai bên sẽ tối hơn mặt trước.
    scene.environmentRotation.y = azimuth();
    renderer.render(scene, camera);
    callbacks.onFrame?.();
    if (glide || glowing) invalidate();
  }

  function setRatio(ratio) {
    clearTimeout(sharpTimer);
    if (renderer.getPixelRatio() === ratio) return;
    renderer.setPixelRatio(ratio);
    invalidate();
  }

  function resize() {
    const width = Math.max(1, Math.round(host.clientWidth));
    const height = Math.max(1, Math.round(host.clientHeight));
    camera.aspect = width / height;
    if (barHeight()) camera.setViewOffset(width, height, 0, barHeight() / 2, width, height);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    outlineSize.value.set(width, height);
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

  function frameBox(box, view, immediate, margin = 1.1) {
    if (box.isEmpty()) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const dir = VIEW_DIR[view]
      ? new THREE.Vector3(...VIEW_DIR[view])
      : camera.position.clone().sub(controls.target).normalize();
    const across = Math.abs(dir.x) > 0.7 ? size.z : size.x;
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const usable = Math.max(0.5, 1 - barHeight() / Math.max(1, host.clientHeight));
    const dist = Math.max(size.y / (2 * tan * usable), across / (2 * tan * camera.aspect)) * margin + Math.min(size.x, size.z) / 2;
    moveCamera(center.clone().addScaledVector(dir, Math.max(0.5, dist)), center, immediate);
  }

  function boxOf(keys) {
    const box = new THREE.Box3();
    for (const key of keys) for (const mesh of parts.get(key)?.meshes || []) box.expandByObject(mesh);
    return box;
  }

  // ---------- Lớp, độ mờ và đánh dấu ----------

  // Lớp mờ kiểu X-quang: viền đậm, giữa trong, nên vẫn thấy hình khối mà không che bộ phận bên trong.
  function ghostShader(shader) {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      'float rim = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));\n'
      + 'diffuseColor.a = opacity * (0.28 + 1.9 * rim * rim);\n#include <opaque_fragment>'
    );
  }

  // Tối nhẹ ở rìa mỗi khối, nên từng bó cơ và mạch máu tách khỏi bó nằm sau nó.
  // tone chỉ nhuộm phần đỏ của cơ, gân và cân mạc giữ nguyên màu ngà.
  function solidShader(shader, tone) {
    shader.uniforms.muscleTone = { value: new THREE.Vector3(...tone) };
    shader.fragmentShader = `uniform vec3 muscleTone;\n${shader.fragmentShader}`.replace(
      '#include <color_fragment>',
      '#include <color_fragment>\n'
      + 'float red = 1.0 - diffuseColor.g / max(diffuseColor.r, 0.001);\n'
      + 'diffuseColor.rgb *= mix(vec3(1.0), muscleTone, smoothstep(0.55, 0.85, red));'
    ).replace(
      '#include <opaque_fragment>',
      'float edge = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));\n'
      + 'outgoingLight *= 1.0 - 0.5 * edge * edge * edge;\n#include <opaque_fragment>'
    );
  }

  // Viền dày đều theo pixel: vẽ mặt sau của chính bộ phận, nới ra theo pháp tuyến. Stencil chặn viền ở phần
  // bộ phận đã vẽ, nên chỉ còn đường bao ngoài mà không lem vào các nếp cơ bên trong.
  function outlineMaterial(color) {
    const material = new THREE.MeshBasicMaterial({
      color, side: THREE.BackSide, toneMapped: false,
      stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc,
    });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.outlineSize = outlineSize;
      shader.vertexShader = `uniform vec2 outlineSize;\n${shader.vertexShader}`.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n'
        + `gl_Position = projectionMatrix * vec4(mvPosition.xyz * (1.0 - ${OUTLINE_LIFT_M.toFixed(3)} / length(mvPosition.xyz)), 1.0);\n`
        + 'vec2 away = (projectionMatrix * vec4(normalMatrix * normal, 0.0)).xy;\n'
        + `gl_Position.xy += away / max(length(away), 1e-5) * ${(OUTLINE_PX * 2).toFixed(1)} / outlineSize * gl_Position.w;`
      );
    };
    material.customProgramCacheKey = () => 'medfai-outline';
    return material;
  }

  function setOutline(mesh, color) {
    let line = mesh.userData.outline;
    mesh.userData.solidMaterial.stencilWrite = Boolean(color);
    if (!color) {
      if (line) line.visible = false;
      return;
    }
    if (!line) {
      line = new THREE.Mesh(mesh.geometry, outlineMaterial(color));
      line.raycast = () => {};
      line.renderOrder = 0.5;   // sau mọi bộ phận đặc, trước các lớp mờ
      mesh.userData.outline = line;
      mesh.add(line);
    }
    line.material.color.setHex(color);
    line.visible = true;
  }

  // Màu đánh dấu hiện và tắt dần; trả về true khi còn phải vẽ tiếp.
  function stepGlow(now) {
    if (!glowParts.size) return false;
    const step = glowAt ? Math.min(1, Math.max(0, now - glowAt) / GLOW_MS) : 0;
    glowAt = now;
    for (const part of glowParts) {
      const gap = part.glowTo - part.glow;
      const move = part.glowSpan * step;
      part.glow = Math.abs(gap) <= move ? part.glowTo : part.glow + Math.sign(gap) * move;
      applyGlow(part);
      if (part.glow === part.glowTo) glowParts.delete(part);
    }
    if (!glowParts.size) glowAt = 0;
    return glowParts.size > 0;
  }

  function applyGlow(part) {
    for (const mesh of part.meshes) {
      mesh.material.emissive.setHex(part.glowColor);
      mesh.material.emissiveIntensity = part.glow;
    }
  }

  function setGlow(part, mark) {
    const power = mark ? mark.power : 0;
    if (mark) part.glowColor = mark.color;
    if (reduceMotion.matches || lowPower) part.glow = power;
    part.glowTo = power;
    part.glowSpan = Math.abs(power - part.glow);
    if (part.glowSpan) glowParts.add(part);
    else glowParts.delete(part);
    applyGlow(part);
  }

  function opacityOf(key, system) {
    if (look.hidden.has(key)) return 0;
    if (look.solid.has(system) || look.extra.has(key) || marks.has(key)) return 1;
    return look.ghost.get(system) || 0;
  }

  function paint() {
    for (const [key, part] of parts) {
      const opacity = opacityOf(key, part.info.systemKey);
      const mark = MARKS[marks.get(key)] || (key === hoverKey ? MARKS.hover : null);
      for (const mesh of part.meshes) {
        mesh.visible = opacity > 0;
        if (!mesh.visible) continue;
        const ghost = opacity < 1;
        mesh.material = ghost ? mesh.userData.ghostMaterial : mesh.userData.solidMaterial;
        mesh.renderOrder = ghost ? 1 : 0;
        if (ghost) mesh.material.opacity = opacity;
        setOutline(mesh, marks.has(key) && !ghost ? mark?.line : 0);
      }
      setGlow(part, mark);
    }
    invalidate();
  }

  function applyExplode() {
    for (const part of parts.values()) {
      for (const mesh of part.meshes) mesh.position.copy(mesh.userData.home).addScaledVector(part.offset, explode);
    }
    invalidate();
  }

  // ---------- Nạp mô hình ----------

  function disposeTree(root) {
    root?.traverse((obj) => {
      obj.geometry?.dispose();   // viền dùng chung geometry với bộ phận, dispose lặp lại không sao
      for (const mat of [obj.material, obj.userData.solidMaterial, obj.userData.ghostMaterial].flat()) {
        mat?.map?.dispose();
        mat?.dispose();
      }
    });
  }

  function register(mesh, key, material) {
    const entry = ANATOMY_BY_KEY[key];
    mesh.userData.key = key;
    mesh.userData.solidMaterial = material;
    const tone = MUSCLE_TONES[MUSCLE_TONE_OF[key.replace(/_[lr]$/, '')]] || [1, 1, 1];
    material.onBeforeCompile = (shader) => solidShader(shader, tone);
    material.customProgramCacheKey = () => 'medfai-solid';
    material.stencilRef = 1;
    material.stencilZPass = THREE.ReplaceStencilOp;
    mesh.raycast = clusterRaycast;
    const ghost = material.clone();
    ghost.transparent = true;
    ghost.depthWrite = false;
    ghost.onBeforeCompile = ghostShader;
    ghost.customProgramCacheKey = () => 'medfai-ghost';
    mesh.userData.ghostMaterial = ghost;
    mesh.material = material;
    mesh.userData.home = mesh.position.clone();
    if (!parts.has(key)) parts.set(key, { info: formatAnatomyInfo(key, entry), meshes: [], center: null, offset: null, glow: 0, glowTo: 0, glowSpan: 0, glowColor: 0 });
    parts.get(key).meshes.push(mesh);
  }

  function addFloor() {
    const size = 256;
    const shade = document.createElement('canvas');
    shade.width = shade.height = size;
    const ctx = shade.getContext('2d');
    const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gradient.addColorStop(0, 'rgba(15, 59, 102, 0.34)');
    gradient.addColorStop(0.45, 'rgba(15, 59, 102, 0.13)');
    gradient.addColorStop(1, 'rgba(15, 59, 102, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);
    floor = new THREE.Mesh(
      new THREE.PlaneGeometry(1.15, 0.75),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shade), transparent: true, depthWrite: false, toneMapped: false })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = bodyBox.min.y - 0.004;
    model.add(floor);
  }

  // Trả về false khi bị một lần nạp mới hơn (hoặc dispose) thay thế.
  async function load(nextSex) {
    if (nextSex === sex && model) return true;
    const seq = ++loadSeq;
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(MODEL_URL[nextSex], (e) => {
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
    parts = new Map();
    marks = new Map();
    glowParts.clear();
    hoverKey = null;
    sex = nextSex;
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const middle = new THREE.Box3().setFromObject(root).getCenter(new THREE.Vector3());
    root.position.sub(middle);
    model = new THREE.Group();
    model.add(root);

    const found = [];
    root.traverse((obj) => { if (obj.isMesh) found.push(obj); });
    for (const mesh of found) {
      const key = ANATOMY_BY_KEY[mesh.name] ? mesh.name : mesh.parent?.name;
      if (!ANATOMY_BY_KEY[key]) continue;
      const system = ANATOMY_BY_KEY[key].system;
      const wet = system === 'organs' || system === 'vessels';
      register(mesh, key, new THREE.MeshStandardMaterial({
        vertexColors: true, metalness: 0, roughness: wet ? 0.42 : system === 'skeleton' ? 0.66 : 0.55,
      }));
    }

    // Khớp chỉ là tọa độ trong catalog, nên dựng một quả cầu nhỏ để thấy và bấm được.
    const ballShape = new THREE.SphereGeometry(0.022, 24, 16);
    for (const entry of structuresFor(sex)) {
      const anchor = entry.system === 'joints' ? jointAnchor(entry, sex) : null;
      if (!anchor) continue;
      const ball = new THREE.Mesh(ballShape, null);
      ball.position.set(...anchor).sub(middle);
      model.add(ball);
      register(ball, entry.key, new THREE.MeshStandardMaterial({ color: 0xe0532c, roughness: 0.4 }));
    }
    scene.add(model);
    model.updateMatrixWorld(true);
    bodyBox = new THREE.Box3().setFromObject(root);

    // Hướng tách rời: đẩy ngang khỏi trục cơ thể, lớp ngoài đi xa hơn lớp trong.
    for (const part of parts.values()) {
      const box = new THREE.Box3();
      for (const mesh of part.meshes) box.expandByObject(mesh);
      part.center = box.getCenter(new THREE.Vector3());
      const dir = new THREE.Vector3(part.center.x, part.center.y * 0.08, part.center.z);
      if (dir.length() < 0.02) dir.set(0, 0, part.info.systemKey === 'organs' ? 1 : -1);
      const worldShift = dir.normalize().multiplyScalar(EXPLODE_METERS * (SYSTEM_META[part.info.systemKey]?.explodeRank ?? 0.5));
      // Mesh nén có tỉ lệ riêng nhưng nút cha không xoay hay co giãn, nên dùng thẳng độ dời theo mét.
      part.offset = worldShift;
    }
    addFloor();
    applyExplode();
    paint();
    warmPicking();
    return true;
  }

  // ---------- Rê chuột và chọn bộ phận ----------

  // Lập sẵn hộp bao từng bộ phận trong các khoảng nghỉ, để lần rê chuột đầu tiên không bị khựng.
  function warmPicking() {
    const waiting = [...parts.values()].flatMap((part) => part.meshes);
    clearTimeout(warmTimer);
    const next = () => {
      const mesh = waiting.pop();
      if (!mesh) return;
      prepareRaycast(mesh.geometry);
      warmTimer = setTimeout(next);
    };
    warmTimer = setTimeout(next, 300);
  }

  const raycaster = new THREE.Raycaster();
  function hitAt(clientX, clientY, reach = 0) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height || !parts.size) return null;
    const targets = [];
    for (const [key, part] of parts) {
      const opacity = opacityOf(key, part.info.systemKey);
      const ghostPick = look.pickGhost && part.info.systemKey !== 'skin';
      if (opacity === 1 || (opacity > 0 && ghostPick)) targets.push(...part.meshes);
    }
    const cast = (dx, dy) => {
      raycaster.setFromCamera(new THREE.Vector2(
        ((clientX + dx - rect.left) / rect.width) * 2 - 1,
        -((clientY + dy - rect.top) / rect.height) * 2 + 1
      ), camera);
      const hits = raycaster.intersectObjects(targets, false);
      // Bộ phận đang học nằm sau lớp mờ vẫn phải bấm trúng được.
      const hit = hits.find((h) => look.prefer.has(h.object.userData.key)) || hits[0];
      return hit?.object.userData.key || null;
    };
    const direct = cast(0, 0);
    if (direct || !reach) return direct;
    // Mạch máu và dây thần kinh rất mảnh: bấm trượt vài px thì lấy bộ phận gần nhất quanh điểm bấm.
    for (const radius of [reach / 2, reach]) {
      for (let i = 0; i < 8; i += 1) {
        const key = cast(radius * Math.cos((i * Math.PI) / 4), radius * Math.sin((i * Math.PI) / 4));
        if (key) return key;
      }
    }
    return null;
  }

  function setHover(key, x, y) {
    if (key !== hoverKey) {
      hoverKey = key;
      host.classList.toggle('is-hovering', Boolean(key));
      paint();
    }
    callbacks.onHover?.(key ? parts.get(key).info : null, x, y);
  }

  controls.addEventListener('change', invalidate);
  controls.addEventListener('start', () => {
    glide = null;
    dragging = true;
    host.classList.add('is-dragging');
    setHover(null);
    setRatio(movingRatio);
  });
  controls.addEventListener('end', () => {
    dragging = false;
    host.classList.remove('is-dragging');
    clearTimeout(sharpTimer);
    sharpTimer = setTimeout(() => setRatio(sharpRatio), SHARPEN_DELAY_MS);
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
  on(canvas, 'pointerdown', (e) => { press = e.isPrimary && e.button === 0 ? [e.clientX, e.clientY] : null; });
  on(canvas, 'pointerup', (e) => {
    if (!press) return;
    const moved = Math.hypot(e.clientX - press[0], e.clientY - press[1]);
    press = null;
    if (moved > TAP_MAX_MOVE_PX) return;
    const key = hitAt(e.clientX, e.clientY, e.pointerType === 'touch' ? 14 : 8);
    callbacks.onPick?.(key, e.clientX, e.clientY, e.pointerType);
  });
  on(canvas, 'webglcontextlost', (e) => {
    e.preventDefault();
    if (!disposed) callbacks.onLost?.();
  });

  resize();

  const projected = new THREE.Vector3();
  return {
    load,
    get sex() { return sex; },
    infos: () => [...parts.values()].map((part) => part.info),
    info: (key) => parts.get(key)?.info || null,
    isShown: (key) => parts.has(key) && opacityOf(key, parts.get(key).info.systemKey) === 1,
    // solid: lớp hiện rõ; ghost: { lớp: độ mờ }; extra: bộ phận hiện thêm; pickGhost: bấm được cả lớp mờ
    // (trừ da); prefer: bộ phận được ưu tiên khi nhiều lớp chồng lên nhau.
    show({ solid = [], ghost = {}, extra = [], pickGhost = false, prefer = [] }) {
      look = { solid: new Set(solid), ghost: new Map(Object.entries(ghost)), extra: new Set(extra), hidden: new Set(), pickGhost, prefer: new Set(prefer) };
      hoverKey = null;
      paint();
    },
    hide(key) {
      look.hidden.add(key);
      if (hoverKey === key) hoverKey = null;
      paint();
    },
    unhideAll() {
      look.hidden.clear();
      paint();
    },
    get hiddenCount() { return look.hidden.size; },
    // entries: { key: 'select' | 'good' | 'bad' | 'hint' | 'focus' }
    mark(entries) {
      marks = new Map(Object.entries(entries));
      paint();
    },
    setExplode(amount) {
      explode = amount;
      applyExplode();
    },
    look(view, immediate = false) {
      frameBox(bodyBox, view === 'reset' ? 'front' : view, immediate);
    },
    focus(keys, { view = null, margin = 2.2, immediate = false } = {}) {
      frameBox(boxOf(keys), view, immediate, margin);
    },
    // Vị trí trên khung hình (px) của tâm bộ phận, để đặt nút dấu hiệu lên trên canvas.
    locate(key) {
      const part = parts.get(key);
      if (!part) return null;
      projected.copy(part.center).addScaledVector(part.offset, explode).project(camera);
      return {
        x: ((projected.x + 1) / 2) * host.clientWidth,
        y: ((1 - projected.y) / 2) * host.clientHeight,
        inside: Math.abs(projected.x) < 1 && Math.abs(projected.y) < 1 && projected.z < 1,
      };
    },
    dispose() {
      disposed = true;
      loadSeq += 1;
      cancelAnimationFrame(frame);
      cancelAnimationFrame(hoverFrame);
      clearTimeout(sharpTimer);
      clearTimeout(warmTimer);
      abort.abort();
      resizeObserver.disconnect();
      controls.dispose();
      disposeTree(model);
      parts = new Map();
      envTarget.dispose();
      renderer.dispose();
      // Trả context ngay: trình duyệt chỉ cho một số ít context WebGL, chuyển màn nhiều lần sẽ cạn.
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
