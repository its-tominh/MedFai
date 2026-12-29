// Kiểm tra dữ liệu hai trò chơi Guessing: sửa guess-parts.json, guess-cases.json hoặc thay mô hình 3D xong thì chạy npm test.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';

const file = (path) => new URL(`../../frontend/${path}`, import.meta.url);
const read = (path) => readFile(file(path), 'utf8');
const parts = JSON.parse(await read('data/guess-parts.json'));
const cases = JSON.parse(await read('data/guess-cases.json'));
const source = await read('js/anatomyVi.js');
const anatomyUrl = `data:text/javascript,${encodeURIComponent(source).replaceAll("'", '%27')}`;
const { PART_VI, MUSCLE_VI, DETAIL_VI, EXTRA_GROUPS, CATEGORY_VI, CANONICAL_GROUP, SYSTEM_ORDER, isMuscleKey, isUnitKey, correctMeshKey } = await import(`data:text/javascript,${encodeURIComponent(source)}`);
const rulesSource = (await read('js/stationRules.js')).replace(/from '\.\/anatomyVi\.js'/, `from '${anatomyUrl}'`);
const rules = await import(`data:text/javascript,${encodeURIComponent(rulesSource)}`);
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

describe('Mốc xương và thi chạy trạm', () => {
  const nameOf = (key) => PART_VI[key] || (MUSCLE_VI[key.replace(/_[lr]$/, '')] || DETAIL_VI[key] || DETAIL_VI[key.replace(/_[lr]$/, '')])?.[0] || '';

  test('điểm mốc nằm trên đúng xương của mô hình nam', async () => {
    const boxes = await modelBoxes('body-male');
    const spots = parts.sets.flatMap((set) => set.questions).filter((q) => q.spot);
    assert.ok(spots.length >= 15);
    for (const q of spots) {
      assert.ok(q.answer && q.spot.radius >= 10 && q.spot.radius <= 25, q.id);
      assert.equal(q.spot.at.length, q.keys.length, `${q.id}: mỗi bên một điểm`);
      q.spot.at.forEach((at, i) => {
        const { min, max } = boxes[q.keys[i]];
        at.forEach((v, axis) => assert.ok(v >= min[axis] - 2 && v <= max[axis] + 2, `${q.id}: điểm ${at} ngoài ${q.keys[i]}`));
        assert.ok(rules.hitsSpot(q.spot, at) && !rules.hitsSpot(q.spot, [at[0], at[1] + 40, at[2]]), q.id);
        const beside = [at[0], at[1], at[2] + q.spot.radius * 1.2];
        assert.ok(rules.nearSpot(q.spot, beside, 5, 16) && !rules.nearSpot(q.spot, beside, 30, 16), q.id);
      });
    }
  });

  test('mỗi trạm có 4 tên khác nhau và đúng một tên là đáp án', () => {
    for (const set of parts.sets) {
      for (const q of set.questions) {
        const right = rules.answerName(q, nameOf);
        const choices = rules.stationChoices(q, set, nameOf);
        assert.equal(new Set(choices).size, 4, `${q.id}: ${choices}`);
        assert.ok(right && choices.includes(right), q.id);
      }
    }
  });

  test('tên sai lấy trong các cấu trúc gần đáp án nhất', () => {
    const at = { a: 0, b: 1, c: 2, d: 3, e: 4, f: 5, g: 6, h: 90 };
    const set = { questions: Object.keys(at).map((key) => ({ keys: [key], answer: key })) };
    const distance = (x, y) => Math.abs(at[x.keys[0]] - at[y.keys[0]]);
    for (let i = 0; i < 40; i += 1) assert.ok(!rules.stationChoices(set.questions[0], set, String, distance).includes('h'));
    assert.deepEqual(rules.stationSide(['x_l', 'x_r']), ['x_l']);
    assert.deepEqual(rules.stationSide(['x']), ['x']);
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
        for (const key of [clue.anchor, ...clue.marks]) assert.ok((c.sex === 'female' ? female : male).has(key), `${c.id}: mô hình không có "${key}"`);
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

  test('từ điển PART_VI khớp đúng số lượng catalog + EXTRA_GROUPS và mọi category có tên tiếng Việt', async () => {
    const { ANATOMY_BY_KEY } = await import('../../frontend/vendor/open-anatomy-3d-0.1.0/index.js');
    const expected = new Set([...Object.keys(ANATOMY_BY_KEY), ...Object.keys(EXTRA_GROUPS)]);
    assert.deepEqual(Object.keys(PART_VI).sort(), [...expected].sort());
    for (const entry of Object.values(EXTRA_GROUPS)) {
      assert.ok(CATEGORY_VI[entry.category], `${entry.key}: thiếu CATEGORY_VI["${entry.category}"]`);
    }
  });

  test('correctMeshKey sửa đúng các cặp đảo trái/phải, fibular_vein_r lạc nhóm và tự tắt khi GLB đã sửa', () => {
    assert.deepEqual(correctMeshKey('fibular_vein_r', 'veins_leg_l', 0.078), { key: 'veins_leg_other_l', groupKey: 'veins_leg_l' });
    assert.deepEqual(correctMeshKey('fibular_vein_r', 'veins_leg_r', -0.066), { key: 'fibular_vein_r', groupKey: 'veins_leg_r' });
    // Đang đảo trái/phải (x > 0 là bên trái bệnh nhân, x < 0 là bên phải).
    assert.deepEqual(correctMeshKey('middle_constrictor_r', 'pharynx', 0.008), { key: 'middle_constrictor_l', groupKey: 'pharynx' });
    assert.deepEqual(correctMeshKey('middle_constrictor_l', 'pharynx', -0.01), { key: 'middle_constrictor_r', groupKey: 'pharynx' });
    assert.deepEqual(correctMeshKey('lateral_temporomandibular_ligament_l', 'jaw_joint_l', -0.055), { key: 'lateral_temporomandibular_ligament_r', groupKey: 'jaw_joint_r' });
    assert.deepEqual(correctMeshKey('lateral_temporomandibular_ligament_r', 'jaw_joint_r', 0.054), { key: 'lateral_temporomandibular_ligament_l', groupKey: 'jaw_joint_l' });
    // Nếu GLB gốc đã đặt đúng phía thì giữ nguyên.
    assert.deepEqual(correctMeshKey('middle_constrictor_l', 'pharynx', 0.008), { key: 'middle_constrictor_l', groupKey: 'pharynx' });
    assert.deepEqual(correctMeshKey('lateral_temporomandibular_ligament_r', 'jaw_joint_r', -0.055), { key: 'lateral_temporomandibular_ligament_r', groupKey: 'jaw_joint_r' });
    // Các mạch trùng tên về đúng nhóm giải phẫu chuẩn.
    assert.deepEqual(correctMeshKey('portal_vein', 'arteries_abdomen', 0), { key: 'portal_vein', groupKey: 'veins_abdomen' });
    assert.deepEqual(correctMeshKey('hepatic_artery', 'veins_abdomen', 0), { key: 'hepatic_artery', groupKey: 'arteries_abdomen' });
    assert.deepEqual(correctMeshKey('superior_mesenteric_artery', 'veins_pelvis', 0), { key: 'superior_mesenteric_artery', groupKey: 'arteries_abdomen' });
    assert.deepEqual(correctMeshKey('deep_femoral_vein_l', 'veins_pelvis', 0.07), { key: 'deep_femoral_vein_l', groupKey: 'veins_leg_l' });
  });

  test('correctMeshKey xử lý nhất quán toàn bộ tệp GLB full/lite: không trùng khác nhóm, đúng bên L/R đã sửa, không dư CANONICAL_GROUP', async () => {
    const usedCanonical = new Set();
    for (const sex of ['male', 'female']) {
      for (const suffix of ['', '-lite']) {
        const assigned = new Map();
        for (const kind of ['body', 'more']) {
          const json = await modelJson(`${kind}-${sex}${suffix}`);
          const parentOf = new Map();
          for (const node of json.nodes) for (const ci of node.children || []) parentOf.set(ci, node.name);
          for (let i = 0; i < json.nodes.length; i++) {
            const node = json.nodes[i];
            if (node.mesh === undefined) continue;
            const rawGroup = PART_VI[node.name] ? node.name : parentOf.get(i);
            const pos = json.accessors[json.meshes[node.mesh].primitives[0].attributes.POSITION];
            const scaleX = node.scale?.[0] ?? 1;
            const transX = node.translation?.[0] ?? 0;
            const cx = (((pos.min[0] + pos.max[0]) / 2) / 32767) * scaleX + transX;
            const fixed = correctMeshKey(node.name, rawGroup, cx);
            assert.ok(PART_VI[fixed.groupKey], `${kind}-${sex}${suffix}: nhóm lạ "${fixed.groupKey}" cho ${node.name}`);
            assert.ok(!(fixed.key === 'fibular_vein_r' && fixed.groupKey === 'veins_leg_l'), `${kind}-${sex}${suffix}: fibular_vein_r vẫn lạc nhóm`);
            if (CANONICAL_GROUP[node.name]) usedCanonical.add(node.name);
            if (/^(middle_constrictor|lateral_temporomandibular_ligament)_l$/.test(fixed.key)) {
              assert.ok(cx > 0, `${kind}-${sex}${suffix}: ${fixed.key} phải ở X > 0 (cx=${cx})`);
            }
            if (/^(middle_constrictor|lateral_temporomandibular_ligament)_r$/.test(fixed.key)) {
              assert.ok(cx < 0, `${kind}-${sex}${suffix}: ${fixed.key} phải ở X < 0 (cx=${cx})`);
            }
            if (assigned.has(fixed.key)) {
              assert.equal(assigned.get(fixed.key), fixed.groupKey, `${kind}-${sex}${suffix}: ${fixed.key} map sang hai nhóm khác nhau`);
            } else {
              assigned.set(fixed.key, fixed.groupKey);
            }
          }
        }
      }
    }
    assert.deepEqual([...usedCanonical].sort(), Object.keys(CANONICAL_GROUP).sort());
  });
});

test('mô hình nữ có đủ cơ quan sinh dục nữ và không có cơ quan của nam', () => {
  for (const key of ['uterus', 'ovary_l', 'ovary_r', 'vagina', 'skin', 'heart']) assert.ok(female.has(key), key);
  for (const key of ['prostate', 'testicular_artery_l', 'testicular_vein_r', 'arteries_leg_other_l', 'veins_leg_other_r']) assert.ok(!female.has(key), key);
});

test('thần kinh ngoại biên có ở cả hai cơ thể và nằm đúng vùng', async () => {
  for (const name of ['male', 'female']) {
    const at = await modelBoxes(`more-${name}`);
    const bone = await modelBoxes(`body-${name}`);
    for (const side of ['l', 'r']) {
      const near = (nerve, target, axis, mm) => assert.ok(Math.abs(at[`${nerve}_${side}`].mid[axis] - bone[`${target}_${side}`].mid[axis]) < mm, `${name}: ${nerve}_${side}`);
      // Hộp bao tính cả các rễ ở gần đường giữa nên tâm lệch vào trong so với xương đùi.
      near('sciatic_nerve', 'femur', 0, 60);
      near('tibial_nerve', 'tibia', 0, 40);
      assert.ok(at[`sciatic_nerve_${side}`].mid[2] < bone[`femur_${side}`].mid[2], `${name}: thần kinh ngồi ở sau xương đùi`);
      assert.ok(at[`median_nerve_${side}`].min[1] < bone[`radius_${side}`].min[1], `${name}: thần kinh giữa xuống tới bàn tay`);
      assert.ok(at[`femoral_nerve_${side}`].max[1] > bone[`femur_${side}`].max[1], `${name}: thần kinh đùi đi từ bụng xuống`);
    }
    // Hộp bao gồm cả dây tận cùng mảnh dưới nón tủy (nón tủy đo khi dựng: ngang đĩa đệm L1/L2 ở cả hai cơ thể).
    const cordEnd = at.spinal_cord_lower.min[1];
    assert.ok(cordEnd < bone.vertebra_l1.max[1] && cordEnd > bone.vertebra_l4.min[1], `${name}: tủy sống và dây tận cùng (${cordEnd})`);
    assert.ok(at.cauda_equina.min[1] < bone.vertebra_l5.min[1], `${name}: đuôi ngựa xuống tới xương cùng`);
  }
});

test('Hỏi mèo về lượt vừa chơi: gửi câu sai kèm đáp án, bỏ chữ trái phải khỏi chủ đề', () => {
  const miss = (answer, picked, extra = {}) => ({ question: `Hãy chỉ ${answer}`, answer, picked, explain: '', right: false, ...extra });
  const about = rules.askedAbout([miss('Cơ may', 'Cơ thẳng đùi', { explain: 'Cơ dài nhất cơ thể.' }), miss('Cơ thon (trái)', '')]);
  assert.equal(about.wrong, true);
  assert.equal(about.many, true);
  assert.equal(about.topic, 'Cơ may, Cơ thon');
  assert.match(about.text, /Đáp án đúng: Cơ may\nNgười học chọn: Cơ thẳng đùi\nGiải thích: Cơ dài nhất cơ thể\./);
  const right = rules.askedAbout([miss('Cơ may', 'Cơ may', { right: true })]);
  assert.equal(right.wrong, false);
  assert.match(right.text, /Người học trả lời đúng/);
  const long = rules.askedAbout(Array.from({ length: 20 }, (_, i) => miss(`Cơ số ${i}`, 'Cơ khác', { explain: 'a'.repeat(250) })));
  assert.ok(long.text.length <= 2000, `Dài ${long.text.length} ký tự`);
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

describe('Ánh xạ câu Guessing về bài Study và chấm thi chạy trạm tự gõ tên', () => {
  test('buildLessonResolver chọn bài có ít mesh nhất, rơi về partLessons rồi muscles.group', () => {
    const resolve = rules.buildLessonResolver({
      nodes: {
        'he-co': { meshes: ['upper_arm_muscles_l', 'upper_arm_muscles_r', 'forearm_muscles_l'] },
        'co-canh-tay': { meshes: ['upper_arm_muscles_l', 'upper_arm_muscles_r'] },
      },
      partLessons: { 'cot-song': ['vertebra_c1'] },
      muscles: { biceps_brachii: { group: 'upper_arm_muscles' } },
    });
    assert.equal(resolve(['upper_arm_muscles_l']), 'co-canh-tay');
    assert.equal(resolve(['vertebra_c1']), 'cot-song');
    assert.equal(resolve(['biceps_brachii_l']), 'co-canh-tay');
    assert.equal(resolve(['linea_alba'], () => 'upper_arm_muscles_l'), 'co-canh-tay');
    assert.equal(resolve(['unknown_part']), null);

    const resolveFallback = rules.buildLessonResolver({
      nodes: {
        'co-thanh-bung': { meshes: ['abdominal_muscles'] },
        'co-mong': { meshes: ['gluteal_l', 'gluteal_r'] },
        'co-cang-chan': { meshes: ['calf_l', 'calf_r', 'foot_muscles_l', 'foot_muscles_r'] },
        'co-nhai-co-mat': { meshes: ['head_muscles_l', 'head_muscles_r'] },
      },
    });
    assert.equal(resolveFallback(['linea_alba']), 'co-thanh-bung');
    assert.equal(resolveFallback(['rectus_sheath_l']), 'co-thanh-bung');
    assert.equal(resolveFallback(['iliotibial_tract_l']), 'co-mong');
    assert.equal(resolveFallback(['calcaneal_tendon_r']), 'co-cang-chan');
    assert.equal(resolveFallback(['long_plantar_ligament_l']), 'co-cang-chan');
    assert.equal(resolveFallback(['epicranial_aponeurosis']), 'co-nhai-co-mat');
  });

  test('buildLessonResolver ánh xạ 100% câu Đoán bộ phận (193) và ca Đoán bệnh (12) về bài Study thật', async () => {
    const { stages } = JSON.parse(await read('data/study-roadmap.json'));
    const lessonIds = new Set(stages.flatMap((s) => [s.id, ...s.topics.map((t) => t.id)]));
    const { nodes } = JSON.parse(await read('data/study-mesh-map.json'));
    const partLessons = JSON.parse(await read('data/part-lessons.json'));
    const muscles = JSON.parse(await read('data/study-muscles.json'));

    const parentGroup = new Map();
    for (const kind of ['body', 'more']) {
      const json = await modelJson(`${kind}-male-lite`);
      const rawParent = new Map();
      for (const n of json.nodes) for (const ci of n.children || []) rawParent.set(ci, n.name);
      for (let i = 0; i < json.nodes.length; i += 1) {
        const n = json.nodes[i];
        if (n.mesh === undefined) continue;
        const rawGroup = PART_VI[n.name] ? n.name : rawParent.get(i);
        const pos = json.accessors[json.meshes[n.mesh].primitives[0].attributes.POSITION];
        const cx = (((pos.min[0] + pos.max[0]) / 2) / 32767) * (n.scale?.[0] ?? 1) + (n.translation?.[0] ?? 0);
        const fixed = correctMeshKey(n.name, rawGroup, cx);
        parentGroup.set(fixed.key, fixed.groupKey);
      }
    }

    const resolve = rules.buildLessonResolver({ nodes, partLessons, muscles });
    const questions = parts.sets.flatMap((set) => set.questions);
    assert.equal(questions.length, 193);
    for (const q of questions) {
      const staticLid = resolve(q.keys);
      assert.ok(staticLid && lessonIds.has(staticLid), `Câu ${q.id} (${q.keys.join(', ')}) không khớp tĩnh khi thiếu groupKeyFn: ${staticLid}`);
      const lid = resolve(q.keys, (k) => parentGroup.get(k));
      assert.ok(lid && lessonIds.has(lid), `Câu ${q.id} (${q.keys.join(', ')}) không khớp bài Study: ${lid}`);
    }
    assert.equal(cases.cases.length, 12);
    for (const c of cases.cases) {
      const keys = c.clues.flatMap((clue) => [clue.anchor, ...(clue.marks || [])]);
      const lid = resolve(keys, (k) => parentGroup.get(k));
      assert.ok(lid && lessonIds.has(lid), `Ca ${c.id} không khớp bài Study: ${lid}`);
    }
  });

  test('normalizeStationAnswer và matchStationTyped xử lý dấu, đ->d, dấu cũ, viết tắt, tên quen gọi và tiền tố cơ', () => {
    assert.equal(rules.normalizeStationAnswer('2 la'), 'hai la');
    assert.equal(rules.normalizeStationAnswer('3 la'), 'ba la');
    assert.equal(rules.normalizeStationAnswer('c1'), 'dot doi');
    assert.equal(rules.normalizeStationAnswer('c2'), 'dot truc');
    assert.equal(rules.normalizeStationAnswer('ACL'), 'day chang cheo truoc');

    // Có dấu, không dấu, đ -> d, dấu thanh kiểu cũ
    assert.equal(rules.matchStationTyped('Cơ nhị đầu cánh tay', 'Cơ nhị đầu cánh tay'), true);
    assert.equal(rules.matchStationTyped('co nhi dau canh tay', 'Cơ nhị đầu cánh tay'), true);
    assert.equal(rules.matchStationTyped('Dong mach chu', 'Động mạch chủ'), true);
    assert.equal(rules.matchStationTyped('tuyến tuỵ', 'Tuyến tụy'), true);

    // Viết tắt
    assert.equal(rules.matchStationTyped('đm chủ', 'Động mạch chủ'), true);
    assert.equal(rules.matchStationTyped('dm canh trong', 'Động mạch cảnh trong'), true);
    assert.equal(rules.matchStationTyped('đ.m. quay', 'Động mạch quay'), true);
    assert.equal(rules.matchStationTyped('tm cửa', 'Tĩnh mạch cửa và các nhánh'), true);
    assert.equal(rules.matchStationTyped('tk giữa', 'Thần kinh giữa'), true);
    assert.equal(rules.matchStationTyped('dc bẹn', 'Dây chằng bẹn'), true);
    assert.equal(rules.matchStationTyped('ACL', 'Dây chằng chéo trước'), true);
    assert.equal(rules.matchStationTyped('pcl', 'Dây chằng chéo sau'), true);
    assert.equal(rules.matchStationTyped('MCL', 'Dây chằng bên chày'), true);
    assert.equal(rules.matchStationTyped('lcl', 'Dây chằng bên mác'), true);
    assert.equal(rules.matchStationTyped('van 2 la', 'Van hai lá'), true);
    assert.equal(rules.matchStationTyped('van 3 lá', 'Van ba lá'), true);
    assert.equal(rules.matchStationTyped('c1', 'Đốt đội (C1)'), true);
    assert.equal(rules.matchStationTyped('c2', 'Đốt trục (C2)'), true);

    // Tên quen gọi & đồng nghĩa & cắt trái/phải trước familiarName
    assert.equal(rules.matchStationTyped('bắp tay', 'Cơ nhị đầu cánh tay'), true);
    assert.equal(rules.matchStationTyped('bap tay trai', 'Cơ nhị đầu cánh tay (trái)'), true);
    assert.equal(rules.matchStationTyped('bap tay phai', 'Cơ nhị đầu cánh tay (trái)'), false);
    assert.equal(rules.matchStationTyped('xương quai xanh (phải)', 'Xương đòn'), true);
    assert.equal(rules.matchStationTyped('bao tử', 'Dạ dày'), true);
    assert.equal(rules.matchStationTyped('khớp hông', 'Khớp háng'), true);
    assert.equal(rules.matchStationTyped('cơ gian sườn ngoài', 'Cơ liên sườn ngoài'), true);
    assert.equal(rules.matchStationTyped('tk phế vị', 'Thần kinh lang thang (dây X)'), true);

    // extraNames & lược bỏ "cơ " khi còn >= 2 từ (không áp dụng cho tên vùng giải phẫu chung)
    assert.equal(rules.matchStationTyped('Biceps brachii', 'Cơ nhị đầu cánh tay', { extraNames: ['Biceps brachii'] }), true);
    assert.equal(rules.matchStationTyped('nhị đầu cánh tay', 'Cơ nhị đầu cánh tay'), true);
    assert.equal(rules.matchStationTyped('ức đòn chũm', 'Cơ ức đòn chũm'), true);
    assert.equal(rules.matchStationTyped('may', 'Cơ may'), false);
    assert.equal(rules.matchStationTyped('cắn', 'Cơ cắn'), false);
    assert.equal(rules.matchStationTyped('cánh tay', 'Cơ cánh tay'), false);
    assert.equal(rules.matchStationTyped('thái dương', 'Cơ thái dương'), false);
    assert.equal(rules.matchStationTyped('thành bụng', 'Cơ thành bụng'), false);

    // Mở rộng dạng ngoặc / nhánh
    assert.equal(rules.matchStationTyped('đại tràng', 'Đại tràng (ruột già)'), true);
    assert.equal(rules.matchStationTyped('đm mạc treo tràng trên', 'Động mạch mạc treo tràng trên và các nhánh'), true);

    // Từ chối rỗng, từ chung chung 1 khái niệm và đáp án sai
    for (const bad of ['', '   ', 'co', 'cơ', 'xuong', 'xương', 'mach', 'mạch', 'than kinh', 'thần kinh']) {
      assert.equal(rules.matchStationTyped(bad, 'Cơ nhị đầu cánh tay'), false, `Không được nhận "${bad}"`);
      assert.equal(rules.matchStationTyped(bad, 'Thần kinh giữa'), false, `Không được nhận "${bad}"`);
    }
    assert.equal(rules.matchStationTyped('Cơ tam đầu cánh tay', 'Cơ nhị đầu cánh tay'), false);
    assert.equal(rules.matchStationTyped('Thần kinh trụ', 'Thần kinh giữa'), false);
  });
});
