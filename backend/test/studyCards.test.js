// Lượt thẻ ghi nhớ của Study: thứ tự thẻ, hỏi lại thẻ quên, ngưỡng tính là còn nhớ.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../../frontend/js/studyCards.js', import.meta.url), 'utf8');
const { buildDeck, rateCard, isDeckDone, firstTry, deckPassed } = await import(`data:text/javascript,${encodeURIComponent(source)}`);
const parts = ['a', 'b', 'c', 'd', 'e'].map((base) => ({ base }));

describe('Thẻ ghi nhớ của Study', () => {
  test('thẻ chưa nhớ đứng trước, mỗi loại thẻ nhớ riêng, không quá số thẻ của lượt', () => {
    const deck = buildDeck('names', parts, { 'names:a': 5, 'names:b': -9, 'facts:c': 5 }, { size: 5 });
    assert.deepEqual(deck.items.map((c) => c.base), ['b', 'c', 'd', 'e', 'a']);
    assert.equal(buildDeck('names', parts, {}, { size: 3 }).total, 3);
  });

  test('thẻ quên quay lại cuối lượt tới khi nhớ được, chỉ tính một lần quên', () => {
    let deck = buildDeck('facts', parts.slice(0, 2), {});
    deck = rateCard(deck, false);
    deck = rateCard(deck, true);
    assert.equal(isDeckDone(deck), false);
    assert.equal(deck.items[deck.at].base, 'a');
    deck = rateCard(rateCard(deck, false), true);
    assert.equal(isDeckDone(deck), true);
    assert.deepEqual(deck.missed, ['a']);
    assert.deepEqual([...deck.done].sort(), ['a', 'b']);
    assert.equal(firstTry(deck), 1);
  });

  test('nhớ từ 80% thẻ ngay lần đầu mới tính là còn nhớ', () => {
    const run = (wrong) => parts.reduce((deck, _, i) => rateCard(deck, i >= wrong), buildDeck('names', parts, {}));
    assert.equal(deckPassed(run(1)), true);
    assert.equal(deckPassed(run(2)), false);
  });
});
