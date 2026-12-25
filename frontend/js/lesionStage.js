// Tổn thương trên mô hình 3D của Đoán bệnh và Ca trực: nạp nội dung, dựng sẵn lúc máy rảnh, đưa góc nhìn tới chỗ bệnh
// và cặp nút "Tổn thương | Bình thường" để so sánh. Nội dung: /data/case-lesions.json, khóa là id của ca.
// Không nạp hay không dựng được thì open() trả về false và màn gọi nó hiện mô hình như khi chưa có tổn thương.
import { api } from './app.js';

const DATA_URL = '/data/case-lesions.json';
const GHOST = { skin: 0.1, skeleton: 0.14 };

let data = null;
let lib = null;
let loading = null;

const load = () => (loading ??= Promise.all([api(DATA_URL), import('./lesionView.js')])
  .then(([lesions, module]) => { [data, lib] = [lesions, module]; })
  .catch((err) => {
    loading = null;
    throw err;
  }));

const whenIdle = (run) => (window.requestIdleCallback ? requestIdleCallback(run, { timeout: 1500 }) : setTimeout(run, 200));

// bar: khung chứa hai nút, viewer(): khung 3D đã sẵn sàng hoặc null, onReady(): vừa dựng xong tổn thương của ca đang cần,
// covered(): phần bề ngang khung 3D (0..1) bị cột bên trái che.
export function createLesionStage(bar, { viewer, onReady, covered = () => 0 }) {
  let body = null;        // viewer mà lesion đang gắn vào
  let lesion = null;
  let builtId = '';
  let openId = '';
  let wantedId = '';
  const broken = new Set();   // ca không dựng được: không nói tới tổn thương mà người học không thấy

  bar.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-lesion]');
    if (btn && openId) compare(btn.dataset.lesion === 'on');
  });

  function compare(on) {
    lesion.show(on);
    for (const btn of bar.querySelectorAll('button[data-lesion]')) btn.setAttribute('aria-pressed', String((btn.dataset.lesion === 'on') === on));
  }

  function build(id) {
    const now = viewer();
    if (!now || now.rough || !data?.[id]) return false;
    if (now !== body) {
      body = now;
      lesion = lib.createLesion(now);
      builtId = '';
    }
    if (builtId === id && lesion.ready) return true;
    try {
      lesion.build(data[id]);
    } catch (err) {
      console.warn('[lesionStage] Không dựng được tổn thương:', err.message);
      lesion.clear();
      builtId = '';
      broken.add(id);
      return false;
    }
    builtId = id;
    broken.delete(id);
    return true;
  }

  function close() {
    if (!openId) return false;
    openId = '';
    bar.hidden = true;
    lesion.show(false);
    return true;
  }

  return {
    // Gọi khi ca và mô hình đã sẵn sàng, trước lúc cần hiện.
    async prepare(id) {
      wantedId = id;
      try {
        // Bản mô hình rất nhẹ không đủ chi tiết để gắn tổn thương.
        await Promise.all([load(), viewer()?.detailed()]);
      } catch (err) {
        console.warn('[lesionStage] Không tải được tổn thương:', err.message);
        if (viewer()?.rough) broken.add(id);
        return;
      }
      whenIdle(() => { if (wantedId === id && !openId && build(id)) onReady(); });
    },
    // Hiện tổn thương của ca. Gọi lại khi đang mở thì giữ nguyên góc nhìn và nút người dùng đã chọn.
    open(id, { immediate = false } = {}) {
      if (openId === id && lesion.ready) return true;
      close();
      if (!build(id)) return false;
      openId = id;
      const { show, ghost = GHOST } = data[id];
      body.show({ ghost, extra: show });
      body.mark({});
      compare(true);
      bar.hidden = false;
      lesion.frame({ immediate, covered: covered() });
      return true;
    },
    // Nút góc nhìn khi đang xem tổn thương: xoay quanh chỗ bệnh thay vì lùi ra cả cơ thể. Trả về false khi không mở.
    look(side) {
      if (openId) lesion.frame({ side, covered: covered() });
      return Boolean(openId);
    },
    // Trả về true khi vừa đóng, để màn gọi nó đưa góc nhìn về chỗ cũ.
    close,
    // Gỡ hẳn khỏi mô hình: đổi tab, rời màn, bỏ khung 3D.
    clear() {
      close();
      lesion?.clear();
      body = lesion = null;
      builtId = wantedId = '';
    },
    get isOpen() { return Boolean(openId); },
    layersOf: (id) => data?.[id]?.layers || [],
    textOf: (id) => (data?.[id] && !broken.has(id) ? { title: data[id].title, note: data[id].note } : null),
  };
}
