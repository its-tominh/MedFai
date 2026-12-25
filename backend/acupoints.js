// Vị trí huyệt cho mèo bác sĩ: tóm tắt bằng tiếng Việt từ bảng huyệt của các bài báo truy cập mở (CC BY), mỗi huyệt một nguồn.
// Chỉ ghi vị trí, không ghi công dụng chữa bệnh hay cách châm. Thêm huyệt thì phải có nguồn; đổi nội dung thì nhờ giảng viên duyệt.
const SOURCES = {
  vickers: ['Vickers và cs., BMC Palliative Care 2005;4:5', '10.1186/1472-684X-4-5'],
  yang: ['Yang và cs., Trials 2017;18:537', '10.1186/s13063-017-2285-9'],
  yeung: ['Yeung và cs., BMC Complement Altern Med 2017;17:183', '10.1186/s12906-017-1692-5'],
  kim: ['Kim và cs., Trials 2018;19:672', '10.1186/s13063-018-3058-9'],
  philtrum: ['Trials 2018, DOI 10.1186/s13063-018-2687-3', '10.1186/s13063-018-2687-3'],
  dyspepsia: ['Trials 2018, DOI 10.1186/s13063-018-3051-3', '10.1186/s13063-018-3051-3'],
  insomnia: ['Trials 2019, DOI 10.1186/s13063-019-3836-z', '10.1186/s13063-019-3836-z'],
  lin: ['Lin và cs., Trials 2019;20:423', '10.1186/s13063-019-3528-8'],
  torres: ['Francescato Torres và cs., Trials 2019;20:762', '10.1186/s13063-019-3813-6'],
  yung: ['Yung và cs., Chinese Medicine 2019;14:50', '10.1186/s13020-019-0272-7'],
  chan: ['Chan và cs., Trials 2020;21:58', '10.1186/s13063-019-3972-5'],
  ren: ['Ren và cs., Trials 2020;21:465', '10.1186/s13063-020-04435-7'],
  deng: ['Deng và cs., Trials 2020;21:879', '10.1186/s13063-020-04811-3'],
  bowel: ['Trials 2021, DOI 10.1186/s13063-021-05432-0', '10.1186/s13063-021-05432-0'],
  sciatica: ['Yu F-T và cs., Trials 2021;22:34', '10.1186/s13063-020-04961-4'],
  facial: ['Yu B và cs., Trials 2021;22:755', '10.1186/s13063-021-05696-6'],
  kidney: ['Yu Y và cs., Front Endocrinol 2024;15:1273265', '10.3389/fendo.2024.1273265'],
  copd: ['BMC Complement Med Ther 2024, DOI 10.1186/s12906-024-04412-6', '10.1186/s12906-024-04412-6'],
};

const back = (vertebra, side = '1,5') => `Lưng, ngang bờ dưới mỏm gai đốt sống ${vertebra}, cách đường giữa sau ${side} thốn`;

// [mã, tên, tên quốc tế, vùng, vị trí, nguồn, tên khác]
const ROWS = [
  ['GV20', 'Bách hội', 'Baihui', 'đầu', 'Đỉnh đầu, trên đường giữa, 5 thốn phía sau chân tóc trước', 'yeung'],
  ['GV24', 'Thần đình', 'Shenting', 'đầu', 'Trên đường giữa, 0,5 thốn phía sau chân tóc trước', 'yeung'],
  ['GV26', 'Nhân trung', 'Shuigou', 'mặt', 'Trên rãnh nhân trung, chỗ nối một phần ba trên với một phần ba giữa', 'philtrum', ['Thủy câu']],
  ['EX-HN1', 'Tứ thần thông', 'Sishencong', 'đầu', 'Bốn huyệt ở đỉnh đầu: trước, sau và hai bên huyệt Bách hội, mỗi huyệt cách Bách hội 1 thốn', 'yeung'],
  ['EX-HN3', 'Ấn đường', 'Yintang', 'mặt', 'Trán, điểm giữa đường nối hai đầu trong cung lông mày', 'yung'],
  ['EX-HN5', 'Thái dương', 'Taiyang', 'mặt', 'Chỗ lõm ở thái dương, sau điểm giữa đuôi lông mày và góc ngoài mắt khoảng một khoát ngón tay', 'yeung'],
  ['EX-HN22', 'An miên', 'Anmian', 'cổ gáy', 'Điểm giữa đường nối huyệt Ế phong (TE17) với huyệt Phong trì (GB20)', 'yeung'],
  ['GB8', 'Suất cốc', 'Shuaigu', 'đầu', 'Thẳng trên đỉnh vành tai, 1,5 thốn trên chân tóc', 'yeung'],
  ['GB13', 'Bản thần', 'Benshen', 'đầu', '0,5 thốn phía sau chân tóc trước, cách đường giữa 3 thốn', 'insomnia'],
  ['GB15', 'Đầu lâm khấp', 'Toulinqi', 'đầu', 'Thẳng trên đồng tử, 0,5 thốn phía sau chân tóc trước', 'yeung'],
  ['ST8', 'Đầu duy', 'Touwei', 'đầu', 'Góc trán, 0,5 thốn trên chân tóc trước, cách đường giữa 4,5 thốn', 'yeung'],
  ['BL2', 'Toản trúc', 'Cuanzhu', 'mặt', 'Đầu trong cung lông mày', 'facial'],
  ['TE23', 'Ty trúc không', 'Sizhukong', 'mặt', 'Chỗ lõm ở đuôi ngoài cung lông mày', 'facial'],
  ['ST7', 'Hạ quan', 'Xiaguan', 'mặt', 'Trước tai, chỗ lõm giữa cung gò má và mỏm lồi cầu xương hàm dưới', 'facial'],
  ['SI18', 'Quyền liêu', 'Quanliao', 'mặt', 'Chỗ lõm ở bờ dưới xương gò má', 'facial'],
  ['LI20', 'Nghinh hương', 'Yingxiang', 'mặt', 'Trong rãnh mũi môi, ngang điểm giữa bờ ngoài cánh mũi', 'yung'],
  ['ST4', 'Địa thương', 'Dicang', 'mặt', 'Phía ngoài khóe miệng, gần thẳng dưới đồng tử', 'facial'],
  ['GB12', 'Hoàn cốt', 'Wangu', 'cổ gáy', 'Sau tai, chỗ lõm phía sau dưới mỏm chũm', 'facial'],
  ['GB20', 'Phong trì', 'Fengchi', 'cổ gáy', 'Gáy, dưới xương chẩm, chỗ lõm giữa đầu trên cơ ức đòn chũm và cơ thang', 'kim'],
  ['TE16', 'Thiên dũ', 'Tianyou', 'cổ gáy', 'Cổ, ngang góc hàm, chỗ lõm ngay sau cơ ức đòn chũm', 'kim'],
  ['LI17', 'Thiên đỉnh', 'Tianding', 'cổ gáy', 'Cổ, ngang sụn nhẫn, sát bờ sau cơ ức đòn chũm', 'kim'],
  ['GB21', 'Kiên tỉnh', 'Jianjing', 'vai', 'Điểm giữa đường nối mỏm gai đốt sống C7 với đầu ngoài mỏm cùng vai', 'kim'],
  ['SI14', 'Kiên ngoại du', 'Jianwaishu', 'vai', back('T1', '3'), 'kim'],

  ['LU1', 'Trung phủ', 'Zhongfu', 'ngực', 'Phần trên ngoài của ngực, ngang khoang liên sườn 1, cách đường giữa trước 6 thốn', 'copd'],
  ['CV17', 'Đản trung', 'Danzhong', 'ngực', 'Đường giữa trước của ngực, ngang khoang liên sườn 4, giữa hai núm vú', 'yang', ['Chiên trung', 'Đàn trung']],
  ['CV12', 'Trung quản', 'Zhongwan', 'bụng', 'Đường giữa trước của bụng, trên rốn 4 thốn', 'yang'],
  ['ST25', 'Thiên khu', 'Tianshu', 'bụng', 'Ngang rốn, cách đường giữa trước 2 thốn', 'yang', ['Thiên xu']],
  ['CV6', 'Khí hải', 'Qihai', 'bụng', 'Đường giữa trước của bụng, dưới rốn 1,5 thốn', 'yang'],
  ['CV4', 'Quan nguyên', 'Guanyuan', 'bụng', 'Đường giữa trước của bụng, dưới rốn 3 thốn', 'kidney'],
  ['CV3', 'Trung cực', 'Zhongji', 'bụng', 'Đường giữa trước của bụng, dưới rốn 4 thốn', 'kidney'],

  ['GV14', 'Đại chùy', 'Dazhui', 'lưng', 'Đường giữa sau, chỗ lõm dưới mỏm gai đốt sống C7', 'yung'],
  ['GV4', 'Mệnh môn', 'Mingmen', 'lưng', 'Đường giữa sau, giữa mỏm gai đốt sống L2 và L3', 'ren'],
  ['EX-B1', 'Định suyễn', 'Dingchuan', 'lưng', 'Cạnh huyệt Đại chùy (dưới mỏm gai đốt sống C7), cách đường giữa sau 0,5 thốn', 'copd'],
  ['BL11', 'Đại trữ', 'Dazhu', 'lưng', back('T1'), 'ren'],
  ['BL13', 'Phế du', 'Feishu', 'lưng', back('T3'), 'yung'],
  ['BL43', 'Cao hoang', 'Gaohuang', 'lưng', back('T4', '3'), 'kidney', ['Cao hoang du']],
  ['BL17', 'Cách du', 'Geshu', 'lưng', back('T7'), 'ren'],
  ['EX-B3', 'Vị quản hạ du', 'Weiwanxiashu', 'lưng', back('T8'), 'deng'],
  ['BL18', 'Can du', 'Ganshu', 'lưng', back('T9'), 'deng'],
  ['BL20', 'Tỳ du', 'Pishu', 'lưng', back('T11'), 'deng'],
  ['EX-B4', 'Bĩ căn', 'Pigen', 'lưng', back('L1', '3,5'), 'sciatica'],
  ['BL23', 'Thận du', 'Shenshu', 'lưng', back('L2'), 'yung'],
  ['BL25', 'Đại trường du', 'Dachangshu', 'lưng', back('L4'), 'torres'],
  ['EX-B7', 'Yêu nhãn', 'Yaoyan', 'lưng', back('L4', '3,5'), 'sciatica'],
  ['BL30', 'Bạch hoàn du', 'Baihuanshu', 'lưng', 'Vùng cùng, ngang lỗ cùng sau thứ tư, cách mào cùng giữa 1,5 thốn', 'kidney'],

  ['LI14', 'Tý nhu', 'Binao', 'cánh tay', 'Mặt ngoài cánh tay, ngay trước bờ cơ delta, trên huyệt Khúc trì (LI11) 7 thốn', 'insomnia'],
  ['LI11', 'Khúc trì', 'Quchi', 'khuỷu tay', 'Đầu ngoài nếp gấp khuỷu, điểm giữa huyệt Xích trạch (LU5) và mỏm trên lồi cầu ngoài xương cánh tay', 'chan'],
  ['LU5', 'Xích trạch', 'Chize', 'khuỷu tay', 'Trên nếp gấp khuỷu, chỗ lõm phía quay của gân cơ nhị đầu cánh tay', 'kidney'],
  ['LI10', 'Thủ tam lý', 'Shousanli', 'cẳng tay', 'Mặt sau ngoài cẳng tay, trên đường nối huyệt Dương khê (LI5) với Khúc trì (LI11), dưới nếp khuỷu 2 thốn', 'insomnia'],
  ['PC6', 'Nội quan', 'Neiguan', 'cẳng tay', 'Mặt trước cẳng tay, trên nếp gấp cổ tay 2 thốn, giữa gân cơ gan tay dài và gân cơ gấp cổ tay quay', 'yang'],
  ['TE5', 'Ngoại quan', 'Waiguan', 'cẳng tay', 'Mặt sau cẳng tay, trên nếp gấp mu cổ tay 2 thốn, giữa xương quay và xương trụ', 'insomnia'],
  ['LU7', 'Liệt khuyết', 'Lieque', 'cẳng tay', 'Phía quay của cẳng tay, trong rãnh giữa gân cơ cánh tay quay và gân cơ dạng ngón cái dài', 'vickers'],
  ['HT7', 'Thần môn', 'Shenmen', 'cổ tay', 'Trên nếp gấp trước cổ tay, bờ quay của gân cơ gấp cổ tay trụ', 'yeung'],
  ['TE4', 'Dương trì', 'Yangchi', 'cổ tay', 'Trên nếp gấp mu cổ tay, chỗ lõm phía trụ của gân cơ duỗi các ngón', 'insomnia'],
  ['LI4', 'Hợp cốc', 'Hegu', 'bàn tay', 'Mu bàn tay, giữa xương đốt bàn 1 và 2, ngang điểm giữa bờ quay của xương đốt bàn 2', 'yung'],
  ['EX-UE9', 'Bát tà', 'Baxie', 'bàn tay', 'Mu bàn tay, giữa các ngón, chỗ tiếp giáp da mu và da gan tay ở kẽ ngón; mỗi bàn tay 4 huyệt', 'chan'],

  ['GB31', 'Phong thị', 'Fengshi', 'đùi', 'Mặt ngoài đùi, chỗ lõm sau dải chậu chày, nơi đầu ngón tay giữa chạm tới khi đứng buông thõng tay', 'lin'],
  ['ST32', 'Phục thỏ', 'Futu', 'đùi', 'Mặt trước ngoài đùi, trên đường nối đầu ngoài đáy xương bánh chè với gai chậu trước trên, trên đáy xương bánh chè 6 thốn', 'lin'],
  ['ST34', 'Lương khâu', 'Liangqiu', 'đùi', 'Mặt trước ngoài đùi, trên đáy xương bánh chè 2 thốn, giữa cơ rộng ngoài và bờ ngoài gân cơ thẳng đùi', 'lin'],
  ['SP10', 'Huyết hải', 'Xuehai', 'đùi', 'Mặt trước trong đùi, trên đầu trong đáy xương bánh chè 2 thốn, chỗ gồ của cơ rộng trong', 'lin'],
  ['LR9', 'Âm bao', 'Yinbao', 'đùi', 'Mặt trong đùi, trên đáy xương bánh chè 4 thốn, giữa cơ thon và cơ may', 'sciatica'],
  ['EX-LE2', 'Hạc đỉnh', 'Heding', 'gối', 'Chỗ lõm ngay trên điểm giữa đáy xương bánh chè', 'lin'],
  ['ST35', 'Độc tỵ', 'Dubi', 'gối', 'Mặt trước gối, chỗ lõm phía ngoài dây chằng bánh chè', 'lin', ['Ngoại tất nhãn']],
  ['EX-LE4', 'Nội tất nhãn', 'Neixiyan', 'gối', 'Mặt trước gối, chỗ lõm phía trong dây chằng bánh chè', 'lin'],
  ['GB33', 'Tất dương quan', 'Xiyangguan', 'gối', 'Mặt ngoài gối, giữa gân cơ nhị đầu đùi và dải chậu chày, phía sau trên mỏm trên lồi cầu ngoài xương đùi', 'lin'],
  ['LR8', 'Khúc tuyền', 'Ququan', 'gối', 'Mặt trong gối, đầu trong nếp gấp khoeo, chỗ lõm phía trong gân cơ bán gân và cơ bán màng', 'sciatica'],
  ['KI10', 'Âm cốc', 'Yingu', 'gối', 'Mặt sau trong gối, trên nếp gấp khoeo, sát bờ ngoài gân cơ bán gân', 'lin'],
  ['BL39', 'Ủy dương', 'Weiyang', 'gối', 'Mặt sau ngoài gối, trên nếp gấp khoeo, sát bờ trong gân cơ nhị đầu đùi', 'lin'],
  ['BL40', 'Ủy trung', 'Weizhong', 'gối', 'Điểm giữa nếp gấp khoeo', 'torres'],
  ['GB34', 'Dương lăng tuyền', 'Yanglingquan', 'cẳng chân', 'Mặt ngoài cẳng chân, chỗ lõm phía trước dưới chỏm xương mác', 'deng'],
  ['SP9', 'Âm lăng tuyền', 'Yinlingquan', 'cẳng chân', 'Mặt trong cẳng chân, chỗ lõm giữa bờ dưới lồi cầu trong và bờ trong xương chày', 'lin'],
  ['SP8', 'Địa cơ', 'Diji', 'cẳng chân', 'Mặt trong cẳng chân, sát bờ sau trong xương chày, dưới huyệt Âm lăng tuyền (SP9) 3 thốn', 'kidney'],
  ['ST36', 'Túc tam lý', 'Zusanli', 'cẳng chân', 'Mặt trước ngoài cẳng chân, dưới huyệt Độc tỵ (ST35) 3 thốn, phía ngoài bờ trước xương chày một khoát ngón tay', 'yung'],
  ['ST37', 'Thượng cự hư', 'Shangjuxu', 'cẳng chân', 'Mặt trước ngoài cẳng chân, dưới huyệt Độc tỵ (ST35) 6 thốn, phía ngoài bờ trước xương chày một khoát ngón tay', 'bowel'],
  ['ST40', 'Phong long', 'Fenglong', 'cẳng chân', 'Mặt trước ngoài cẳng chân, trên mắt cá ngoài 8 thốn, bờ ngoài cơ chày trước', 'lin'],
  ['GB36', 'Ngoại khâu', 'Waiqiu', 'cẳng chân', 'Mặt ngoài cẳng chân, trước xương mác, trên mắt cá ngoài 7 thốn', 'lin'],
  ['GB39', 'Huyền chung', 'Xuanzhong', 'cẳng chân', 'Mặt ngoài cẳng chân, trước xương mác, trên mắt cá ngoài 3 thốn', 'lin', ['Tuyệt cốt']],
  ['BL57', 'Thừa sơn', 'Chengshan', 'cẳng chân', 'Mặt sau cẳng chân, chỗ gân gót gặp hai bụng cơ bụng chân', 'lin'],
  ['LR5', 'Lãi câu', 'Ligou', 'cẳng chân', 'Mặt trước trong cẳng chân, giữa mặt trong xương chày, trên mắt cá trong 5 thốn', 'sciatica'],
  ['SP6', 'Tam âm giao', 'Sanyinjiao', 'cẳng chân', 'Mặt trong cẳng chân, sát bờ sau trong xương chày, trên mắt cá trong 3 thốn', 'lin'],
  ['KI7', 'Phục lưu', 'Fuliu', 'cẳng chân', 'Mặt sau trong cẳng chân, trước gân gót, trên mắt cá trong 2 thốn', 'sciatica'],
  ['KI3', 'Thái khê', 'Taixi', 'cổ chân', 'Chỗ lõm giữa đỉnh mắt cá trong và gân gót', 'torres'],
  ['KI6', 'Chiếu hải', 'Zhaohai', 'cổ chân', 'Dưới chỗ lồi nhất của mắt cá trong 1 thốn', 'vickers'],
  ['BL60', 'Côn lôn', 'Kunlun', 'cổ chân', 'Chỗ lõm giữa đỉnh mắt cá ngoài và gân gót', 'lin'],
  ['ST41', 'Giải khê', 'Jiexi', 'cổ chân', 'Mặt trước cổ chân, chỗ lõm giữa khớp cổ chân', 'kidney'],
  ['LR3', 'Thái xung', 'Taichong', 'bàn chân', 'Mu bàn chân, chỗ lõm ngay phía trước nơi nền xương đốt bàn 1 và 2 gặp nhau', 'chan'],
  ['GB41', 'Túc lâm khấp', 'Zulinqi', 'bàn chân', 'Mu bàn chân, trước nơi nền xương đốt bàn 4 và 5 gặp nhau, chỗ lõm phía ngoài gân duỗi ngón út', 'lin'],
  ['ST44', 'Nội đình', 'Neiting', 'bàn chân', 'Mu bàn chân, giữa ngón 2 và 3, sau mép kẽ ngón, chỗ tiếp giáp da mu và da gan chân', 'dyspepsia'],
  ['SP3', 'Thái bạch', 'Taibai', 'bàn chân', 'Bờ trong bàn chân, chỗ lõm sau khớp bàn ngón 1, chỗ tiếp giáp da mu và da gan chân', 'dyspepsia'],
  ['SP4', 'Công tôn', 'Gongsun', 'bàn chân', 'Bờ trong bàn chân, phía trước dưới nền xương đốt bàn 1, chỗ tiếp giáp da mu và da gan chân', 'yang'],
  ['EX-LE10', 'Bát phong', 'Bafeng', 'bàn chân', 'Mu bàn chân, giữa các ngón, ngay sau mép kẽ ngón; mỗi bàn chân 4 huyệt', 'deng'],
];

export const CUN_NOTE = '1 thốn tính bằng bề ngang khớp gian đốt ngón tay cái của chính người đó, khoảng 2 cm.';

export const ACUPOINTS = ROWS.map(([code, name, pinyin, region, place, source, aliases = []]) => ({
  code, name, pinyin, region, place, aliases, source: { title: SOURCES[source][0], url: `https://doi.org/${SOURCES[source][1]}` },
}));

const wordsOf = (text) => ` ${String(text).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
const bare = (text) => text.normalize('NFD').replace(/\p{M}+/gu, '').replace(/đ/g, 'd');
// Ký hiệu cũ của cùng một kinh, còn gặp trong nhiều giáo trình.
const OLD_CODES = { GV: ['du', 'dm'], CV: ['rn', 'ren'], TE: ['sj', 'tb'], BL: ['ub'], LR: ['lv', 'liv'], KI: ['kd'] };
// Trùng với tên vùng hoặc từ thường gặp, nên phải có chữ "huyệt" mới tính.
const AMBIGUOUS = new Set(['Thái dương', 'Ngoại quan', 'Nhân trung', 'Khí hải']);
const MAX_NAMED = 5;
const MAX_REGION = 6;

function codeRe(code) {
  const [, meridian, number] = code.match(/^(.+?)(\d+)$/);
  const prefixes = [meridian.toLowerCase().replace('-', ' ?'), ...(OLD_CODES[meridian] || [])];
  return new RegExp(` (?:${prefixes.join('|')}) ?0?${number} `);
}

const INDEX = ACUPOINTS.map((point) => ({ point, code: codeRe(point.code), names: [point.name, ...point.aliases].map(wordsOf), pinyin: wordsOf(point.pinyin) }));

// Các huyệt được nhắc tên hoặc mã trong câu hỏi; hỏi chung "các huyệt ở cẳng tay" thì trả về huyệt của vùng đó.
export function findAcupoints(text) {
  const words = wordsOf(text);
  const typedBare = bare(words) === words;
  const isAbout = words.includes(' huyệt ') || (typedBare && words.includes(' huyet '));
  const has = (name) => words.includes(name) || (typedBare && isAbout && words.includes(bare(name)));
  const named = INDEX.filter(({ point, code, names, pinyin }) => code.test(words) || words.includes(pinyin)
    || ((isAbout || !AMBIGUOUS.has(point.name)) && names.some(has)));
  if (named.length || !isAbout) return named.slice(0, MAX_NAMED).map(({ point }) => point);
  return ACUPOINTS.filter((point) => has(wordsOf(point.region))).slice(0, MAX_REGION);
}

// Cùng dạng với đoạn sách, để AI dẫn nguồn bằng số [n] như thường.
export const acupointPassage = ({ code, name, pinyin, place, source }) => {
  const text = `Huyệt ${name} (${code}, ${pinyin}). Vị trí: ${place}.${place.includes('thốn') ? ` ${CUN_NOTE}` : ''}`;
  return { title: `Huyệt ${name}, ${source.title}`, url: source.url, text, prompt: text };
};
