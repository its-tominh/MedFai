// Kiểm tra dữ liệu hai trò chơi Guessing: sửa guess-parts.json, guess-cases.json hoặc thay mô hình 3D xong thì chạy npm test.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';

const file = (path) => new URL(`../../frontend/${path}`, import.meta.url);
const read = (path) => readFile(file(path), 'utf8');
const parts = JSON.parse(await read('data/guess-parts.json'));
const cases = JSON.parse(await read('data/guess-cases.json'));
const source = await read('js/anatomyVi.js');
const { PART_VI, MUSCLE_VI, DETAIL_VI, SYSTEM_ORDER, isMuscleKey, isUnitKey } = await import(`data:text/javascript,${encodeURIComponent(source)}`);
const VIEWS = ['front', 'back', 'left', 'right'];

// Tên và vị trí các bộ phận nằm trong phần JSON ở đầu tệp GLB.
async function modelJson(name) {
  const glb = await readFile(file(`models/${name}.glb`));
  assert.equal(glb.toString('latin1', 0, 4), 'glTF');
  return JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
}
async function modelKeys(name) {
  return new Set((await modelJson(name)).nodes.map((node) => node.name).filter(Boolean));
}
// Hộp bao của từng bộ phận, tính bằng mm: x sang trái bệnh nhân, y lên trên, z ra trước.
async function modelBoxes(name) {
  const json = await modelJson(name);
  const boxes = {};
  for (const node of json.nodes) {
    if (node.mesh === undefined) continue;
    const { min, max } = json.accessors[json.meshes[node.mesh].primitives[0].attributes.POSITION];
    const place = (v, i) => ((v / 32767) * node.scale[i] + node.translation[i]) * 1000;
    boxes[node.name] = { min: min.map(place), max: max.map(place), mid: min.map((v, i) => place((v + max[i]) / 2, i)) };
  }
  return boxes;
}
const named = (key) => Boolean(PART_VI[key]) || isUnitKey(key);
// Cơ thể gồm hai tệp: body-* và more-* (các cơ bổ sung từ Z-Anatomy).
const bodyKeys = async (name) => new Set([...await modelKeys(`body-${name}`), ...await modelKeys(`more-${name}`)]);
const male = await bodyKeys('male');
const female = await bodyKeys('female');
// Khớp không nằm trong GLB: bodyViewer3d.js dựng quả cầu tại tọa độ khớp.
const JOINT = /^(shoulder|elbow|wrist|hip|knee|ankle)_[lr]$/;
const shown = (key, model) => model.has(key) || (JOINT.test(key) && Boolean(PART_VI[key]));

const checkLayers = (item, id) => {
  for (const key of [...item.solid, ...Object.keys(item.ghost)]) assert.ok(SYSTEM_ORDER.includes(key), `${id}: lớp "${key}"`);
};

describe('Dữ liệu trò Đoán bộ phận', () => {
  const questions = parts.sets.flatMap((set) => set.questions);

  test('mỗi bộ và mỗi câu có id riêng, đủ nội dung', () => {
    assert.equal(new Set(parts.sets.map((set) => set.id)).size, parts.sets.length);
    assert.equal(new Set(questions.map((q) => q.id)).size, questions.length);
    assert.ok(questions.length >= parts.roundSize);
    for (const set of parts.sets) {
      checkLayers(set, set.id);
      for (const key of set.frame || []) assert.ok(male.has(key) && named(key), `${set.id}: frame "${key}"`);
    }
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
        assert.ok(named(key), `${q.id}: "${key}" chưa có tên tiếng Việt`);
      }
      // Lớp nông được bỏ ra sẵn không được chứa chính đáp án.
      for (const key of q.lift || []) assert.ok(male.has(key) && named(key) && !q.keys.includes(key), `${q.id}: lift "${key}"`);
    }
  });
});

describe('Dữ liệu trò Đoán bệnh', () => {
  test('các lớp trong vòng lăn hợp lệ', () => {
    for (const layer of cases.layers) {
      checkLayers(layer, layer.id);
      for (const key of layer.extra) assert.ok(male.has(key) && female.has(key), `${layer.id}: "${key}"`);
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
      assert.equal(c.sex, c.patient.startsWith('Nữ,') ? 'female' : 'male', `${c.id}: giới tính không khớp bệnh án`);
      assert.ok(c.clues.length > 0, c.id);
      assert.equal(new Set(c.clues.map((clue) => clue.layer)).size, c.clues.length, `${c.id}: mỗi lớp chỉ một dấu hiệu`);
      for (const clue of c.clues) {
        assert.ok(layerIds.includes(clue.layer), `${c.id}: lớp "${clue.layer}"`);
        assert.ok(clue.title && clue.text, c.id);
        for (const key of [clue.anchor, ...clue.marks]) assert.ok(shown(key, c.sex === 'female' ? female : male), `${c.id}: mô hình không có "${key}"`);
      }
    }
  });
});

describe('Từng cơ riêng và bản mô hình nhẹ', () => {
  test('mọi bộ phận trong mô hình có tên tiếng Việt', () => {
    for (const key of [...male, ...female]) assert.ok(named(key), key);
  });

  test('mọi cơ trong bảng tên đều có trong cả hai mô hình', () => {
    const units = (model) => [...new Set([...model].filter(isMuscleKey).map((key) => key.replace(/_[lr]$/, '')))].sort();
    assert.deepEqual(units(male), Object.keys(MUSCLE_VI).sort());
    assert.deepEqual(units(female), units(male));
  });

  test('mọi tên bộ phận chi tiết đều có trong mô hình, không trùng khóa với nhóm', () => {
    for (const base of Object.keys(DETAIL_VI)) {
      const model = base.startsWith('ovarian_') ? female : male;
      assert.ok(['', '_l', '_r'].some((side) => model.has(base + side)), base);
      assert.ok(!PART_VI[base] && !MUSCLE_VI[base], `trùng khóa ${base}`);
    }
    assert.ok([...male].filter(isUnitKey).length > 850);
  });

  test('bản nhẹ có đúng các bộ phận của bản nét và nhỏ hơn một nửa', async () => {
    for (const [sex, full] of [['male', male], ['female', female]]) {
      assert.deepEqual([...await bodyKeys(`${sex}-lite`)].sort(), [...full].sort(), sex);
      for (const kind of ['body', 'more']) {
        const [big, small] = await Promise.all([`${kind}-${sex}`, `${kind}-${sex}-lite`].map(async (name) => (await stat(file(`models/${name}.glb`))).size));
        assert.ok(small < big / 2, `${kind}-${sex}: ${small} so với ${big}`);
      }
    }
  });
});

test('mô hình nữ có đủ cơ quan sinh dục nữ và không có cơ quan của nam', () => {
  for (const key of ['uterus', 'ovary_l', 'ovary_r', 'vagina', 'skin', 'heart']) assert.ok(female.has(key), key);
  for (const key of ['prostate', 'testicular_artery_l', 'testicular_vein_r', 'arteries_leg_other_l', 'veins_leg_other_r']) assert.ok(!female.has(key), key);
});

test('vùng chậu nữ đúng vị trí giải phẫu, tuyến vú nằm hai bên', async () => {
  for (const name of ['body-female', 'body-female-lite']) {
    const at = await modelBoxes(name);
    assert.ok(at.uterus.min[1] > at.bladder_body.mid[1], `${name}: tử cung nằm trên bàng quang`);
    assert.ok(at.uterus.mid[2] < at.bladder_body.mid[2], `${name}: tử cung lệch ra sau so với bàng quang`);
    assert.ok(at.vagina.mid[2] < at.urethra.mid[2] && at.vagina.mid[2] > at.rectum.mid[2], `${name}: âm đạo giữa niệu đạo và trực tràng`);
    assert.ok(at.urethra.max[1] - at.urethra.min[1] < 45, `${name}: niệu đạo nữ dài khoảng 4 cm`);
    assert.ok(at.ovary_l.min[0] > at.uterus.max[0] && at.ovary_r.max[0] < at.uterus.min[0], `${name}: buồng trứng ở hai bên tử cung`);
    for (const side of ['l', 'r']) {
      assert.ok(at[`ureter_${side}`].min[1] > at.bladder_body.min[1], `${name}: niệu quản vào thành bàng quang`);
      assert.ok(Math.abs(at[`breast_${side}`].mid[0]) > 50, `${name}: tuyến vú ${side}`);
    }
  }
});
