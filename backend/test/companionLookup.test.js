import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildLookup, lookUp } from '../../frontend/js/companionLookup.js';

const read = (name) => JSON.parse(readFileSync(new URL(`../../frontend/data/${name}.json`, import.meta.url)));
const lookup = buildLookup({ roadmap: read('study-roadmap'), nodes: read('study-mesh-map').nodes, muscles: read('study-muscles'), joints: read('study-joints') });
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
