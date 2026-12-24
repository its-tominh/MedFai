// Kết quả học của Study: nhật ký ngày, chuỗi ngày, sổ câu sai, khoa cần ôn thêm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (name) => readFile(new URL(`../../frontend/js/${name}`, import.meta.url), 'utf8');
const asModule = (source) => `data:text/javascript,${encodeURIComponent(source).replaceAll("'", '%27')}`;
const memory = asModule(await read('studyMemory.js'));
const exam = asModule((await read('studyExam.js')).replace('./studyMemory.js', memory));
const { addToLog, lastDays, studyStreak, markWrong, wrongList, weakGroups } = await import(asModule((await read('studyStats.js')).replace('./studyExam.js', exam)));

test('nhật ký cộng dồn trong ngày và chỉ giữ 60 ngày gần nhất', () => {
  let log = addToLog(addToLog({}, '2026-12-24', 1, 1), '2026-12-24', 10, 6);
  assert.deepEqual(log, { '2026-12-24': { n: 11, right: 7 } });
  for (let i = 1; i <= 70; i += 1) log = addToLog(log, new Date(Date.UTC(2026, 11, 24 + i)).toISOString().slice(0, 10), 1, 0);
  assert.equal(Object.keys(log).length, 60);
  assert.equal(log['2026-12-24'], undefined);
});

test('các ngày gần đây có cả ngày không học, qua được năm mới', () => {
  assert.deepEqual(lastDays({ '2026-12-31': { n: 3, right: 2 } }, '2027-01-01', 3),
    [{ day: '2026-12-30', n: 0, right: 0 }, { day: '2026-12-31', n: 3, right: 2 }, { day: '2027-01-01', n: 0, right: 0 }]);
});

test('chuỗi ngày: hôm nay chưa học vẫn còn chuỗi, nghỉ một ngày thì mất', () => {
  const on = (...days) => Object.fromEntries(days.map((day) => [day, { n: 1, right: 1 }]));
  assert.equal(studyStreak(on('2026-12-22', '2026-12-23'), '2026-12-24'), 2);
  assert.equal(studyStreak(on('2026-12-22', '2026-12-23', '2026-12-24'), '2026-12-24'), 3);
  assert.equal(studyStreak(on('2026-12-22'), '2026-12-24'), 0);
});

test('sổ câu sai: đúng lại thì ra khỏi sổ, câu chưa từng sai không ghi gì', () => {
  let wrong = markWrong({}, 'tim', '0', true, 5);
  assert.deepEqual(wrong, {});
  wrong = markWrong(markWrong(wrong, 'tim', '0', false, 10), 'co-canh-tay', 'brachialis:nerve', false, 20);
  assert.deepEqual(wrongList(wrong), [{ id: 'co-canh-tay', qid: 'brachialis:nerve' }, { id: 'tim', qid: '0' }]);
  wrong = markWrong(wrong, 'tim', '0', true, 30);
  assert.deepEqual(wrongList(wrong), [{ id: 'co-canh-tay', qid: 'brachialis:nerve' }]);
  assert.equal(wrong['tim:0'], 30);
});

test('khoa cần ôn thêm xếp theo số câu sai và bài đến hạn', () => {
  const groups = [{ id: 'x', title: 'X', lessons: ['a'] }, { id: 'y', title: 'Y', lessons: ['a', 'b'] }, { id: 'z', title: 'Z', lessons: ['c'] }];
  assert.deepEqual(weakGroups(groups, [{ id: 'a' }, { id: 'b' }], (id) => id === 'b').map((row) => [row.id, row.wrong, row.due]), [['y', 2, 1], ['x', 1, 0]]);
});
