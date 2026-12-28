// Câu trả lời soạn sẵn cho ba câu gợi ý đầu tiên của mèo bác sĩ (starters() trong frontend/js/companionChat.js): có ngay,
// không gọi AI và không tính lượt. Ngày 28/12/2026 từng ý có số [1], [2] đã được so với đúng đoạn sách ghi ở `sources`.
// `pdfPage` và `quote` dùng để lấy đoạn sách đó từ kho chung; không lấy được thì vẫn dẫn tên sách và trang in.
const GY = 'Giản yếu giải phẫu người';
const T1 = 'Bài giảng Giải phẫu học, Tập 1';
const BICEPS = 'Phân biệt cơ nhị đầu và cơ cánh tay';
const RADIAL = 'Vì sao gãy thân xương cánh tay dễ liệt thần kinh quay?';
const CRANIAL = 'Mẹo nhớ 12 dây thần kinh sọ';

const PREPARED = [
  {
    question: BICEPS,
    topic: 'Cơ nhị đầu cánh tay và cơ cánh tay',
    text: `Hai cơ cùng ở **vùng cánh tay trước** và cùng gấp khuỷu, nhưng khác chỗ bám nên khác động tác [1].

| Điểm so sánh | Cơ nhị đầu cánh tay | Cơ cánh tay |
|---|---|---|
| Lớp | Nông | Sâu |
| Nguyên ủy | Đầu dài: củ trên ổ chảo. Đầu ngắn: mỏm quạ | Mặt trước xương cánh tay |
| Bám tận | Lồi củ xương quay | Mỏm vẹt xương trụ |
| Động tác | Gấp khuỷu và ngửa cẳng tay | Chỉ gấp khuỷu |

**Thần kinh:** cả hai do thần kinh cơ bì vận động. Dây này xuyên qua cơ quạ cánh tay rồi đi giữa hai cơ [2].

**Mẹo nhớ:** bám vào xương quay thì ngửa được cẳng tay, bám vào xương trụ thì không.`,
    sources: [
      { title: GY, page: 142, pdfPage: 144, quote: 'lớp nông là cơ nhị đầu' },
      { title: T1, page: 75, pdfPage: 76, quote: 'đi giữa hai cơ' },
    ],
    next: [RADIAL, CRANIAL],
  },
  {
    question: RADIAL,
    topic: 'Thần kinh quay',
    text: `Vì thần kinh quay **nằm sát xương** ở đúng chỗ hay gãy.

- Mặt sau thân xương cánh tay có **rãnh thần kinh quay**, chạy chếch xuống dưới và ra ngoài. Trong rãnh có thần kinh quay và động mạch cánh tay sâu [1].
- Vì vậy gãy ở **1/3 giữa hoặc 1/3 dưới** xương cánh tay rất dễ làm tổn thương dây này [1].

**Hậu quả:** thần kinh quay vận động chủ yếu các cơ cánh tay sau và cẳng tay sau, nên khi liệt có dấu **bàn tay rơi** [2]: người bệnh không duỗi được cổ tay.

**Mẹo nhớ:** gãy thân xương cánh tay thì bảo người bệnh duỗi cổ tay để kiểm tra thần kinh quay.`,
    sources: [
      { title: T1, page: 34, pdfPage: 35, quote: 'rất dễ tổn thương' },
      { title: GY, page: 223, pdfPage: 226, quote: 'bàn tay rơi' },
    ],
    next: [BICEPS, CRANIAL],
  },
  {
    question: CRANIAL,
    topic: '12 dây thần kinh sọ',
    text: `Bạn học tên trước, rồi nhớ theo **ba nhóm số**.

**Tên theo thứ tự** [1]: I khứu giác, II thị giác, III vận nhãn, IV ròng rọc, V sinh ba, VI vận nhãn ngoài, VII mặt, VIII tiền đình ốc tai, IX thiệt hầu, X lang thang, XI phụ, XII hạ thiệt.

**Ba nhóm** [2]:
- Chỉ cảm giác: **1, 2, 8**
- Chỉ vận động: **3, 4, 6** và **11, 12**
- Hỗn hợp: **5, 7, 9, 10**

**Mẹo cho mắt:** dây IV lo cơ chéo trên, dây VI lo cơ thẳng ngoài [1], các cơ vận nhãn còn lại là dây III.`,
    sources: [
      { title: GY, page: 219, pdfPage: 222, quote: 'thần kinh ròng rọc' },
      { title: GY, page: 219, pdfPage: 222, quote: 'có thể chia làm 3 loại' },
    ],
    next: [RADIAL, BICEPS],
  },
];

const plain = (text) => text.normalize('NFC').toLowerCase().replace(/[\s?!.,:;"“”]+/gu, ' ').trim();
const byQuestion = new Map(PREPARED.map((item) => [plain(item.question), item]));

export const preparedQuestions = PREPARED.map(({ question }) => question);

// findPassage({ title, pdfPage, quote }) trả về đoạn sách trong kho chung hoặc null. Không phải câu soạn sẵn thì trả về null.
export async function preparedAnswer(question, findPassage) {
  const item = byQuestion.get(plain(question));
  if (!item) return null;
  const sources = await Promise.all(item.sources.map(async ({ title, page, pdfPage, quote }) => ({
    title, pageFrom: page, pageTo: null, printed: true, section: null,
    text: await findPassage({ title, pdfPage, quote }).catch(() => null) || '',
  })));
  return { text: item.text, sources, searchFailed: false, next: item.next, topic: item.topic, prepared: true };
}
