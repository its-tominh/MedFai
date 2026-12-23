// Ảnh đứng yên của khung 3D: khi camera nghỉ, vẽ thêm nhiều lượt rồi lấy trung bình. Mỗi lượt camera lệch dưới một
// điểm ảnh (cạnh mịn), đèn chính lệch một chút (bóng đổ có viền mềm) và một đèn vòm chiếu từ hướng khác nhau
// (khe và hốc tối đúng theo những gì đang hiện, kể cả khi tách rời). Có thay đổi là dừng, nên không làm chậm lúc xoay.
import * as THREE from 'three';

const PASSES = 28;
const BLEND_PASSES = 10;        // số lượt để chuyển dần từ ảnh vẽ thường, tránh chớp hình
const SHADOW_PX = 2048;
const START_DELAY_MS = 120;     // chờ hình thật sự nghỉ rồi mới vẽ thêm
const KEY_SPREAD = 0.16;        // độ rộng của đèn chính, càng lớn viền bóng càng mềm
const DOME_POWER = 1.5;         // đèn vòm thay cho phần ánh sáng môi trường bị bớt đi
const ENVIRONMENT_KEEP = 0.5;
const FAST_FRAME_MS = 20;       // khung hình ra nhanh hơn mức này thì gộp thêm lượt, chậm hơn thì mỗi khung một lượt
const MAX_BURST = 4;

// Dãy số rải đều (Halton), cho kết quả mịn hơn số ngẫu nhiên với ít lượt.
function spread(index, base) {
  let result = 0;
  for (let i = index, f = 1 / base; i > 0; i = Math.floor(i / base), f /= base) result += f * (i % base);
  return result;
}

export function createStillRender(renderer, scene, camera) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.BasicShadowMap;   // viền mềm có từ việc lấy trung bình, không cần lọc trong shader
  renderer.shadowMap.autoUpdate = false;

  // Đèn đổ bóng có mặt ngay từ đầu với độ sáng 0, để lúc đứng yên không phải biên dịch lại shader.
  const lamp = new THREE.DirectionalLight(0xffffff, 0);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(SHADOW_PX, SHADOW_PX);
  lamp.shadow.bias = -0.0004;
  lamp.shadow.normalBias = 0.0012;
  scene.add(lamp, lamp.target);

  let key = null;
  let keyPower = 0;
  let pass = 0;
  let frame = 0;
  let timer = 0;
  let burst = 1;                // số lượt mỗi khung hình, dò theo nhịp thật của card đồ họa
  let steppedAt = 0;
  let stamp = '';               // góc nhìn và lớp đang hiện của ảnh đang dựng
  let lightStamp = '';          // của phần sáng tối đã dựng
  let sum = null;
  let light = null;
  let copy = null;
  let plain = null;             // ảnh vẽ thường, chưa có bóng
  let base = null;              // ảnh đang thấy trên màn hình, để chuyển dần sang ảnh đứng yên
  const focus = new THREE.Vector3();
  const size = new THREE.Vector2();
  const direction = new THREE.Vector3();
  const side = new THREE.Vector3();
  const up = new THREE.Vector3();

  const flatCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const material = (body, extra) => new THREE.ShaderMaterial({
    uniforms: { imageA: { value: null }, imageB: { value: null }, imageC: { value: null }, amount: { value: 0 } },
    vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D imageA;\nuniform sampler2D imageB;\nuniform sampler2D imageC;\nuniform float amount;\n'
      + `varying vec2 vUv;\nvoid main() {\nvec4 a = texture2D(imageA, vUv);\n${body}\n}`,
    depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending, ...extra,
  });
  // Trung bình cộng dồn: lượt thứ n góp 1/n.
  const addMaterial = material('gl_FragColor = a;', {
    transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.ConstantAlphaFactor, blendDst: THREE.OneMinusConstantAlphaFactor,
  });
  const showMaterial = material('gl_FragColor = mix(a, texture2D(imageB, vUv), amount);');
  // Phần sáng tối đã dựng = ảnh đứng yên / ảnh vẽ thường; nhân lại vào ảnh mới khi chỉ có màu đánh dấu đổi.
  const lightMaterial = material('vec4 shown = mix(a, texture2D(imageB, vUv), amount);\nvec4 plain = texture2D(imageC, vUv);\n'
    + 'gl_FragColor = vec4(clamp((shown.rgb + 0.004) / (plain.rgb + 0.004), 0.0, 4.0), 1.0);');
  const relightMaterial = material('gl_FragColor = vec4(min(a.rgb * texture2D(imageB, vUv).rgb, vec3(1.0)), a.a);');
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), addMaterial);
  quad.frustumCulled = false;
  const flatScene = new THREE.Scene();
  flatScene.add(quad);

  function drawQuad(mat, target, imageA, imageB = null, imageC = null) {
    const { autoClear } = renderer;
    renderer.autoClear = false;
    quad.material = mat;
    mat.uniforms.imageA.value = imageA;
    mat.uniforms.imageB.value = imageB;
    mat.uniforms.imageC.value = imageC;
    renderer.setRenderTarget(target);
    renderer.render(flatScene, flatCamera);
    renderer.setRenderTarget(null);
    renderer.autoClear = autoClear;
  }

  function prepare() {
    renderer.getDrawingBufferSize(size);
    if (sum && (sum.width !== size.x || sum.height !== size.y)) release();
    if (sum) return;
    const target = () => new THREE.WebGLRenderTarget(size.x, size.y, {
      type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false,
    });
    sum = target();
    light = target();
    copy = new THREE.FramebufferTexture(size.x, size.y);
    plain = new THREE.FramebufferTexture(size.x, size.y);
    base = new THREE.FramebufferTexture(size.x, size.y);
  }

  function release() {
    for (const item of [sum, light, copy, plain, base]) item?.dispose();
    sum = light = copy = plain = base = null;
    lightStamp = '';
  }

  // Lượt chẵn đèn chính đổ bóng, lượt lẻ đèn vòm; mỗi đèn sáng gấp đôi vì chỉ góp mặt một nửa số lượt.
  function aimLamp(index) {
    const n = Math.floor(index / 2) + 1;
    const u = spread(n, 2);
    const angle = spread(n, 3) * Math.PI * 2;
    if (index % 2) {
      lamp.color.setHex(0xfff8f2);
      lamp.intensity = DOME_POWER * 2;
      // Hướng rải đều trên nửa cầu quanh người xem, nghiêng về phía trên.
      const z = u;
      const ring = Math.sqrt(1 - z * z);
      direction.set(ring * Math.cos(angle), ring * Math.sin(angle) + 0.35, z).normalize().transformDirection(camera.matrixWorld);
    } else {
      lamp.color.copy(key.color);
      lamp.intensity = keyPower * 2;
      key.getWorldPosition(direction).sub(key.target.getWorldPosition(side)).normalize();
      side.crossVectors(direction, camera.up).normalize();
      up.crossVectors(side, direction);
      const radius = Math.sqrt(u) * KEY_SPREAD;
      direction.addScaledVector(side, Math.cos(angle) * radius).addScaledVector(up, Math.sin(angle) * radius).normalize();
    }
    // Bản đồ bóng chỉ ôm vùng đang nhìn, nên phóng gần thì bóng cũng nét theo.
    const distance = camera.position.distanceTo(focus);
    const reach = distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.max(1, camera.aspect) * 1.25;
    const view = lamp.shadow.camera;
    lamp.target.position.copy(focus);
    lamp.position.copy(focus).addScaledVector(direction, 5);
    lamp.updateMatrixWorld();
    lamp.target.updateMatrixWorld();
    view.left = view.bottom = -reach;
    view.right = view.top = reach;
    view.near = 0.5;
    view.far = 10;
    view.updateProjectionMatrix();
  }

  function renderPass() {
    const { environmentIntensity } = scene;
    const view = camera.view?.enabled ? { ...camera.view } : null;
    const width = view ? view.fullWidth : size.x;
    const height = view ? view.fullHeight : size.y;
    const ratio = view ? size.x / width : 1;
    const dx = (spread(pass + 1, 2) - 0.5) / ratio;
    const dy = (spread(pass + 1, 3) - 0.5) / ratio;
    camera.setViewOffset(width, height, (view?.offsetX || 0) + dx, (view?.offsetY || 0) + dy, width, height);
    aimLamp(pass);
    key.intensity = 0;
    scene.environmentIntensity = environmentIntensity * ENVIRONMENT_KEEP;
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);

    key.intensity = keyPower;
    lamp.intensity = 0;
    scene.environmentIntensity = environmentIntensity;
    if (view) camera.setViewOffset(view.fullWidth, view.fullHeight, view.offsetX, view.offsetY, view.width, view.height);
    else camera.clearViewOffset();

    renderer.copyFramebufferToTexture(copy);
    pass += 1;
    addMaterial.blendAlpha = 1 / pass;
    drawQuad(addMaterial, sum, copy);
  }

  function show() {
    const t = Math.min(1, pass / BLEND_PASSES);
    showMaterial.uniforms.amount.value = lightMaterial.uniforms.amount.value = t * t * (3 - 2 * t);
    drawQuad(showMaterial, null, base, sum.texture);
  }

  function step() {
    frame = 0;
    const now = performance.now();
    burst = now - steppedAt < FAST_FRAME_MS ? Math.min(MAX_BURST, burst + 1) : 1;
    steppedAt = now;
    for (let i = 0; i < burst && pass < PASSES; i++) renderPass();
    show();
    if (pass < PASSES) frame = requestAnimationFrame(step);
    else keepLight();
  }

  function keepLight() {
    drawQuad(lightMaterial, light, base, sum.texture, plain);
    lightStamp = stamp;
    pass = 0;
  }

  function stop() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    timer = frame = 0;
    if (pass) keepLight();
  }

  return {
    useKey(light) {
      key = light;
      keyPower = light.intensity;
    },
    // Gọi ngay sau khi vẽ thường. nextStamp giống lần trước nghĩa là chỉ có màu đánh dấu đổi: giữ nguyên bóng đã dựng.
    afterRender(nextStamp, target, resting) {
      const known = sum && nextStamp === lightStamp;
      if (!known && !resting) return;
      stop();
      prepare();
      renderer.copyFramebufferToTexture(plain);
      if (known && lightStamp) drawQuad(relightMaterial, null, plain, light.texture);
      if (!resting) return;
      renderer.copyFramebufferToTexture(base);
      stamp = nextStamp;
      focus.copy(target);
      timer = setTimeout(() => { frame = requestAnimationFrame(step); }, START_DELAY_MS);
    },
    stop,
    dispose() {
      stop();
      release();
      lamp.shadow.map?.dispose();
      quad.geometry.dispose();
      for (const mat of [addMaterial, showMaterial, lightMaterial, relightMaterial]) mat.dispose();
    },
  };
}
