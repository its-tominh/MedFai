// Bản đồ trí nhớ: lịch ôn, trạng thái nhớ và bài nào tô màu cho bộ phận nào.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(`../../frontend/${path}`, import.meta.url), 'utf8');
const { DAY_MS, REVIEW_DAYS, dayText, lastReviewOf, memoryLabel, memoryOf, nextReview, regionOwners } =
  await import(`data:text/javascript,${encodeURIComponent(await read('js/studyMemory.js'))}`);
const { nodes } = JSON.parse(await read('data/study-mesh-map.json'));
const now = new Date(2026, 11, 23, 9).getTime();

describe('Lịch ôn', () => {
  test('đúng khi đến hạn thì giãn dần 1, 3, 7, 14, 30 ngày, sai thì cần ôn lại ngay', () => {
    let record;
    let at = now;
    for (const [i, days] of [...REVIEW_DAYS, 30].entries()) {
      record = nextReview(record, true, at);
      assert.deepEqual(record, { step: Math.min(i + 1, 5), due: at + days * DAY_MS, last: at });
      at = record.due;
    }
    assert.deepEqual(nextReview(record, false, at), { step: 0, due: at, last: at });
  });

  test('đúng sớm khi còn nhớ tốt thì giữ nguyên hạn, đúng lúc sắp đến hạn thì được tính là đã ôn', () => {
    const record = { step: 3, due: now + 6 * DAY_MS, last: now - DAY_MS };
    assert.deepEqual(nextReview(record, true, now), { ...record, last: now });
    assert.deepEqual(nextReview({ ...record, due: now + DAY_MS }, true, now), { step: 4, due: now + 14 * DAY_MS, last: now });
  });
});

describe('Trạng thái nhớ', () => {
  test('bài vừa trả lời đúng luôn xanh, kể cả khi hẹn ôn ngay ngày mai', () => {
    for (let step = 0; step <= 5; step += 1) {
      assert.match(memoryOf(nextReview({ step, due: now }, true, now), now), /^good-[1-5]$/);
    }
  });

  test('xám, đỏ, vàng, xanh đúng theo hạn ôn', () => {
    assert.equal(memoryOf(undefined, now), 'none');
    assert.equal(memoryOf({ step: 0, due: now }, now), 'due');
    assert.equal(memoryOf({ step: 4, due: now - DAY_MS }, now), 'due');
    assert.equal(memoryOf({ step: 3, due: now + 2 * DAY_MS }, now), 'soon');
    assert.equal(memoryOf({ step: 3, due: now + 2.1 * DAY_MS }, now), 'good-3');
    assert.equal(memoryOf({ step: 1, due: now + 0.4 * DAY_MS }, now), 'soon');
    assert.equal(memoryLabel('good-3'), 'Còn nhớ tốt');
  });

  test('bản ghi cũ không có lần ôn gần nhất thì suy ra từ hạn ôn', () => {
    assert.equal(lastReviewOf({ step: 2, due: now + DAY_MS }), now - 2 * DAY_MS);
    assert.equal(lastReviewOf({ step: 0, due: now }), now);
    assert.equal(lastReviewOf({ step: 2, due: now, last: 5 }), 5);
  });

  test('ngày tính theo lịch, không theo 24 giờ', () => {
    assert.equal(dayText(new Date(2026, 11, 22, 23, 50).getTime(), now), 'hôm qua');
    assert.equal(dayText(new Date(2026, 11, 23, 23, 50).getTime(), now), 'hôm nay');
    assert.equal(dayText(new Date(2026, 11, 26, 1).getTime(), now), 'sau 3 ngày (26/12)');
    assert.equal(dayText(new Date(2026, 11, 20, 23).getTime(), now), '3 ngày trước (20/12)');
  });
});

describe('Vùng trên mô hình', () => {
  test('bộ phận lấy màu của bài riêng, bài tổng quan chỉ tô khi bài riêng chưa có lịch ôn', () => {
    const review = { step: 1, due: now };
    assert.equal(regionOwners(nodes, {}).get('liver'), 'gan-mat');
    const overview = regionOwners(nodes, { 'he-tieu-hoa': review });
    assert.equal(overview.get('liver'), 'he-tieu-hoa');
    assert.equal(regionOwners(nodes, { 'he-tieu-hoa': review, 'gan-mat': review }).get('liver'), 'gan-mat');
    assert.equal(overview.has('skin'), false);
  });

  test('style.css có đủ biến màu cho mọi trạng thái', async () => {
    const css = await read('style.css');
    for (const name of ['none', 'due', 'soon', 'line', ...REVIEW_DAYS.map((_, i) => `good-${i + 1}`)]) {
      assert.match(css, new RegExp(`--mem-${name}: #`), name);
    }
  });
});
