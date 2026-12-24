// Lịch ôn thi của Study: chia đều bài mới, xen lượt ôn, để dành mấy ngày cuối, học tới đâu lịch dồn tới đó.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (name) => readFile(new URL(`../../frontend/js/${name}`, import.meta.url), 'utf8');
const asModule = (source) => `data:text/javascript,${encodeURIComponent(source).replaceAll("'", '%27')}`;
const memory = asModule(await read('studyMemory.js'));
const { planExam, planMinutes, addDays } = await import(asModule((await read('studyExam.js')).replace('./studyMemory.js', memory)));

const TODAY = '2026-12-24';
const at = (day, hour = 9) => new Date(`${day}T${String(hour).padStart(2, '0')}:00:00`).getTime();
const fresh = (n) => Array.from({ length: n }, (_, i) => ({ id: `b${i}`, known: false }));
const exam = (days, from = TODAY) => ({ date: addDays(TODAY, days), from, groups: [] });
const plan = (days, lessons, more) => planExam({ exam: exam(days), today: TODAY, lessons, ...more });

describe('Lịch ôn trước kỳ thi', () => {
  test('mọi bài được học đúng một lần, chia đều, mấy ngày cuối không có bài mới', () => {
    const days = plan(14, fresh(30));
    assert.equal(days.length, 14);
    assert.equal(days[0].day, TODAY);
    assert.equal(days.at(-1).day, '2027-01-06');
    assert.deepEqual(days.flatMap((d) => d.learn), fresh(30).map((l) => l.id));
    const counts = days.slice(0, 11).map((d) => d.learn.length);
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, counts.join());
    assert.ok(days.slice(11).every((d) => d.isFinal && !d.learn.length));
  });

  test('bài vừa học được ôn lại hôm sau, và ba ngày cuối ôn đủ mọi bài', () => {
    const days = plan(14, fresh(12));
    assert.ok(days[1].review.includes(days[0].learn[0]));
    assert.equal(new Set(days.slice(11).flatMap((d) => d.review)).size, 12);
  });

  test('học xong một bài thì phần còn lại của hôm nay giảm một, không dồn thêm bài khác', () => {
    const lessons = fresh(22);
    assert.equal(plan(14, lessons)[0].learn.length, 2);
    lessons[0] = { id: 'b0', known: true, record: { step: 1, due: at('2026-12-25'), last: at(TODAY) } };
    const rest = plan(14, lessons, { learnedToday: 1 })[0];
    assert.deepEqual([rest.learn, rest.review], [['b1'], []]);
  });

  test('bỏ lỡ nhiều ngày thì phần thiếu chia cho các ngày sau', () => {
    const late = planExam({ exam: exam(4, '2026-12-10'), today: TODAY, lessons: fresh(6) });
    assert.deepEqual(late.map((d) => d.learn.length), [6, 0, 0, 0]);   // 18 ngày thì ba ngày cuối để ôn tổng
    assert.deepEqual(planExam({ exam: exam(2, '2026-12-10'), today: TODAY, lessons: fresh(6) }).map((d) => d.learn.length), [3, 3]);
  });

  test('ôn đúng hôm nay thì hết việc hôm nay, sai thì vẫn còn, kể cả khi hạn ôn chưa dời', () => {
    const one = (record) => plan(20, [{ id: 'tim', known: true, record }])[0].review.length;
    assert.equal(one({ step: 1, due: at(TODAY, 20), last: at('2026-12-23', 20) }), 1);
    assert.equal(one({ step: 1, due: at(TODAY, 20), last: at(TODAY) }), 0);
    assert.equal(one({ step: 0, due: at(TODAY), last: at(TODAY) }), 1);
  });

  test('đợt ôn tổng: bài yếu lên trước, ôn xong phần hôm nay thì thôi', () => {
    const lessons = Array.from({ length: 6 }, (_, i) => ({ id: `b${i}`, known: true, record: { step: 5 - (i % 5), due: at('2027-02-01'), last: at('2026-12-10') } }));
    const run = () => planExam({ exam: exam(3, '2026-12-01'), today: TODAY, lessons });
    assert.deepEqual(run().map((d) => d.review.length), [2, 2, 2]);
    assert.equal(run()[0].review[0], 'b4');
    for (const id of run()[0].review) lessons.find((l) => l.id === id).record.last = at(TODAY);
    assert.deepEqual(run()[0].review, []);
  });

  test('thi ngày mai, hôm nay hoặc đã qua đều không lỗi', () => {
    assert.equal(plan(1, fresh(3))[0].learn.length, 3);
    assert.deepEqual(plan(0, fresh(3)), []);
    assert.deepEqual(plan(-2, fresh(3)), []);
    assert.equal(planMinutes({ learn: ['a', 'b'], review: ['c', 'd', 'e'] }), 12);
  });
});
