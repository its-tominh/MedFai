import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACUPOINTS, CUN_NOTE, acupointPassage, findAcupoints } from '../acupoints.js';
import { buildLookup, lookUp } from '../../frontend/js/companionLookup.js';

const names = (text) => findAcupoints(text).map((p) => p.name);

test('mỗi huyệt có mã riêng, vị trí và nguồn mở được', () => {
  assert.equal(new Set(ACUPOINTS.map((p) => p.code)).size, ACUPOINTS.length);
  assert.equal(new Set(ACUPOINTS.map((p) => p.name)).size, ACUPOINTS.length);
  for (const p of ACUPOINTS) {
    assert.match(p.code, /^(?:LU|LI|ST|SP|HT|SI|BL|KI|PC|TE|GB|LR|GV|CV|EX-(?:HN|B|UE|LE))\d+$/, p.name);
    assert.ok(p.place.length > 15 && p.region && p.pinyin, p.code);
    assert.match(p.source.url, /^https:\/\/doi\.org\/10\.\d{4}\/\S+$/, p.code);
    assert.doesNotMatch(p.place, /chữa|điều trị|chủ trị|châm/i, p.code);
  }
});

test('nhận ra huyệt theo tên, mã, tên quốc tế và mã cũ', () => {
  for (const text of ['Huyệt Hợp cốc nằm ở đâu?', 'hợp cốc ở đâu', 'huyet hop coc', 'LI4 nằm chỗ nào', 'điểm Hegu', 'huyệt LI 4']) assert.deepEqual(names(text), ['Hợp cốc'], text);
  assert.deepEqual(names('so sánh huyệt Nội quan và Ngoại quan'), ['Nội quan', 'Ngoại quan']);
  assert.deepEqual(names('DU20 và UB23'), ['Bách hội', 'Thận du']);
  assert.deepEqual(names('huyệt Tứ thần thông'), ['Tứ thần thông']);
});

test('câu hỏi giải phẫu thường không bị nhầm thành hỏi huyệt', () => {
  for (const text of ['Xương thái dương gồm mấy phần?', 'Vì sao gãy thân xương cánh tay dễ liệt thần kinh quay?', 'đốt sống L4 và C7', 'rãnh nhân trung', 'khớp gối', 'cơ thang bám ở đâu']) assert.deepEqual(names(text), [], text);
  assert.deepEqual(names('huyệt Dũng tuyền ở đâu'), []);
});

test('hỏi huyệt theo vùng thì trả về huyệt của vùng đó', () => {
  const found = findAcupoints('Kể các huyệt ở cẳng chân');
  assert.ok(found.length > 3 && found.every((p) => p.region === 'cẳng chân'));
});

test('đoạn gửi cho AI có tên, vị trí, đơn vị thốn và link nguồn', () => {
  const passage = acupointPassage(findAcupoints('PC6')[0]);
  assert.ok(passage.text.includes('Nội quan') && passage.text.includes('2 thốn') && passage.text.includes(CUN_NOTE));
  assert.match(passage.url, /^https:/);
});

test('tra cứu huyệt có dấu, không dấu, theo mã', () => {
  const lookup = buildLookup({ roadmap: { stages: [] }, nodes: {}, muscles: {}, joints: {}, acupoints: ACUPOINTS, cunNote: CUN_NOTE });
  for (const query of ['Huyệt Hợp cốc', 'hợp cốc', 'hop coc', 'LI4', 'li 4', 'Hegu']) assert.equal(lookUp(query, lookup)[0]?.name, 'Huyệt Hợp cốc', query);
  assert.equal(lookUp('chiên trung', lookup)[0]?.name, 'Huyệt Đản trung');
  assert.deepEqual(lookUp('huyệt túc tam lý', lookup)[0].rows.map(([label]) => label), ['Vị trí', 'Đơn vị']);
});

test('huyệt trùng tên vùng không chen lên trước mục giải phẫu', () => {
  const read = (name) => JSON.parse(readFileSync(new URL(`../../frontend/data/${name}.json`, import.meta.url)));
  const lookup = buildLookup({ roadmap: read('study-roadmap'), nodes: read('study-mesh-map').nodes, muscles: read('study-muscles'), joints: read('study-joints'), acupoints: ACUPOINTS });
  assert.notEqual(lookUp('cơ thái dương', lookup)[0].type, 'point');
  assert.equal(lookUp('huyệt thái dương', lookup)[0].name, 'Huyệt Thái dương');
});
