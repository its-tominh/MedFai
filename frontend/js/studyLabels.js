// Nhãn tên có đường chỉ quanh mô hình 3D của trang Study. Nhãn là HTML phủ trên canvas nên chữ luôn nét,
// không bị phóng to thu nhỏ theo mô hình. Khi xoay chỉ có đầu dây chạy theo; đứng yên mới chọn và xếp lại nhãn.
import { escapeHtml } from './app.js';

const SETTLE_MS = 160;
const EDGE_PX = 8;
const TOP_PX = 60;        // chừa nút "Các lớp" và "Nhãn" ở trên
const BOTTOM_PX = 60;     // chừa hàng nút góc nhìn ở dưới
const GAP_PX = 5;
const REACH_PX = 130;     // khung rộng (phóng to): cột nhãn đứng cách đầu dây gần nhất chừng này thay vì dạt ra mép
const MIN_SHARE = 0.00015;  // phần khung hình nhìn thấy tối thiểu để được gắn nhãn
const MAX_PER_SIDE = 7;

const sideless = (text) => text.replace(/ \((trái|phải)\)$/, '');

// body: khung 3D (bodyViewer3d.js). wanted(info) trả về { id, name, first?, plain? } hoặc null cho từng bộ phận đang hiện.
export function createLabels(box, body, wanted) {
  let on = true;
  let rows = [];           // { el, line, dot, point, side, x, y }
  let edge = { left: EDGE_PX, right: EDGE_PX };   // khoảng cách từ mép khung tới cột nhãn
  let stamp = '';
  let timer = 0;

  function clear() {
    rows = [];
    stamp = '';
    box.replaceChildren();
  }

  // Bộ phận có cả hai bên chỉ cần một nhãn; bên nào hiện rõ và còn chỗ trong cột thì gắn vào bên đó.
  function choose() {
    const items = new Map();
    for (const spot of body.visibleSpots()) {
      const want = wanted(spot.info);
      if (!want || (spot.share < MIN_SHARE && !want.first)) continue;
      if (!items.has(want.id)) items.set(want.id, { ...want, name: sideless(want.name), spots: [], share: 0 });
      const item = items.get(want.id);
      item.spots.push(spot);
      item.share = Math.max(item.share, spot.share);
    }
    const middle = box.clientWidth / 2;
    const load = { left: 0, right: 0 };
    const limit = Math.min(MAX_PER_SIDE, Math.floor((box.clientHeight - TOP_PX - BOTTOM_PX) / 38));
    const chosen = [];
    for (const item of [...items.values()].sort((a, b) => Boolean(b.first) - Boolean(a.first) || b.share - a.share)) {
      const options = item.spots.filter((s) => s.share > item.share * 0.4)
        .map((spot) => ({ spot, side: spot.x < middle ? 'left' : 'right' }));
      // Điểm sát trục giữa thì kéo dây sang cột nào cũng được.
      for (const { spot, side } of [...options]) {
        if (Math.abs(spot.x - middle) < box.clientWidth * 0.12) options.push({ spot, side: side === 'left' ? 'right' : 'left' });
      }
      const best = options.filter((o) => load[o.side] < limit).sort((a, b) => load[a.side] - load[b.side])[0];
      if (!best) continue;
      load[best.side] += 1;
      chosen.push({ ...item, ...best });
    }
    return chosen;
  }

  function layout() {
    timer = 0;
    if (!on || !box.clientWidth || stamp === body.viewStamp) return;
    stamp = body.viewStamp;
    const chosen = choose();
    box.innerHTML = `<svg>${chosen.map(() => '<path class="halo"/><path/><circle r="3.5"/>').join('')}</svg>${chosen.map((c) =>
      `<span class="study-label is-${c.side}${c.first && !c.plain ? ' is-picked' : ''}">${escapeHtml(c.name)}</span>`).join('')}`;
    const labels = box.querySelectorAll('.study-label');
    const shapes = box.querySelectorAll('path, circle');
    rows = chosen.map((c, i) => ({
      side: c.side, el: labels[i], halo: shapes[i * 3], line: shapes[i * 3 + 1], dot: shapes[i * 3 + 2],
      point: body.pin(c.spot.key, c.spot.x, c.spot.y), y: c.spot.y, h: labels[i].offsetHeight, w: labels[i].offsetWidth,
    })).filter((row) => row.point);
    for (const side of ['left', 'right']) stack(fit(rows.filter((row) => row.side === side)));
    rows = rows.filter((row) => row.el.isConnected);
    for (const side of ['left', 'right']) {
      const column = rows.filter((row) => row.side === side);
      const nearest = Math.min(...column.map((row) => { const { x } = body.toScreen(row.point); return side === 'left' ? x : box.clientWidth - x; }));
      edge[side] = column.length ? Math.max(EDGE_PX, Math.round(nearest - REACH_PX - Math.max(...column.map((row) => row.w)))) : EDGE_PX;
      for (const row of column) row.el.style[side] = `${edge[side]}px`;
    }
    for (const row of rows) row.el.style.transform = `translate3d(0, ${Math.round(row.y - row.h / 2)}px, 0)`;
    drawLines();
  }

  // Tên dài xuống nhiều dòng có thể tràn cột: bỏ bớt từ bộ phận nhìn thấy ít nhất (đứng cuối danh sách).
  function fit(column) {
    const room = box.clientHeight - TOP_PX - BOTTOM_PX;
    while (column.length && column.reduce((sum, row) => sum + row.h + GAP_PX, 0) > room) {
      const { el, halo, line, dot } = column.pop();
      for (const node of [el, halo, line, dot]) node.remove();
    }
    return column;
  }

  // Xếp theo chiều cao của đầu dây để dây không cắt nhau, rồi đẩy ra cho khỏi chồng chữ.
  function stack(column) {
    column.sort((a, b) => a.y - b.y);
    let floor = TOP_PX;
    for (const row of column) {
      row.y = Math.max(row.y, floor + row.h / 2);
      floor = row.y + row.h / 2 + GAP_PX;
    }
    let ceiling = box.clientHeight - BOTTOM_PX;
    for (const row of [...column].reverse()) {
      row.y = Math.min(row.y, ceiling - row.h / 2);
      ceiling = row.y - row.h / 2 - GAP_PX;
    }
  }

  function drawLines() {
    const width = box.clientWidth;
    for (const row of rows) {
      const { x, y } = body.toScreen(row.point);
      const start = row.side === 'left' ? edge.left + row.w : width - edge.right - row.w;
      const bend = start + (row.side === 'left' ? 8 : -8);
      const d = `M${start} ${row.y.toFixed(1)}H${bend}L${x.toFixed(1)} ${y.toFixed(1)}`;
      row.halo.setAttribute('d', d);
      row.line.setAttribute('d', d);
      row.dot.setAttribute('cx', x.toFixed(1));
      row.dot.setAttribute('cy', y.toFixed(1));
    }
  }

  return {
    // Gọi sau mỗi khung hình đã vẽ.
    follow() {
      if (!on || stamp === body.viewStamp) return;
      drawLines();
      clearTimeout(timer);
      timer = setTimeout(layout, SETTLE_MS);
    },
    // Nội dung đổi (bài khác, lớp khác): bỏ nhãn cũ ngay vì chúng không còn đúng.
    refresh() {
      clear();
      clearTimeout(timer);
      if (on) timer = setTimeout(layout, SETTLE_MS);
    },
    setOn(value) {
      on = value;
      this.refresh();
    },
    dispose() {
      clearTimeout(timer);
      clear();
    },
  };
}
