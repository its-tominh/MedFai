// Mô hình 3D của trang Study: đổi ánh xạ bài học (study-mesh-map.json) thành lệnh cho khung 3D dùng chung.
// Chỉ được import() động từ study.js, nên mở Quiz không phải tải mã 3D.
import { createBodyViewer as createViewer } from './bodyViewer3d.js';
import { isPlainModel } from './modelQuality.js';
import { isRestKey } from './anatomyVi.js';
import { createLabels } from './studyLabels.js';

const VIEW_BAR_PX = 52;
const GHOST_OPACITY = 0.16;
const SKIN_OPACITY = 0.35;
const VEIL_OPACITY = 0.5;
const FOCUS_MARGIN = 1.22;
// Bản đồ trí nhớ: chỗ chưa học là khối X-quang xám; chỗ còn nhớ che mất một vùng cần ôn nằm sâu hơn thì mờ bớt.
const MEMORY_GHOST = 0.2;
const MEMORY_VEIL = 0.42;
const MEMORY_MARGIN = 1.42;
const DEPTH = { skin: 0, muscles: 1, skeleton: 2 };   // lớp ngoài trước; các lớp còn lại nằm trong cùng
const FLIP_MS = 1100;
const FLIP_DELAY_MS = 620;       // chờ camera bay tới nơi rồi mới đổi màu
const FLIP_GAP_MS = 160;
const PULSE_DELAY_MS = 220;
const LABEL_SIDE = 0.2;          // phần bề rộng khung chừa cho mỗi cột nhãn

// callbacks: onPick(key), onHover(info | null, clientX, clientY), onProgress(loaded, total), onLost()
// labelBox: khung HTML phủ lên canvas để vẽ nhãn tên. pulseBox: canvas 2D phủ lên canvas để vẽ viền nhấp nháy.
export function createBodyViewer(host, labelBox, pulseBox, callbacks) {
  let labels = null;
  let labelsOn = true;
  let apart = 0;                   // thanh "Tách rời": 0 = còn nguyên, 1 = xếp hết thành bảng
  const body = createViewer(host, {
    ...callbacks,
    onPick: (key) => { if (key) callbacks.onPick?.(key); },
    onFrame: () => { labels?.follow(); followPulse(); },
  }, { barHeight, sideWidth: () => (labelsOn ? host.clientWidth * LABEL_SIDE : 0), tableTop: () => VIEW_BAR_PX });
  // Màn thấp cất hàng nút góc nhìn khi đang mở bài (style.css), lúc đó đáy khung trống trừ khi đang Tách rời.
  function barHeight() {
    return apart > 0 || document.getElementById('study-views')?.offsetHeight ? VIEW_BAR_PX : 0;
  }
  let layers = new Set();
  let focusKeys = [];
  let picked = [];
  let sides = [];                  // so sánh hai cấu trúc: [{ id, name, keys }], cả hai luôn có tên trên mô hình
  let veiled = [];                 // bộ phận mờ bớt vì che mất bên kia khi so sánh
  let homeView = 'front';          // góc nhìn của bài đang mở, để quay về khi ghép lại
  let memory = null;               // xem showMemory; khác null khi đang ở chế độ Trí nhớ
  let flipTimer = 0;
  let pulseTimer = 0;
  let pulseStamp = '';
  let dueKeys = [];

  // Bài có bộ phận riêng: gắn nhãn từng cơ, từng xương của bài. Bài tổng quan: gắn nhãn từng nhóm của lớp đầu tiên.
  // Trí nhớ: chỉ gắn nhãn vùng cần ôn và sắp đến hạn, kèm chữ trạng thái để không phải phân biệt bằng màu.
  function labelFor(info) {
    if (memory) return memory.labelFor(info);
    const group = info.groupKey || info.key;
    const side = sides.find(({ keys }) => keys.includes(info.key));
    if (side) return { id: side.id, name: side.name, first: true, plain: !picked.includes(info.key) };
    if (focusKeys.length) {
      if (isRestKey(info.key)) return null;   // phần còn lại không có tên riêng để gắn nhãn
      if (!focusKeys.includes(info.key) && !focusKeys.includes(group) && !picked.includes(info.key)) return null;
      return { id: info.key.replace(/_[lr]$/, ''), name: info.viName, first: picked.includes(info.key) };
    }
    const layer = [...layers].find((name) => name !== 'skin') || 'skin';
    if (info.systemKey !== layer) return null;
    return { id: group.replace(/_[lr]$/, ''), name: info.groupVi || info.viName };
  }
  labels = createLabels(labelBox, body, labelFor, () => sides);

  function paint() {
    const studying = focusKeys.length > 0;
    const seeThroughSkin = layers.has('skin') && (layers.size > 1 || studying);
    // Đang tách rời thì chỉ giữ bộ phận của bài: lớp mờ xung quanh cũng bay ra sẽ rất rối.
    const ghost = studying && !apart ? Object.fromEntries([...layers].map((name) => [name, GHOST_OPACITY])) : {};
    if (!studying && seeThroughSkin) ghost.skin = SKIN_OPACITY;
    body.show({
      solid: studying ? [] : [...layers].filter((name) => name !== 'skin' || !seeThroughSkin),
      ghost, extra: focusKeys, pickGhost: true, prefer: focusKeys,
      // Đang chọn chính bộ phận đó hoặc đang tách rời thì hiện rõ lại.
      faint: new Map(apart ? [] : veiled.filter((key) => !picked.includes(key)).map((key) => [key, VEIL_OPACITY])),
    });
    // Da mà nhuộm màu thì cả người đổi sắc, nên chỉ đánh dấu các bộ phận bên trong.
    const marks = Object.fromEntries(focusKeys.filter((key) => key !== 'skin' && !apart).map((key) => [key, 'focus']));
    for (const key of picked) marks[key] = 'select';
    body.mark(marks);
    labels.refresh();
  }

  // ---------- Bản đồ trí nhớ ----------

  const depthOf = (info) => DEPTH[info.systemKey] ?? 3;

  function paintMemory() {
    const infos = body.infos().filter((info) => layers.has(info.systemKey) && info.systemKey !== 'skin');
    const colored = infos.filter((info) => memory.stateOf(info) !== 'none');
    const due = colored.filter((info) => memory.stateOf(info) === 'due');
    const focused = new Set(focusKeys);
    const inFocus = (info) => focused.has(info.key) || focused.has(info.groupKey);
    const wanted = focusKeys.length ? infos.filter(inFocus) : due;
    // Mờ cả vùng một thể (theo bài), không mờ lẻ từng cơ trong vùng.
    const inFront = new Set(body.inFrontOf(wanted.map((info) => info.key), depthOf).map((info) => memory.lessonAt(info)));
    const isWanted = new Set(wanted);
    const veiled = (info) => !isWanted.has(info) && (focusKeys.length || memory.stateOf(info) !== 'due') && inFront.has(memory.lessonAt(info));
    const faint = new Map();
    for (const info of infos) {
      if (memory.stateOf(info) !== 'none' ? veiled(info) : (colored.length || focusKeys.length) && !inFocus(info)) {
        faint.set(info.key, memory.stateOf(info) === 'none' ? MEMORY_GHOST : MEMORY_VEIL);
      }
    }
    body.show({
      solid: [...layers].filter((name) => name !== 'skin'),
      ghost: layers.has('skin') ? { skin: MEMORY_GHOST } : {},
      faint, pickGhost: true, prefer: focusKeys.length ? focusKeys : due.map((info) => info.key),
    });
    body.mark(Object.fromEntries(picked.map((key) => [key, 'select'])));
    dueKeys = due.map((info) => info.key);
    labels.refresh();
    refreshPulse();
  }

  const colorsNow = () => new Map(body.infos().filter((info) => info.systemKey !== 'skin')
    .map((info) => [info.key, memory.colorOf(memory.stateOf(info))]));

  function clearPulse() {
    pulseStamp = '';
    clearTimeout(pulseTimer);
    pulseBox.classList.remove('is-on');
  }

  function refreshPulse() {
    clearPulse();
    followPulse();
  }

  // Viền chỉ vẽ một lần khi mô hình đứng yên; nhấp nháy là CSS đổi độ mờ của canvas phủ, không vẽ lại 3D.
  function followPulse() {
    if (!memory || pulseStamp === body.restStamp) return;
    clearPulse();
    pulseStamp = body.restStamp;
    if (dueKeys.length) {
      pulseTimer = setTimeout(() => body.traceOutline(pulseBox, dueKeys, memory.lineColor, () => pulseBox.classList.add('is-on')), PULSE_DELAY_MS);
    }
  }

  // Bài học thì camera ôm các bộ phận của bài và ghi tên dưới từng mẫu; bài tổng quan thì ôm cả cơ thể.
  const spreadOptions = () => ({ table: true, keys: focusKeys.length ? focusKeys : null, named: labelsOn && focusKeys.length > 0 });

  function look(view, immediate = false) {
    if (apart) body.look(view, immediate);
    else if (focusKeys.length && view !== 'reset') body.focus(focusKeys, { view, margin: memory ? MEMORY_MARGIN : FOCUS_MARGIN, immediate });
    else body.look(view, immediate);
  }

  return {
    load: (sex, options) => body.load(sex, { ...options, plain: isPlainModel() }),
    get sex() { return body.sex; },
    info: body.info,
    infos: body.infos,
    get layers() { return new Set(layers); },
    // target = { layers, meshes, view, sides?, veiled? }. keepCamera: người dùng vừa bấm trên mô hình.
    // isolate: chỉ làm rõ các bộ phận trong pick, phần còn lại của bài mờ đi (cơ nằm sâu vẫn thấy được).
    show(target, { pick = [], isolate = false, keepCamera = false, immediate = false } = {}) {
      if (memory) {
        memory = null;
        clearTimeout(flipTimer);
        body.tint(null);
        clearPulse();
      }
      // Đang tách rời thì giữ cả bài trên bảng, bộ phận được chọn chỉ sáng lên.
      const before = focusKeys.join();
      const alone = isolate && !apart;
      layers = new Set(target.layers);
      focusKeys = alone ? pick : target.meshes;
      picked = pick;
      sides = target.sides || [];
      veiled = target.veiled || [];
      homeView = target.view;
      paint();
      if (apart) {
        if (!keepCamera || before !== focusKeys.join()) body.setExplode(apart, spreadOptions());
      } else if (!keepCamera) look(alone ? body.bestView(pick[0], FOCUS_MARGIN).view : target.view, immediate);
    },
    // Thanh "Tách rời": nửa đầu tách tại chỗ, nửa sau xếp thành bảng mẫu vật.
    setApart(amount) {
      const wasApart = apart > 0;
      apart = amount;
      if (wasApart !== amount > 0) paint();
      if (amount) {
        body.setExplode(amount, spreadOptions());
      } else {
        body.setExplode(0, { table: true, frame: false });
        if (wasApart) look(homeView);
      }
    },
    get inTable() { return body.inTable; },
    // Bản đồ trí nhớ. map = { lessonAt(info), stateOf(info), colorOf(state), labelFor(info), lineColor }.
    // target = { meshes, view }: vùng cần đưa vào khung, meshes rỗng là cả người.
    showMemory(map, target, { pick = [], keepCamera = false, immediate = false } = {}) {
      const entering = !memory;
      if (apart) {
        apart = 0;
        body.setExplode(0, { table: true, frame: false });
      }
      memory = map;
      sides = [];
      veiled = [];
      clearTimeout(flipTimer);
      // Các lớp có vùng đã lên màu được bật sẵn; sau đó người dùng tắt lớp nào thì lớp đó tắt tới khi vào lại chế độ này.
      if (entering) {
        layers = new Set(['muscles', 'skeleton']);
        for (const info of body.infos()) if (info.systemKey !== 'skin' && map.stateOf(info) !== 'none') layers.add(info.systemKey);
      }
      const wanted = body.infos().find((info) => target.meshes.includes(info.key) || target.meshes.includes(info.groupKey));
      if (wanted) layers.add(wanted.systemKey);
      focusKeys = target.meshes;
      picked = pick;
      paintMemory();
      body.tint(colorsNow());
      if (!keepCamera) look(target.view, immediate);
    },
    // Gọi ngay sau showMemory: camera bay tới nơi xong thì các vùng lần lượt đổi sang màu của map. orderOf(info): thứ tự vùng.
    flipMemory(map, orderOf) {
      memory = map;
      dueKeys = [];
      refreshPulse();
      const order = new Map(body.infos().map((info) => [info.key, orderOf(info)]));
      body.tint(colorsNow(), { ms: FLIP_MS, flash: true, delayOf: (key) => FLIP_DELAY_MS + order.get(key) * FLIP_GAP_MS });
      flipTimer = setTimeout(paintMemory, FLIP_DELAY_MS + Math.max(...order.values()) * FLIP_GAP_MS + FLIP_MS);
    },
    setLayer(name, visible) {
      if (visible) layers.add(name);
      else layers.delete(name);
      if (memory) paintMemory();
      else paint();
    },
    look: (view) => look(view),
    keepView: body.keepView,
    setLabels(on) {
      labelsOn = on;
      if (apart) body.setExplode(apart, spreadOptions());
      labels.setOn(on);
    },
    dispose() {
      clearTimeout(flipTimer);
      clearPulse();
      labels.dispose();
      body.dispose();
    },
  };
}
