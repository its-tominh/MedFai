// Kiểm tra dữ liệu hai trò chơi Guessing: sửa guess-parts.json, guess-cases.json hoặc thay mô hình 3D xong thì chạy npm test.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const file = (path) => new URL(`../../frontend/${path}`, import.meta.url);
const read = (path) => readFile(file(path), 'utf8');
const parts = JSON.parse(await read('data/guess-parts.json'));
const cases = JSON.parse(await read('data/guess-cases.json'));
const source = await read('js/anatomyVi.js');
const { PART_VI, SYSTEM_ORDER } = await import(`data:text/javascript,${encodeURIComponent(source)}`);
const VIEWS = ['front', 'back', 'left', 'right'];

// Tên các bộ phận nằm trong phần JSON ở đầu tệp GLB.
async function modelKeys(name) {
  const glb = await readFile(file(`models/${name}.glb`));
  assert.equal(glb.toString('latin1', 0, 4), 'glTF');
  const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
  return new Set(json.nodes.map((node) => node.name).filter(Boolean));
}
const male = await modelKeys('body-male');
const female = await modelKeys('body-female');
// Khớp không nằm trong GLB: bodyViewer3d.js dựng quả cầu tại tọa độ khớp.
const JOINT = /^(shoulder|elbow|wrist|hip|knee|ankle)_[lr]$/;
const shown = (key) => male.has(key) || (JOINT.test(key) && Boolean(PART_VI[key]));

const checkLayers = (item, id) => {
  for (const key of [...item.solid, ...Object.keys(item.ghost)]) assert.ok(SYSTEM_ORDER.includes(key), `${id}: lớp "${key}"`);
};

describe('Dữ liệu trò Đoán bộ phận', () => {
  const questions = parts.sets.flatMap((set) => set.questions);

  test('mỗi bộ và mỗi câu có id riêng, đủ nội dung', () => {
    assert.equal(new Set(parts.sets.map((set) => set.id)).size, parts.sets.length);
    assert.equal(new Set(questions.map((q) => q.id)).size, questions.length);
    assert.ok(questions.length >= parts.roundSize);
    for (const set of parts.sets) checkLayers(set, set.id);
    for (const q of questions) {
      for (const field of ['question', 'hint', 'explain']) assert.ok(q[field]?.trim(), `${q.id}: thiếu ${field}`);
      assert.ok(VIEWS.includes(q.view), `${q.id}: góc nhìn "${q.view}"`);
    }
  });

  test('đáp án có trong mô hình nam và có tên tiếng Việt', () => {
    for (const q of questions) {
      assert.ok(q.keys.length > 0, q.id);
      for (const key of q.keys) {
        assert.ok(male.has(key), `${q.id}: mô hình không có "${key}"`);
        assert.ok(PART_VI[key], `${q.id}: "${key}" chưa có tên tiếng Việt`);
      }
    }
  });
});

describe('Dữ liệu trò Đoán bệnh', () => {
  test('các lớp trong vòng lăn hợp lệ', () => {
    for (const layer of cases.layers) {
      checkLayers(layer, layer.id);
      for (const key of layer.extra) assert.ok(male.has(key), `${layer.id}: "${key}"`);
    }
  });

  test('mỗi ca có đáp án trong 4 lựa chọn khác nhau và dấu hiệu bấm được trên mô hình', () => {
    const layerIds = cases.layers.map((layer) => layer.id);
    assert.equal(new Set(cases.cases.map((c) => c.id)).size, cases.cases.length);
    for (const c of cases.cases) {
      assert.equal(c.options.length, 4, c.id);
      assert.equal(new Set(c.options).size, 4, `${c.id}: lựa chọn trùng nhau`);
      assert.ok(c.options.includes(c.disease), `${c.id}: thiếu đáp án`);
      assert.ok(c.patient && c.explain && VIEWS.includes(c.view), c.id);
      assert.ok(c.clues.length > 0, c.id);
      assert.equal(new Set(c.clues.map((clue) => clue.layer)).size, c.clues.length, `${c.id}: mỗi lớp chỉ một dấu hiệu`);
      for (const clue of c.clues) {
        assert.ok(layerIds.includes(clue.layer), `${c.id}: lớp "${clue.layer}"`);
        assert.ok(clue.title && clue.text, c.id);
        for (const key of [clue.anchor, ...clue.marks]) assert.ok(shown(key), `${c.id}: mô hình không có "${key}"`);
      }
    }
  });
});

test('mô hình nữ có đủ cơ quan sinh dục nữ và không có cơ quan của nam', () => {
  for (const key of ['uterus', 'ovary_l', 'ovary_r', 'vagina', 'skin', 'heart']) assert.ok(female.has(key), key);
  assert.ok(!female.has('prostate'));
});
