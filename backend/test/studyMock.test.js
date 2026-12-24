// Thi thử của Study: chia câu cho các khoa, chấm điểm và thứ tự ghi vào lịch ôn.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../../frontend/js/studyMock.js', import.meta.url), 'utf8');
const { addMockResult, mockList, pickMock, scoreMock, answersToRecord, clockText } = await import(`data:text/javascript,${encodeURIComponent(source).replaceAll("'", '%27')}`);

const queue = (id, n) => [id, Array.from({ length: n }, (_, i) => ({ id, qid: String(i) }))];
const count = (items, key) => items.reduce((all, item) => ({ ...all, [item[key]]: (all[item[key]] || 0) + 1 }), {});

describe('Đề thi thử', () => {
  test('chia đều cho các khoa rồi cho các bài, không trùng câu', () => {
    const items = pickMock([{ id: 'x', lessons: ['a', 'b'] }, { id: 'y', lessons: ['c'] }], new Map([queue('a', 9), queue('b', 9), queue('c', 9)]), 10);
    assert.deepEqual(count(items, 'group'), { x: 5, y: 5 });
    assert.deepEqual(count(items, 'id'), { a: 3, b: 2, c: 5 });
    assert.equal(new Set(items.map((it) => `${it.id}:${it.qid}`)).size, 10);
  });

  test('khoa ít câu thì phần thiếu dồn cho khoa khác, bài chung hai khoa không bị hỏi trùng', () => {
    const items = pickMock([{ id: 'x', lessons: ['a'] }, { id: 'y', lessons: ['a', 'b'] }], new Map([queue('a', 3), queue('b', 9)]), 10);
    assert.equal(items.length, 10);
    assert.deepEqual(count(items, 'id'), { a: 3, b: 7 });
    assert.equal(new Set(items.map((it) => `${it.id}:${it.qid}`)).size, 10);
  });

  test('không đủ câu thì đề ngắn hơn và không làm hỏng hàng câu gốc', () => {
    const queues = new Map([queue('a', 2)]);
    assert.equal(pickMock([{ id: 'x', lessons: ['a', 'khong-co'] }], queues, 20).length, 2);
    assert.equal(queues.get('a').length, 2);
    assert.deepEqual(pickMock([], queues, 20), []);
  });
});

describe('Chấm bài thi thử', () => {
  const item = (id, group, choice) => ({ id, group, choice, quiz: { answer: 0 } });
  const items = [item('a', 'x', 2), item('a', 'x', 0), item('b', 'y', 0), item('c', 'x', null)];

  test('câu bỏ trống tính là sai, khoa yếu đứng trước', () => {
    assert.deepEqual(scoreMock(items), { right: 2, total: 4, blank: 1, groups: [{ id: 'x', right: 1, total: 3 }, { id: 'y', right: 1, total: 1 }] });
  });

  test('ghi lịch ôn: bỏ câu trống, câu sai ghi sau câu đúng', () => {
    assert.deepEqual(answersToRecord(items).map((it) => `${it.id}${it.choice}`), ['a0', 'b0', 'a2']);
  });

  test('kết quả các lần thi xếp theo giờ nộp, chỉ giữ 20 lần gần nhất', () => {
    const all = Array.from({ length: 22 }, (_, i) => 1000 + i).reduce((list, at) => addMockResult(list, at, { right: 1, total: 10, blank: 3 }), {});
    assert.equal(mockList(all).length, 20);
    assert.deepEqual(mockList(all)[0], { at: 1002, right: 1, total: 10 });
  });

  test('đồng hồ', () => {
    assert.deepEqual([600000, 59001, 1, 0, -5].map(clockText), ['10:00', '1:00', '0:01', '0:00', '0:00']);
  });
});
