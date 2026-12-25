// Ảnh đứng yên của khung 3D: khi camera nghỉ, vẽ thêm nhiều lượt rồi lấy trung bình. Mỗi lượt camera lệch dưới một
// điểm ảnh (cạnh mịn), đèn chính lệch một chút (bóng đổ có viền mềm) và một đèn vòm chiếu từ hướng khác nhau
// (khe và hốc tối đúng theo những gì đang hiện, kể cả khi tách rời). Có thay đổi là dừng, nên không làm chậm lúc xoay.
// Bộ phận đang trỏ vào cũng sáng lên ngay trên ảnh này: chỉ vẽ thêm một lớp phủ, không vẽ lại cả mô hình.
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
const HOLD_MS = 160;            // con trỏ còn di chuyển thì chưa dựng thêm, để phần sáng lên và chữ chú thích chạy mượt
const GLOW_IN_MS = 90;
const GLOW_OUT_MS = 160;
export const SOLID_LAYER = 1;   // lớp three.js của các bộ phận đang hiện đặc, dùng khi dò phần bị che
const GLOW_LAYER = 2;

// Dãy số rải đều (Halton), cho kết quả mịn hơn số ngẫu nhiên với ít lượt.
function spread(index, base) {
  let result = 0;
  for (let i = index, f = 1 / base; i > 0; i = Math.floor(i / base), f /= base) result += f * (i % base);
  return result;
}

// drawSolids(draw): chạy draw() trong lúc mọi bộ phận đặc chỉ ghi độ sâu (bodyViewer3d.js, drawFlat).
export function createStillRender(renderer, scene, camera, { drawSolids }) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.BasicShadowMap;   // viền mềm có từ việc lấy trung bình, không cần lọc trong shader
  renderer.shadowMap.autoUpdate = false;

  // Đèn đổ bóng có mặt ngay từ đầu với độ sáng 0 (bản nét), để lúc đứng yên không phải biên dịch lại shader.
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
  let resting = false;          // ảnh trên canvas đang là ảnh đứng yên, vẽ đè lớp phủ lên được
  let building = false;
  let blend = 0;                // phần ảnh đứng yên đã thay ảnh vẽ thường
  let holdUntil = 0;
  let mask = null;              // độ sâu của các bộ phận đặc + hình của bộ phận sáng (đỏ: đang trỏ, lục: vừa rời)
  let depthStamp = '';
  let lit = null;               // các lưới đang trỏ vào
  let fading = null;
  const glow = new THREE.Vector2();
  let glowAt = 0;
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
    fragmentShader: 'uniform sampler2D imageA;\nuniform sampler2D imageB;\nuniform sampler2D imageC;\nuniform float amount;\nuniform vec2 texel;\nuniform vec2 glow;\n'
      + `varying vec2 vUv;\nvoid main() {\nvec4 a = texture2D(imageA, vUv);\n${body}\n}`,
    depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending, ...extra,
  });
  // Trung bình cộng dồn: lượt thứ n góp 1/n.
  const addMaterial = material('gl_FragColor = a;', {
    transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.ConstantAlphaFactor, blendDst: THREE.OneMinusConstantAlphaFactor,
  });
  const showMaterial = material('gl_FragColor = mix(a, texture2D(imageB, vUv), amount);');
  // Như showMaterial, thêm phần sáng lên: cả bộ phận sáng nhẹ và một viền sáng ở mép phần nhìn thấy.
  const glowMaterial = material(`vec4 color = mix(a, texture2D(imageB, vUv), amount);
vec2 here = texture2D(imageC, vUv).rg;
vec2 around = vec2(0.0);
for (int i = 0; i < 8; i++) {
  float angle = float(i) * 0.7854;
  around += texture2D(imageC, vUv + vec2(cos(angle), sin(angle)) * texel).rg;
}
around /= 8.0;
vec2 body = smoothstep(0.1, 0.9, (here + around * 2.0) / 3.0);
vec2 rim = max(1.0 - abs(around * 2.0 - 1.0), 0.0);
float lift = dot(body, glow);
float edge = min(dot(rim, glow), 1.0);
float add = 0.1 * lift + 0.5 * edge;
gl_FragColor = vec4(min(color.rgb * (1.0 + 0.24 * lift) + vec3(1.0, 0.93, 0.84) * add * (1.0 - 0.4 * color.rgb), 1.0), min(1.0, color.a + add * (1.0 - color.a)));`);
  glowMaterial.uniforms.texel = { value: new THREE.Vector2() };
  glowMaterial.uniforms.glow = { value: glow };
  const litMaterial = new THREE.MeshBasicMaterial({ toneMapped: false, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -16 });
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

  // Bản nhẹ không dựng ảnh đứng yên, chỉ cần ảnh vẽ thường và lớp phủ.
  function prepare(full) {
    renderer.getDrawingBufferSize(size);
    if (base && (base.image.width !== size.x || base.image.height !== size.y)) release();
    base ??= new THREE.FramebufferTexture(size.x, size.y);
    if (!full || sum) return;
    const target = () => new THREE.WebGLRenderTarget(size.x, size.y, {
      type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false,
    });
    sum = target();
    light = target();
    copy = new THREE.FramebufferTexture(size.x, size.y);
    plain = new THREE.FramebufferTexture(size.x, size.y);
  }

  function release() {
    for (const item of [sum, light, copy, plain, base, mask]) item?.dispose();
    sum = light = copy = plain = base = mask = null;
    lightStamp = depthStamp = '';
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

  // ---------- Bộ phận đang trỏ vào ----------

  function intoMask(draw) {
    const { autoClear } = renderer;
    renderer.autoClear = false;
    renderer.setRenderTarget(mask);
    draw();
    renderer.setRenderTarget(null);
    renderer.autoClear = autoClear;
  }

  // Vẽ các lưới bằng một màu phẳng lên mask. Lưới nằm trong phần vẽ gộp vốn đang ẩn nên phải hiện tạm.
  function drawLit(meshes, r, g) {
    const { mask: seen } = camera.layers;
    const hidden = meshes.filter((mesh) => !mesh.visible);
    for (const mesh of meshes) mesh.layers.enable(GLOW_LAYER);
    for (const mesh of hidden) mesh.visible = true;
    litMaterial.color.setRGB(r, g, 0, THREE.LinearSRGBColorSpace);
    camera.layers.set(GLOW_LAYER);
    scene.overrideMaterial = litMaterial;
    intoMask(() => renderer.render(scene, camera));
    scene.overrideMaterial = null;
    camera.layers.mask = seen;
    for (const mesh of hidden) mesh.visible = false;
    for (const mesh of meshes) mesh.layers.disable(GLOW_LAYER);
  }

  // Độ sâu chỉ cần dựng một lần cho mỗi góc nhìn; đổi bộ phận thì chỉ vẽ lại đúng bộ phận đó.
  function drawMask() {
    if (!mask) {
      mask = new THREE.WebGLRenderTarget(size.x, size.y);
      depthStamp = '';
    }
    if (depthStamp !== stamp) {
      intoMask(() => {
        renderer.clear(true, true, false);
        drawSolids(() => renderer.render(scene, camera));
      });
      depthStamp = stamp;
    } else {
      intoMask(() => renderer.clear(true, false, false));
    }
    if (fading) drawLit(fading, 0, 1);
    if (lit) drawLit(lit, 1, 0);
  }

  function stepGlow(now) {
    const passed = glowAt ? now - glowAt : 0;
    glowAt = now;
    glow.x = lit ? Math.min(1, glow.x + passed / GLOW_IN_MS) : 0;
    glow.y = fading ? Math.max(0, glow.y - passed / GLOW_OUT_MS) : 0;
    if (!glow.y) fading = null;
    const moving = Boolean(fading) || (lit && glow.x < 1);
    if (!moving) glowAt = 0;
    return moving;
  }

  // ---------- Đưa ảnh lên màn hình ----------

  function show() {
    const second = blend ? sum.texture : base;
    if (!lit && !fading) {
      showMaterial.uniforms.amount.value = blend;
      drawQuad(showMaterial, null, base, second);
      return;
    }
    const reach = 1.5 * renderer.getPixelRatio();
    glowMaterial.uniforms.texel.value.set(reach / size.x, reach / size.y);
    glowMaterial.uniforms.amount.value = blend;
    drawQuad(glowMaterial, null, base, second, mask.texture);
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(step);
  }

  function step(now) {
    frame = 0;
    if (!resting) return;
    const glowing = stepGlow(now);
    const wait = holdUntil - now;
    if (building && wait <= 0 && depthStamp !== stamp) {
      drawMask();   // dựng sẵn độ sâu của góc nhìn này, để lần trỏ đầu tiên cũng nhẹ
    } else if (building && wait <= 0) {
      burst = now - steppedAt < FAST_FRAME_MS ? Math.min(MAX_BURST, burst + 1) : 1;
      steppedAt = now;
      for (let i = 0; i < burst && pass < PASSES; i++) renderPass();
      const t = Math.min(1, pass / BLEND_PASSES);
      blend = t * t * (3 - 2 * t);
      if (pass >= PASSES) {
        keepLight();
        building = false;
      }
    }
    show();
    if (glowing || (building && wait <= 0)) schedule();
    else if (building) startSoon(wait);
  }

  function startSoon(ms) {
    clearTimeout(timer);
    timer = setTimeout(schedule, ms);
  }

  function keepLight() {
    lightMaterial.uniforms.amount.value = blend;
    drawQuad(lightMaterial, light, base, sum.texture, plain);
    lightStamp = stamp;
    pass = 0;
  }

  function stop() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    timer = frame = 0;
    if (pass) keepLight();
    resting = building = false;
  }

  return {
    useKey(light) {
      key = light;
      keyPower = light.intensity;
    },
    // Bản nhẹ không dựng ảnh đứng yên nên không có bóng: bỏ hẳn phần tính bóng khỏi shader cho nhẹ máy.
    setShadows(on) { lamp.castShadow = on; },
    // Gọi ngay sau khi vẽ thường. nextStamp giống lần trước nghĩa là chỉ có màu đánh dấu đổi: giữ nguyên bóng đã dựng.
    // full = false (bản nhẹ): không dựng thêm bóng, chỉ giữ ảnh để làm sáng bộ phận đang trỏ vào.
    afterRender(nextStamp, target, still, full) {
      const known = full && sum && nextStamp === lightStamp;
      if (!known && !still) return;
      stop();
      prepare(full);
      if (full) renderer.copyFramebufferToTexture(plain);
      if (known) drawQuad(relightMaterial, null, plain, light.texture);
      if (!still) return;
      renderer.copyFramebufferToTexture(base);
      stamp = nextStamp;
      blend = 0;
      resting = true;
      building = full;
      focus.copy(target);
      if (lit || fading) {
        drawMask();
        show();
        if (stepGlow(performance.now())) schedule();
      }
      if (building) startSoon(START_DELAY_MS);
    },
    // meshes: các lưới của bộ phận đang trỏ vào, null = không trỏ vào gì. Lúc hình đang chuyển động thì chỉ ghi nhớ.
    highlight(meshes, instant) {
      if (meshes === lit) return;
      fading = instant ? null : lit;
      glow.set(instant ? 1 : 0, fading ? glow.x : 0);
      lit = meshes;
      glowAt = 0;
      if (!resting) return;
      if (lit || fading) drawMask();
      schedule();
    },
    // Con trỏ đang đi trên mô hình: nhường card đồ họa cho chữ chú thích và phần sáng lên.
    hold() { holdUntil = performance.now() + HOLD_MS; },
    stop,
    dispose() {
      stop();
      release();
      lamp.shadow.map?.dispose();
      quad.geometry.dispose();
      for (const mat of [addMaterial, showMaterial, lightMaterial, relightMaterial, glowMaterial, litMaterial]) mat.dispose();
    },
  };
}
