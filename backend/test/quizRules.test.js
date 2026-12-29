// Kiểm thử luật chơi trong quizRules.js. Chạy: npm test (dùng node:test có sẵn, không thêm thư viện).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { AppError } from '../errors.js';
import { compressContextText, compressContexts, cleanExplanation, normalizeQuizShape } from '../aiAgent.js';
import {
  shuffleOptions,
  gracePeriodMs, pointsFor, streakBonusFor, computeScore, playerKey, normalizeName, normalizePlayId,
  validateQuestions, validateQuestionImage, validateTitle, validateSchedule, validateQuizStatus, getQuizAvailability,
  toPublicQuiz, normalizeChoice, answerResult, correctIndicesOf, isAnswerCorrect,
  pickFiftyFiftyWrongIndices, inferQuestionType, encodeMultiChoice,
  normalizeQuestionCount, questionTypeMix, missingQuestionTypes, normalizeHashtags, validateImageCredit,
  normalizeQuizCategory, dailyQuizWindow, pickDailyTopic, usesLibraryTopic, DAILY_QUIZ_TOPICS,
  isQuizOwner, vietnamStamp, assertNotEnded,
} from '../quizRules.js';

// Kiểm tra lỗi là AppError đúng mã HTTP, kèm thông điệp (nếu truyền) để chắc chắn người dùng thấy câu tiếng Việt đúng.
const appError = (status, pattern) => (err) => {
  assert.ok(err instanceof AppError, `phải là AppError, nhận được ${err?.constructor?.name}`);
  assert.equal(err.status, status);
  if (pattern) assert.match(err.message, pattern);
  return true;
};

const makeQuestions = (length = 5) => Array.from({ length }, (_, i) => ({
  question: `Câu hỏi số ${i + 1} là gì?`,
  options: ['Đáp án A', 'Đáp án B', 'Đáp án C', 'Đáp án D'],
  correctIndex: i % 4,
  explanation: 'Giải thích ngắn.',
}));

describe('gracePeriodMs & pointsFor — thời gian đọc đề (đã giảm hệ số) và công thức điểm', () => {
  test('gracePeriodMs kẹp từ 1 giây đến 4 giây theo tổng độ dài câu hỏi + 4 đáp án (80 ký tự/giây)', () => {
    assert.equal(gracePeriodMs(null), 1_000);
    assert.equal(gracePeriodMs({ question: 'Ngắn?', options: ['A', 'B', 'C', 'D'] }), 1_000);
    assert.equal(gracePeriodMs({ question: 'x'.repeat(120), options: ['a'.repeat(10), 'b'.repeat(10), 'c'.repeat(10), 'd'.repeat(10)] }), 2_000);
    assert.equal(gracePeriodMs({ question: 'x'.repeat(300), options: ['a'.repeat(60), 'b'.repeat(60), 'c'.repeat(60), 'd'.repeat(60)] }), 4_000);
  });

  test('trong thời gian đọc đề đạt điểm tối đa 390, sau đó giảm tuyến tính về 100', () => {
    // Mặc định không truyền question -> graceMs = 1_000 ms
    assert.equal(pointsFor(true, 500), 390);
    assert.equal(pointsFor(true, 1_000), 390);
    assert.equal(pointsFor(true, 2_000), 380);
    assert.equal(pointsFor(true, 15_500), 240);

    // Câu dài có thời gian đọc đề 3_000 ms (200 ký tự / 80 = 2.5 -> ceil = 3s) -> trả lời ở 2.8s vẫn được 390 điểm
    const longQ = { question: 'x'.repeat(160), options: ['a'.repeat(10), 'b'.repeat(10), 'c'.repeat(10), 'd'.repeat(10)] };
    assert.equal(gracePeriodMs(longQ), 3_000);
    assert.equal(pointsFor(true, 2_800, longQ), 390);
  });

  test('trả lời ở giây cuối vẫn được 100 điểm cơ bản', () => {
    assert.equal(pointsFor(true, 29_999), 100);
    assert.equal(pointsFor(true, 30_000), 100);
  });

  test('sai hoặc hết giờ = 0 điểm', () => {
    assert.equal(pointsFor(false, 1_000), 0);
    assert.equal(pointsFor(false, 30_000), 0);
  });

  test('frontend playQuiz.js dùng đúng công thức của backend (cả thời gian đọc đề)', async () => {
    // playQuiz.js import app.js (cần DOM) nên đọc mã nguồn hàm gracePeriodMs và pointsFor thay vì import cả module.
    const src = await readFile(new URL('../../frontend/js/playQuiz.js', import.meta.url), 'utf8');
    const graceMatch = src.match(/export function gracePeriodMs\(question\) \{[\s\S]*?\n\}/);
    const pointsMatch = src.match(/export function pointsFor\(isCorrect, elapsedMs, question\) \{([\s\S]*?)\n\}/);
    assert.ok(graceMatch, 'không tìm thấy gracePeriodMs trong frontend/js/playQuiz.js');
    assert.ok(pointsMatch, 'không tìm thấy pointsFor trong frontend/js/playQuiz.js');
    const limit = Number(src.match(/const TIME_LIMIT_MS = ([\d_]+);/)[1].replace(/_/g, ''));
    const minGrace = Number(src.match(/const MIN_GRACE_MS = ([\d_]+);/)[1].replace(/_/g, ''));
    const maxGrace = Number(src.match(/const MAX_GRACE_MS = ([\d_]+);/)[1].replace(/_/g, ''));
    const charsPerSec = Number(src.match(/const CHARS_PER_GRACE_SECOND = ([\d_]+);/)[1].replace(/_/g, ''));
    const fnBody = `
      const TIME_LIMIT_MS = ${limit};
      const MIN_GRACE_MS = ${minGrace};
      const MAX_GRACE_MS = ${maxGrace};
      const CHARS_PER_GRACE_SECOND = ${charsPerSec};
      ${graceMatch[0].replace('export ', '')}
      ${pointsMatch[1]}
    `;
    const frontendPointsFor = new Function('isCorrect', 'elapsedMs', 'question', fnBody);
    const sampleLongQ = { question: 'x'.repeat(160), options: ['a'.repeat(20), 'b'.repeat(20), 'c'.repeat(20), 'd'.repeat(20)] };
    for (let ms = 0; ms <= 30_000; ms += 250) {
      assert.equal(frontendPointsFor(true, ms), pointsFor(true, ms), `lệch điểm câu ngắn tại ${ms} ms`);
      assert.equal(frontendPointsFor(true, ms, sampleLongQ), pointsFor(true, ms, sampleLongQ), `lệch điểm câu dài tại ${ms} ms`);
      assert.equal(frontendPointsFor(false, ms), pointsFor(false, ms));
    }
  });

  test('frontend playQuiz.js đồng bộ logic giữ chuỗi (shield) và khôi phục khi F5 với computeScore()', async () => {
    const src = await readFile(new URL('../../frontend/js/playQuiz.js', import.meta.url), 'utf8');
    const graceMatch = src.match(/export function gracePeriodMs\(question\) \{[\s\S]*?\n\}/);
    const pointsMatch = src.match(/export function pointsFor\(isCorrect, elapsedMs, question\) \{[\s\S]*?\n\}/);
    const streakMatch = src.match(/export function streakBonusFor\(currentStreak, enabled = true\) \{[\s\S]*?\n\}/);
    const resumeBlock = src.match(/const allowBoosts = isBoostsEnabled\(\);[\s\S]*?activeBoosts\.shield = .*?;/);
    const answerBlock = src.match(/let shieldSaved = false;[\s\S]*?score \+= pts;/);
    assert.ok(graceMatch && pointsMatch && streakMatch && resumeBlock && answerBlock, 'thiếu khối xử lý shield trong playQuiz.js');

    const limit = Number(src.match(/const TIME_LIMIT_MS = ([\d_]+);/)[1].replace(/_/g, ''));
    const minGrace = Number(src.match(/const MIN_GRACE_MS = ([\d_]+);/)[1].replace(/_/g, ''));
    const maxGrace = Number(src.match(/const MAX_GRACE_MS = ([\d_]+);/)[1].replace(/_/g, ''));
    const charsPerSec = Number(src.match(/const CHARS_PER_GRACE_SECOND = ([\d_]+);/)[1].replace(/_/g, ''));
    const streakMin = Number(src.match(/const STREAK_MIN_COUNT = ([\d_]+);/)[1].replace(/_/g, ''));
    const streakStep = Number(src.match(/const STREAK_BONUS_STEP = ([\d_]+);/)[1].replace(/_/g, ''));

    // Tạo harness chạy chính xác hai đoạn logic từ playQuiz.js mà không cần DOM.
    const createHarness = new Function('questions', 'streakBonus', 'boostsEnabled', `
      const TIME_LIMIT_MS = ${limit};
      const MIN_GRACE_MS = ${minGrace};
      const MAX_GRACE_MS = ${maxGrace};
      const CHARS_PER_GRACE_SECOND = ${charsPerSec};
      const STREAK_MIN_COUNT = ${streakMin};
      const STREAK_BONUS_STEP = ${streakStep};
      const state = { quiz: { questions, streakBonus, boostsEnabled } };
      const isStreakBonusEnabled = () => state.quiz?.streakBonus !== false;
      const isBoostsEnabled = () => state.quiz?.boostsEnabled !== false;
      ${graceMatch[0].replace('export ', '')}
      ${pointsMatch[0].replace('export ', '')}
      ${streakMatch[0].replace('export ', '')}
      return {
        resume(attempt) {
          const index = attempt.currentIndex;
          let boostsUsed = { freeze: false, shield: false, fifty: false };
          let activeBoosts = { freeze: false, shield: false, fifty: false };
          let score = 0;
          let streak = 0;
          ${resumeBlock[0]}
          return { score, streak, activeBoosts, boostsUsed };
        },
        step(current, res, { usedFreeze = false, usedShield = false, elapsedMs = 1000, askedQuestion }) {
          let streak = current.streak;
          let score = current.score;
          let activeBoosts = { ...current.activeBoosts };
          ${answerBlock[0]}
          return { score, streak, activeBoosts, shieldSaved };
        },
      };
    `);

    const questions = makeQuestions(5);
    const playSeq = (answers, { streakBonus = true, boostsEnabled = true } = {}) => {
      const h = createHarness(questions, streakBonus, boostsEnabled);
      let cur = { score: 0, streak: 0, activeBoosts: { freeze: false, shield: false, fifty: false } };
      answers.forEach((a, i) => {
        if (boostsEnabled && streakBonus && a.shield) cur.activeBoosts.shield = true;
        const correct = a.choice !== null && a.choice === questions[i].correctIndex;
        cur = h.step(cur, { correct }, {
          usedFreeze: boostsEnabled && Boolean(a.freeze),
          usedShield: cur.activeBoosts.shield,
          elapsedMs: a.elapsedMs,
          askedQuestion: questions[i],
        });
      });
      return cur;
    };

    // 1) Shield bật ở Q0 -> Q0 đúng (vẫn giữ shield) -> Q1 sai (tiêu thụ shield, giữ streak) -> Q2, Q3, Q4 đúng
    const seq1 = [
      { choice: 0, elapsedMs: 1_000, shield: true },
      { choice: 9, elapsedMs: 2_000 }, // sai ở Q1
      { choice: 2, elapsedMs: 1_000 },
      { choice: 3, elapsedMs: 1_000 },
      { choice: 0, elapsedMs: 1_000 },
    ];
    const p1 = playSeq(seq1, { streakBonus: true, boostsEnabled: true });
    const c1 = computeScore(questions, seq1, { streakBonus: true, boostsEnabled: true });
    assert.equal(p1.score, c1.score);
    assert.equal(p1.streak, 4);
    assert.equal(p1.activeBoosts.shield, false);

    // 2) Shield bật ở Q0 -> Q0 sai ngay (tiêu thụ shield ở Q0)
    const seq2 = [
      { choice: 9, elapsedMs: 1_000, shield: true },
      { choice: 1, elapsedMs: 1_000 },
      { choice: 2, elapsedMs: 1_000 },
      { choice: 3, elapsedMs: 1_000 },
      { choice: 0, elapsedMs: 1_000 },
    ];
    const p2 = playSeq(seq2, { streakBonus: true, boostsEnabled: true });
    const c2 = computeScore(questions, seq2, { streakBonus: true, boostsEnabled: true });
    assert.equal(p2.score, c2.score);
    assert.equal(p2.activeBoosts.shield, false);

    // 3) F5 giữa chừng khi đã dùng shield ở Q0 (Q0 đúng -> F5 ở Q1 -> Q1 sai -> Q2..Q4 đúng)
    const hResume = createHarness(questions, true, true);
    const resumedMidShield = hResume.resume({
      currentIndex: 1,
      answered: [{ choice: 0, elapsedMs: 1_000, shield: true, correct: true }],
      boosts: { shield: { index: 0 } },
    });
    assert.equal(resumedMidShield.activeBoosts.shield, true);
    assert.equal(resumedMidShield.boostsUsed.shield, true);
    assert.equal(resumedMidShield.streak, 1);
    let afterF5 = resumedMidShield;
    for (let i = 1; i < seq1.length; i += 1) {
      const a = seq1[i];
      afterF5 = hResume.step(afterF5, { correct: a.choice === questions[i].correctIndex }, {
        usedShield: afterF5.activeBoosts.shield,
        elapsedMs: a.elapsedMs,
        askedQuestion: questions[i],
      });
    }
    assert.equal(afterF5.score, c1.score);

    // F5 sau khi shield đã cứu ở Q0 sai -> activeBoosts.shield = false
    const resumedConsumed = hResume.resume({
      currentIndex: 1,
      answered: [{ choice: 9, elapsedMs: 1_000, shield: true, correct: false }],
      boosts: { shield: { index: 0 } },
    });
    assert.equal(resumedConsumed.activeBoosts.shield, false);
    assert.equal(resumedConsumed.boostsUsed.shield, true);
    assert.equal(resumedConsumed.streak, 0);

    // F5 ngay trước khi trả lời Q1 khi vừa bấm shield ở Q1 -> activeBoosts.shield = true
    const resumedPending = hResume.resume({
      currentIndex: 1,
      answered: [{ choice: 0, elapsedMs: 1_000, correct: true }],
      boosts: { shield: { index: 1 } },
    });
    assert.equal(resumedPending.activeBoosts.shield, true);
    assert.equal(resumedPending.boostsUsed.shield, true);

    // 4) Tắt boosts hoặc tắt streakBonus -> resumeAttempt khóa activeBoosts.shield = false và khớp computeScore
    const hNoBoost = createHarness(questions, true, false);
    const rNoBoost = hNoBoost.resume({
      currentIndex: 1,
      answered: [{ choice: 0, elapsedMs: 1_000, shield: true, freeze: true, correct: true }],
      boosts: { shield: { index: 1 } },
    });
    assert.equal(rNoBoost.activeBoosts.shield, false);
    assert.equal(rNoBoost.score, computeScore(questions.slice(0, 1), [{ choice: 0, elapsedMs: 1_000, shield: true, freeze: true }], { streakBonus: true, boostsEnabled: false }).score);

    const hNoStreak = createHarness(questions, false, true);
    const rNoStreak = hNoStreak.resume({
      currentIndex: 1,
      answered: [{ choice: 0, elapsedMs: 1_000, shield: true, correct: true }],
      boosts: { shield: { index: 1 } },
    });
    assert.equal(rNoStreak.activeBoosts.shield, false);
    assert.equal(rNoStreak.score, computeScore(questions.slice(0, 1), [{ choice: 0, elapsedMs: 1_000, shield: true }], { streakBonus: false, boostsEnabled: true }).score);
  });

});

describe('computeScore — điểm chính thức do máy chủ tính (kèm Streak & Boost)', () => {
  const questions = makeQuestions(); // đáp án đúng: 0, 1, 2, 3, 0

  test('đúng cả 5 câu, mỗi câu 1 giây (không bật streak) → 1.950 điểm', () => {
    const answers = questions.map((q) => ({ choice: q.correctIndex, elapsedMs: 1_000 }));
    assert.deepEqual(computeScore(questions, answers), { score: 1_950, correctCount: 5, completionTime: 5 });
  });

  test('streakBonusFor và computeScore khi bật streakBonus: thưởng từ chuỗi 3 (+30, +60, +90)', () => {
    assert.equal(streakBonusFor(1, true), 0);
    assert.equal(streakBonusFor(2, true), 0);
    assert.equal(streakBonusFor(3, true), 30);
    assert.equal(streakBonusFor(4, true), 60);
    assert.equal(streakBonusFor(5, true), 90);
    assert.equal(streakBonusFor(5, false), 0);

    const answers = questions.map((q) => ({ choice: q.correctIndex, elapsedMs: 1_000 }));
    // 5 câu đúng liên tiếp: 1950 + (30 + 60 + 90) = 2130
    assert.deepEqual(computeScore(questions, answers, { streakBonus: true }), {
      score: 2_130,
      correctCount: 5,
      completionTime: 5,
    });
  });

  test('Boost Đóng băng thời gian (freeze) và Giữ chuỗi (shield) hoạt động đúng trong computeScore', () => {
    // Câu 0, 1 đúng (streak 2); Câu 2 sai nhưng bật shield (streak giữ nguyên = 2); Câu 3, 4 đúng (streak 3 -> +30, streak 4 -> +60).
    // Câu 4 trả lời ở 25s nhưng bật freeze -> vẫn được trọn 390 điểm cơ bản + 60 điểm streak.
    const answers = [
      { choice: 0, elapsedMs: 1_000 },
      { choice: 1, elapsedMs: 1_000 },
      { choice: 0, elapsedMs: 5_000, shield: true }, // câu 2 đáp án đúng là 2 -> trả lời sai nhưng có shield
      { choice: 3, elapsedMs: 1_000 },
      { choice: 0, elapsedMs: 25_000, freeze: true },
    ];
    const r = computeScore(questions, answers, { streakBonus: true });
    assert.equal(r.correctCount, 4);
    assert.equal(r.score, 390 + 390 + 0 + (390 + 30) + (390 + 60));

    // Khi quiz tắt quyền trợ giúp (boostsEnabled: false), cờ freeze và shield gửi lên sẽ bị bỏ qua
    const rBoostOff = computeScore(questions, answers, { streakBonus: true, boostsEnabled: false });
    assert.equal(rBoostOff.correctCount, 4);
    // Câu 2 sai làm đứt chuỗi -> câu 3 và câu 4 không có thưởng chuỗi; câu 4 ở 25s chỉ còn điểm theo thời gian thực
    assert.equal(rBoostOff.score, 390 + 390 + 0 + 390 + pointsFor(true, 25_000, questions[4]));
  });

  test('hết giờ (choice null) = 0 điểm và tính đủ 30 giây', () => {
    const answers = questions.map((q, i) => (i === 0
      ? { choice: null, elapsedMs: 4_000 }
      : { choice: q.correctIndex, elapsedMs: 1_000 }));
    const r = computeScore(questions, answers);
    assert.equal(r.correctCount, 4);
    assert.equal(r.score, 4 * 390);
    assert.equal(r.completionTime, 30 + 4 * 1);
  });

  test('chọn sai = 0 điểm cho câu đó', () => {
    const answers = questions.map((q) => ({ choice: (q.correctIndex + 1) % 4, elapsedMs: 1_000 }));
    assert.deepEqual(computeScore(questions, answers), { score: 0, correctCount: 0, completionTime: 5 });
  });

  test('elapsedMs âm, quá 30 giây hoặc không phải số bị kẹp về 0–30000', () => {
    const answers = [
      { choice: 0, elapsedMs: -50_000 },
      { choice: 1, elapsedMs: 999_999 },
      { choice: 2, elapsedMs: 'abc' },
      { choice: 3 },
      { choice: 0, elapsedMs: 30_000 },
    ];
    const r = computeScore(questions, answers);
    assert.equal(r.score, 390 + 100 + 390 + 390 + 100);
    assert.equal(r.completionTime, 60);
  });

  test('choice ngoài 0–3 bị tính là sai, không làm sập máy chủ', () => {
    const answers = questions.map(() => ({ choice: 9, elapsedMs: 1_000 }));
    assert.equal(computeScore(questions, answers).correctCount, 0);
  });

  test('bài làm thiếu câu hoặc không phải mảng → 400', () => {
    assert.throws(() => computeScore(questions, questions.slice(0, 4).map(() => ({ choice: 0, elapsedMs: 0 }))),
      appError(400, /Dữ liệu bài làm không hợp lệ/));
    assert.throws(() => computeScore(questions, undefined), appError(400));
    assert.throws(() => computeScore(questions, { choice: 0 }), appError(400));
  });
});

describe('pickFiftyFiftyWrongIndices & validateQuestionImage — Boost 50/50 và ảnh minh họa', () => {
  test('pickFiftyFiftyWrongIndices trả đúng 2 đáp án sai cho câu single và từ chối boolean/multiple', () => {
    const singleQ = { questionType: 'single', question: 'Câu 4 lựa chọn?', options: ['A', 'B', 'C', 'D'], correctIndex: 2 };
    const removed = pickFiftyFiftyWrongIndices(singleQ, 'seed-123');
    assert.equal(removed.length, 2);
    assert.equal(removed.includes(2), false);

    const boolQ = { questionType: 'boolean', question: 'Đúng hay sai?', options: ['Đúng', 'Sai'], correctIndex: 0 };
    assert.throws(() => pickFiftyFiftyWrongIndices(boolQ, 'seed'), appError(400, /không áp dụng/));

    const multiQ = { questionType: 'multiple', question: 'Chọn nhiều?', options: ['A', 'B', 'C', 'D'], correctIndices: [0, 1] };
    assert.throws(() => pickFiftyFiftyWrongIndices(multiQ, 'seed'), appError(400, /không áp dụng/));
  });

  test('validateQuestionImage chấp nhận URL http(s), data:image base64 và từ chối giao thức lạ', () => {
    assert.equal(validateQuestionImage('', 1), null);
    assert.equal(validateQuestionImage('https://example.com/photo.jpg', 1), 'https://example.com/photo.jpg');
    const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    assert.equal(validateQuestionImage(tinyPng, 2), tinyPng);
    assert.throws(() => validateQuestionImage('javascript:alert(1)', 3), appError(400, /đường dẫn ảnh phải bắt đầu bằng http/));

    const qs = makeQuestions();
    qs[0].imageUrl = 'https://example.com/banner.webp';
    const validated = validateQuestions(qs);
    assert.equal(validated[0].imageUrl, 'https://example.com/banner.webp');
    assert.equal('imageUrl' in validated[1], false);
  });
});

describe('playerKey — mã người chơi ẩn danh', () => {
  const id = '3f2b8c1e-5a4d-4e6f-9a7b-1c2d3e4f5a6b';
  test('ổn định, khác nhau giữa các quiz, vừa cột 15 ký tự và không để lộ mã gốc', () => {
    const key = playerKey('quiz-a', id);
    assert.equal(key, playerKey('quiz-a', id.toUpperCase()));
    assert.notEqual(key, playerKey('quiz-b', id));
    assert.match(key, /^p[\w-]{14}$/);
    assert.ok(!key.includes(id.slice(0, 8)));
  });

  test('từ chối số điện thoại và mã sai định dạng', () => {
    for (const bad of ['0912345678', '', null, undefined, ['x'], 'abc']) {
      assert.throws(() => playerKey('quiz-a', bad), appError(400, /tải lại trang/));
    }
  });
});

describe('normalizeName — họ tên', () => {
  test('giữ dấu tiếng Việt và gộp khoảng trắng thừa', () => {
    assert.equal(normalizeName('  Nguyễn   Văn  Ánh '), 'Nguyễn Văn Ánh');
  });

  test('từ chối tên quá ngắn hoặc quá dài', () => {
    assert.throws(() => normalizeName('A'), appError(400, /Họ tên phải dài từ 2 đến 100/));
    assert.throws(() => normalizeName('a'.repeat(101)), appError(400));
  });

  test('từ chối ký tự HTML/mã và chuỗi số dài (SĐT nhập nhầm ô)', () => {
    assert.throws(() => normalizeName('<script>alert(1)</script>'), appError(400, /không được có các ký tự/));
    assert.throws(() => normalizeName('Lan 0912345678'), appError(400, /3 chữ số liền nhau/));
  });
});

describe('validateQuestions — bộ câu hỏi (tự soạn và đầu ra AI)', () => {
  test('bộ hợp lệ được chuẩn hoá khoảng trắng', () => {
    const raw = makeQuestions();
    raw[0].question = '  Câu   hỏi   có  khoảng trắng thừa? ';
    const out = validateQuestions(raw);
    assert.equal(out.length, 5);
    assert.equal(out[0].question, 'Câu hỏi có khoảng trắng thừa?');
  });

  test('quiz có từ 3 đến 10 câu', () => {
    assert.equal(validateQuestions(makeQuestions(3)).length, 3);
    assert.equal(validateQuestions(makeQuestions(10)).length, 10);
    assert.throws(() => validateQuestions(makeQuestions(2)), appError(400, /từ 3 đến 10 câu/));
    assert.throws(() => validateQuestions(makeQuestions(11)), appError(400, /từ 3 đến 10 câu/));
    assert.throws(() => validateQuestions('không phải mảng'), appError(400));
  });

  test('AI soạn: buộc đúng số câu đã chọn', () => {
    assert.equal(validateQuestions(makeQuestions(7), { count: 7 }).length, 7);
    assert.throws(() => validateQuestions(makeQuestions(6), { count: 7 }), appError(400, /đúng 7 câu/));
  });

  test('câu trắc nghiệm phải có đúng 4 đáp án, không trống', () => {
    const three = makeQuestions();
    three[1].options = ['A1', 'B1', 'C1'];
    assert.throws(() => validateQuestions(three), appError(400, /Câu 2: dạng trắc nghiệm phải có 4 đáp án/));
    const blank = makeQuestions();
    blank[2].options[3] = '   ';
    assert.throws(() => validateQuestions(blank), appError(400, /Câu 3: dạng trắc nghiệm phải có 4 đáp án/));
    const tooLong = makeQuestions();
    tooLong[0].options[1] = 'x'.repeat(151);
    assert.throws(() => validateQuestions(tooLong), appError(400, /Câu 1, đáp án B/));
  });

  test('các đáp án không được trùng nhau (không phân biệt hoa thường)', () => {
    const raw = makeQuestions();
    raw[3].options = ['Hà Nội', 'hà nội', 'Huế', 'Đà Nẵng'];
    assert.throws(() => validateQuestions(raw), appError(400, /Câu 4: các đáp án không được trùng nhau/));
  });

  test('câu Đúng/Sai: 2 đáp án, đáp án đúng 0–1', () => {
    const raw = makeQuestions();
    raw[0] = { questionType: 'boolean', question: 'Trái đất quay quanh Mặt trời?', options: [], correctIndex: 0 };
    const out = validateQuestions(raw);
    assert.equal(out[0].questionType, 'boolean');
    assert.deepEqual(out[0].options, ['Đúng', 'Sai']);
    raw[0].correctIndex = 2;
    assert.throws(() => validateQuestions(raw), appError(400, /Câu 1: chưa chọn đáp án đúng/));
  });

  test('câu chọn nhiều: lưu correctIndices và mã 100 + bitmask', () => {
    const raw = makeQuestions();
    raw[1] = { questionType: 'multiple', question: 'Những màu nào là màu cơ bản?', options: ['Đỏ', 'Xanh lá', 'Vàng', 'Xanh dương'], correctIndices: [2, 0] };
    const out = validateQuestions(raw);
    assert.equal(out[1].questionType, 'multiple');
    assert.deepEqual(out[1].correctIndices, [0, 2]);
    assert.equal(out[1].correctIndex, encodeMultiChoice([0, 2]));
    raw[1].correctIndices = [];
    raw[1].correctIndex = -1;
    assert.throws(() => validateQuestions(raw), appError(400, /Câu 2 \(Chọn nhiều đáp án\): chưa chọn đáp án đúng/));
  });

  test('admin chọn rõ "single" thì không tự đổi thành Đúng/Sai khi để trống 2 đáp án', () => {
    assert.equal(inferQuestionType({ questionType: 'single', options: ['A', 'B', '', ''] }), 'single');
    assert.equal(inferQuestionType({ options: ['A', 'B', '', ''] }), 'boolean');
  });

  test('đáp án đúng phải là số nguyên 0–3', () => {
    for (const bad of [undefined, 4, -1, 1.5, 'x']) {
      const raw = makeQuestions();
      raw[4].correctIndex = bad;
      assert.throws(() => validateQuestions(raw), appError(400, /Câu 5: chưa chọn đáp án đúng/), `phải từ chối ${bad}`);
    }
  });

  test('nội dung câu hỏi 5–300 ký tự', () => {
    const short = makeQuestions();
    short[0].question = 'Hỏi';
    assert.throws(() => validateQuestions(short), appError(400, /Câu 1: nội dung câu hỏi/));
    const long = makeQuestions();
    long[0].question = 'x'.repeat(301);
    assert.throws(() => validateQuestions(long), appError(400));
  });

  test('nguồn tài liệu của AI giữ tối đa 3, giải thích cắt ở 400 ký tự', () => {
    const raw = makeQuestions();
    raw[0].sources = ['Tài liệu 1', 'Tài liệu 2', 'Tài liệu 3', 'Tài liệu 4', ''];
    raw[0].explanation = 'y'.repeat(500);
    const out = validateQuestions(raw);
    assert.deepEqual(out[0].sources, ['Tài liệu 1', 'Tài liệu 2', 'Tài liệu 3']);
    assert.equal(out[0].explanation.length, 400);
    assert.equal('sources' in out[1], false);
  });

  test('câu trích chỉ lưu khi có nguồn và cắt ở 300 ký tự', () => {
    const raw = makeQuestions();
    raw[0].sources = ['Tài liệu 1'];
    raw[0].sourceQuote = 'z'.repeat(400);
    raw[1].sourceQuote = 'không có nguồn';
    const out = validateQuestions(raw);
    assert.equal(out[0].sourceQuote.length, 300);
    assert.equal('sourceQuote' in out[1], false);
  });
});

describe('toPublicQuiz — dữ liệu gửi cho người chơi', () => {
  test('không lộ correctIndex, explanation, sources', () => {
    const questions = validateQuestions(makeQuestions().map((q) => ({ ...q, sources: ['Tài liệu mật'], sourceQuote: 'Tài liệu mật' })));
    const pub = toPublicQuiz({ id: 'id-1', title: 'Quiz thử', topic: null, questions, owner_id: 7 });
    assert.equal(pub.timeLimitSeconds, 30);
    assert.deepEqual(Object.keys(pub).sort(), ['id', 'questions', 'timeLimitSeconds', 'title', 'topic']);
    for (const q of pub.questions) assert.deepEqual(Object.keys(q).sort(), ['options', 'question', 'questionType']);
    assert.equal(JSON.stringify(pub).includes('correctIndex'), false);
    assert.equal(JSON.stringify(pub).includes('Tài liệu mật'), false);

    const pubWithSettings = toPublicQuiz({
      id: 'id-2', title: 'Quiz cài đặt', topic: null, questions, streak_bonus: false, boosts_enabled: false,
    });
    assert.equal(pubWithSettings.streakBonus, false);
    assert.equal(pubWithSettings.boostsEnabled, false);
  });
});

describe('normalizeChoice & answerResult — chấm từng câu theo dạng câu hỏi', () => {
  const single = { questionType: 'single', question: 'Câu đơn?', options: ['A', 'B', 'C', 'D'], correctIndex: 2, explanation: 'Vì C.' };
  const bool = { questionType: 'boolean', question: 'Đúng hay sai?', options: ['Đúng', 'Sai'], correctIndex: 1, explanation: '' };
  const multi = validateQuestions([
    { questionType: 'multiple', question: 'Chọn các số chẵn', options: ['1', '2', '3', '4'], correctIndices: [1, 3] },
    ...makeQuestions().slice(1),
  ])[0];
  const multiOne = { questionType: 'multiple', question: 'Chỉ một đáp án đúng', options: ['A', 'B', 'C', 'D'], correctIndex: 2 };

  test('single: nhận 0–3, từ chối ngoài khoảng, null = hết giờ', () => {
    assert.equal(normalizeChoice(single, 3), 3);
    assert.equal(normalizeChoice(single, '1'), 1);
    assert.equal(normalizeChoice(single, null), null);
    for (const bad of [4, -1, 1.5, 'x', [1], 101, {}]) {
      assert.throws(() => normalizeChoice(single, bad), appError(400, /Đáp án không hợp lệ/), `phải từ chối ${JSON.stringify(bad)}`);
    }
  });

  test('boolean: chỉ nhận 0 hoặc 1', () => {
    assert.equal(normalizeChoice(bool, 1), 1);
    assert.throws(() => normalizeChoice(bool, 2), appError(400));
  });

  test('multiple: nhận mã 100 + bitmask (cách trình duyệt gửi), mảng chỉ số hoặc 1 chỉ số', () => {
    const encoded = encodeMultiChoice([1, 3]);
    assert.equal(normalizeChoice(multi, encoded), encoded);
    assert.equal(normalizeChoice(multi, [3, 1]), encoded);
    assert.equal(normalizeChoice(multi, 1), encodeMultiChoice([1]));
    for (const bad of [100, 116, 999, [], [4], ['x'], 'abc']) {
      assert.throws(() => normalizeChoice(multi, bad), appError(400), `phải từ chối ${JSON.stringify(bad)}`);
    }
  });

  test('multiple: chỉ đúng khi chọn đủ và không thừa đáp án', () => {
    assert.equal(answerResult(multi, normalizeChoice(multi, [1, 3])).correct, true);
    assert.equal(answerResult(multi, normalizeChoice(multi, [1])).correct, false);
    assert.equal(answerResult(multi, normalizeChoice(multi, [1, 2, 3])).correct, false);
    assert.deepEqual(answerResult(multi, null).correctIndices, [1, 3]);
  });

  test('câu "chọn nhiều" chỉ có 1 đáp án đúng vẫn trả correctIndices đầy đủ và chấm đúng', () => {
    assert.deepEqual(correctIndicesOf(multiOne), [2]);
    assert.equal(isAnswerCorrect(multiOne, encodeMultiChoice([2])), true);
  });

  test('answerResult của single/boolean trả correctIndex, correctIndices và giải thích', () => {
    assert.deepEqual(answerResult(single, 2), { correct: true, correctIndex: 2, correctIndices: [2], explanation: 'Vì C.' });
    assert.equal(answerResult(bool, 0).correct, false);
  });

  test('computeScore chấm đúng câu chọn nhiều đã lưu dạng mã', () => {
    const qs = [multi, ...validateQuestions(makeQuestions()).slice(1)];
    const answers = qs.map((q, i) => ({ choice: i === 0 ? encodeMultiChoice([1, 3]) : q.correctIndex, elapsedMs: 1_000 }));
    const r = computeScore(qs, answers);
    assert.equal(r.correctCount, 5);
    assert.equal(r.score, 5 * 390);
  });
});

describe('Trạng thái và thời hạn mở quiz (draft/published, startsAt/endsAt)', () => {
  test('validateQuizStatus chỉ nhận draft hoặc published', () => {
    assert.equal(validateQuizStatus(undefined, 'draft'), 'draft');
    assert.equal(validateQuizStatus('draft'), 'draft');
    assert.equal(validateQuizStatus('published'), 'published');
    assert.throws(() => validateQuizStatus('archived'), appError(400, /Trạng thái quiz không hợp lệ/));
  });

  test('validateSchedule kiểm tra định dạng ngày giờ và bắt buộc giờ kết thúc sau giờ mở', () => {
    assert.deepEqual(validateSchedule({}), { startsAt: null, endsAt: null });
    const valid = validateSchedule({ startsAt: '2026-05-01T08:00:00Z', endsAt: '2026-05-02T08:00:00Z' });
    assert.equal(valid.startsAt, '2026-05-01T08:00:00.000Z');
    assert.equal(valid.endsAt, '2026-05-02T08:00:00.000Z');
    assert.throws(
      () => validateSchedule({ startsAt: '2026-05-02T08:00:00Z', endsAt: '2026-05-01T08:00:00Z' }),
      appError(400, /phải sau thời gian bắt đầu/),
    );
    assert.throws(() => validateSchedule({ startsAt: 'ngay-sai' }), appError(400, /Thời gian bắt đầu không hợp lệ/));
  });

  test('getQuizAvailability phân loại đúng draft, scheduled, expired, active', () => {
    const now = new Date('2026-05-10T12:00:00Z');
    assert.equal(getQuizAvailability({ status: 'draft' }, now).state, 'draft');
    assert.equal(getQuizAvailability({ status: 'published', starts_at: '2026-05-11T00:00:00Z' }, now).state, 'scheduled');
    assert.equal(getQuizAvailability({ status: 'published', ends_at: '2026-05-09T00:00:00Z' }, now).state, 'expired');
    assert.match(getQuizAvailability({ status: 'published', starts_at: '2026-05-11T17:30:00Z' }, now).message, /mở lúc 00:30 ngày 12\/0?5\/2026/);
    assert.equal(getQuizAvailability({
      status: 'published',
      starts_at: '2026-05-01T00:00:00Z',
      ends_at: '2026-05-20T00:00:00Z',
    }, now).state, 'active');
  });
});

describe('Hàm phụ trợ', () => {
  test('validateTitle 3–200 ký tự', () => {
    assert.equal(validateTitle('  Quiz   mùa hè '), 'Quiz mùa hè');
    assert.throws(() => validateTitle('ab'), appError(400, /Tên quiz/));
  });

  test('normalizePlayId: trống → null, UUID hợp lệ → chữ thường, sai → 400', () => {
    assert.equal(normalizePlayId(undefined), null);
    assert.equal(normalizePlayId(''), null);
    assert.equal(normalizePlayId('3F2504E0-4F89-11D3-9A0C-0305E82C3301'), '3f2504e0-4f89-11d3-9a0c-0305e82c3301');
    assert.throws(() => normalizePlayId('khong-phai-uuid'), appError(400, /Mã lượt chơi/));
  });
});

describe('Số câu do admin chọn khi tạo bằng AI (3–10) và cơ cấu dạng câu', () => {
  test('normalizeQuestionCount: 3–10 giữ nguyên, thiếu hoặc không hợp lệ thì về 5', () => {
    assert.equal(normalizeQuestionCount(3), 3);
    assert.equal(normalizeQuestionCount('10'), 10);
    for (const bad of [undefined, null, '', 2, 11, 4.5, 'abc', [], {}]) {
      assert.equal(normalizeQuestionCount(bad), 5, `phải về 5 với ${JSON.stringify(bad)}`);
    }
  });

  test('questionTypeMix: đủ N câu, mỗi dạng ít nhất 1 câu', () => {
    assert.deepEqual(questionTypeMix(3), { single: 1, boolean: 1, multiple: 1 });
    assert.deepEqual(questionTypeMix(5), { single: 3, boolean: 1, multiple: 1 });
    assert.deepEqual(questionTypeMix(10), { single: 6, boolean: 2, multiple: 2 });
    for (let n = 3; n <= 10; n += 1) {
      const mix = questionTypeMix(n);
      assert.equal(mix.single + mix.boolean + mix.multiple, n);
      assert.ok(mix.single >= 1 && mix.boolean >= 1 && mix.multiple >= 1, `thiếu dạng câu khi N = ${n}`);
    }
  });

  test('missingQuestionTypes: chỉ ra dạng còn thiếu trong bộ đề', () => {
    const qs = makeQuestions(3);
    assert.deepEqual(missingQuestionTypes(qs), ['boolean', 'multiple']);
    qs[1] = { questionType: 'boolean', question: 'Đúng hay sai?', options: ['Đúng', 'Sai'], correctIndex: 0 };
    qs[2] = { questionType: 'multiple', question: 'Chọn các ý đúng', options: ['A', 'B', 'C', 'D'], correctIndices: [0, 2] };
    assert.deepEqual(missingQuestionTypes(qs), []);
  });

  test('câu chọn nhiều có thể chỉ có 1 đáp án đúng; phải chọn đúng cả tập', () => {
    const [q] = validateQuestions([
      { questionType: 'multiple', question: 'Ý nào sau đây đúng?', options: ['A1', 'B1', 'C1', 'D1'], correctIndices: [2] },
      ...makeQuestions(2),
    ]);
    assert.deepEqual(correctIndicesOf(q), [2]);
    assert.equal(isAnswerCorrect(q, encodeMultiChoice([2])), true);
    assert.equal(isAnswerCorrect(q, encodeMultiChoice([2, 3])), false);
  });

  test('chấm điểm quiz 10 câu đúng hết, có thưởng chuỗi tăng dần', () => {
    const questions = validateQuestions(makeQuestions(10));
    const answers = questions.map((q) => ({ choice: q.correctIndex, elapsedMs: 500 }));
    const bonus = [3, 4, 5, 6, 7, 8, 9, 10].reduce((sum, s) => sum + streakBonusFor(s, true), 0);
    const r = computeScore(questions, answers, { streakBonus: true });
    assert.equal(r.correctCount, 10);
    assert.equal(r.score, 10 * 390 + bonus);
    assert.equal(bonus, 30 * (1 + 2 + 3 + 4 + 5 + 6 + 7 + 8));
  });
});

describe('normalizeHashtags & validateImageCredit — Hashtag chia sẻ và ghi nguồn ảnh Unsplash', () => {
  test('normalizeHashtags chuẩn hoá dấu #, loại trùng lặp và ký tự nguy hiểm', () => {
    assert.equal(normalizeHashtags(''), null);
    assert.equal(normalizeHashtags(null), null);
    assert.equal(normalizeHashtags('CafeSach, #UuDai  #cafesach #TenShop'), '#CafeSach #UuDai #TenShop');
    assert.equal(normalizeHashtags('<script> #Sale50%'), '#script #Sale50');
  });

  test('validateImageCredit giữ tên nhiếp ảnh gia và đường dẫn Unsplash hợp lệ', () => {
    assert.equal(validateImageCredit(null), null);
    assert.equal(validateImageCredit({ name: '   ' }), null);
    const credit = validateImageCredit({
      name: '  Nguyen Photographer ',
      authorUrl: 'https://unsplash.com/@nguyen?utm_source=lazifai&utm_medium=referral',
      unsplashUrl: 'https://unsplash.com/?utm_source=lazifai&utm_medium=referral',
    });
    assert.deepEqual(credit, {
      name: 'Nguyen Photographer',
      authorUrl: 'https://unsplash.com/@nguyen?utm_source=lazifai&utm_medium=referral',
      unsplashUrl: 'https://unsplash.com/?utm_source=lazifai&utm_medium=referral',
    });

    const qs = makeQuestions(3);
    qs[0].imageUrl = 'https://images.unsplash.com/photo-123';
    qs[0].imageCredit = credit;
    const validated = validateQuestions(qs);
    assert.deepEqual(validated[0].imageCredit, credit);

    const pub = toPublicQuiz({
      id: 'id-unsplash',
      title: 'Quiz Cà Phê',
      topic: 'Cà phê',
      hashtags: 'CafeSach #MiniGame',
      questions: validated,
    });
    assert.equal(pub.hashtags, '#CafeSach #MiniGame');
    assert.deepEqual(pub.questions[0].imageCredit, credit);

    const rawDoc = '=== GIỚI THIỆU ===\nTruy cập https://example.com/shop ngay.\nCà phê Arabica Cầu Đất trồng ở độ cao 1600m, vị chua thanh và hương hoa quả.\nCâu trang trí lặp lại nhiều lần không liên quan tới sản phẩm.'.repeat(3);
    const compressed = compressContextText(rawDoc, 'Cà phê Arabica Cầu Đất', 200);
    assert.ok(compressed.length <= 200);
    assert.equal(compressed.includes('https://'), false);
    assert.ok(compressed.includes('Arabica'));

    const ctxList = compressContexts([
      { docId: 'd1', title: 'Tài liệu 1', text: rawDoc },
      { docId: 'd2', title: 'Tài liệu 2', text: rawDoc },
    ], 'Arabica', { maxPerChunk: 180, maxTotalChars: 300 });
    assert.ok(ctxList.length >= 1);

    assert.equal(cleanExplanation('Đáp án đúng là vì: hạt Arabica trồng ở độ cao 1600m.'), 'Hạt Arabica trồng ở độ cao 1600m.');

    const compactAiOutput = normalizeQuizShape({
      t: 'Thử thách Arabica',
      q: [
        { k: 's', q: 'Độ cao trồng Arabica Cầu Đất là bao nhiêu?', o: ['800m', '1200m', '1600m', '2000m'], a: [2], e: 'Đáp án đúng là vì: vùng Cầu Đất cao 1600m.' },
        { k: 'b', q: 'Arabica có vị chua thanh tự nhiên?', a: 0, e: 'Giải thích: đặc trưng của Arabica là chua thanh.' },
        { k: 'm', q: 'Đặc điểm nào thuộc về Arabica Cầu Đất?', o: ['Cao 1600m', 'Hương hoa quả', 'Đắng gắt', 'Hạt tròn'], a: [0, 1], e: 'Trồng ở 1600m và có hương hoa quả.' },
      ],
    });
    const compactValidated = validateQuestions(compactAiOutput.questions, { count: 3 });
    assert.equal(compactValidated.length, 3);
    assert.equal(compactValidated[0].correctIndex, 2);
    assert.deepEqual(compactValidated[1].options, ['Đúng', 'Sai']);
    assert.deepEqual(compactValidated[2].correctIndices, [0, 1]);
  });
});

describe('Phân loại quiz công khai & lịch Daily Quiz (06:00 GMT+7 từ 24/10/2024)', () => {
  test('normalizeQuizCategory nhận mã chuẩn, nhãn tiếng Việt và tự suy luận theo từ khóa y khoa', () => {
    assert.equal(normalizeQuizCategory('giai-phau'), 'giai-phau');
    assert.equal(normalizeQuizCategory('Dược lý'), 'duoc-ly');
    assert.equal(normalizeQuizCategory('', { topic: 'Giải phẫu các nhóm cơ chi trên' }), 'giai-phau');
    assert.equal(normalizeQuizCategory('', { topic: 'Sinh lý tuần hoàn và chu kỳ tim' }), 'sinh-ly');
    assert.equal(normalizeQuizCategory('', { title: 'Bệnh học tăng huyết áp' }), 'benh-hoc');
    assert.equal(normalizeQuizCategory('', { topic: 'Kháng sinh Beta-lactam và liều dùng' }), 'duoc-ly');
    assert.equal(normalizeQuizCategory('', { topic: 'Tiếp cận lâm sàng đau ngực cấp' }), 'lam-sang');
    assert.equal(normalizeQuizCategory('', { topic: 'Kiến thức tổng quát' }), 'khac');
  });

  test('dailyQuizWindow tính đúng ngày và số thứ tự từ 24/10/2024 với mốc chuyển ngày 06:00 GMT+7', () => {
    // 24/10/2024 06:00:00 GMT+7 = 23/10/2024 23:00:00 UTC → Daily Quiz 1
    const d1 = dailyQuizWindow(new Date('2024-10-23T23:00:00.000Z'));
    assert.equal(d1.dailyDate, '2024-10-24');
    assert.equal(d1.dailyNumber, 1);
    assert.equal(d1.nextRolloverAt.toISOString(), '2024-10-24T23:00:00.000Z');
    assert.equal(d1.msUntilNextRollover, 86_400_000);

    // 25/10/2024 05:59:00 GMT+7 = 24/10/2024 22:59:00 UTC → vẫn thuộc ngày 24/10/2024 (Daily Quiz 1)
    const beforeRollover = dailyQuizWindow(new Date('2024-10-24T22:59:00.000Z'));
    assert.equal(beforeRollover.dailyDate, '2024-10-24');
    assert.equal(beforeRollover.dailyNumber, 1);
    assert.equal(beforeRollover.msUntilNextRollover, 60_000);

    // 25/10/2024 06:00:00 GMT+7 = 24/10/2024 23:00:00 UTC → chuyển sang Daily Quiz 2
    const d2 = dailyQuizWindow(new Date('2024-10-24T23:00:00.000Z'));
    assert.equal(d2.dailyDate, '2024-10-25');
    assert.equal(d2.dailyNumber, 2);
  });

  test('pickDailyTopic ưu tiên chủ đề chưa dùng gần đây và không lỗi khi đã dùng hết vòng', () => {
    const allButOne = DAILY_QUIZ_TOPICS.slice(0, -1).map((t) => t.topic);
    const picked = pickDailyTopic(allButOne, () => 0.5);
    assert.equal(picked.topic, DAILY_QUIZ_TOPICS[DAILY_QUIZ_TOPICS.length - 1].topic);

    const allUsed = DAILY_QUIZ_TOPICS.map((t) => t.topic);
    const fallback = pickDailyTopic(allUsed, () => 0);
    assert.equal(fallback.topic, DAILY_QUIZ_TOPICS[0].topic);
  });

  test('pickDailyTopic chỉ lấy chủ đề có trong sách khi được yêu cầu, đủ dùng cho 14 ngày không lặp', () => {
    const recent = [];
    for (let i = 0; i < 14; i += 1) {
      const picked = pickDailyTopic(recent, () => 0.999, { libraryOnly: true });
      assert.equal(picked.inLibrary, true);
      assert.ok(!recent.includes(picked.topic));
      recent.push(picked.topic);
    }
    assert.deepEqual([1, 2, 3, 4].map(usesLibraryTopic), [true, true, false, true]);
  });
});

test('shuffleOptions rải đều vị trí đáp án đúng mà không đổi đáp án', () => {
  const single = { questionType: 'single', question: 'Cơ nào khép tay?', options: ['Cơ ngực lớn', 'Cơ delta', 'Cơ thang', 'Cơ trên gai'], correctIndex: 0, explanation: 'Cơ ngực lớn khép cánh tay.' };
  const multiple = { ...single, questionType: 'multiple', correctIndex: 103, correctIndices: [0, 1] };
  const seen = [0, 0, 0, 0];
  for (let i = 0; i < 400; i += 1) {
    const [one, many] = shuffleOptions([single, multiple]);
    assert.equal(one.options[one.correctIndex], 'Cơ ngực lớn');
    assert.deepEqual(many.correctIndices.map((k) => many.options[k]).sort(), ['Cơ delta', 'Cơ ngực lớn']);
    assert.equal(many.correctIndex, 100 + many.correctIndices.reduce((sum, k) => sum + 2 ** k, 0));
    seen[one.correctIndex] += 1;
  }
  assert.ok(seen.every((n) => n > 50), String(seen));
});

test('shuffleOptions giữ thứ tự của Đúng/Sai, dãy số tăng dần và đáp án nhắc tới chữ cái', () => {
  const last = () => 0;
  const base = { questionType: 'single', question: 'Câu hỏi', correctIndex: 1, explanation: '' };
  const kept = [
    { ...base, questionType: 'boolean', options: ['Đúng', 'Sai'] },
    { ...base, options: ['5 cm', '10 cm', '25 cm', '40 cm'] },
    { ...base, options: ['Gan', 'Lách', 'Cả A và B', 'Thận'] },
    { ...base, options: ['Gan', 'Lách', 'Tụy', 'Thận'], explanation: 'Đáp án B đúng vì lách nằm bên trái.' },
  ];
  assert.deepEqual(shuffleOptions(kept, last), kept);
  assert.notDeepEqual(shuffleOptions([{ ...base, options: ['Dây V', 'Dây VII', 'Dây IX', 'Dây X'] }], last)[0].options[0], 'Dây V');
});

describe('isQuizOwner', () => {
  test('chỉ chủ quiz mới có quyền, quiz không có chủ thì không ai có quyền', () => {
    assert.equal(isQuizOwner({ owner_id: 'a' }, 'a'), true);
    assert.equal(isQuizOwner({ owner_id: 'a' }, 'b'), false);
    assert.equal(isQuizOwner({ owner_id: null }, 'a'), false);
    assert.equal(isQuizOwner({ owner_id: null }, null), false);
  });
});

test('vietnamStamp ghi giờ Việt Nam cho file CSV, kể cả khi đã sang ngày khác', () => {
  assert.equal(vietnamStamp('2026-12-29T08:33:00Z'), '29/12/2026 15:33');
  assert.equal(vietnamStamp('2026-12-31T17:05:00Z'), '01/01/2027 00:05');
});

test('assertNotEnded: không công khai được quiz đã qua giờ đóng', () => {
  const now = Date.parse('2026-12-29T08:00:00Z');
  assert.throws(() => assertNotEnded('published', '2026-12-29T07:59:00Z', now), appError(400, /Giờ đóng của quiz đã qua/));
  assertNotEnded('published', '2026-12-29T08:01:00Z', now);
  assertNotEnded('published', null, now);
  assertNotEnded('draft', '2026-12-29T07:59:00Z', now);
});
