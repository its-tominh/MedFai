// Kiểm tra ô tìm bài của trang Study bằng những từ người học hay gõ.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(`../../frontend/${path}`, import.meta.url), 'utf8');
const dictionary = `data:text/javascript,${encodeURIComponent(await read('js/anatomyVi.js')).replaceAll("'", '%27')}`;
const source = (await read('js/studySearch.js')).replace('./anatomyVi.js', dictionary);
const { searchDoc, searchLessons } = await import(`data:text/javascript,${encodeURIComponent(source)}`);
const { stages } = JSON.parse(await read('data/study-roadmap.json'));
const lessons = stages.flatMap((stage) => [stage, ...stage.topics].map((l) => ({ ...l, stage })));
const docs = new Map(lessons.map((l) => [l.id, searchDoc([l.title, l.latin, ...l.keywords],
  [l.stage.short, l.overview, l.location, l.function, l.clinical, ...l.landmarks])]));

const mainOf = (query) => [...searchLessons(query, docs)].filter(([, kind]) => kind === 'main').map(([id]) => id);

describe('Tìm bài trong Study', () => {
  test('ô trống thì không lọc, từ vô nghĩa thì không ra bài nào', () => {
    assert.equal(searchLessons('  ', docs), null);
    assert.equal(searchLessons('?', docs), null);
    assert.equal(searchLessons('zzz qqq', docs).size, 0);
  });

  test('khớp trọn từ: "gan" không ra bài chỉ có "gân", "gần"', () => {
    assert.ok(mainOf('gan').includes('gan-mat'));
    assert.ok(!searchLessons('gan', docs).has('co-lung'));
  });

  test('gõ không dấu, gõ dở và gõ dấu kiểu cũ vẫn ra', () => {
    assert.ok(mainOf('than').includes('than'));
    assert.ok(mainOf('co vai').includes('co-vai') || mainOf('khop vai').includes('khop-vai'));
    assert.ok(mainOf('phế na').includes('phoi'));
    assert.deepEqual(mainOf('đau thần kinh toạ').sort(), mainOf('đau thần kinh tọa').sort());
  });

  test('từ người học hay gõ ra đúng bài', () => {
    for (const [query, id] of [['đau thần kinh tọa', 'cot-song'], ['tiểu đường', 'tuy'], ['đái tháo đường', 'tuy'], ['bao tử', 'da-day'],
      ['ruột thừa', 'dai-trang'], ['sỏi mật', 'gan-mat'], ['sỏi thận', 'than'], ['nhồi máu cơ tim', 'dong-mach-vanh'], ['đột quỵ', 'dai-nao'],
      ['viêm phổi', 'phoi'], ['bướu cổ', 'noi-tiet-mien-dich'], ['chóng mặt', 'tai'], ['cận thị', 'mat'], ['bắp tay', 'co-canh-tay'], ['gãy xương đùi', 'xuong-chi-duoi'],
      ['bong gân', 'khop-co-chan'], ['heart', 'tim'], ['femur', 'xuong-chi-duoi'], ['trào ngược', 'da-day'], ['bọng đái', 'nieu-quan-bang-quang']]) {
      assert.ok(mainOf(query).includes(id), `"${query}" phải ra ${id}, đang ra ${mainOf(query)}`);
      assert.ok(mainOf(query).length <= 6, `"${query}" ra quá nhiều bài: ${mainOf(query)}`);
    }
  });

  test('mỗi bài có từ khoá riêng, không trùng trong cùng bài', () => {
    for (const l of lessons) {
      assert.ok(l.keywords?.length, `${l.id}: thiếu keywords`);
      assert.equal(new Set(l.keywords.map((k) => k.toLowerCase())).size, l.keywords.length, `${l.id}: từ khoá trùng`);
    }
  });
});
