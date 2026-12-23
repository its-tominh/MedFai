// Kiểm tra dữ liệu trang Study: sửa study-roadmap.json hoặc study-mesh-map.json xong thì chạy npm test để bắt lỗi gõ nhầm.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(`../../frontend/${path}`, import.meta.url), 'utf8');
const { levels, stages } = JSON.parse(await read('data/study-roadmap.json'));
const { nodes } = JSON.parse(await read('data/study-mesh-map.json'));
const source = await read('js/anatomyVi.js');
const { PART_VI, SYSTEM_ORDER } = await import(`data:text/javascript,${encodeURIComponent(source)}`);
const lessons = stages.flatMap((stage) => [stage, ...stage.topics]);

describe('Dữ liệu trang Study', () => {
  test('mỗi bài có id riêng, đủ nội dung và mức độ hợp lệ', () => {
    assert.equal(new Set(lessons.map((l) => l.id)).size, lessons.length);
    for (const l of lessons) {
      assert.match(l.id, /^[a-z0-9-]+$/);
      assert.ok(levels[l.level], `${l.id}: mức độ "${l.level}"`);
      for (const field of ['title', 'latin', 'overview', 'location', 'function']) {
        assert.ok(l[field]?.trim(), `${l.id}: thiếu ${field}`);
      }
      assert.ok(l.landmarks.length > 0, `${l.id}: thiếu mốc cần nhớ`);
    }
    for (const stage of stages) assert.ok(stage.short, `${stage.id}: thiếu short`);
  });

  test('câu tự kiểm tra có các lựa chọn khác nhau và đáp án nằm trong danh sách', () => {
    for (const { id, quiz } of lessons) {
      assert.ok(quiz.question && quiz.explain, id);
      assert.equal(new Set(quiz.options).size, quiz.options.length, `${id}: lựa chọn trùng nhau`);
      assert.ok(Number.isInteger(quiz.answer) && quiz.options[quiz.answer], `${id}: answer`);
    }
  });

  test('mỗi bài có đúng một ánh xạ 3D, dùng tên mesh và lớp có thật', () => {
    assert.deepEqual(Object.keys(nodes).sort(), lessons.map((l) => l.id).sort());
    for (const [id, node] of Object.entries(nodes)) {
      assert.ok(node.layers.length > 0, `${id}: thiếu layers`);
      for (const layer of node.layers) assert.ok(SYSTEM_ORDER.includes(layer), `${id}: lớp "${layer}"`);
      for (const mesh of node.meshes) assert.ok(PART_VI[mesh], `${id}: mesh "${mesh}"`);
      assert.ok(['front', 'back', 'left', 'right'].includes(node.view), `${id}: view`);
      if (node.sex) assert.ok(['male', 'female'].includes(node.sex), `${id}: sex`);
    }
  });

  test('bấm vào bất kỳ bộ phận nào trên mô hình cũng có bài để mở', () => {
    const mapped = new Set(Object.values(nodes).flatMap((n) => n.meshes));
    assert.deepEqual(Object.keys(PART_VI).filter((key) => !mapped.has(key)), []);
  });
});
