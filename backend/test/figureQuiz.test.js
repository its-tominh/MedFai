import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFigureQuiz, figuresNaming, findFigures, maskFigure, planFigureQuestions, readFigurePng, writeFigurePng } from '../figureQuiz.js';
import { validateQuestions } from '../quizRules.js';

const WIDTH = 201;
const HEIGHT = 120;
const label = (name, x, y) => ({ name, boxes: [[x, y, x + 40, y + 10]] });
const figure = (id, caption, names) => ({
  id, book: 'Sách thử', page: 7, number: '1.2', caption,
  labels: names.map((name, i) => label(name, i % 2 ? 150 : 5, 5 + 20 * Math.floor(i / 2))),
});

// Hình toàn màu đen để thấy rõ chỗ đã xoá.
function blackPng() {
  const stride = Math.ceil(WIDTH / 4) + 1;
  return writeFigurePng({ width: WIDTH, height: HEIGHT, raw: Buffer.alloc(stride * HEIGHT) });
}

function levelAt(png, x, y) {
  const { raw, stride } = readFigurePng(png);
  return (raw[y * stride + 1 + (x >> 2)] >> (6 - (x & 3) * 2)) & 3;
}

const shoulder = figure('a', 'Các cơ của hố nách', ['Cơ delta', 'Cơ ngực lớn', 'Cơ tròn bé', 'Cơ tròn lớn', 'Xương đòn', 'Cơ lưng rộng']);
const heart = figure('b', 'Tâm nhĩ trái', ['Van hai lá', 'Tĩnh mạch phổi', 'Lỗ bầu dục', 'Tiểu nhĩ trái']);
const thigh = figure('c', 'Thiết đồ ngang qua giữa đùi', ['Cơ may', 'Cơ thẳng đùi', 'Xương đùi', 'Động mạch đùi', 'Thân xương đùi']);

test('maskFigure xoá tên cần hỏi và tên của đáp án nhiễu, giữ phần còn lại', () => {
  const target = label('Cơ delta', 5, 40);
  const hidden = label('Cơ may', 150, 80);
  const png = maskFigure(blackPng(), target, [hidden]);
  assert.deepEqual([readFigurePng(png).width, readFigurePng(png).height], [WIDTH, HEIGHT]);
  assert.equal(levelAt(png, 160, 85), 3);   // tên nhiễu: trắng
  assert.equal(levelAt(png, 6, 45), 3);     // đầu xa của tên cần hỏi: trắng
  assert.equal(levelAt(png, 45 - 17, 45 - 14), 0);   // vòng tròn dấu "?"
  assert.equal(levelAt(png, 100, 60), 0);   // hình vẽ còn nguyên
  assert.throws(() => maskFigure(Buffer.from('khong phai anh'), target));
});

test('findFigures tìm theo chủ đề có dấu và không dấu', () => {
  const all = [shoulder, heart, thigh];
  assert.deepEqual(findFigures(all, 'Giải phẫu hố nách').map((f) => f.id), ['a']);
  assert.deepEqual(findFigures(all, 'giai phau ho nach').map((f) => f.id), ['a']);
  assert.deepEqual(findFigures(all, 'tâm nhĩ').map((f) => f.id), ['b']);
  assert.deepEqual(findFigures(all, 'Nhóm cơ chi trên').map((f) => f.id), ['a']);
  assert.deepEqual(findFigures(all, 'giai phau chi duoi').map((f) => f.id), ['c']);
  assert.deepEqual(findFigures([{ ...heart, caption: null, context: 'Phổi' }], 'Sinh lý hô hấp').length, 1);
  assert.deepEqual(findFigures(all, 'Dược lý kháng sinh'), []);
  assert.deepEqual(findFigures(all, 'giải phẫu học'), []);
});

test('findFigures không lẫn "gan tay" với gan, bỏ hình khớp nửa chủ đề, lấy hình không chú thích theo tên bài', () => {
  const palm = figure('p', 'Cung động mạch gan tay nông', ['Động mạch trụ']);
  const liver = figure('l', 'Mặt hoành của gan', ['Thùy phải']);
  assert.deepEqual(findFigures([palm, liver], 'gan').map((f) => f.id), ['l']);
  assert.deepEqual(findFigures([palm, liver], 'gan tay').map((f) => f.id), ['p']);
  const ventricle = figure('v', 'Não thất bên', ['Sừng trán']);
  const mediastinum = figure('m', 'Trung thất trên', ['Khí quản']);
  assert.deepEqual(findFigures([ventricle, mediastinum], 'trung thất').map((f) => f.id), ['m']);
  const knee = figure('k', 'Mạng mạch khớp gối', ['Động mạch khoeo']);
  const uncaptioned = { ...figure('n', null, ['Dây chằng bánh chè']), context: 'CHI DƯỚI - KHỚP GỐI' };
  assert.deepEqual(findFigures([uncaptioned, knee], 'khớp gối').map((f) => f.id), ['k', 'n']);
});

test('planFigureQuestions: 4 phương án khác nhau, không lồng nhau, không hỏi trùng tên', () => {
  for (let round = 0; round < 30; round += 1) {
    const plans = planFigureQuestions([shoulder, thigh], 6);
    assert.equal(new Set(plans.map((p) => p.target.name)).size, plans.length);
    for (const { target, options } of plans) {
      assert.equal(new Set(options).size, 4);
      assert.ok(options.includes(target.name));
      assert.ok(!(options.includes('Xương đùi') && options.includes('Thân xương đùi')));
    }
  }
});

test('findFigures hiểu tên khác trong sách và không lấy nhầm cơ quan', () => {
  const fig = (id, caption, names) => ({ id, caption, context: '', labels: names.map((name) => ({ name, boxes: [] })) });
  const all = [
    fig('hong', 'Thiết đồ đứng ngang qua khớp hông', ['Dây chằng chỏm đùi']),
    fig('ham', 'Thiết đồ đứng dọc qua khớp thái dương hàm dưới', ['Chỏm xương hàm dưới']),
    fig('chan', null, ['Xương gót', 'Xương sên']),
    fig('nao', null, ['Thể vú', 'Tuyến yên']),
    fig('nam', null, ['Tinh hoàn', 'Ống dẫn tinh']),
    fig('nu', 'Động mạch tử cung', ['Buồng trứng']),
    fig('chu', null, ['Động mạch chủ bụng']),
    fig('tim', null, ['Động mạch chủ']),
  ];
  const ids = (topic) => findFigures(all, topic).map((f) => f.id);
  assert.deepEqual(ids('Khớp háng'), ['hong']);
  assert.deepEqual(ids('khop hang'), ['hong']);
  assert.deepEqual(ids('Khớp cổ chân'), ['chan']);
  assert.deepEqual(ids('Cơ quan sinh dục nam'), ['nam']);
  assert.deepEqual(ids('Cơ quan sinh dục nữ'), ['nu']);
  assert.deepEqual(ids('Tuyến vú'), []);
  assert.deepEqual(ids('Động mạch chủ và nhánh').sort(), ['chu', 'tim']);
  assert.deepEqual(ids('Động mạch chủ bụng'), ['chu']);
});

test('figuresNaming chọn hình có ghi đúng tên phần vừa hỏi, kèm chỗ ghi tên đó', () => {
  const nerves = { ...figure('n', null, ['Thần kinh giữa', 'Thần kinh trụ', 'Động mạch trụ']), book: 'Giản yếu giải phẫu người', page: 224, context: 'CHI TRÊN' };
  const elbow = figure('e', 'Vùng khuỷu trước', ['Thần kinh giữa', 'Cơ cánh tay', 'Thần kinh quay', 'Cơ sấp tròn']);
  const wrist = figure('w', null, ['Thần kinh giữa', 'Gân cơ gan tay dài']);
  const palm = figure('p', 'Cung động mạch gan tay nông', ['Động mạch trụ']);
  const all = [heart, nerves, elbow, wrist, palm, thigh];
  const ids = (...names) => figuresNaming(all, names).map((f) => f.id);
  // Có chú thích trước, rồi tới hình ít nhãn hơn.
  assert.deepEqual(ids('Thần kinh giữa'), ['e', 'w']);
  // Hỏi hai phần: hình có cả hai đứng đầu.
  const [both] = figuresNaming(all, ['Thần kinh giữa', 'Thần kinh trụ']);
  assert.deepEqual([both.id, both.names, both.boxes], ['n', ['Thần kinh giữa', 'Thần kinh trụ'], [nerves.labels[0].boxes[0], nerves.labels[1].boxes[0]]]);
  assert.deepEqual([both.title, both.pageFrom, both.printed], ['Giản yếu giải phẫu người', 221, true]);
  // Không hình nào có cả hai: mỗi phần một hình.
  assert.deepEqual(ids('Cơ may', 'Van hai lá').sort(), ['b', 'c']);
  assert.deepEqual(figuresNaming(all, ['Cơ gan tay dài']).map((f) => [f.id, f.names, f.marked]), [['w', ['Cơ gan tay dài'], ['Gân cơ gan tay dài']]]);   // tên nằm trong nhãn dài hơn thì ghi đúng nhãn đó
  assert.deepEqual(ids('Gan'), []);                 // "gan tay" không phải lá gan
  assert.deepEqual(ids('Thần kinh ngồi'), []);
});

test('figuresNaming không nhận hình của cấu trúc khác, xếp hình nói đúng về phần được hỏi trước', () => {
  const ids = (figures, name) => figuresNaming(figures, [name]).map((f) => f.id);
  // Tên bài gộp hai khớp: hình khớp gối không phải hình khớp hông.
  const knee = { ...figure('k', null, ['Sụn chêm trong', 'Bao khớp']), context: 'KHỚP HÔNG - ĐỘNG TÁC KHỚP GỐI' };
  const canal = { ...figure('i', null, ['Dây chằng bẹn', 'Thừng tinh']), context: 'ỐNG BẸN' };
  assert.deepEqual(ids([knee, canal], 'Khớp hông'), []);
  assert.deepEqual(ids([knee, canal], 'Ống bẹn'), ['i']);
  const artery = figure('a', 'Động mạch tử cung', ['Động mạch buồng trứng']);
  const uterus = figure('u', null, ['Thân tử cung', 'Cổ tử cung', 'Đáy tử cung']);
  assert.deepEqual(ids([artery, uterus], 'Tử cung'), ['u']);   // hình động mạch kém rõ nên không đi kèm
  assert.deepEqual(ids([artery], 'Tử cung'), ['a']);
  const ducts = figure('d', 'Sơ đồ các ống tiết của gan và tụy', ['Túi mật']);
  const liver = figure('l', 'Mặt hoành của gan', ['Dây chằng liềm']);
  assert.deepEqual(ids([ducts, liver], 'Gan'), ['l', 'd']);
  const crura = figure('c', 'Các cột trụ của cơ hoành', ['Lỗ thực quản']);
  const diaphragm = figure('h', 'Cơ hoành (thiết đồ cắt đứng dọc qua cơ thể)', ['Cơ hoành', 'Gan']);
  assert.deepEqual(ids([crura, diaphragm], 'Cơ hoành'), ['h', 'c']);
  // "Mi mắt" không phải con mắt; hình phôi thai xếp sau và bị bỏ khi đã có hình tốt hơn nhiều.
  const lid = figure('m', 'Mi mắt', ['Kết mạc mi']);
  const eye = figure('y', null, ['Giác mạc', 'Võng mạc', 'Mạch mạc']);
  assert.deepEqual(ids([lid, eye], 'Mắt'), ['y']);
  const embryo = { ...figure('p', null, ['Tâm nhĩ phải', 'Tâm nhĩ trái', 'Tâm thất phải', 'Tâm thất trái']), context: 'PHOI THAI TIM' };
  const chambers = figure('t', null, ['Tâm nhĩ phải', 'Tâm thất phải']);
  assert.deepEqual(ids([embryo, chambers], 'Tim'), ['t']);
  assert.deepEqual(ids([embryo], 'Tim'), ['p']);
  // Có cùng nhãn thì hình không nói tới cấu trúc khác đứng trước.
  const phrenic = figure('n', 'Thần kinh hoành trái', ['Thần kinh lang thang', 'Cung động mạch chủ']);
  const vagus = figure('v', null, ['Thần kinh lang thang', 'Khí quản', 'Thực quản']);
  const slice = figure('s', 'Thiết đồ ngang qua đốt sống cổ C7', ['Thực quản']);
  assert.deepEqual(ids([phrenic, vagus], 'Thần kinh lang thang'), ['v', 'n']);
  const both = figure('q', null, ['Thần kinh lang thang phải', 'Thần kinh lang thang trái']);
  assert.deepEqual(figuresNaming([vagus, both], ['Thần kinh lang thang']).map((f) => [f.id, f.marked.length]), [['q', 2], ['v', 1]]);
  assert.deepEqual(ids([slice, vagus], 'Thực quản'), ['v', 's']);
  // Tên đề mục ghép nhiều bài: "Vòi tử cung" đứng trước không che mất "Tử cung" ở đề mục sau.
  const tube = { ...figure('b', null, ['Đáy tử cung', 'Bóng vòi']), context: 'VÒI TỬ CUNG - CÁC PHẦN' };
  const womb = { ...figure('w', null, ['Tử cung', 'Âm đạo']), context: 'VÒI TỬ CUNG - TỬ CUNG' };
  assert.deepEqual(ids([tube, womb], 'Tử cung'), ['w']);
  const lung = figure('f', 'Động mạch của phổi', ['Phế quản']);
  assert.deepEqual(ids([lung], 'Động mạch phổi'), ['f']);
});

test('figuresNaming hiểu tên sách gọi khác, tên bệnh, và bỏ hình in sai', () => {
  const pick = (figures, name) => figuresNaming(figures, [name]).map((f) => [f.id, f.names, f.marked]);
  const valve = figure('v', 'Tâm thất trái', ['Van nhĩ thất trái']);
  assert.deepEqual(pick([valve], 'Van hai lá'), [['v', ['Van hai lá'], ['Van nhĩ thất trái']]]);
  const scapula = { ...figure('s', null, ['Cổ xương vai', 'Gai vai']), context: 'XƯƠNG VAI - CÁC BỜ' };
  const neck = figure('n', 'Các cơ cổ trước bên', ['Xương vai']);
  assert.deepEqual(pick([neck, scapula], 'Xương bả vai').map(([id]) => id), ['s', 'n']);
  const caecum = figure('c', null, ['Manh tràng và ruột thừa']);
  assert.deepEqual(pick([caecum], 'viêm ruột thừa'), [['c', ['Ruột thừa'], ['Manh tràng và ruột thừa']]]);
  assert.deepEqual(pick([caecum, valve], 'đau bụng'), []);
  assert.deepEqual(pick([caecum, valve], '???'), []);
  // Hình không ghi đúng tên được hỏi thì nhận ra qua các mốc trên đó.
  const wrist = figure('w', null, ['Thần kinh giữa', 'Cơ gan tay dài', 'Xương đậu']);
  const elbow = figure('e', 'Vùng khuỷu trước (lớp sâu)', ['Thần kinh giữa', 'Thần kinh quay']);
  assert.deepEqual(pick([elbow, wrist], 'hội chứng ống cổ tay')[0], ['w', ['Ống cổ tay'], ['Thần kinh giữa', 'Cơ gan tay dài', 'Xương đậu']]);
  const lens = figure('m', null, ['Giác mạc', 'Thấu kính', 'Thể thủy tinh']);
  assert.deepEqual(pick([lens], 'đục thủy tinh thể').map(([, , marked]) => marked), [['Thấu kính']]);
  const canal = figure('b', 'Ống bẹn (thành trước)', ['Dây chằng bẹn', 'Lỗ bẹn nông']);
  assert.deepEqual(pick([caecum, canal], 'thoát vị bẹn'), [['b', ['Ống bẹn'], ['Lỗ bẹn nông']]]);
  const cuff = figure('x', null, ['Cơ trên gai', 'Cơ tròn bé', 'Cơ dưới gai', 'Cơ dưới vai']);
  const shoulder = figure('k', 'Thiết đồ đứng ngang qua khớp vai', ['Bao khớp']);
  assert.deepEqual(pick([shoulder, cuff], 'rách chóp xoay').map(([id]) => id), ['x']);
  // "Xoang tĩnh mạch vành" không phải động mạch vành nên không khoanh.
  const coronary = figure('h', 'Mạch vành của tim (nhìn phía sau)', ['Động mạch vành phải', 'Xoang tĩnh mạch vành']);
  assert.deepEqual(pick([coronary], 'nhồi máu cơ tim'), [['h', ['Động mạch vành'], ['Động mạch vành phải']]]);
  // Hình người soát đã chọn đứng trước hình có cùng nhãn.
  const other = figure('o', null, ['Thực quản']);
  const chosen = { ...figure('z', null, ['Thực quản', 'Khí quản']), book: 'Bài giảng Giải phẫu học, Tập 2', page: 97 };
  assert.deepEqual(pick([other, chosen], 'Thực quản').map(([id]) => id), ['z', 'o']);
  const misprinted = { ...figure('g', 'Mặt hoành của gan', ['Thùy trái', 'Thùy phải']), book: 'Giản yếu giải phẫu người', number: '7.21' };
  assert.deepEqual(pick([misprinted], 'Gan'), []);
  assert.deepEqual(findFigures([misprinted], 'Gan'), []);
});

test('buildFigureQuiz trả câu hỏi hợp lệ, chỉ nạp ảnh của hình được chọn', async () => {
  const load = async (ids) => {
    assert.deepEqual(ids, ['a']);
    return new Map([['a', blackPng()]]);
  };
  const { questions, warnings, sources } = await buildFigureQuiz([shoulder, heart, thigh], 'hố nách', 5, load);
  const checked = validateQuestions(questions, { count: 5 });
  assert.equal(checked.length, 5);
  assert.deepEqual(sources, ['Sách thử']);
  assert.match(warnings.at(-1), /đối chiếu/);
  for (const q of checked) {
    assert.match(q.imageUrl, /^data:image\/png;base64,/);
    assert.ok(q.explanation.includes(q.options[q.correctIndex]));
    assert.ok(!q.question.includes(q.options[q.correctIndex]));
    assert.deepEqual(q.sources, ['Sách thử (trang PDF 7)']);
  }
});

test('buildFigureQuiz báo lỗi rõ khi kho trống hoặc chủ đề không có hình', async () => {
  const load = async () => new Map();
  await assert.rejects(buildFigureQuiz([], 'tim', 5, load), { status: 503 });
  await assert.rejects(buildFigureQuiz([heart], 'xương đùi', 5, load), { status: 404 });
});
