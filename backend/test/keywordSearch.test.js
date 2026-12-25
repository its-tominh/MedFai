import test from 'node:test';
import assert from 'node:assert/strict';
import { fuseRankings, isGeneric, keywordPhrases, rankKeywordHits } from '../keywordSearch.js';
import { findPassages } from '../aiAgent.js';

const phrasesOf = (text) => keywordPhrases(text).map((p) => p.phrase);

test('keywordPhrases bỏ từ chung, ghép cụm 2 và 3 từ liền nhau', () => {
  assert.deepEqual(phrasesOf('Giải phẫu động mạch cánh tay'), ['động mạch', 'mạch cánh', 'cánh tay', 'động mạch cánh', 'mạch cánh tay']);
  assert.deepEqual(phrasesOf('Tim'), ['tim']);
  assert.deepEqual(phrasesOf('Giải phẫu học'), ['giải phẫu', 'phẫu học', 'giải phẫu học']);   // toàn từ chung thì giữ nguyên
  assert.deepEqual(phrasesOf('Các thành của hố nách'), ['thành', 'hố nách']);
  assert.deepEqual(phrasesOf('  ?! '), []);
  assert.ok(phrasesOf('một hai ba bốn năm sáu bảy tám chín mười '.repeat(20)).length < 60);
});

test('isGeneric nhận ra vế chỉ gồm từ chung, không tìm riêng vế đó', () => {
  for (const part of ['biến chứng', 'tiêu chuẩn chẩn đoán', 'cơ chế tác dụng', 'dấu hiệu lâm sàng']) assert.ok(isGeneric(part), part);
  for (const part of ['biến chứng gãy xương', 'tim', 'đề kháng insulin']) assert.equal(isGeneric(part), false, part);
  assert.deepEqual(phrasesOf('Biến chứng gãy xương'), ['gãy xương']);
});

test('rankKeywordHits ưu tiên đoạn có nhiều cụm hiếm, bỏ đoạn chỉ khớp phần phụ', () => {
  const phrases = keywordPhrases('Các thành của hố nách');
  const hit = (chunkIndex, phrase, extra) => ({ documentId: 'd', chunkIndex, phrase, rank: 0.1, inSection: false, text: `Đoạn nói về ${phrase}, thành trước`, ...extra });
  const ranked = rankKeywordHits([
    hit(1, 'hố nách'), hit(1, 'thành'), hit(2, 'hố nách'), hit(3, 'hố nách', { inSection: true }), hit(4, 'thành'),
  ], phrases, 1000);
  assert.deepEqual(ranked.map((c) => c.id), ['d#3', 'd#1', 'd#2']);
});

test('rankKeywordHits bỏ đoạn chỉ khớp một nửa chủ đề', () => {
  const phrases = keywordPhrases('Chu kỳ tim');
  const hit = (chunkIndex, text) => ({ documentId: 'd', chunkIndex, phrase: 'chu kỳ', rank: 0.1, inSection: false, text });
  assert.deepEqual(rankKeywordHits([hit(1, 'Chu kỳ kinh nguyệt của tử cung'), hit(2, 'Một chu kỳ của tim')], phrases, 1000).map((c) => c.id), ['d#2']);
});

test('rankKeywordHits bỏ đoạn có đủ từ nhưng nằm rải rác', () => {
  const phrases = keywordPhrases('Điện thế hoạt động');
  const hit = (chunkIndex, text, extra) => ({ documentId: 'd', chunkIndex, phrase: 'hoạt động', rank: 0.1, inSection: false, text, ...extra });
  const gap = 'máy sốc tim báo cho người sơ cứu lùi lại rồi mới bấm nút, sau đó ép tim tiếp ngay lập tức '.repeat(3);
  const ranked = rankKeywordHits([
    hit(1, `Máy phóng điện, có pin thay thế. ${gap} Hoạt động của nhóm cần nhịp nhàng.`),
    hit(2, 'Khi nơron bị kích thích, điện thế hoạt động chạy dọc sợi trục.'),
    hit(3, gap, { section: 'Điện thế hoạt động', inSection: true }),
  ], phrases, 1000);
  assert.deepEqual(ranked.map((c) => c.id).sort(), ['d#2', 'd#3']);
});

test('fuseRankings đưa đoạn được cả hai cách tìm thấy lên đầu', () => {
  assert.deepEqual(fuseRankings([[{ id: 'a' }, { id: 'b' }], [{ id: 'c' }, { id: 'b' }]]).map((m) => m.id), ['b', 'a', 'c']);
});

test('findPassages: một cách tìm hỏng thì vẫn dùng cách còn lại', async () => {
  const match = (id) => ({ id, score: 1, metadata: { docId: 'd', title: 'Sách', text: 'Nội dung', pageFrom: 3, pageTo: 3 } });
  const documents = [{ id: 'd', namespace: 'n', embedded: true }];
  const budget = { maxContexts: 4 };
  const loadText = async () => [{ id: 'd#1', text: 'Nội dung đã sửa', section: null }];
  const fail = async () => { throw new Error('khoá hỏng'); };
  const saved = [process.env.PINECONE_API_KEY, process.env.PINECONE_INDEX];
  Object.assign(process.env, { PINECONE_API_KEY: 'thu', PINECONE_INDEX: 'thu' });
  try {
    const one = await findPassages(documents, ['tim'], budget, { byMeaning: fail, byKeyword: async () => [match('d#1')], loadText });
    assert.deepEqual([one.contexts.length, one.contexts[0].pageFrom, one.contexts[0].text, one.failed], [1, 3, 'Nội dung đã sửa', true]);
    const quizText = async () => [{ id: 'd#1', text: 'Cơ nào sau đây khép tay: a) Cơ delta. b) Cơ ngực lớn.' }];
    const filtered = await findPassages(documents, ['tim'], budget, { byMeaning: async () => [match('d#1'), match('d#2')], byKeyword: fail, loadText: quizText });
    assert.deepEqual(filtered.contexts.map((c) => c.id), ['d#2']);   // đoạn trắc nghiệm tìm được theo nghĩa cũng bị bỏ
    const none = await findPassages(documents, ['tim'], budget, { byMeaning: fail, byKeyword: fail });
    assert.deepEqual(none, { contexts: [], failed: true });
    const pending = await findPassages([{ ...documents[0], embedded: false }], ['tim'], budget, { byMeaning: fail, byKeyword: async () => [match('d#2')], loadText: fail });
    assert.deepEqual([pending.contexts.length, pending.contexts[0].text, pending.failed], [1, 'Nội dung', false]);   // chưa có vector thì không gọi tìm theo nghĩa
  } finally {
    ['PINECONE_API_KEY', 'PINECONE_INDEX'].forEach((name, i) => {
      if (saved[i] === undefined) delete process.env[name]; else process.env[name] = saved[i];
    });
  }
});

test('findPassages: sách chung hầu như không có từ khớp chủ đề quiz thì bỏ các đoạn chỉ gần nghĩa', async () => {
  const saved = [process.env.PINECONE_API_KEY, process.env.PINECONE_INDEX];
  Object.assign(process.env, { PINECONE_API_KEY: 'thu', PINECONE_INDEX: 'thu' });
  try {
    const match = (docId, score) => ({ id: `${docId}#${score}`, score, metadata: { docId, title: docId, text: `Phổi phải có ba thuỳ, phổi trái có hai thuỳ ${score}.` } });
    const documents = [{ id: 'chung', namespace: 'n', shared: true }, { id: 'rieng', namespace: 'n', shared: false }];
    const found = [match('chung', 0.72), match('chung', 0.69), match('rieng', 0.6)];
    const search = async (keyword, wholeTopic) => (await findPassages(documents, ['Lao phổi'], { maxContexts: 6 }, {
      byMeaning: async () => found, byKeyword: async () => keyword, loadText: async () => [], wholeTopic,
    })).contexts.map((c) => c.id).sort();
    assert.deepEqual(await search([], true), ['chung#0.72', 'rieng#0.6']);
    assert.equal((await search([], false)).length, 3);
    assert.deepEqual(await search([match('chung', 0.5)], true), ['chung#0.5', 'chung#0.72', 'rieng#0.6']);
    assert.equal((await search([match('chung', 0.69), match('rieng', 0.6)], true)).length, 3);
  } finally {
    ['PINECONE_API_KEY', 'PINECONE_INDEX'].forEach((name, i) => { if (saved[i] === undefined) delete process.env[name]; else process.env[name] = saved[i]; });
  }
});
