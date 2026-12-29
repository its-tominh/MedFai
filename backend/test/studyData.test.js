// Kiểm tra dữ liệu trang Study: sửa study-roadmap.json hoặc study-mesh-map.json xong thì chạy npm test để bắt lỗi gõ nhầm.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(`../../frontend/${path}`, import.meta.url), 'utf8');
const { levels, books, stages } = JSON.parse(await read('data/study-roadmap.json'));
const { nodes } = JSON.parse(await read('data/study-mesh-map.json'));
const source = await read('js/anatomyVi.js');
const { DETAIL_VI, MUSCLE_VI, PART_VI, SYSTEM_ORDER } = await import(`data:text/javascript,${encodeURIComponent(source)}`);
const lessons = stages.flatMap((stage) => [stage, ...stage.topics]);
// Trình duyệt nạp studyQuestions.js như ES module; ở đây ghép sẵn anatomyVi.js vì data: URL không import được đường dẫn tương đối.
const questionSource = (await read('js/studyQuestions.js')).replace(/from '\.\/anatomyVi\.js'/, `from 'data:text/javascript,${encodeURIComponent(source).replaceAll("'", '%27')}'`);
const { lessonQuizzes, marksOf, muscleQuiz, muscleQuizIds, questionsAbout } = await import(`data:text/javascript,${encodeURIComponent(questionSource)}`);

describe('Dữ liệu trang Study', () => {
  test('mỗi bài có id riêng, đủ nội dung và mức độ hợp lệ', () => {
    assert.equal(new Set(lessons.map((l) => l.id)).size, lessons.length);
    for (const l of lessons) {
      assert.match(l.id, /^[a-z0-9-]+$/);
      assert.ok(levels[l.level], `${l.id}: mức độ "${l.level}"`);
      for (const field of ['title', 'latin', 'overview', 'location', 'function']) {
        assert.ok(l[field]?.trim(), `${l.id}: thiếu ${field}`);
      }
      assert.ok(l.landmarks.length > 0, `${l.id}: thiếu mốc cần nhớ`);
    }
    for (const stage of stages) assert.ok(stage.short, `${stage.id}: thiếu short`);
  });

  test('mỗi bài có liên hệ lâm sàng, bộ luyện tập trỏ tới bộ câu hỏi có thật', async () => {
    const { sets } = JSON.parse(await read('data/guess-parts.json'));
    for (const l of lessons) {
      assert.ok(l.clinical?.trim(), `${l.id}: thiếu clinical`);
      if (l.practice) assert.ok(sets.some((set) => set.id === l.practice), `${l.id}: practice "${l.practice}"`);
    }
  });

  test('index.html tải trước đúng các module và tệp dữ liệu mà trang cần', async () => {
    const html = await read('index.html');
    const walk = async (file, found) => {
      if (found.has(file)) return;
      found.add(file);
      const imports = (await read(`js/${file}`)).matchAll(/^(?:import|export)[^;]*? from '\.\/([\w.]+)'/gm);
      for (const [, next] of imports) await walk(next, found);
    };
    const base = new Set();
    await walk('app.js', base);
    // Các màn app.js chỉ nạp khi mở cả ứng dụng, không nạp cho người chơi mở link quiz.
    const all = new Set(base);
    for (const [, file] of (await read('js/app.js')).match(/function loadAppScreens[\s\S]*?\n}/)[0].matchAll(/import\('\.\/([\w.]+)'\)/g)) await walk(file, all);
    const later = [...html.match(/\['guessing\.js'[^\]]+\]\.forEach/)[0].matchAll(/'([\w.]+)'/g)].map((m) => m[1]);
    assert.deepEqual(later.sort(), [...all].filter((file) => !base.has(file)).sort());
    assert.deepEqual([...html.matchAll(/modulepreload" href="js\/([\w.]+)"/g)].map((m) => m[1]).sort(), [...base].sort());
    const names = (text) => [...text.matchAll(/'(study-[a-z-]+)'/g)].map((m) => m[1]);
    assert.deepEqual(names(html.match(/\[('study-[^\]]+)\]\.forEach/)[0]), names((await read('js/study.js')).match(/\[('study-roadmap'[^\]]+)\]\.map/)[0]));
  });

  test('mỗi cặp dễ nhầm trỏ tới bài có thật, bộ phận có trong mô hình, hai cột khác nhau', async () => {
    const pairs = JSON.parse(await read('data/study-compare.json'));
    const names = new Set();
    for (const file of ['body-male', 'more-male']) {
      const glb = await readFile(new URL(`../../frontend/models/${file}-lite.glb`, import.meta.url));
      JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString()).nodes.forEach((node) => names.add(node.name));
    }
    assert.equal(new Set(pairs.map((pair) => pair.id)).size, pairs.length);
    for (const pair of pairs) {
      assert.ok(pair.lessons.length && pair.lessons.every((id) => lessons.some((l) => l.id === id)), `${pair.id}: bài`);
      assert.ok(pair.layers.every((name) => SYSTEM_ORDER.includes(name)), `${pair.id}: lớp`);
      assert.ok(pair.tip?.trim() && pair.rows.length >= 3, `${pair.id}: thiếu mẹo hoặc hàng`);
      assert.ok(books[pair.source?.book] && /^\d+(, \d+)*$/.test(String(pair.source.page)), `${pair.id}: trang sách`);
      if (pair.noteDiff !== undefined) assert.ok(typeof pair.noteDiff === 'string' && pair.noteDiff.trim(), `${pair.id}: noteDiff rỗng`);
      for (const key of [...pair.a.meshes, ...pair.b.meshes]) assert.ok(names.has(key) || names.has(`${key}_l`), `${pair.id}: "${key}"`);
      for (const row of pair.rows) assert.ok(row.label && row.a && row.b && row.a !== row.b, `${pair.id}: ${row.label}`);
    }
    for (const id of ['van-hai-la-ba-la', 'chu-tren-duoi', 'co-tron']) {
      assert.ok(pairs.find((p) => p.id === id)?.noteDiff?.trim(), `${id}: thiếu noteDiff khác biệt giáo trình`);
    }
  });

  test('mỗi dây chằng, sụn, bao khớp, dây thần kinh có trong mô hình, có chỗ bám và trang sách', async () => {
    const joints = JSON.parse(await read('data/study-joints.json'));
    const glb = await readFile(new URL('../../frontend/models/more-male-lite.glb', import.meta.url));
    const names = new Set(JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString()).nodes.map((node) => node.name));
    for (const [key, fact] of Object.entries(joints)) {
      assert.ok(names.has(key) || names.has(`${key}_l`), `"${key}" không có trong mô hình`);
      assert.ok(fact.place?.trim() && fact.role !== '', `${key}: thiếu chỗ bám hoặc vai trò rỗng`);
      assert.ok(books[fact.source?.book] && Number.isInteger(fact.source.page), `${key}: nguồn`);
    }
  });

  test('mỗi cơ có đủ nguyên ủy, bám tận, thần kinh và động tác', async () => {
    const facts = JSON.parse(await read('data/study-muscles.json'));
    for (const [key, fact] of Object.entries(facts)) {
      assert.ok(MUSCLE_VI[key] || PART_VI[key] || PART_VI[`${key}_l`], `cơ "${key}"`);
      for (const field of ['origin', 'insertion', 'nerve', 'action']) assert.ok(fact[field]?.trim(), `${key}: thiếu ${field}`);
      assert.ok(books[fact.source?.book] && Number.isInteger(fact.source.page), `${key}: thiếu nguồn sách`);
      if (fact.noteDiff !== undefined) assert.ok(typeof fact.noteDiff === 'string' && fact.noteDiff.trim(), `${key}: noteDiff rỗng`);
    }
    for (const key of ['latissimus_dorsi', 'serratus_posterior_superior', 'serratus_posterior_inferior', 'levatores_costarum', 'teres_minor', 'dorsal_interossei_foot']) {
      assert.ok(facts[key]?.noteDiff?.trim(), `${key}: thiếu noteDiff khác biệt giáo trình`);
    }
    const notMuscles = ['linea_alba', 'iliotibial_tract', 'calcaneal_tendon', 'long_plantar_ligament', 'rectus_sheath', 'epicranial_aponeurosis'];
    const wholeMuscles = ['trapezius', 'deltoid', 'chest_muscles', 'diaphragm'];
    for (const key of [...Object.keys(MUSCLE_VI), ...wholeMuscles]) {
      assert.ok(facts[key] || notMuscles.includes(key), `thiếu dữ liệu cho cơ "${key}"`);
    }
  });

  test('câu hỏi tạo từ bảng cơ chỉ có một đáp án đúng', async () => {
    const facts = JSON.parse(await read('data/study-muscles.json'));
    const meshes = new Set(Object.values(nodes).flatMap((node) => node.meshes));
    for (const [key, fact] of Object.entries(facts)) {
      assert.ok(meshes.has(fact.group) || meshes.has(`${fact.group}_l`), `${key}: nhóm "${fact.group}" không thuộc bài nào`);
      for (const field of ['origin', 'insertion', 'nerve']) assert.ok(marksOf(field, fact[field]).length, `${key}: chưa nhận ra mốc của ${field}`);
    }
    const ids = muscleQuizIds(facts, Object.keys(facts));
    assert.ok(ids.length > 300);
    for (const id of ids) {
      const [key, field] = id.split(':');
      for (let round = 0; round < 5; round += 1) {
        const quiz = muscleQuiz(facts, key, field);
        assert.equal(new Set(quiz?.options).size, 4, `${id}: không đủ 4 lựa chọn khác nhau`);
        const right = marksOf(field, facts[key][field]);
        for (const wrong of quiz.options.slice(1)) assert.ok(!marksOf(field, wrong).some((mark) => right.includes(mark)), `${id}: "${wrong}" trùng mốc với đáp án`);
      }
    }
  });

  test('câu kiểm tra nhanh trong khung chat hỏi đúng bộ phận vừa nói tới, chia đều, không lặp lại', async () => {
    const data = { lessons: new Map(lessons.map((l) => [l.id, l])), muscles: JSON.parse(await read('data/study-muscles.json')) };
    const biceps = { name: 'Cơ nhị đầu cánh tay', lessonId: 'co-canh-tay', base: 'biceps_brachii' };
    const about = ({ qid, quiz }) => qid.startsWith('biceps_brachii:') || JSON.stringify(quiz).toLowerCase().includes('cơ nhị đầu');
    const first = questionsAbout([biceps], data, { count: 3 });
    assert.ok(first.length === 3 && first.every(about), JSON.stringify(first));
    for (const { quiz, order, choice } of first) assert.ok(choice === null && order.length === quiz.options.length);

    const keys = (items) => items.map(({ id, qid }) => `${id}:${qid}`);
    const second = questionsAbout([biceps], data, { count: 3, skip: keys(first) });
    assert.equal(new Set([...keys(first), ...keys(second)]).size, 6);
    // Câu đã trả lời đúng thì để sau câu chưa làm.
    const seen = { [biceps.lessonId]: first.map(({ qid }) => qid) };
    assert.deepEqual(keys(questionsAbout([biceps], data, { count: 1, seen })).filter((key) => keys(first).includes(key)), []);

    const heart = lessons.find((l) => l.id === 'tim');
    const mixed = questionsAbout([biceps, { name: heart.title, lessonId: heart.id, base: null }], data, { count: 4 });
    assert.deepEqual(mixed.map(({ id }) => id).sort(), ['co-canh-tay', 'co-canh-tay', 'tim', 'tim']);
    assert.deepEqual(questionsAbout([{ name: 'Huyệt Hợp cốc', lessonId: null, base: null }], data, { count: 3 }), []);
  });

  test('câu tự kiểm tra có các lựa chọn khác nhau và đáp án nằm trong danh sách', () => {
    const all = lessons.flatMap((l) => lessonQuizzes(l).map((quiz, i) => ({ id: `${l.id} câu ${i + 1}`, quiz })));
    const composite = /^(?:cả (?:hai|ba|bốn|4)|tất cả(?: các)?|không (?:bên|phổi|câu|ý|đáp án) nào)\b/i;
    for (const l of lessons) assert.ok(lessonQuizzes(l).length >= 5, `${l.id}: cần ít nhất 5 câu`);
    assert.equal(new Set(all.map(({ quiz }) => quiz.question)).size, all.length, 'câu hỏi trùng nhau');
    for (const { id, quiz } of all) {
      assert.ok(quiz.question && quiz.explain, id);
      assert.equal(new Set(quiz.options).size, quiz.options.length, `${id}: lựa chọn trùng nhau`);
      assert.ok(Number.isInteger(quiz.answer) && quiz.options[quiz.answer], `${id}: answer`);
      const longest = Math.max(...quiz.options.filter((_, idx) => idx !== quiz.answer).map((o) => o.length));
      assert.ok(quiz.options[quiz.answer].length <= longest * 1.6, `${id}: đáp án đúng dài hơn hẳn phương án nhiễu`);
      for (const opt of quiz.options) assert.ok(!composite.test(opt.trim()), `${id}: lựa chọn gộp "${opt}"`);
      assert.ok(books[quiz.source?.book] && Number.isInteger(quiz.source.page), `${id}: nguồn sách`);
      if (quiz.noteDiff !== undefined) assert.ok(typeof quiz.noteDiff === 'string' && quiz.noteDiff.trim(), `${id}: noteDiff rỗng`);
    }
  });

  test('bài chờ giảng viên duyệt phải ghi nguồn sách cho cả bài và từng câu hỏi', () => {
    for (const l of lessons) {
      assert.equal(l.review, true, `${l.id}: thiếu review: true`);
      assert.ok(books[l.source?.book] && /^\d+(–\d+)?$/.test(String(l.source.page)), `${l.id}: nguồn sách`);
      assert.ok(lessonQuizzes(l).every((quiz) => quiz.source), `${l.id}: câu hỏi thiếu số trang`);
      if (l.noteDiff !== undefined) assert.ok(typeof l.noteDiff === 'string' && l.noteDiff.trim(), `${l.id}: noteDiff rỗng`);
    }
    for (const id of ['tinh-mach-chu', 'co-lung', 'tim', 'co-vai', 'co-cang-chan']) {
      assert.ok(lessons.find((l) => l.id === id)?.noteDiff?.trim(), `${id}: thiếu noteDiff khác biệt giáo trình`);
    }
  });

  test('mỗi bài nằm trong ít nhất một khoa, khoa chỉ chứa bài có thật', async () => {
    const { blocks } = JSON.parse(await read('data/study-departments.json'));
    const departments = blocks.flatMap((block) => block.departments);
    const ids = lessons.map((l) => l.id);
    assert.equal(new Set(departments.map((d) => d.id)).size, departments.length);
    for (const d of departments) {
      assert.ok(d.title?.trim() && d.about?.trim() && d.lessons.length, d.id);
      assert.equal(new Set(d.lessons).size, d.lessons.length, `${d.id}: bài lặp lại`);
      for (const id of d.lessons) assert.ok(ids.includes(id), `${d.id}: bài "${id}"`);
    }
    const placed = new Set(departments.flatMap((d) => d.lessons));
    assert.deepEqual(ids.filter((id) => !placed.has(id)), []);
  });

  test('mỗi bài có đúng một ánh xạ 3D, dùng tên mesh và lớp có thật', () => {
    assert.deepEqual(Object.keys(nodes).sort(), lessons.map((l) => l.id).sort());
    for (const [id, node] of Object.entries(nodes)) {
      assert.ok(node.layers.length > 0, `${id}: thiếu layers`);
      for (const layer of node.layers) assert.ok(SYSTEM_ORDER.includes(layer), `${id}: lớp "${layer}"`);
      for (const mesh of node.meshes) assert.ok(PART_VI[mesh] || DETAIL_VI[mesh.replace(/_[lr]$/, '')], `${id}: mesh "${mesh}"`);
      assert.ok(['front', 'back', 'left', 'right'].includes(node.view), `${id}: view`);
      if (node.sex) assert.ok(['male', 'female'].includes(node.sex), `${id}: sex`);
    }
  });

  test('bộ phận của mỗi bài có trong mô hình 3D sẽ được nạp', async () => {
    const models = {};
    for (const sex of ['male', 'female']) {
      models[sex] = new Set();
      for (const name of [`body-${sex}`, `more-${sex}`]) {
        const glb = await readFile(new URL(`../../frontend/models/${name}.glb`, import.meta.url));
        const json = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
        for (const node of json.nodes) models[sex].add(node.name);
      }
    }
    for (const [id, node] of Object.entries(nodes)) {
      // Bài không ghi sex có thể mở trên cả hai mô hình, nhưng phải đủ trên mô hình nam mặc định.
      const model = models[node.sex || 'male'];
      for (const mesh of node.meshes) assert.ok(model.has(mesh), `${id}: mô hình không có "${mesh}"`);
    }
  });

  test('bấm vào bất kỳ bộ phận nào trên mô hình cũng có bài để mở', () => {
    const mapped = new Set(Object.values(nodes).flatMap((n) => n.meshes));
    assert.deepEqual(Object.keys(PART_VI).filter((key) => !mapped.has(key)), []);
  });
});
