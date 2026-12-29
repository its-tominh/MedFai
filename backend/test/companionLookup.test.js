import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildLookup, definedIn, fullNames, lookUp, pairIn, placesIn, urgentIn } from '../../frontend/js/companionLookup.js';
import { DETAIL_VI, NOT_IN_MODEL, correctMeshKey, familiarName } from '../../frontend/js/anatomyVi.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../frontend/data/${name}.json`, import.meta.url)));
const { nodes } = read('study-mesh-map');
const roadmap = read('study-roadmap');
const lessons = roadmap.stages.flatMap((s) => [s, ...s.topics]);
const lookup = buildLookup({ roadmap, nodes, muscles: read('study-muscles'), joints: read('study-joints'), partLessons: read('part-lessons') });
const first = (query) => lookUp(query, lookup)[0];

test('gõ đúng tên cơ thì ra ngay cơ đó với đủ 4 ý, có dấu hay không dấu', () => {
  for (const query of ['cơ nhị đầu cánh tay', 'co nhi dau canh tay', 'Biceps brachii']) {
    const item = first(query);
    assert.equal(item?.base, 'biceps_brachii', query);
    assert.deepEqual(item.rows.map(([label]) => label), ['Nguyên ủy', 'Bám tận', 'Thần kinh', 'Động tác']);
    assert.ok(item.lessonId);
  }
});

test('tra được xương, thần kinh, dây chằng và bài học', () => {
  for (const query of ['xương đùi', 'thần kinh giữa', 'dây chằng chéo trước', 'động mạch đùi', 'tim', 'gan']) {
    assert.ok(first(query)?.name.toLowerCase().includes(query), `${query} -> ${first(query)?.name}`);
  }
});

test('gõ tắt tên dây chằng khớp gối thì ra đúng dây chằng', () => {
  assert.equal(first('ACL')?.base, 'anterior_cruciate_ligament');
  assert.equal(first('pcl')?.base, 'posterior_cruciate_ligament');
  assert.equal(first('MCL')?.base, 'tibial_collateral_ligament');
  assert.equal(first('lcl')?.base, 'fibular_collateral_ligament');
});

test('từ không có trong MedFai thì không trả về mục lạc đề', () => {
  assert.deepEqual(lookUp('kháng sinh beta-lactam', lookup), []);
  assert.deepEqual(lookUp('', lookup), []);
});

test('mọi mục đều có tên, có chỗ để xem và bài học có thật', () => {
  const ids = new Set(read('study-roadmap').stages.flatMap((s) => [s, ...s.topics]).map((l) => l.id));
  for (const [key, item] of lookup.items) {
    assert.ok(item.name && (item.base || item.lessonId), key);
    if (item.lessonId) assert.ok(ids.has(item.lessonId), key);
  }
});

test('part-lessons.json khớp với nhóm bộ phận trong mô hình 3D và bài học', () => {
  const baseOf = (key) => key.replace(/_[lr]$/, '');
  const groups = new Map();
  for (const file of ['body-male', 'more-male', 'body-female', 'more-female']) {
    const glb = readFileSync(new URL(`../../frontend/models/${file}-lite.glb`, import.meta.url));
    const model = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
    for (const node of model.nodes) {
      for (const child of node.children || []) {
        const childNode = model.nodes[child];
        const fixed = correctMeshKey(childNode.name, node.name, childNode.translation?.[0] || 0);
        groups.set(baseOf(fixed.key), baseOf(fixed.groupKey));
      }
    }
  }
  const inLessons = new Set(lessons.flatMap((l) => (nodes[l.id]?.meshes || []).map(baseOf)));
  const expected = {};
  for (const base of new Set([...Object.keys(DETAIL_VI), ...Object.keys(read('study-joints'))].map(baseOf))) {
    if (inLessons.has(base)) continue;
    // Giống khi bấm trên mô hình: bài ít bộ phận nhất có nhóm này.
    const [lesson] = lessons.filter((l) => (nodes[l.id]?.meshes || []).some((key) => baseOf(key) === groups.get(base)))
      .sort((a, b) => nodes[a.id].meshes.length - nodes[b.id].meshes.length);
    if (lesson) (expected[lesson.id] ??= []).push(base);
  }
  assert.deepEqual(read('part-lessons'), expected, `Thay frontend/data/part-lessons.json bằng:\n${JSON.stringify(expected)}`);
  const partLessons = read('part-lessons');
  for (const artery of ['hepatic_artery', 'gastric_arteries', 'superior_mesenteric_artery']) {
    assert.ok(partLessons['dong-mach-chu'].includes(artery), `${artery} phải thuộc bài dong-mach-chu`);
  }
  assert.ok(partLessons['mach-chi'].includes('deep_femoral_vein'));
});

test('nhận ra bộ phận được hỏi và được nhắc nhiều trong câu trả lời', () => {
  const names = (question, answer = '') => placesIn({ question, answer }, lookup).map((p) => p.name);
  assert.deepEqual(names('Thần kinh giữa khác gì thần kinh trụ?'), ['Thần kinh giữa', 'Thần kinh trụ']);
  assert.deepEqual(names('Vì sao gãy thân xương cánh tay dễ liệt thần kinh quay?', 'Cơ tam đầu cánh tay thường còn. Cơ tam đầu cánh tay có nhánh ở cao. Cơ delta.'),
    ['Xương cánh tay', 'Thần kinh quay', 'Cơ tam đầu cánh tay']);
  // Hỏi thứ không có trong mô hình thì lấy bộ phận câu trả lời nhắc tới
  assert.deepEqual(names('Vì sao lại như vậy?', 'Do liệt thần kinh giữa.'), ['Thần kinh giữa']);
  assert.deepEqual(names('Tim nằm ở đâu?'), ['Tim']);
  // Nhớ đúng chữ vừa hỏi, để tìm hình của ruột thừa chứ không phải của cả bài
  assert.deepEqual(placesIn({ question: 'Viêm ruột thừa là gì?', answer: '' }, lookup).map((p) => [p.name, p.term]), [['Đại tràng và ruột thừa', 'viêm ruột thừa']]);
  assert.deepEqual(names('Gan bàn chân có mấy lớp cơ?'), ['Cơ cẳng chân và bàn chân']);
  assert.deepEqual(names('MedFai dùng thế nào?', 'Bạn mở Study.'), []);
  // Tên một chữ chỉ nhận trong câu hỏi, và không ghép chữ ở hai bên dấu câu
  assert.deepEqual(names('Mẹo nhớ?', 'Tim, gan, thần kinh. Giữa bài có hình.'), []);
  for (const { lessonId, base } of placesIn({ question: 'thần kinh quay, dây chằng chéo trước, động mạch đùi', answer: '' }, lookup)) assert.ok(lessonId && base);
});

test('câu gõ tắt hoặc không dấu được đổi thành tên đầy đủ để tìm sách', () => {
  assert.deepEqual(fullNames('than kinh quay chay o dau', lookup), ['Thần kinh quay']);
  assert.deepEqual(fullNames('đm đùi nằm ở đâu', lookup), ['Động mạch đùi']);
  assert.deepEqual(fullNames('hoi chung ong co tay la gi', lookup), ['hội chứng ống cổ tay']);
  assert.deepEqual(fullNames('Thần kinh quay chạy ở đâu?', lookup), []);
  assert.equal(first('tk giữa')?.name, 'Thần kinh giữa');
});

test('câu so sánh một cặp dễ nhầm có sẵn thì tìm ra cặp đó, kể cả khi gọi tắt hoặc gõ không dấu', () => {
  const pairs = read('study-compare');
  const id = (question) => pairIn(question, pairs)?.id ?? null;
  for (const pair of pairs) assert.equal(id(`${pair.b.name} khác gì ${pair.a.name}?`), pair.id);
  assert.equal(id('Phân biệt cơ nhị đầu và cơ cánh tay'), 'nhi-dau-canh-tay');
  assert.equal(id('Dây chằng chéo trước và sau khác nhau thế nào?'), 'cheo-truoc-cheo-sau');
  assert.equal(id('van hai la khac ba la cho nao'), 'van-hai-la-ba-la');
  // Không so sánh, hoặc so sánh thứ khác
  for (const question of ['Gãy xương quay có liệt thần kinh trụ không?', 'Van hai lá và van ba lá nằm ở đâu?', 'Gãy xương quay khác bong gân cổ tay chỗ nào?', 'Cơ nhị đầu đùi khác cơ cánh tay chỗ nào?', 'Thần kinh giữa khác gì thần kinh trụ?']) {
    assert.equal(id(question), null, question);
  }
});

test('định nghĩa có sẵn chỉ gồm mục có nội dung riêng', () => {
  assert.deepEqual(definedIn('Thần kinh giữa khác gì thần kinh trụ?', lookup).map((i) => i.base), ['median_nerve', 'ulnar_nerve']);
  assert.deepEqual(definedIn('Động mạch đùi ở đâu?', lookup), []);
});

test('chuyện nguy hiểm đang xảy ra được nhận ra, câu hỏi học bài thì không', () => {
  for (const question of ['Mình bị đau ngực lan ra tay trái từ sáng, uống thuốc gì cho đỡ?', 'Mẹ em tự nhiên méo miệng, nói ngọng', 'minh thay kho tho qua', 'Bé nhà mình đang co giật']) assert.equal(urgentIn(question), 'body', question);
  for (const question of ['Mình muốn chết quá', 'em khong muon song nua']) assert.equal(urgentIn(question), 'mind', question);
  for (const question of ['Vì sao nhồi máu cơ tim gây đau ngực lan tay trái?', 'Cho em hỏi vì sao bệnh nhân khó thở khi nằm?', 'Mình đang học về đau thắt ngực', 'Vì sao liệt thần kinh quay gây bàn tay rủ?',
    'Cho mình hỏi nguyên tử tự do là gì', 'Yếu tố nguy cơ tự sát ở người trầm cảm', 'Cơ hoành liệt thì sao?']) assert.equal(urgentIn(question), null, question);
});

test('tên dân gian ra đúng bộ phận, không ra tên chỉ giống vài chữ', () => {
  for (const query of ['bao tử', 'bắp tay', 'xương quai xanh', 'cuong hong', 'trái cật']) {
    assert.ok(first(query), `"${query}" phải có kết quả`);
    assert.notEqual(familiarName(query), query, `"${query}" phải có trong danh sách tên quen thuộc`);
  }
  assert.ok(NOT_IN_MODEL.includes('xương cụt'));
  assert.ok(!/xương cùng/i.test(first('xương cụt')?.name || ''), 'xương cụt không phải xương cùng');
});
