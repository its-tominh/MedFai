// Nối cách gọi hiện nay và tên bệnh, dấu hiệu lâm sàng với từ mà giáo trình giải phẫu dùng, cho phần tìm theo từ khoá.
// Ví dụ sách viết "tủy gai", "khớp hông", "van nhĩ thất trái", còn người học gõ "tủy sống", "khớp háng", "van hai lá".
// Hàm thuần. Chỉ thêm truy vấn để TÌM đoạn sách, không đổi chủ đề gửi cho AI.

const SAME_MEANING = [
  ['tủy sống', 'tủy gai'],
  ['khớp háng', 'khớp hông'],
  ['van hai lá', 'van nhĩ thất trái'],
  ['van ba lá', 'van nhĩ thất phải'],
  ['thần kinh tọa', 'thần kinh ngồi'],
  ['thần kinh hông to', 'thần kinh ngồi'],
  ['đĩa đệm', 'đĩa gian đốt sống'],
  ['hố khoeo', 'hố kheo'],
  ['động mạch khoeo', 'động mạch kheo'],
  ['tĩnh mạch khoeo', 'tĩnh mạch kheo'],
  ['xương bả vai', 'xương vai'],
  ['khớp cổ tay', 'khớp quay cổ tay'],
  ['đám rối cánh tay', 'đám rối thần kinh cánh tay'],
  ['đám rối thắt lưng', 'đám rối thần kinh thắt lưng'],
  ['đại tràng', 'kết tràng'],
  ['ruột non', 'hỗng tràng hồi tràng'],
  ['lá lách', 'lách'],
  ['vòi trứng', 'vòi tử cung'],
  ['ống dẫn trứng', 'vòi tử cung'],
  ['cầu thận', 'tiểu thể thận'],
  ['hành tủy', 'hành não'],
  ['hội âm', 'đáy chậu'],
  ['sàn chậu', 'hoành chậu hông'],
  ['góc sườn hoành', 'ngách sườn hoành'],
  ['túi cùng douglas', 'túi cùng trực tràng tử cung'],
  ['màng tim', 'màng ngoài tim'],
  ['thủy tinh thể', 'thấu kính'],
  ['động mạch vành', 'mạch vành của tim'],
  ['bó his', 'bó nhĩ thất'],
  ['nút xoang', 'nút xoang nhĩ'],
  ['cơ delta', 'cơ đenta'],
  ['garô', 'garo'],
  ['ga rô', 'garo'],
  ['thần kinh phế vị', 'thần kinh lang thang'],
  ['dây phế vị', 'thần kinh lang thang'],
  ['thần kinh tam thoa', 'thần kinh sinh ba'],
  ['dây tam thoa', 'thần kinh sinh ba'],
  ['thần kinh lưỡi hầu', 'thần kinh thiệt hầu'],
  ['thần kinh vận nhãn chung', 'thần kinh vận nhãn'],
  ['thần kinh hông khoeo ngoài', 'thần kinh mác chung'],
  ['thần kinh hông khoeo trong', 'thần kinh chày'],
  ['gân achilles', 'gân gót'],
  ['gân achille', 'gân gót'],
  ['gân asin', 'gân gót'],
  ['liên sườn', 'gian sườn'],
  ['liên cốt', 'gian cốt'],
  ['liên đốt sống', 'gian đốt sống'],
  ['liên thất', 'gian thất'],
  ['liên nhĩ', 'gian nhĩ'],
  ['lỗ liên hợp', 'lỗ gian đốt sống'],
  ['hạch nền', 'nhân nền'],
  ['nephron', 'tiểu thể thận'],
  ['màng bụng', 'phúc mạc'],
  ['khoang bụng', 'ổ bụng'],
  ['khoang phúc mạc', 'ổ phúc mạc'],
  ['khoang màng phổi', 'ổ màng phổi'],
  ['khoang miệng', 'ổ miệng'],
  ['khoang mũi', 'ổ mũi'],
  ['hốc mũi', 'ổ mũi'],
  ['hốc mắt', 'ổ mắt'],
  ['hố mắt', 'ổ mắt'],
  ['vòm miệng', 'khẩu cái'],
  ['vòm họng', 'mũi hầu'],
  ['họng', 'hầu'],
  ['nướu', 'lợi'],
  ['xương quai xanh', 'xương đòn'],
  ['xương cánh chậu', 'xương chậu'],
  ['cơ xô', 'cơ lưng rộng'],
  ['cơ khoeo', 'cơ kheo'],
  ['cơ mông trung', 'cơ mông nhỡ'],
  ['thượng thiệt', 'nắp thanh môn'],
  ['vùng dưới đồi', 'hạ đồi'],
  ['rãnh rolando', 'rãnh trung tâm'],
  ['thể thủy tinh', 'thấu kính'],
  ['vòi nhĩ', 'vòi tai'],
  ['vòi eustache', 'vòi tai'],
  ['ống wirsung', 'ống tụy chính'],
  ['bóng vater', 'bóng gan tụy'],
  ['cơ vòng oddi', 'cơ vòng bóng gan tụy'],
  ['rốn gan', 'cửa gan'],
  ['tiền liệt tuyến', 'tuyến tiền liệt'],
  ['nhiếp hộ tuyến', 'tuyến tiền liệt'],
  ['xoang vành', 'xoang tĩnh mạch vành'],
  ['động mạch hạ vị', 'động mạch chậu trong'],
  ['đa giác willis', 'vòng động mạch não'],
  ['tĩnh mạch azygos', 'tĩnh mạch đơn'],
  ['hiển trong', 'hiển lớn'],
  ['hiển ngoài', 'hiển bé'],
  ['hiển nhỏ', 'hiển bé'],
  ['hạch lympho', 'hạch bạch huyết'],
  ['hệ lympho', 'hệ bạch huyết'],
  ['amidan', 'hạnh nhân khẩu cái'],
  ['a mi đan', 'hạnh nhân khẩu cái'],
  ['cung đùi', 'dây chằng bẹn'],
  ['tam giác scarpa', 'tam giác đùi'],
  ['thần kinh mũ', 'thần kinh nách'],
  ['phó giao cảm', 'đối giao cảm'],
  ['màng nuôi', 'màng mềm'],
  ['van tổ chim', 'van bán nguyệt'],
  ['biểu bì', 'thượng bì'],
  ['ngạt nước', 'đuối nước'],
];

// Bệnh, tổn thương hoặc dấu hiệu -> cấu trúc giải phẫu làm nền cho chủ đề đó.
const CLINICAL = [
  ['hội chứng ống cổ tay', ['ống cổ tay', 'thần kinh giữa']],
  ['bàn tay rủ', ['thần kinh quay']],
  ['bàn tay vuốt trụ', ['thần kinh trụ']],
  ['vuốt trụ', ['thần kinh trụ']],
  ['bàn tay khỉ', ['thần kinh giữa']],
  ['bàn chân rủ', ['thần kinh mác chung', 'thần kinh mác sâu']],
  ['bàn chân rơi', ['thần kinh mác chung', 'thần kinh mác sâu']],
  ['nhồi máu cơ tim', ['động mạch vành']],
  ['bệnh mạch vành', ['động mạch vành']],
  ['đau thắt ngực', ['động mạch vành']],
  ['thông liên thất', ['vách gian thất']],
  ['thông liên nhĩ', ['vách gian nhĩ', 'lỗ bầu dục']],
  ['tăng áp lực tĩnh mạch cửa', ['tĩnh mạch cửa']],
  ['tăng áp tĩnh mạch cửa', ['tĩnh mạch cửa']],
  ['tắc mật', ['ống mật chủ', 'ống gan chung']],
  ['sỏi mật', ['ống mật chủ', 'túi mật']],
  ['sỏi ống mật', ['ống mật chủ']],
  ['chảy máu cam', ['động mạch bướm khẩu cái', 'niêm mạc mũi']],
  ['chảy máu mũi', ['động mạch bướm khẩu cái', 'niêm mạc mũi']],
  ['bệnh trĩ', ['ống hậu môn', 'tĩnh mạch trực tràng']],
  ['suy tĩnh mạch', ['tĩnh mạch hiển']],
  ['giãn tĩnh mạch chi dưới', ['tĩnh mạch hiển']],
  ['chọc dò tủy sống', ['khoang dưới nhện', 'tủy gai']],
  ['chọc dò thắt lưng', ['khoang dưới nhện', 'tủy gai']],
  ['chọc dò màng phổi', ['ngách sườn hoành', 'khoảng gian sườn']],
  ['thoát vị đĩa đệm', ['đĩa gian đốt sống']],
  ['chóp xoay', ['cơ trên gai', 'cơ dưới gai', 'khớp vai']],
  ['liệt mặt', ['thần kinh mặt']],
  ['liệt bell', ['thần kinh mặt']],
  ['viêm tai giữa', ['hòm nhĩ', 'tai giữa']],
  ['đột quỵ', ['động mạch não giữa']],
  ['tai biến mạch máu não', ['động mạch não giữa']],
  ['tụ máu ngoài màng cứng', ['động mạch màng não giữa']],
  ['ngừng tuần hoàn', ['hồi sinh tim phổi', 'ép tim']],
  ['ngừng tim', ['hồi sinh tim phổi', 'ép tim']],
  ['cpr', ['hồi sinh tim phổi', 'ép tim']],
  ['hóc dị vật', ['dị vật đường thở']],
  ['heimlich', ['dị vật đường thở']],
  ['thoát vị bẹn', ['ống bẹn']],
  ['thoát vị đùi', ['tam giác đùi', 'dây chằng bẹn']],
  ['thoát vị hoành', ['cơ hoành', 'lỗ thực quản']],
  ['trào ngược dạ dày', ['tâm vị', 'thực quản']],
  ['lác mắt', ['các cơ nhãn cầu', 'thần kinh vận nhãn']],
  ['tăng nhãn áp', ['thủy dịch', 'tiền phòng']],
  ['glôcôm', ['thủy dịch', 'tiền phòng']],
  ['glaucoma', ['thủy dịch', 'tiền phòng']],
  ['mất khứu giác', ['thần kinh khứu giác']],
  ['khàn tiếng', ['thần kinh quặt ngược', 'nếp thanh âm']],
  ['viêm xoang', ['xoang cạnh mũi', 'xoang hàm trên']],
  ['bướu cổ', ['tuyến giáp']],
  ['parkinson', ['chất đen', 'nhân nền']],
  ['liệt nửa người', ['bó tháp', 'vỏ não vận động']],
  ['chùm đuôi ngựa', ['đuôi ngựa']],
  ['não úng thủy', ['dịch não tủy', 'não thất']],
  ['khoang cẳng chân', ['vùng cẳng chân trước', 'vùng cẳng chân sau']],
  ['hạch nách', ['hạch bạch huyết nách']],
  ['xuất huyết dưới nhện', ['khoang dưới nhện']],
  ['gây tê tủy sống', ['khoang dưới nhện', 'tủy gai']],
  ['tiêm tĩnh mạch', ['tĩnh mạch đầu', 'tĩnh mạch nền']],
  ['thông tiểu', ['niệu đạo nam', 'niệu đạo nữ']],
  ['nội khí quản', ['thanh môn', 'nắp thanh môn']],
  ['tiếng tim', ['van nhĩ thất', 'van động mạch chủ']],
  ['mổ đẻ', ['thân tử cung', 'cổ tử cung']],
  ['mổ lấy thai', ['thân tử cung', 'cổ tử cung']],
  ['sặc', ['dị vật đường thở']],
  ['sụp mi', ['cơ nâng mi trên', 'thần kinh vận nhãn']],
  ['méo miệng', ['thần kinh mặt']],
  ['gân kheo', ['cơ bán gân', 'cơ bán màng']],
  ['sinh dục ngoài của nữ', ['âm hộ', 'môi lớn']],
  ['sinh dục ngoài nữ', ['âm hộ', 'môi lớn']],
  ['sinh dục ngoài của nam', ['dương vật', 'bìu']],
  ['sinh dục ngoài nam', ['dương vật', 'bìu']],
  // Tên gọi chung mà sách mô tả bằng tên từng phần
  ['buồng tim', ['tâm thất', 'tâm nhĩ']],
  ['van tim', ['van nhĩ thất', 'van động mạch chủ']],
  ['cơ chi trên', ['các cơ vùng cánh tay trước', 'các cơ cẳng tay']],
  ['cơ chi dưới', ['các cơ vùng đùi trước', 'các cơ cẳng chân']],
  ['mạch máu chi trên', ['động mạch nách', 'động mạch cánh tay']],
  ['mạch máu chi dưới', ['động mạch đùi', 'động mạch kheo']],
  ['mạch máu ổ bụng', ['động mạch thân tạng', 'động mạch mạc treo tràng trên']],
  ['đường mật', ['ống mật chủ', 'túi mật']],
  ['thân não', ['hành não', 'cầu não', 'trung não']],
  ['tai giữa', ['hòm nhĩ']],
  ['tai trong', ['mê đạo xương', 'ốc tai']],
  ['nuôi não', ['động mạch cảnh trong', 'vòng động mạch não']],
  ['mạch não', ['động mạch cảnh trong', 'vòng động mạch não']],
  ['đường dẫn truyền thị giác', ['thần kinh thị giác', 'giao thị']],
  ['tĩnh mạch nông chi trên', ['tĩnh mạch đầu', 'tĩnh mạch nền']],
  ['tĩnh mạch nông của chi trên', ['tĩnh mạch đầu', 'tĩnh mạch nền']],
  ['vòng bạch huyết', ['hạnh nhân khẩu cái', 'hạnh nhân hầu']],
  ['dạng cánh tay', ['cơ đenta', 'cơ trên gai']],
  ['gấp cẳng tay', ['cơ nhị đầu cánh tay', 'cơ cánh tay']],
  ['cơ vận nhãn', ['các cơ nhãn cầu', 'cơ thẳng cơ chéo']],
];

// Chủ đề chỉ có đúng tên cơ quan: chữ đó gặp ở khắp sách ("tim" trong bài hồi sinh tim phổi), nên tìm bằng tên các phần của nó.
// Chỉ dùng khi cả chủ đề (hoặc cả vế) trùng khớp, "nhồi máu cơ tim" không bị ảnh hưởng.
const WHOLE_TOPIC = new Map([
  ['tim', ['tâm nhĩ tâm thất', 'đáy tim', 'vách gian thất']],
  ['phổi', ['đỉnh phổi', 'rốn phổi', 'thùy phổi']],
  ['thận', ['bể thận đài thận', 'mạc thận', 'động mạch thận']],
  ['da', ['lớp thượng bì', 'lớp bì', 'tổ chức dưới da']],
  ['lớp bề mặt', ['lớp thượng bì', 'lớp bì', 'tổ chức dưới da']],
  ['tuyến da', ['tuyến mồ hôi', 'tuyến bã']],
  ['hô hấp', ['khí quản phế quản', 'rốn phổi', 'thanh quản']],
  ['động mạch chủ', ['động mạch chủ ngực', 'động mạch chủ bụng', 'cung động mạch chủ']],
  ['tĩnh mạch chủ', ['tĩnh mạch chủ trên', 'tĩnh mạch chủ dưới']],
  ['mạch máu phổi', ['động mạch phổi', 'tĩnh mạch phổi']],
  ['động mạch cảnh', ['động mạch cảnh chung', 'động mạch cảnh ngoài', 'động mạch cảnh trong']],
  ['tư thế', ['mặt phẳng đứng dọc', 'mặt phẳng nằm ngang']],
  ['mặt phẳng', ['mặt phẳng đứng dọc', 'mặt phẳng nằm ngang', 'mặt phẳng đứng ngang']],
  ['tuyến vú', ['quầng vú', 'đầu vú', 'tuyến sữa']],
  ['mắt', ['nhãn cầu', 'võng mạc', 'cơ nhãn cầu']],
  ['khuỷu tay', ['khớp khuỷu', 'rãnh nhị đầu', 'mỏm khuỷu']],
  ['não', ['bán cầu đại não', 'gian não', 'trám não']],
  // Hệ cơ quan: chữ "hệ" đã được bỏ khi so khớp
  ['thần kinh', ['hệ thần kinh trung ương', 'hệ thần kinh ngoại biên', 'hệ thần kinh tự chủ']],
  ['tim mạch', ['vòng tuần hoàn', 'hệ tuần hoàn', 'tâm nhĩ tâm thất']],
  ['cơ', ['mô cơ', 'hệ thống cơ', 'cơ vân']],
  ['xương', ['bộ xương', 'cốt hóa', 'màng xương']],
  ['xương khớp', ['bộ xương', 'cốt hóa', 'khớp hoạt dịch']],
  ['cơ xương khớp', ['mô cơ', 'bộ xương', 'khớp hoạt dịch']],
]);

const CRANIAL_NERVES = ['khứu giác', 'thị giác', 'vận nhãn', 'ròng rọc', 'sinh ba', 'vận nhãn ngoài', 'mặt', 'tiền đình ốc tai',
  'thiệt hầu', 'lang thang', 'phụ', 'hạ thiệt'];
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];
const CRANIAL_RE = /(?<![\p{L}\d])(?:dây|thần kinh)(?: thần kinh)?(?: sọ)?(?: não)?(?: số)? (\d{1,2}|[ivx]{1,4})(?![\p{L}\d])/gu;

// Từ chỉ tổn thương, triệu chứng hoặc thủ thuật đứng cạnh tên cấu trúc: "Liệt dây thần kinh quay" cần đoạn sách về thần kinh quay.
const INJURY_RE = /(?<!\p{L})(?:hội chứng|dấu hiệu|triệu chứng|tổn thương|chấn thương|chèn ép|(?<!tiền )liệt|gãy|đứt|rách|trật|vỡ|thủng|xoắn|phình|đục|bong(?! gân)|hoại tử|polyp|khối u|sỏi|dẫn lưu|nội soi|phẫu thuật|mở thông|(?<!lát )cắt(?! ngang| lớp| dọc)|hẹp|hở|tắc|đau|dây(?= thần kinh))(?!\p{L})/gu;
const MIN_STRUCTURE_WORDS = 2;   // "Vỡ gan" còn một từ quá mơ hồ

// Bộ gõ mới đặt dấu ở nguyên âm sau ("tuỷ", "hoá", "toạ"), sách đặt ở nguyên âm trước.
const TONE_PLACES = [['oà', 'òa'], ['oá', 'óa'], ['oả', 'ỏa'], ['oã', 'õa'], ['oạ', 'ọa'], ['uỳ', 'ùy'], ['uý', 'úy'], ['uỷ', 'ủy'], ['uỹ', 'ũy'], ['uỵ', 'ụy']];
function oldToneMarks(text) {
  return text.replace(/[\p{L}]+/gu, (word) => {
    if (word.startsWith('qu')) return word;   // "quý", "quỳ" vốn đã đúng
    const pair = TONE_PLACES.find(([modern]) => word.endsWith(modern));
    return pair ? word.slice(0, -2) + pair[1] : word;
  });
}

const holds = (text, term) => ` ${text} `.includes(` ${term} `);

// Trả về các truy vấn thêm, truy vấn sát cấu trúc nhất đứng trước. Không có gì để thêm thì trả về mảng rỗng.
export function relatedQueries(topic) {
  const original = String(topic ?? '').normalize('NFC').toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim();
  const text = oldToneMarks(original);
  const found = [];
  for (const [term, structures] of CLINICAL) if (holds(text, term)) found.push(...structures);

  found.push(...(WHOLE_TOPIC.get(text.replace(PART_HEAD_RE, '').replace(/ giải phẫu$/u, '')) || []));

  let named = text.replace(CRANIAL_RE, (whole, number) => {
    const index = /\d/.test(number) ? Number(number) - 1 : ROMAN.indexOf(number);
    return CRANIAL_NERVES[index] ? `thần kinh ${CRANIAL_NERVES[index]}` : whole;
  });
  for (const [modern, inBook] of SAME_MEANING) {
    if (holds(named, modern) && !holds(named, inBook)) named = ` ${named} `.replace(` ${modern} `, ` ${inBook} `).trim();
  }
  const structure = named.replace(INJURY_RE, ' ').replace(/\s+/g, ' ').trim();
  if (structure !== named && structure.split(' ').length >= MIN_STRUCTURE_WORDS) found.push(structure);
  if (named !== original) found.push(named);
  return [...new Set(found)].filter((query) => query !== original);
}

const REGION_RE = /(?<!\p{L})(chi trên|chi dưới|ổ bụng|lồng ngực|đầu mặt cổ|chậu hông)$/u;
// Từ chỉ dạng nội dung hoặc từ gom nhóm đứng đầu một vế, không giúp tìm đoạn.
const PART_HEAD_RE = /^(?:(?:và|về|các|những|giải phẫu|sinh lý|cấu tạo|đặc điểm|chức năng|hình thể|đường đi|cơ quan|hệ|của|cơ bản)(?!\p{L})\s*)+/u;
// Từ một tiếng đứng riêng thường quá mơ hồ ("cổ", "ngực"); chỉ giữ tên cơ quan.
export const ONE_WORD_ORGANS = new Set(['tim', 'phổi', 'gan', 'thận', 'tụy', 'lách', 'hầu', 'lưỡi', 'mắt', 'tai', 'da']);
// Vế chỉ nêu vùng rộng hoặc gom chung, tìm riêng thì ra đoạn lạc ("đầu cổ" ra đầu và cổ của xương sườn).
const VAGUE_PARTS = new Set(['đầu cổ', 'đầu mặt cổ', 'động mạch lớn', 'tĩnh mạch lớn', 'mạch máu lớn']);
const MAX_PARTS = 5;

// "Giải phẫu xương, khớp gối và các nhóm cơ chi dưới" -> ["xương chi dưới", "khớp gối", "nhóm cơ chi dưới"].
// Tìm cả chủ đề một lần thì đoạn nhắc lướt mọi ý thắng đoạn nói kỹ từng ý, nên mỗi vế được tìm riêng.
export function topicParts(topic) {
  const text = oldToneMarks(String(topic ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim());
  const raw = text.split(/[,;:+/&]|\s-\s|(?<!\p{L})và(?!\p{L})/u).map((part) => part.replace(/[^\p{L}\d ]+/gu, ' ').trim().replace(PART_HEAD_RE, '').trim()).filter(Boolean);
  if (raw.length < 2) return [];
  const region = raw.at(-1).match(REGION_RE)?.[1];
  const parts = raw.map((part) => {
    const isShort = part.split(' ').length === 1;
    return region && isShort && !ONE_WORD_ORGANS.has(part) ? `${part} ${region}` : part;
  }).filter((part) => part.includes(' ') || ONE_WORD_ORGANS.has(part)).filter((part) => !VAGUE_PARTS.has(part));
  return [...new Set(parts)].slice(0, MAX_PARTS);
}
