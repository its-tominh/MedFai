// Sửa lỗi nhận dạng chữ hay gặp trong sách y scan: chữ sai vẫn là tiếng Việt đọc được ("thân kinh", "tỉnh mạch"),
// nên chỉ sửa khi cả cụm từ chắc chắn sai trong sách y. Cụm nào còn có nghĩa khác thì không đưa vào bảng.
// Mỗi dòng: cụm đúng, rồi các cụm sai; "a/b" trong cụm sai là hai cách đọc nhầm của cùng một chữ.
const TABLE = `
thần kinh: thân/thận/thẩn/thấn kinh, thần/thân/thận kính, thân/thần/thận binh
và: uò, uà, uùò, uùà
tim: tỉm
dây thần kinh: đây/dãy/đáy thần kinh
dây chằng: dây/đây chẳng, đây chằng, dây/đây chăng
tĩnh mạch: tỉnh/tình/tính/tinh/tỉnk mạch
tinh hoàn: tỉnh/tính/tình/tĩnh hoàn
tinh trùng: tỉnh/tính/tình trùng
thừng tinh: thừng tỉnh/tính/tình/tĩnh
dẫn tinh: dẫn tỉnh/tính/tình/tĩnh
túi tinh: túi tỉnh/tính/tình/tĩnh
mào tinh: mào tỉnh/tính/tình/tĩnh
ống phóng tinh: ống phóng tỉnh/tính/tình/tĩnh
xuất tinh: xuất tỉnh/tĩnh
tinh dịch: tỉnh/tĩnh dịch
phúc tinh mạc: phúc tỉnh/tính/tình/tĩnh mạc
buồng trứng: buông/buổng/buống trứng
tuyến tiền liệt: tuyến tiển/tiên/tiễn/tiến liệt
tiền liệt tuyến: tiển/tiên/tiễn/tiến liệt tuyến
tiền đình: tiển/tiên/tiễn/tiến đình
cảm giác: cẩm/cẳm/cầm giác
giao cảm: giao cẩm/cẳm/cầm
nhận cảm: nhận cẩm
phối cảm: phối cẩm/cẳm
vận động: uận/uân/vân động
thanh quản: thanh quần/quân/quẩn
khí quản: khí quần/quân/quẩn
phế quản: phế quần/quân/quẩn
thực quản: thực quần/quân/quẩn
niệu quản: niệu quần/quân/quẩn
bán cầu: bán câu/cẩu
lồi cầu: lồi câu/cẩu, lỗi/lổi/lôi cầu/câu, lời cầu
cầu thận: câu/cẩu thận
đồi thị: đôi/đổi thị
tiểu não: tiêu não
thái dương: thái đương
thắt lưng: thất lưng
dạ dày: đạ dày/dầy, dạ dầy
tá tràng: tả/tá tròng, tả tràng
kết tràng: kết tròng
mạc treo: mạc trèo
treo tràng: treo tròng
tổn thương thần kinh: tổn thương thân/thận kinh
tuyến thượng thận: tuyến thương thận/thân/thần, tuyến thượng thân/thần
bám tận: bám tộn/tân
diện khớp: điện/diện khóp, điện khớp
mặt khớp: mặt khóp
bao khớp: bao khóp
ổ khớp: ổ khóp
chỏm xương: chồm/chổm xương
mỏm ngang: mồm ngang
mỏm trâm: mồm trâm
mỏm gai: mồm gai
mỏm cùng: mồm cùng
mỏm quạ: mồm quạ
mỏm khuỷu: mồm khuỷu
mỏm vẹt: mồm vẹt
mỏm chũm: mồm/mỏm chữm, mồm chũm
mỏm trên: mồm trên
mỏm khớp: mồm khớp/khóp
mỏm tim: mồm tim/tìm, mỏm tìm
xương chũm: xương chữm
đòn chũm: đòn chữm
nền sọ: nên sọ
nền xương đốt: nên xương đốt
nền xương chẩm: nên xương chẩm
nền xương bàn đạp: nên xương bàn đạp
lồng ngực: lổng/lông/lống ngực
chi tiết: chỉ tiết
chi phối: chỉ phối
chi trên: chỉ trên
chi dưới: chỉ dưới/đưới, chi đưới
động mạch cảnh ngoài: động mạch cánh/cạnh ngoài
động mạch cảnh trong: động mạch cánh/cạnh trong
động mạch cảnh chung: động mạch cánh/cạnh chung
động mạch cảnh gốc: động mạch cánh/cạnh gốc
tĩnh mạch cảnh trong: tĩnh/tỉnh mạch cánh/cạnh trong
tĩnh mạch cảnh ngoài: tĩnh/tỉnh mạch cánh/cạnh ngoài
cơ tim: cơ tìm
van tim: van tìm
hệ tim: hệ tìm
quả tim: quả tìm
buồng tim: buồng/buông tìm
màng tim: màng tìm
màng ngoài tim: màng ngoài tìm
đỉnh tim: đỉnh tìm
đáy tim: đáy tìm
của tim: của tìm
tuần hoàn: tuân/tuẩn hoàn
niêm mạc: niềm/niệm/niểm mạc
bạch huyết: bach/bạeh huyết
cột sống: cột sông/sổng
hố nách: hố nánh
sơ đồ: sơ đô/đổ/dồ
thiết đồ: thiết đô/đổ/dồ
đứng dọc: đúng dọc
dọc theo: đọc theo
thành phần: thành phân/phẩn
phần trên: phân/phẩn trên
phần dưới: phân/phẩn dưới/đưới
đầu trên: đâu/đẩu trên
đầu dưới: đâu/đẩu dưới/đưới
đại não: đại năo
phôi thai: phôi thơi
cơ dép: cơ đép
cơ bụng: cơ hụng
liên quan: liên quơn
ý thức: ý thúc
đối với: đối uới
đặt xương: đật xương
sau: sơu
vùng: uùng
và: uà
với: uới
vật: uật
vòng: uòng
dưới: đưới
khớp: khóp
trực tràng: trục/trúc tràng, trực tròng
buồng trứng: buồng/buông trúng
dây chằng: đáy/dây chàng, đáy chằng
xương ức: xương úc
xương trụ: xương tru
xương móng: xương mồng
xương thuyền: xương thuyển
âm đạo: am đạo
nguyên ủy: nguyên úy
thân tử cung: thân tứ cung
phần tử cung: phần tứ cung
của tử cung: của tử củng
ngón cái: ngón cải
cẳng tay: cảng tay
cẳng chân: cảng chân
nhãn cầu: nhãn câu
hai đầu: hai đâu
bắt đầu: bắt đâu, bất đầu
đầu tiên: đâu tiên
màng phổi: màng phối
màng cứng: màng cúng
tĩnh mạch tim: tĩnh/tỉnh/fĩnh/ứnh mạch tỉm
của tim: của tỉm
cơ tim: cơ tỉm
mạch chủ: mạch chú
đám rối: đám rồi
đồi thị: đối/đải thị
điều hòa: điểu hòa
đàn hồi: đàn hổi
dinh dưỡng: đinh dưỡng
xảy ra: xẩy/xây ra
áp sát: ấp sát
tạo thành: tổa thành
chức năng: chúc năng
chui qua: chưi qua
ngang qua: ngang quo
chiều dài: chiểu dài
gọi là: gọi lạ
mỏm ngang: mỗm/mổm ngang
mỏm trâm: mỗm/mổm trâm
gan tay: gơn tay
gan chân: gơn chân
gai sống: gơi sống
tủy gai: tủy gơi
cơ khép lớn: cơ khép lón
cơ ngực lớn: cơ ngực lón
nhú tá lớn: nhú tá lón
mạc nối lớn: mạc nối lón
lớp cơ: lóp cơ
bám tận: bám tôn, báứm tận
ốc tai: ốc tơi/tại/tái
hồi manh: hổi manh
xoăn mũi: xoăn múi
thiết đồ ngang: thiết đồ ngàng
ụ ngồi: u ngồi
đốt bàn: đốt bờn/bòn
phản xạ: phần xạ
dưới da: dưới đa
tĩnh mạch: fĩnh/ứnh mạch
dương vật: dương uột
xương vai: xương uơi
đoan não: đoơn não
gian não: giơn não
nhánh: nhúnh
ngoài: ngoời
vỏ: uỏ
võng: uõng
vị: uị
ví: uí
vận: uận
vành: uành
vách: uách
vào: uào, uàò
`;
const MIN_DISTINCT = 5;
// "Chỉ trên xác, mô hình", "chỉ dưới da", "chỉ tiết ra dịch nhầy" là câu đúng, không phải "chi trên", "chi dưới", "chi tiết".
const REAL_ONLY_RE = /^\s+(?:xác|mô|tiêu|xương|phim|hình|tranh|ảnh|bản|sơ|người|bề|da|một|các|ra|chất|dịch|nh[aầ]y)(?!\p{L})/iu;

const RULES = new Map();
for (const line of TABLE.trim().split('\n')) {
  const [right, wrongs] = line.split(': ');
  for (const wrong of wrongs.split(', ')) {
    const forms = wrong.split(' ').reduce((all, word) => all.flatMap((head) => word.split('/').map((w) => [...head, w])), [[]]);
    for (const form of forms) RULES.set(form.join(' '), right.split(' '));
  }
}
const longestFirst = [...RULES.keys()].sort((a, b) => b.length - a.length);
const WRONG_RE = new RegExp(`(?<![\\p{L}\\p{M}])(?:${longestFirst.map((p) => p.replaceAll(' ', '\\s+')).join('|')})(?![\\p{L}\\p{M}])`, 'giu');

const keyOf = (phrase) => phrase.toLowerCase().replace(/\s+/g, ' ');

function likeCase(word, sample) {
  if (sample.length > 1 && sample === sample.toUpperCase()) return word.toUpperCase();
  return sample[0] === sample[0].toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word;
}

// Máy quét đọc "cm" thành "em" và dấu độ thành ngoặc kép hoặc số 9 ("gấp 909"). Chỉ sửa khi ngay trước đó có từ chỉ
// kích thước hoặc động tác, vì "120 em" có thể là 120 trẻ em.
const LENGTH_RE = /((?<!\p{L})(?:dài|rộng|cao|dày|sâu|ngang|cách|đường kính|chu vi|kích thước|bề|khoảng|trung bình)(?!\p{L})[^.;\n]{0,20}?\d ?)c?em(?!\p{L})(?! (?:bé|nhỏ|trai|gái|học|bị|có|được))/giu;
const ANGLE_RE = /((?<!\p{L})(?:gấp|duỗi|dạng|khép|xoay|xoay trong|xoay ngoài|góc|ra trước|ra sau)(?: một góc)?(?: khoảng| độ| là)? ?)(\d{2,3})(["”“]|9)(?![\d,.%]\d|\d|\s?\p{L})/giu;

function repairMeasures(text) {
  return text.replace(LENGTH_RE, (_, before) => `${before.trimEnd()} cm`)
    .replace(ANGLE_RE, (found, before, degrees) => (degrees % 5 === 0 && degrees <= 180 ? `${before}${degrees}°` : found));
}

export function repairMedicalText(text) {
  return repairMeasures(text.normalize('NFC')).replace(WRONG_RE, (found, offset, whole) => {
    if (/^chỉ\s+(?:trên|dưới|tiết)$/iu.test(found) && REAL_ONLY_RE.test(whole.slice(offset + found.length, offset + found.length + 12))) return found;
    const right = RULES.get(keyOf(found));
    let i = 0;
    return found.replace(/\S+/g, (word) => likeCase(right[i++], word));
  });
}

// Tài liệu gõ tay có thể lỡ một hai lỗi hoặc dùng một cụm theo nghĩa thường; chỉ sách scan mới có nhiều cụm sai khác nhau.
export function hasScanTypos(text) {
  return new Set((text.normalize('NFC').match(WRONG_RE) || []).map(keyOf)).size >= MIN_DISTINCT;
}
