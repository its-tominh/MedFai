// Kiểm tra "Ca trực hôm nay": sửa shift-cases.json hoặc shiftLog.js xong thì chạy npm test.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const file = (path) => new URL(`../../frontend/${path}`, import.meta.url);
const read = (path) => readFile(file(path), 'utf8');
const load = async (path) => import(`data:text/javascript,${encodeURIComponent(await read(path))}`);
const { cases } = JSON.parse(await read('data/shift-cases.json'));
const roadmap = JSON.parse(await read('data/study-roadmap.json'));
const lessons = new Set(roadmap.stages.flatMap((s) => [s, ...s.topics]).map((l) => l.id));
const { SYSTEM_ORDER } = await load('js/anatomyVi.js');
const { closeShift, dayBefore, dayKey, emptyLog, isDone, lastWeek, pickCase, streakOf } = await load('js/shiftLog.js');

describe('Dữ liệu ca trực', () => {
  test('mỗi ca đủ nội dung, 3 câu hỏi và bài Study có thật', () => {
    assert.equal(new Set(cases.map((c) => c.id)).size, cases.length);
    for (const c of cases) {
      for (const field of ['disease', 'patient', 'teaser']) assert.ok(c[field]?.trim(), `${c.id}: thiếu ${field}`);
      assert.ok(c.story.length > 0 && c.story.every((p) => p.trim()), `${c.id}: story`);
      assert.ok(lessons.has(c.lesson), `${c.id}: bài "${c.lesson}"`);
      assert.equal(c.questions.length, 3, c.id);
      for (const q of c.questions) {
        assert.ok(q.question && q.explain, c.id);
        assert.ok(lessons.has(q.lesson), `${c.id}: bài "${q.lesson}"`);
        assert.equal(new Set(q.options).size, 4, `${c.id}: "${q.question}" cần 4 lựa chọn khác nhau`);
        assert.ok(q.options[q.answer], `${c.id}: answer`);
        const longest = Math.max(...q.options.filter((_, i) => i !== q.answer).map((o) => o.length));
        assert.ok(q.options[q.answer].length <= longest * 1.6, `${c.id}: đáp án đúng của "${q.question}" dài hơn hẳn nên dễ đoán`);
      }
    }
  });

  test('ca nào cũng ghi giới tính, khớp với bệnh án', () => {
    for (const c of cases) assert.equal(c.sex, c.patient.startsWith('Nữ,') ? 'female' : 'male', c.id);
    assert.ok(cases.some((c) => c.sex === 'female'));
  });

  test('chỗ tổn thương có trong cả bản nét và bản nhẹ của mô hình đúng giới, và được hiện khi khám', async () => {
    for (const name of ['body-male', 'body-male-lite', 'body-female', 'body-female-lite']) {
      const glb = await readFile(file(`models/${name}.glb`));
      const { nodes } = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
      const keys = new Set(nodes.map((node) => node.name));
      const children = (key) => (nodes.find((n) => n.name === key)?.children || []).map((i) => nodes[i].name);
      for (const { id, target } of cases.filter((c) => name.startsWith(`body-${c.sex}`))) {
        for (const field of ['ask', 'hint', 'why']) assert.ok(target[field]?.trim(), `${id}: thiếu ${field}`);
        assert.ok(['front', 'back', 'left', 'right'].includes(target.view), id);
        for (const layer of [...target.solid, ...Object.keys(target.ghost)]) assert.ok(SYSTEM_ORDER.includes(layer), `${id}: lớp "${layer}"`);
        for (const key of [...target.keys, ...target.frame, ...target.extra]) assert.ok(keys.has(key), `${id}: ${name} không có "${key}"`);
        assert.ok(target.keys.length === 1 || target.answer, `${id}: nhiều bộ phận thì cần tên chung ở "answer"`);
        if (!target.solid.length) {
          const shown = new Set(target.extra.flatMap((key) => [key, ...children(key)]));
          for (const key of target.keys) assert.ok(shown.has(key), `${id}: "${key}" không hiện khi khám`);
        }
      }
    }
  });
});

describe('Chuỗi ngày trực', () => {
  const result = (caseId = 'a') => ({ caseId, right: 4, total: 4, wrong: [] });

  test('ngày theo giờ máy, lùi đúng qua đầu tháng và đầu năm', () => {
    assert.equal(dayKey(new Date(2026, 0, 5, 0, 30)), '2026-01-05');
    assert.equal(dayBefore('2026-03-01'), '2026-02-28');
    assert.equal(dayBefore('2026-01-01'), '2025-12-31');
  });

  test('trực liền ngày thì tăng, nghỉ một ngày thì bắt đầu lại', () => {
    let log = closeShift(emptyLog(), '2026-12-23', '2026-12-23', result());
    assert.equal(streakOf(log, '2026-12-23'), 1);
    assert.equal(isDone(log, '2026-12-24'), false);
    assert.equal(streakOf(log, '2026-12-24'), 1);
    log = closeShift(log, '2026-12-24', '2026-12-24', result());
    assert.equal(streakOf(log, '2026-12-24'), 2);
    assert.deepEqual(lastWeek(log, '2026-12-25').map((d) => d.done), [false, false, false, false, true, true, false]);
    assert.equal(lastWeek(log, '2026-12-25')[6].day, '2026-12-25');
    assert.equal(streakOf(log, '2026-12-26'), 0);
    assert.equal(closeShift(log, '2026-12-26', '2026-12-26', result()).streak, 1);
  });

  test('trực hai lần trong một ngày chỉ tính một', () => {
    const log = closeShift(emptyLog(), '2026-12-23', '2026-12-23', result());
    assert.equal(closeShift(log, '2026-12-23', '2026-12-23', result('b')), log);
  });

  test('vào ca trước nửa đêm thì tính cho ngày đã vào ca, ngày mới vẫn còn ca', () => {
    const before = closeShift(emptyLog(), '2026-12-22', '2026-12-22', result());
    const log = closeShift(before, '2026-12-23', '2026-12-24', result());
    assert.equal(log.last, '2026-12-23');
    assert.equal(log.streak, 2);
    assert.equal(isDone(log, '2026-12-24'), false);
  });

  test('đi hết các ca rồi mới lặp lại', () => {
    let log = emptyLog();
    let day = '2026-01-01';
    const seen = [];
    for (let i = 0; i <= cases.length; i += 1) {
      const { id } = pickCase(cases, log);
      seen.push(id);
      log = closeShift(log, day, day, result(id));
      const [y, m, d] = day.split('-').map(Number);
      day = dayKey(new Date(y, m - 1, d + 1));
    }
    assert.equal(new Set(seen.slice(0, cases.length)).size, cases.length);
    assert.equal(seen.at(-1), seen[0]);
  });
});
