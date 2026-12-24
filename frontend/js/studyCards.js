// Lượt thẻ ghi nhớ của Study: "names" = tự nhớ tên bộ phận đang sáng trên mô hình, "facts" = nhớ nguyên ủy, bám tận,
// thần kinh, động tác của một cơ. Chỉ tính toán, không đụng DOM hay bộ nhớ trình duyệt, để npm test kiểm được.

export const DECK_SIZE = 8;
export const PASS_SHARE = 0.8;    // nhớ ngay lần đầu từ chừng này trở lên thì bài được tính là còn nhớ

// remembered = { [thẻ]: mốc ms }, số âm là lần cuối tự chấm "chưa nhớ". Thẻ chưa nhớ lên trước. shuffle được truyền vào để kiểm thử không phụ thuộc may rủi.
export function buildDeck(kind, parts, remembered, { size = DECK_SIZE, shuffle = (list) => [...list] } = {}) {
  const known = (part) => remembered[`${kind}:${part.base}`] > 0;
  const mixed = shuffle(parts);
  const items = [...mixed.filter((p) => !known(p)), ...mixed.filter(known)].slice(0, size);
  return { kind, items, total: items.length, at: 0, shown: false, missed: [], done: [] };
}

// Thẻ chưa nhớ được hỏi lại ở cuối lượt, nên lượt chỉ xong khi mọi thẻ đều đã nhớ được một lần.
export function rateCard(deck, remembered) {
  const card = deck.items[deck.at];
  return {
    ...deck, at: deck.at + 1, shown: false,
    items: remembered ? deck.items : [...deck.items, card],
    missed: remembered || deck.missed.includes(card.base) ? deck.missed : [...deck.missed, card.base],
    done: remembered ? [...deck.done, card.base] : deck.done,
  };
}

export const isDeckDone = (deck) => deck.at >= deck.items.length;
export const firstTry = (deck) => deck.total - deck.missed.length;
export const deckPassed = (deck) => firstTry(deck) / deck.total >= PASS_SHARE;
