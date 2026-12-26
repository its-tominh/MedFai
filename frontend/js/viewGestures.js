// Cử chỉ chạm trên khung 3D: hai ngón để phóng to và dời, chạm hai lần để xem gần, một ngón để xoay.
// OrbitControls chỉ còn lo xoay và chuột: phần hai ngón của nó tính theo tọa độ trang, nên trang đã cuộn thì phóng sai chỗ.
import * as THREE from 'three';

const NEAREST = 0.07;                // mét, từ camera tới bề mặt dưới ngón tay
const FAR_SLACK = 1.15;              // được kéo xa hơn góc nhìn đầu một chút, thả tay thì về lại góc nhìn đầu
const HOME_FROM = 0.96;
const TWICE_MS = 320;
const TWICE_PX = 32;
const CLOSER = 0.4;                  // mỗi lần chạm hai cái thì lại gần còn ngần này quãng đường
const PART_ROOM = 1.35;
const SLOW_TURN = 0.35;
const SLIDE_MS = 320;                // lướt bảng mẫu vật: vận tốc lúc thả tay tắt dần theo hằng số này
const SLIDE_STOP = 0.02;             // px mỗi ms

// hit(x, y, reach): { key, point } của bề mặt tại điểm trên màn hình, hoặc null.
// home(): { center, distance } của góc nhìn xa nhất; framed(): của vùng vừa được đưa vào khung.
// fit(key): khoảng cách để bộ phận vừa khung. fly(position, target): camera bay tới. isFlying(): camera đang tự bay.
// room(): hộp mà tâm nhìn không được ra khỏi.
// board(): { box, half, far } khi các bộ phận đang xếp thành bảng: kéo là lướt trên mặt bảng, không xoay. half(depth) là nửa
// bề rộng và nửa bề cao đang thấy, far là khoảng cách thấy cả bảng.
// pick(x, y, pointerType): bấm chọn. waitForTwice(): chờ hết khoảng chạm hai lần rồi mới tính là chọn.
export function createGestures({ canvas, camera, controls, on, hit, home, framed, fit, fly, room, board, pick, waitForTwice, isFlying, isAlive, changed, tapPx }) {
  const fingers = new Map();         // pointerId -> [x, y]
  const forward = new THREE.Vector3();
  const ray = new THREE.Vector3();
  let grip = null;                   // { point, depth, gap }: điểm trên cơ thể nằm dưới hai ngón tay
  let press = null;
  let lastTap = null;
  let wheelAt = 0;
  let slide = null;                  // { id, x, y, at, vx, vy }: đang kéo bảng, vận tốc tính bằng px mỗi ms
  let sliding = 0;
  let pickTimer = 0;

  controls.minDistance = NEAREST;
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: null };

  const depthOf = (point) => ray.copy(point).sub(camera.position).dot(camera.getWorldDirection(forward));

  // Tia từ camera qua điểm (x, y) của màn hình, dài sao cho đi được 1 mét theo hướng nhìn.
  function rayAt(x, y) {
    const rect = canvas.getBoundingClientRect();
    ray.set(((x - rect.left) / rect.width) * 2 - 1, 1 - ((y - rect.top) / rect.height) * 2, 0.5).unproject(camera).sub(camera.position);
    return ray.divideScalar(ray.dot(camera.getWorldDirection(forward)));
  }

  // Dời tâm xoay dọc theo hướng nhìn: hình không đổi, chỉ đổi chỗ mà camera xoay quanh và tiến lại gần.
  function setDepth(depth) {
    controls.target.copy(camera.position).addScaledVector(camera.getWorldDirection(forward), depth);
  }

  // Phóng to vào ngực rồi mà vẫn xoay quanh giữa thân thì bộ phận đang xem văng khỏi khung.
  function pivotOnCenter() {
    const rect = canvas.getBoundingClientRect();
    ray.copy(controls.target).project(camera);
    const found = hit(rect.left + ((ray.x + 1) / 2) * rect.width, rect.top + ((1 - ray.y) / 2) * rect.height, 0);
    if (!found) return;
    const surface = depthOf(found.point);
    setDepth(Math.min(Math.max(depthOf(controls.target), surface), surface * 1.12));
  }

  const middle = () => {
    const [a, b] = [...fingers.values()];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.max(24, Math.hypot(a[0] - b[0], a[1] - b[1]))];
  };

  function startGrip() {
    const [x, y, gap] = middle();
    // Quán tính xoay còn lại của ngón đầu tiên sẽ kéo hình trượt khỏi tay.
    const { enableDamping } = controls;
    const stay = camera.position.clone();
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = enableDamping;
    camera.position.copy(stay);
    camera.lookAt(controls.target);
    controls.enableRotate = false;
    camera.updateMatrixWorld();
    const found = hit(x, y, 28);
    const depth = found ? depthOf(found.point) : camera.position.distanceTo(controls.target);
    grip = { depth, gap, point: rayAt(x, y).clone().multiplyScalar(depth).add(camera.position) };
  }

  function moveGrip() {
    const [x, y, gap] = middle();
    const depth = Math.min(Math.max((grip.depth * grip.gap) / gap, NEAREST), Math.max(board()?.far ?? home().distance * FAR_SLACK, grip.depth));
    const from = rayAt(x, y);        // tính trước khi dời camera
    camera.position.copy(grip.point).addScaledVector(from, -depth);
    setDepth(depth);
    // Không cho kéo cơ thể ra khỏi khung.
    keep();
  }

  // Kéo tâm nhìn về trong bảng hoặc trong cơ thể, khi camera cách nó depth mét.
  function clampTo(kept, depth) {
    const table = board();
    if (table) {
      const half = table.half(depth);
      const { min, max } = table.box;
      const inside = (at, low, high, reach) => (high - low <= reach * 2 ? (low + high) / 2 : Math.min(high - reach, Math.max(low + reach, at)));
      kept.x = inside(kept.x, min.x, max.x, half.x);
      kept.y = inside(kept.y, min.y, max.y, half.y);
    } else room().clampPoint(kept, kept);
    return kept;
  }

  function keep() {
    const kept = clampTo(ray.copy(controls.target), camera.position.distanceTo(controls.target)).sub(controls.target);
    camera.position.add(kept);
    controls.target.add(kept);
    camera.updateMatrixWorld();
    changed();
  }

  // Dời khung nhìn theo mặt bảng, dx và dy tính bằng px của ngón tay.
  function slideBy(dx, dy) {
    const perPx = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.distanceTo(controls.target)) / canvas.clientHeight;
    ray.set(-dx * perPx, dy * perPx, 0);
    camera.position.add(ray);
    controls.target.add(ray);
    keep();
  }

  function stopSlide() {
    cancelAnimationFrame(sliding);
    sliding = 0;
  }

  function coast({ vx, vy }) {
    let last = performance.now();
    const step = (now) => {
      sliding = 0;
      if (!isAlive() || !board() || isFlying()) return;
      const ms = Math.min(50, Math.max(0, now - last));
      last = now;
      slideBy(vx * ms, vy * ms);
      const rest = Math.exp(-ms / SLIDE_MS);
      vx *= rest;
      vy *= rest;
      if (Math.hypot(vx, vy) > SLIDE_STOP) sliding = requestAnimationFrame(step);
    };
    sliding = requestAnimationFrame(step);
  }

  function goHome({ center: start, distance } = home()) {
    // Đang lướt bảng thì chỉ lùi lại, không quay về đầu bảng.
    const center = board() ? clampTo(controls.target.clone(), distance) : start.clone();
    fly(center.clone().addScaledVector(camera.getWorldDirection(forward), -distance), center);
  }

  // Lùi từng nấc: về vùng của bài đang xem trước, đang ở đó rồi thì mới về cả cơ thể.
  function goBack() {
    const last = framed();
    goHome(camera.position.distanceTo(controls.target) < last.distance * 0.9 ? last : home());
  }

  function zoomAt(x, y) {
    const found = hit(x, y, 14);
    if (!found) {
      goBack();
      return;
    }
    const depth = depthOf(found.point);
    const close = fit(found.key);
    if (depth <= close * PART_ROOM && depth < home().distance * 0.5) {
      goBack();
      return;
    }
    const next = Math.max(NEAREST * 2, Math.min(depth * CLOSER, close));
    fly(found.point.clone().addScaledVector(camera.getWorldDirection(forward), -next), found.point);
  }

  // capture: chạy trước OrbitControls, để tâm xoay đã đúng chỗ khi nó bắt đầu tính.
  on(canvas, 'pointerdown', (e) => {
    stopSlide();
    slide = null;
    controls.rotateSpeed = 1;
    if (e.pointerType === 'touch') {
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      if (fingers.size > 2) return;
      // Nhìn gần thì xoay chậm lại, không thì vuốt nhẹ một cái đã sang phía bên kia cơ thể.
      controls.rotateSpeed = Math.min(1, Math.max(SLOW_TURN, camera.position.distanceTo(controls.target) / home().distance));
    }
    press = e.isPrimary && e.button === 0 ? [e.clientX, e.clientY] : null;
    const table = board();
    controls.enableRotate = !table && fingers.size < 2;
    if (fingers.size > 1 || e.button !== 0) return;
    if (table) slide = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, vx: 0, vy: 0 };
    else if (!isFlying()) pivotOnCenter();
  }, { capture: true });
  on(canvas, 'pointerdown', (e) => {
    if (fingers.size === 2) startGrip();
    if (!slide) return;
    if (e.pointerType !== 'touch') canvas.setPointerCapture(e.pointerId);
    controls.dispatchEvent({ type: 'start' });
  });
  on(canvas, 'pointermove', (e) => {
    if (slide?.id === e.pointerId) {
      const dx = e.clientX - slide.x;
      const dy = e.clientY - slide.y;
      const ms = Math.max(1, e.timeStamp - slide.at);
      Object.assign(slide, { x: e.clientX, y: e.clientY, at: e.timeStamp, vx: slide.vx * 0.4 + (dx / ms) * 0.6, vy: slide.vy * 0.4 + (dy / ms) * 0.6 });
      if (board()) slideBy(dx, dy);
    }
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (grip && fingers.size === 2) moveGrip();
  });
  const release = (e) => {
    if (slide?.id === e.pointerId) {
      // Dừng tay rồi mới thả thì không trôi tiếp.
      if (e.type === 'pointerup' && e.timeStamp - slide.at < 80 && Math.hypot(slide.vx, slide.vy) > 0.1) coast(slide);
      slide = null;
      controls.dispatchEvent({ type: 'end' });
    }
    if (!fingers.delete(e.pointerId)) return;
    if (grip && fingers.size < 2) {
      grip = null;
      if (!board() && camera.position.distanceTo(controls.target) > home().distance * HOME_FROM) goHome();
    } else if (fingers.size === 2) startGrip();
    // Nhấc từng ngón một: ngón còn lại không được làm hình xoay giật.
    if (!fingers.size) controls.enableRotate = !board();
  };
  on(canvas, 'pointercancel', (e) => {
    release(e);
    press = null;
  });
  on(canvas, 'pointerup', (e) => {
    release(e);
    if (!press || !e.isPrimary) return;
    const moved = Math.hypot(e.clientX - press[0], e.clientY - press[1]);
    press = null;
    if (moved > tapPx) return;
    const tap = { x: e.clientX, y: e.clientY, at: e.timeStamp };
    const twice = e.pointerType === 'touch' && lastTap && tap.at - lastTap.at < TWICE_MS && Math.hypot(tap.x - lastTap.x, tap.y - lastTap.y) < TWICE_PX;
    lastTap = twice ? null : tap;
    clearTimeout(pickTimer);
    if (!twice && e.pointerType === 'touch' && waitForTwice()) {
      // Trong trò chơi, cái chạm đầu của chạm hai lần cũng không được tính là một lượt đoán.
      pickTimer = setTimeout(() => { if (isAlive()) pick(tap.x, tap.y, 'touch'); }, TWICE_MS);
    } else if (!twice) pick(tap.x, tap.y, e.pointerType);
    else if (!isFlying()) zoomAt(tap.x, tap.y);
  });
  on(canvas, 'wheel', (e) => {
    stopSlide();
    // Vuốt ngang trên bàn di chuột cũng là lướt bảng.
    if (board() && !e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      slideBy(-e.deltaX, 0);
      return;
    }
    if (e.timeStamp - wheelAt > 250) {
      const found = hit(e.clientX, e.clientY, 8);
      if (found) setDepth(depthOf(found.point));
    }
    wheelAt = e.timeStamp;
  }, { capture: true, passive: false });

  return {
    get busy() { return fingers.size > 0 || slide !== null; },
    // Khung sắp chuyển sang màn khác: bỏ lượt chọn đang chờ và phần trôi còn lại.
    stop() {
      stopSlide();
      clearTimeout(pickTimer);
      press = lastTap = null;
    },
  };
}
