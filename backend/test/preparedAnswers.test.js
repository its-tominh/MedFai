import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { preparedAnswer, preparedQuestions } from '../preparedAnswers.js';
import { printedPage } from '../bookPages.js';

test('ba câu gợi ý đầu tiên của mèo đều có câu trả lời soạn sẵn', async () => {
  const source = await readFile(new URL('../../frontend/js/companionChat.js', import.meta.url), 'utf8');
  for (const question of preparedQuestions) assert.ok(source.includes(`'${question}'`), question);
});

test('câu trả lời soạn sẵn dẫn đúng trang in, nguồn nào cũng được nhắc trong bài', async () => {
  for (const question of preparedQuestions) {
    const asked = [];
    const reply = await preparedAnswer(` ${question.toUpperCase()} `, async (source) => { asked.push(source); return 'đoạn sách'; });
    assert.equal(reply.prepared, true);
    assert.ok(reply.topic && reply.next.every((next) => preparedQuestions.includes(next) && next !== question));
    reply.sources.forEach((source, i) => {
      assert.ok(reply.text.includes(`[${i + 1}]`));
      assert.equal(source.text, 'đoạn sách');
      const printed = printedPage(source.title, asked[i].pdfPage);
      assert.ok(source.pageFrom === printed || source.pageFrom === printed + 1, `${source.title} ${source.pageFrom}`);
    });
  }
});

test('không lấy được đoạn sách vẫn trả lời kèm tên sách; câu khác thì để AI trả lời', async () => {
  const reply = await preparedAnswer(preparedQuestions[0], async () => { throw new Error('mất kết nối'); });
  assert.equal(reply.sources[0].text, '');
  assert.equal(reply.sources[0].pageFrom, 142);
  assert.equal(await preparedAnswer('Tim nằm ở đâu?', async () => null), null);
});
