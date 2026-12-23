// Mô hình 3D của trang Study: đổi ánh xạ bài học (study-mesh-map.json) thành lệnh cho khung 3D dùng chung.
// Chỉ được import() động từ study.js, nên mở Quiz không phải tải mã 3D.
import { ATTRIBUTION, createBodyViewer as createViewer } from './bodyViewer3d.js';
import { isRestKey } from './anatomyVi.js';
import { createLabels } from './studyLabels.js';

const VIEW_BAR_PX = 52;
const GHOST_OPACITY = 0.16;
const SKIN_OPACITY = 0.35;
const FOCUS_MARGIN = 1.22;
const LABEL_SIDE = 0.2;          // phần bề rộng khung chừa cho mỗi cột nhãn

export { ATTRIBUTION };

// callbacks: onPick(key), onHover(info | null, clientX, clientY), onProgress(loaded, total), onLost()
// labelBox: khung HTML phủ lên canvas để vẽ nhãn tên.
export function createBodyViewer(host, labelBox, callbacks) {
  let labels = null;
  let labelsOn = true;
  const body = createViewer(host, {
    ...callbacks,
    onPick: (key) => { if (key) callbacks.onPick?.(key); },
    onFrame: () => labels?.follow(),
  }, { barHeight: () => VIEW_BAR_PX, sideWidth: () => (labelsOn ? host.clientWidth * LABEL_SIDE : 0) });
  let layers = new Set();
  let focusKeys = [];
  let picked = [];

  // Bài có bộ phận riêng: gắn nhãn từng cơ, từng xương của bài. Bài tổng quan: gắn nhãn từng nhóm của lớp đầu tiên.
  function labelFor(info) {
    const group = info.groupKey || info.key;
    if (focusKeys.length) {
      if (isRestKey(info.key)) return null;   // phần còn lại không có tên riêng để gắn nhãn
      if (!focusKeys.includes(info.key) && !focusKeys.includes(group) && !picked.includes(info.key)) return null;
      return { id: info.key.replace(/_[lr]$/, ''), name: info.viName, first: picked.includes(info.key) };
    }
    const layer = [...layers].find((name) => name !== 'skin') || 'skin';
    if (info.systemKey !== layer) return null;
    return { id: group.replace(/_[lr]$/, ''), name: info.groupVi || info.viName };
  }
  labels = createLabels(labelBox, body, labelFor);

  function paint() {
    const studying = focusKeys.length > 0;
    const seeThroughSkin = layers.has('skin') && (layers.size > 1 || studying);
    const ghost = studying ? Object.fromEntries([...layers].map((name) => [name, GHOST_OPACITY])) : {};
    if (!studying && seeThroughSkin) ghost.skin = SKIN_OPACITY;
    body.show({
      solid: studying ? [] : [...layers].filter((name) => name !== 'skin' || !seeThroughSkin),
      ghost, extra: focusKeys, pickGhost: true, prefer: focusKeys,
    });
    // Da mà nhuộm màu thì cả người đổi sắc, nên chỉ đánh dấu các bộ phận bên trong.
    const marks = Object.fromEntries(focusKeys.filter((key) => key !== 'skin').map((key) => [key, 'focus']));
    for (const key of picked) marks[key] = 'select';
    body.mark(marks);
    labels.refresh();
  }

  function look(view, immediate = false) {
    if (focusKeys.length && view !== 'reset') body.focus(focusKeys, { view, margin: FOCUS_MARGIN, immediate });
    else body.look(view, immediate);
  }

  return {
    load: body.load,
    get sex() { return body.sex; },
    info: body.info,
    infos: body.infos,
    get layers() { return new Set(layers); },
    // target = { layers, meshes, view }. keepCamera: người dùng vừa bấm trên mô hình.
    // isolate: chỉ làm rõ các bộ phận trong pick, phần còn lại của bài mờ đi (cơ nằm sâu vẫn thấy được).
    show(target, { pick = [], isolate = false, keepCamera = false, immediate = false } = {}) {
      layers = new Set(target.layers);
      focusKeys = isolate ? pick : target.meshes;
      picked = pick;
      paint();
      if (!keepCamera) look(isolate ? body.bestView(pick[0], FOCUS_MARGIN).view : target.view, immediate);
    },
    setLayer(name, visible) {
      if (visible) layers.add(name);
      else layers.delete(name);
      paint();
    },
    look: (view) => look(view),
    setLabels(on) {
      labelsOn = on;
      labels.setOn(on);
    },
    dispose() {
      labels.dispose();
      body.dispose();
    },
  };
}
