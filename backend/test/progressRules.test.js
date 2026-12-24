import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeProgress, normalizeProgress } from '../progressRules.js';

const NOW = Date.parse('2026-12-24T09:00:00Z');
const clean = (body) => normalizeProgress(body, NOW);
const lesson = (over) => clean({ lessons: { tim: { status: 'learning', statusAt: 10, step: 1, due: 500, last: 100, seen: ['0'], ...over } } });
const merged = (a, b, opts) => mergeProgress(a, b, opts).lessons.tim;

test('bài chỉ có ở một bên thì được giữ', () => {
  const a = clean({ lessons: { tim: { status: 'known', statusAt: 1 } }, guessBest: { x: { score: 5, correctCount: 1, total: 2 } } });
  const b = clean({ lessons: { phoi: { status: 'learning', statusAt: 1 } }, guessCases: { y: { score: 9, stars: 2 } } });
  const out = mergeProgress(a, b);
  assert.deepEqual(Object.keys(out.lessons).sort(), ['phoi', 'tim']);
  assert.equal(out.guessBest.x.score, 5);
  assert.equal(out.guessCases.y.stars, 2);
});

test('trạng thái đổi sau thắng, kể cả khi đặt lại thành chưa học', () => {
  assert.equal(merged(lesson({ status: 'none', statusAt: 20 }), lesson({ status: 'known', statusAt: 10 })).status, 'none');
  assert.equal(merged(lesson({ status: 'none', statusAt: 5 }), lesson({ status: 'known', statusAt: 10 })).status, 'known');
});

test('dữ liệu cũ chưa có thời điểm thì giữ trạng thái cao hơn', () => {
  assert.equal(merged(lesson({ status: 'learning', statusAt: 0 }), lesson({ status: 'known', statusAt: 0 })).status, 'known');
});

test('đăng nhập lần đầu không kéo lùi bài đã nắm và giữ câu đã đúng của cả hai bên', () => {
  const out = merged(lesson({ status: 'learning', statusAt: 20, last: 200, seen: ['1'] }), lesson({ status: 'known', statusAt: 10 }), { firstTime: true });
  assert.equal(out.status, 'known');
  assert.deepEqual([...out.seen].sort(), ['0', '1']);
});

test('lịch ôn và câu đã đúng theo lần trả lời sau, nên câu vừa sai không quay lại', () => {
  const out = merged(lesson({ step: 0, due: 300, last: 300, seen: [] }), lesson({ step: 3, due: 900, last: 100, seen: ['0'] }));
  assert.deepEqual([out.step, out.due, out.last, out.seen], [0, 300, 300, []]);
});

test('Guessing giữ điểm cao nhất', () => {
  const a = clean({ guessBest: { x: { score: 300, correctCount: 3, total: 10 } }, guessCases: { y: { score: 100, stars: 3 } } });
  const b = clean({ guessBest: { x: { score: 700, correctCount: 7, total: 10 } }, guessCases: { y: { score: 200, stars: 1 } } });
  const out = mergeProgress(a, b);
  assert.equal(out.guessBest.x.correctCount, 7);
  assert.deepEqual(out.guessCases.y, { score: 200, stars: 3 });
});

const shift = (last, streak, over = {}) => clean({ shift: { last, streak, days: [last], counts: { c1: 1 }, result: { caseId: 'c1', right: 2, total: 4, wrong: [] }, ...over } });

test('chuỗi trực nối liền khi trực hai máy ở hai ngày liên tiếp, bỏ cách ngày thì không nối', () => {
  const joined = mergeProgress(shift('2026-12-24', 1), shift('2026-12-23', 3)).shift;
  assert.deepEqual([joined.last, joined.streak, joined.days], ['2026-12-24', 4, ['2026-12-23', '2026-12-24']]);
  assert.equal(mergeProgress(shift('2026-12-24', 1), shift('2026-12-22', 3)).shift.streak, 1);
});

const study = (over) => clean({ study: over });

test('ghi chú và thẻ nhớ theo lần sửa sau, xoá trắng cũng được giữ', () => {
  const a = study({ notes: { tim: { hard: false, text: '', at: 20 } }, cards: { 'names:aorta': -30 }, today: { day: '2026-12-24', count: 4 } });
  const b = study({ notes: { tim: { hard: true, text: 'cũ', at: 10 } }, cards: { 'names:aorta': 20, 'facts:soleus': 5 }, today: { day: '2026-12-24', count: 7 } });
  const out = mergeProgress(a, b).study;
  assert.deepEqual(out.notes.tim, { hard: false, text: '', at: 20 });
  assert.deepEqual(out.cards, { 'names:aorta': -30, 'facts:soleus': 5 });
  assert.equal(out.today.count, 7);
  assert.deepEqual(mergeProgress(b, mergeProgress(a, b)).study, out);
});

test('đăng nhập lần đầu nối ghi chú hai bên, gửi lại không nối thêm', () => {
  const a = study({ notes: { tim: { hard: true, text: 'trên máy', at: 5 } } });
  const b = study({ notes: { tim: { hard: false, text: 'tài khoản', at: 9 } } });
  const once = mergeProgress(a, b, { firstTime: true });
  assert.deepEqual(once.study.notes.tim, { hard: true, text: 'tài khoản\ntrên máy', at: 9 });
  assert.deepEqual(mergeProgress(a, once, { firstTime: true }).study, once.study);
});

test('ghi chú và thẻ nhớ lạ bị loại, bản cũ không có phần này vẫn đọc được', () => {
  const out = study({ notes: { tim: { hard: 'x', text: 'a'.repeat(900), at: NOW * 2 } }, cards: { '<b>': 1, ok: 'x', 'names:a': NOW * 2 }, today: { day: 'x' } }).study;
  assert.deepEqual([out.notes.tim.hard, out.notes.tim.text.length, out.notes.tim.at], [false, 500, NOW]);
  assert.deepEqual(out.cards, { 'names:a': NOW });
  assert.equal(out.today, null);
  assert.deepEqual(clean({}).study, { notes: {}, cards: {}, today: null, exam: null, wrong: {}, log: {}, mocks: {} });
});

test('sổ câu sai theo lần trả lời sau cùng, nhật ký ngày không bị cộng dồn khi gửi lại', () => {
  const a = study({ wrong: { 'tim:0': -20, 'co-canh-tay:brachialis:nerve': -5, '<b>': -1 }, log: { '2026-12-24': { n: 4, right: 9 }, x: { n: 1 } } });
  const b = study({ wrong: { 'tim:0': 30, 'phoi:2': -7 }, log: { '2026-12-24': { n: 6, right: 2 }, '2026-12-23': { n: 1, right: 1 } } });
  assert.deepEqual(a.study.log, { '2026-12-24': { n: 4, right: 4 } });
  const out = mergeProgress(a, b);
  assert.deepEqual(out.study.wrong, { 'tim:0': 30, 'co-canh-tay:brachialis:nerve': -5, 'phoi:2': -7 });
  assert.deepEqual(out.study.log, { '2026-12-23': { n: 1, right: 1 }, '2026-12-24': { n: 6, right: 2 } });
  assert.deepEqual(mergeProgress(a, out).study, out.study);
  const many = Object.fromEntries(Array.from({ length: 90 }, (_, i) => [new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10), { n: 1, right: 0 }]));
  assert.equal(Object.keys(study({ log: many }).study.log).length, 60);
  assert.ok(study({ log: many }).study.log['2026-03-31']);
});

test('kết quả thi thử: hợp hai máy, giữ 20 lần gần nhất, gửi lại không thêm', () => {
  const a = study({ mocks: { 100: { right: 30, total: 20 }, 300: { right: 5, total: 10 }, x: { right: 1, total: 2 }, 400: { right: 0, total: 0 } } });
  assert.deepEqual(a.study.mocks, { 100: { right: 20, total: 20 }, 300: { right: 5, total: 10 } });
  const out = mergeProgress(a, study({ mocks: { 200: { right: 1, total: 10 } } }));
  assert.deepEqual(Object.keys(out.study.mocks), ['100', '200', '300']);
  assert.deepEqual(mergeProgress(a, out).study, out.study);
  const many = study({ mocks: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, { right: 1, total: 10 }])) });
  assert.deepEqual([Object.keys(many.study.mocks).length, Object.keys(many.study.mocks)[0]], [20, '11']);
});

test('lịch thi: lần sửa sau thắng, bỏ lịch ở một máy thì máy kia không đưa lịch cũ trở lại', () => {
  const set = study({ exam: { date: '2027-01-10', from: '2026-12-24', groups: ['tim-mach', 'tim-mach', '<b>', 3], at: 10 } });
  assert.deepEqual(set.study.exam, { date: '2027-01-10', from: '2026-12-24', groups: ['tim-mach'], at: 10 });
  const dropped = study({ exam: { date: '', from: '', groups: [], at: 20 } });
  for (const out of [mergeProgress(set, dropped), mergeProgress(dropped, set)]) assert.equal(out.study.exam.date, '');
  assert.equal(mergeProgress(study({}), set).study.exam.date, '2027-01-10');
  assert.equal(study({ exam: { date: '2027-01-10' } }).study.exam, null);
});

test('gộp lại nhiều lần không làm số liệu tăng thêm', () => {
  const a = { ...lesson({ last: 200 }), shift: shift('2026-12-24', 2).shift };
  const b = { ...lesson({ statusAt: 30 }), shift: shift('2026-12-22', 5).shift };
  const once = mergeProgress(a, b);
  assert.deepEqual(mergeProgress(a, once), once);
  assert.deepEqual(mergeProgress(once, b), once);
  assert.deepEqual(mergeProgress(b, a), once);
});

test('dữ liệu lạ bị loại, đồng hồ chạy nhanh bị kéo về hiện tại', () => {
  const out = clean({
    lessons: { tim: { status: 'hack', statusAt: NOW * 2, step: -5, last: 'x', seen: ['0', '<b>', { a: 1 }] }, '<script>': { status: 'known' }, phoi: 'x' },
    shift: { last: 'hom nay' },
  });
  assert.deepEqual(Object.keys(out.lessons), ['tim']);
  assert.deepEqual(out.lessons.tim, { status: 'none', statusAt: NOW, step: 0, due: 0, last: 0, seen: ['0'] });
  assert.equal(out.shift, null);
  assert.throws(() => normalizeProgress([]), /không đúng định dạng/);
  assert.throws(() => normalizeProgress({ lessons: Object.fromEntries(Array.from({ length: 501 }, (_, i) => [`b${i}`, {}])) }), /quá lớn/);
});
