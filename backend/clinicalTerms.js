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
];

const CRANIAL_NERVES = ['khứu giác', 'thị giác', 'vận nhãn', 'ròng rọc', 'sinh ba', 'vận nhãn ngoài', 'mặt', 'tiền đình ốc tai',
  'thiệt hầu', 'lang thang', 'phụ', 'hạ thiệt'];
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];
const CRANIAL_RE = /(?<![\p{L}\d])(?:dây|thần kinh)(?: thần kinh)?(?: sọ)?(?: não)?(?: số)? (\d{1,2}|[ivx]{1,4})(?![\p{L}\d])/gu;

// Từ chỉ tổn thương hoặc triệu chứng đứng cạnh tên cấu trúc: "Liệt dây thần kinh quay" cần đoạn sách về thần kinh quay.
const INJURY_RE = /(?<!\p{L})(?:hội chứng|dấu hiệu|triệu chứng|tổn thương|chấn thương|chèn ép|liệt|gãy|đứt|rách|trật|vỡ|hẹp|hở|tắc|đau|dây(?= thần kinh))(?!\p{L})/gu;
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
