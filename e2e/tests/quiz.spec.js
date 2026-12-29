// Soạn, công khai, làm quiz, lưu điểm và các tình huống mạng lỗi, tải lại trang.
import {
  test, expect, QUESTIONS, createQuiz, leaveCelebration, logIn, newPerson, pickAnswer, playQuiz, rightChoices, toNumber,
  waitForQuestion, wrongChoices,
} from '../support/fixtures.js';

test('tự soạn quiz, công khai, người khác thấy trong Danh sách quiz', async ({ page, account, otherDevice }) => {
  const title = `Đề tự soạn ${account.username}`;
  await page.goto('/#tao-quiz');
  await logIn(page, account);
  await page.locator('#tab-manual').click();
  await page.locator('#manual-title').fill(title);
  const editors = page.locator('#question-editors .q-editor');
  for (let i = await editors.count(); i > 3; i -= 1) await editors.last().locator('.q-remove-btn').click();
  await expect(editors).toHaveCount(3);
  for (let i = 0; i < 3; i += 1) {
    const editor = editors.nth(i);
    await editor.locator('.q-text').fill(`Câu hỏi số ${i + 1} của đề tự soạn?`);
    for (let j = 0; j < 4; j += 1) await editor.locator('.q-opt').nth(j).fill(`Lựa chọn ${i + 1}.${j + 1}`);
    if (i < 2) await editor.locator('.opt-pick').nth(i).click();
  }

  // Câu 3 chưa chọn đáp án đúng nên chưa lưu được.
  await page.locator('#manual-submit').click();
  await expect(page.locator('#toasts')).toContainText('đáp án đúng');
  await editors.nth(2).locator('.opt-pick').nth(2).click();
  await page.locator('#manual-submit').click();
  await expect(page.locator('#created-result')).toContainText('Chưa mở cho người chơi');

  await page.getByRole('button', { name: 'Công khai quiz ngay' }).click();
  await expect(page.locator('#created-result')).toContainText('Quiz đã công khai');
  await expect(page.getByLabel('Đường dẫn quiz')).toHaveValue(/\/\?quiz=[0-9a-f-]{36}$/);

  const visitor = await otherDevice();
  await visitor.goto('/#bo-cau-hoi');
  await visitor.locator('#bank-search').fill(title);
  const row = visitor.locator('#bank-list-wrap .bank-row').filter({ hasText: title });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('3');
});

test('mở link quiz, làm đủ ba dạng câu, lưu điểm và lên bảng xếp hạng', async ({ page, account }) => {
  const quiz = await createQuiz(account.api);
  await page.goto(`/?quiz=${quiz.id}`);
  await expect(page.locator('#intro-title')).toHaveText(quiz.title);
  await page.locator('#start-btn').click();
  const preview = await playQuiz(page, [true, true, true, false, true]);

  await expect(page.locator('#result-detail')).toContainText('Đúng 4/5 câu');
  await leaveCelebration(page);
  const score = toNumber(await page.locator('#result-score').textContent());
  // Bốn câu đúng, câu thứ ba liên tiếp có thưởng chuỗi 30 điểm.
  expect(score).toBeGreaterThan(4 * 100 + 30);
  expect(score).toBeLessThanOrEqual(4 * 390 + 30);
  // Điểm chính thức do máy chủ đo giờ riêng nên chỉ được lệch vài giây (khoảng 11 điểm mỗi giây) so với điểm hiện lúc chơi.
  expect(Math.abs(score - preview)).toBeLessThanOrEqual(100);

  // Chưa đồng ý lưu thông tin thì không được gửi.
  const name = 'Nguyễn Văn Thử';
  await expect(page.locator('#lead-consent')).not.toBeChecked();
  await page.locator('#lead-name').fill(name);
  await page.locator('#lead-submit').click();
  await expect(page.locator('#lead-error')).toContainText('đồng ý');
  await page.locator('#lead-consent').check();
  await page.locator('#lead-submit').click();
  await expect(page.locator('#lead-done')).toContainText('hạng #1');

  await page.locator('#to-leaderboard-btn').click();
  const me = page.locator('#lb-list .lb-row.me');
  await expect(me).toContainText(`${name} (bạn)`);
  await expect(me).toContainText('4/5 câu');
  expect(toNumber(await me.locator('.lb-score').textContent())).toBe(score);
});

test('chơi lại cùng tên chỉ giữ một dòng với điểm cao nhất', async ({ page, account }) => {
  const quiz = await createQuiz(account.api);
  const save = async () => {
    await leaveCelebration(page);
    await page.locator('#lead-name').fill('Trần Thị Lại');
    await page.locator('#lead-consent').check();
    await page.locator('#lead-submit').click();
    await expect(page.locator('#lead-done')).toBeVisible();
  };
  await page.goto(`/?quiz=${quiz.id}`);
  await page.locator('#start-btn').click();
  await playQuiz(page, [true, true, true, true, true]);
  await expect(page.locator('#result-detail')).toContainText('Đúng 5/5 câu');
  await save();
  const best = toNumber(await page.locator('#result-score').textContent());

  await page.locator('#replay-btn').click();
  await page.locator('#start-btn').click();
  await playQuiz(page, [false, false, true, false, false]);
  await expect(page.locator('#result-detail')).toContainText('Đúng 1/5 câu');
  await save();
  await expect(page.locator('#lead-done')).toContainText('Thành tích tốt nhất của bạn vẫn là');

  await page.locator('#to-leaderboard-btn').click();
  await expect(page.locator('#lb-list .lb-score')).toHaveCount(1);
  expect(toNumber(await page.locator('#lb-list .lb-score').textContent())).toBe(best);
});

test('ba quyền trợ giúp: đóng băng giờ, giữ chuỗi, chém 50% sai', async ({ page, account }) => {
  const quiz = await createQuiz(account.api);
  await page.goto(`/?quiz=${quiz.id}`);
  await page.locator('#start-btn').click();

  await waitForQuestion(page, 1);
  await page.locator('#boost-fifty').click();
  await expect(page.locator('#q-options .option-slashed')).toHaveCount(2);
  await expect(page.locator(`#q-options [data-choice="${QUESTIONS[0].correctIndex}"]`)).toBeEnabled();
  await page.locator('#boost-freeze').click();
  await expect(page.locator('#timer-text')).toContainText('Đã đóng băng');
  await page.waitForTimeout(5_000);   // quá thời gian đọc đề, nhưng đồng hồ đã đóng băng
  await pickAnswer(page, QUESTIONS[0], rightChoices(QUESTIONS[0]));
  await expect(page.locator('#q-feedback')).toContainText('+390 điểm');

  await waitForQuestion(page, 2);
  await expect(page.locator('#boost-freeze')).toBeDisabled();
  await page.locator('#boost-shield').click();
  await pickAnswer(page, QUESTIONS[1], wrongChoices(QUESTIONS[1]));
  await expect(page.locator('#q-feedback')).toContainText('Đã giữ chuỗi!');
  await expect(page.locator('#q-streak')).toHaveText('1');
});

test('hết 30 giây thì tính là sai và chờ bấm Câu tiếp', async ({ page, account }) => {
  const quiz = await createQuiz(account.api);
  await page.goto(`/?quiz=${quiz.id}`);
  await page.locator('#start-btn').click();
  await waitForQuestion(page, 1);
  await expect(page.locator('#q-feedback')).toContainText('Hết giờ!', { timeout: 35_000 });
  await waitForQuestion(page, 2);
  await expect(page.locator('#q-score')).toHaveText('0');
});

test('đọc giải thích lâu không mất điểm câu sau, tải lại trang lúc đang đọc cũng vậy', async ({ page, account }) => {
  const quiz = await createQuiz(account.api);
  await page.goto(`/?quiz=${quiz.id}`);
  await page.locator('#start-btn').click();
  await waitForQuestion(page, 1);
  await pickAnswer(page, QUESTIONS[0], rightChoices(QUESTIONS[0]));
  await expect(page.locator('#answer-bar')).toContainText(QUESTIONS[0].explanation);
  await expect(page.locator('#next-btn')).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(6_000);
  await expect(page.locator('#q-number')).toHaveText('1');

  const answerNext = async (i) => {
    await waitForQuestion(page, i + 1);
    const check = page.waitForResponse('**/check');
    await pickAnswer(page, QUESTIONS[i], rightChoices(QUESTIONS[i]));
    await check;
    const { attemptId } = await page.evaluate(() => JSON.parse(localStorage.getItem('qlv_last_play')));
    const { attempt } = await (await page.request.get(`/api/quizzes/${quiz.id}/attempts/${attemptId}`)).json();
    expect(attempt.waitingNext).toBe(true);
    return attempt.answered[i].elapsedMs;
  };
  expect(await answerNext(1)).toBeLessThan(4_000);

  await page.waitForTimeout(6_000);
  await page.reload();
  await page.locator('#start-btn').click();
  expect(await answerNext(2)).toBeLessThan(4_000);
});

test('tải lại trang lúc đọc giải thích câu cuối thì vẫn xem được kết quả', async ({ page, account }) => {
  const quiz = await createQuiz(account.api);
  await page.goto(`/?quiz=${quiz.id}`);
  await page.locator('#start-btn').click();
  for (let i = 0; i < QUESTIONS.length; i += 1) {
    await waitForQuestion(page, i + 1);
    await pickAnswer(page, QUESTIONS[i], rightChoices(QUESTIONS[i]));
    await expect(page.locator('#next-btn')).toBeVisible();
  }
  await expect(page.locator('#next-btn')).toHaveText('Xem kết quả');
  await page.reload();
  await page.locator('#start-btn').click();
  await expect(page.locator('#result-detail')).toContainText(`Đúng ${QUESTIONS.length}/${QUESTIONS.length} câu`);
});

test('tải lại trang giữa chừng thì làm tiếp đúng câu đang dở', async ({ page, account }) => {
  const quiz = await createQuiz(account.api);
  await page.goto(`/?quiz=${quiz.id}`);
  await page.locator('#start-btn').click();
  await playQuiz(page, [true, true]);
  await waitForQuestion(page, 3);
  await page.reload();
  await expect(page.locator('#start-btn')).toHaveText('Tiếp tục lượt chơi');
  await page.locator('#start-btn').click();
  await waitForQuestion(page, 3);
  await expect(page.locator('#q-streak')).toHaveText('2');
  await playQuiz(page, [true, true, true, true, true], 2);
  await expect(page.locator('#result-detail')).toContainText('Đúng 5/5 câu');
});

test('mất mạng lúc trả lời thì tự gửi lại, không mất câu', async ({ page, account }) => {
  const quiz = await createQuiz(account.api);
  let failures = 0;
  await page.route('**/api/quizzes/*/check', async (route) => {
    failures += 1;
    if (failures === 1) await route.abort('connectionreset');
    else if (failures === 2) {
      // Máy chủ đã ghi nhận nhưng câu trả lời không về tới trình duyệt.
      await route.fetch();
      await route.abort('connectionreset');
    } else await route.fallback();
  });
  await page.goto(`/?quiz=${quiz.id}`);
  await page.locator('#start-btn').click();
  await playQuiz(page, [true, true, true, true, true]);
  expect(failures).toBe(7);
  await expect(page.locator('#result-detail')).toContainText('Đúng 5/5 câu');
});

test('đáp án không lộ trước khi trả lời, và chỉ chủ quiz xem được', async ({ page, account, playwright, baseURL }) => {
  const quiz = await createQuiz(account.api);
  const open = await page.request.get(`/api/quizzes/${quiz.id}`);
  expect(open.status()).toBe(200);
  const text = await open.text();
  expect(text).not.toMatch(/correctInd|explanation/);
  for (const q of QUESTIONS) expect(text).not.toContain(q.explanation);

  expect((await page.request.get(`/api/quizzes/${quiz.id}/detail`)).status()).toBe(401);
  const stranger = await playwright.request.newContext({ baseURL });
  const { name, ...person } = newPerson();
  expect((await stranger.post('/api/admin/register', { data: { ...person, displayName: name } })).status()).toBe(201);
  expect((await stranger.get(`/api/quizzes/${quiz.id}/detail`)).status()).toBe(403);
  expect((await stranger.delete(`/api/quizzes/${quiz.id}`)).status()).toBe(403);
  await stranger.dispose();
  expect((await account.api.get(`/api/quizzes/${quiz.id}/detail`)).status()).toBe(200);
});

test('bản nháp chưa mở cho người chơi', async ({ page, account }) => {
  const quiz = await createQuiz(account.api, { status: 'draft' });
  await page.goto(`/?quiz=${quiz.id}`);
  await expect(page.locator('#play-empty')).toContainText('chưa mở cho người chơi');
  await expect(page.locator('#start-btn')).toBeHidden();
});

test('màn chiếu: mở từ bảng xếp hạng, có mã QR, hiện người chơi mới, Esc để đóng', async ({ page, account }) => {
  const quiz = await createQuiz(account.api);
  await page.goto('/#bo-cau-hoi');
  await logIn(page, account);
  await page.locator('#bank-search').fill(quiz.title);
  await page.getByRole('button', { name: 'BXH' }).first().click();
  await page.getByRole('button', { name: 'Màn chiếu' }).click();
  const screen = page.getByRole('dialog', { name: quiz.title });
  await expect(screen.getByRole('img', { name: /Mã QR/ })).toBeVisible();
  await expect(screen).toContainText('Chưa có ai lưu điểm');
  await page.keyboard.press('Escape');
  await expect(screen).toBeHidden();
});

test('mèo bác sĩ: câu gợi ý đầu tiên có câu trả lời soạn sẵn, không cần AI', async ({ page, account }) => {
  await page.goto('/#study');
  await logIn(page, account);
  await page.locator('#companion-cat').click();
  await page.getByRole('button', { name: 'Mẹo nhớ 12 dây thần kinh sọ' }).click();
  const chat = page.locator('#companion-chat');
  await expect(chat).toContainText('Câu trả lời soạn sẵn');
  await expect(chat).toContainText('Giản yếu giải phẫu người');
  await chat.locator('.chat-cite').first().click();
});

test('Danh sách quiz: nhóm chưa có quiz thì ẩn, có quiz thì hiện', async ({ page }) => {
  const reply = (counts) => (route) => route.fulfill({ json: { quizzes: [], total: 0, page: 1, limit: 20, daily: null, categoryCounts: counts } });
  await page.route('**/api/quizzes/public*', reply({ all: 2, daily: 0, 'giai-phau': 2 }));
  await page.goto('/#bo-cau-hoi');
  const tabs = page.locator('#bank-category-tabs [role="tab"]:visible');
  await expect(tabs).toHaveText(['Tất cả (2)', 'Giải phẫu (2)']);
  await page.unroute('**/api/quizzes/public*');
  await page.route('**/api/quizzes/public*', reply({ all: 3, daily: 0, 'giai-phau': 2, 'lam-sang': 1 }));
  await tabs.nth(1).click();
  await expect(tabs).toHaveText(['Tất cả (3)', 'Giải phẫu (2)', 'Lâm sàng (1)']);
});

test('Danh sách quiz: gõ không dấu vẫn tìm ra', async ({ page, account }) => {
  await createQuiz(account.api, { title: 'Đường dẫn truyền và Thận' });
  await page.goto('/#bo-cau-hoi');
  await page.locator('#bank-search').fill('duong dan truyen va than');
  await expect(page.locator('#screen-bank')).toContainText('Đường dẫn truyền và Thận');
});

test('link quiz chưa tới giờ: lý do và giờ mở nằm lại trong khung', async ({ page, account }) => {
  const quiz = await createQuiz(account.api, { startsAt: new Date(Date.now() + 86_400_000).toISOString() });
  await page.goto(`/?quiz=${quiz.id}`);
  await expect(page.locator('#play-empty')).toContainText(/Quiz mở lúc \d\d:\d\d ngày/);
  await expect(page.locator('.toast')).toHaveCount(0);
});

test('quiz hết giờ giữa lượt: tự nộp bài, hiện điểm, tải lại trang vẫn còn kết quả', async ({ page, account }) => {
  const quiz = await createQuiz(account.api, { endsAt: new Date(Date.now() + 9000).toISOString() });
  await page.goto(`/?quiz=${quiz.id}`);
  await page.locator('#start-btn').click();
  await waitForQuestion(page, 1);
  await pickAnswer(page, QUESTIONS[0], rightChoices(QUESTIONS[0]));
  await expect(page.locator('#next-btn')).toBeVisible();
  await expect(page.locator('#screen-result')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#toasts')).toContainText('nộp tự động');
  await expect(page.locator('#result-detail')).toContainText('Đúng 1/5 câu');
  await page.reload();
  await expect(page.locator('#result-detail')).toContainText('Đúng 1/5 câu');
});

test('Danh sách quiz: bấm Làm bài thì tới thẳng nút Bắt đầu', async ({ page, account }) => {
  const quiz = await createQuiz(account.api, { isPublic: true });
  await page.goto('/#bo-cau-hoi');
  await page.locator('#bank-search').fill(quiz.title);
  await page.locator('#bank-list-wrap .bank-row').filter({ hasText: quiz.title }).getByRole('button', { name: 'Làm bài' }).click();
  await expect(page.locator('#intro-title')).toBeInViewport();
  await expect(page.locator('#start-btn')).toBeInViewport();
});

test('link quiz bị chép thiếu: báo rõ thay vì mở Study', async ({ page }) => {
  await page.goto('/?quiz=0ba1c2d3-1111');
  await expect(page.locator('#play-empty')).toContainText('thiếu hoặc sai ký tự');
});

test('câu nhiều đáp án: ô chọn đúng chuyển sang xanh', async ({ page, account }) => {
  const at = QUESTIONS.findIndex((q) => q.questionType === 'multiple');
  const quiz = await createQuiz(account.api, { questions: [QUESTIONS[at], ...QUESTIONS.filter((_, i) => i !== at)] });
  await page.goto(`/?quiz=${quiz.id}`);
  await page.locator('#start-btn').click();
  await waitForQuestion(page, 1);
  await pickAnswer(page, QUESTIONS[at], rightChoices(QUESTIONS[at]));
  await expect(page.locator('#next-btn')).toBeVisible();
  const good = await page.evaluate(() => {
    const probe = document.createElement('i');
    probe.style.color = 'var(--good-bg)';
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  for (const choice of rightChoices(QUESTIONS[at])) await expect(page.locator(`#q-options [data-choice="${choice}"]`)).toHaveCSS('background-color', good);
});

test('tải lại trang giữa câu: đóng băng và 50/50 vẫn còn, không dùng lại được', async ({ page, account }) => {
  const quiz = await createQuiz(account.api);
  await page.goto(`/?quiz=${quiz.id}`);
  await page.locator('#start-btn').click();
  await waitForQuestion(page, 1);
  const saved = page.waitForResponse((r) => r.url().endsWith('/boost'));
  await page.locator('#boost-freeze').click();
  await saved;
  await page.locator('#boost-fifty').click();
  const slashed = page.locator('#q-options .option:disabled');
  await expect(slashed).toHaveCount(2);
  const before = await slashed.evaluateAll((els) => els.map((el) => el.dataset.choice));

  await page.reload();
  await page.locator('#start-btn').click();
  await expect(slashed).toHaveCount(2);
  expect(await slashed.evaluateAll((els) => els.map((el) => el.dataset.choice))).toEqual(before);
  await expect(page.locator('#boost-freeze')).toBeDisabled();
  await expect(page.locator('#boost-fifty')).toBeDisabled();
});

test('điểm lúc chơi bằng điểm chính thức dù mạng chậm; lưu điểm rồi tải lại vẫn thấy đã lưu', async ({ page, account }) => {
  const quiz = await createQuiz(account.api);
  await page.route('**/check', async (route) => { await new Promise((r) => { setTimeout(r, 1500); }); await route.continue(); });
  await page.goto(`/?quiz=${quiz.id}`);
  await page.locator('#start-btn').click();
  const preview = await playQuiz(page, [true, true, true, true, true]);
  await leaveCelebration(page);
  expect(toNumber(await page.locator('#result-score').textContent())).toBe(preview);

  await page.locator('#lead-name').fill('Trần Thị Lưu');
  await page.locator('#lead-consent').check();
  await page.locator('#lead-submit').click();
  await expect(page.locator('#lead-done')).toContainText('hạng #1');
  await page.reload();
  await expect(page.locator('#lead-done')).toContainText('hạng #1');
  await expect(page.locator('#lead-submit')).toBeHidden();
});

test('quiz bị xoá khi đang làm thì về Study và báo rõ', async ({ page, account }) => {
  const quiz = await createQuiz(account.api);
  await page.goto(`/?quiz=${quiz.id}`);
  await page.locator('#start-btn').click();
  await waitForQuestion(page, 1);
  expect((await account.api.delete(`/api/quizzes/${quiz.id}`)).ok()).toBe(true);
  await page.waitForTimeout(5500);   // máy chủ nhớ quiz cho người chơi 5 giây
  await pickAnswer(page, QUESTIONS[0], rightChoices(QUESTIONS[0]));
  await expect(page.locator('#screen-study')).toBeVisible();
  await expect(page.locator('#toasts')).toContainText('đã bị xoá');
});

test('bảng xếp hạng của quiz đã hết hạn vẫn mở được, có giờ kết thúc và không còn nút chơi', async ({ page, account }) => {
  const quiz = await createQuiz(account.api, { endsAt: new Date(Date.now() + 3000).toISOString() });
  await page.waitForTimeout(3500);
  await page.goto(`/?quiz=${quiz.id}#bang-xep-hang`);
  const board = page.locator('#screen-leaderboard');
  await expect(board).toContainText(quiz.title);
  await expect(board).toContainText('Quiz đã kết thúc lúc');
  await expect(board.getByRole('button', { name: 'Chơi ngay' })).toHaveCount(0);
});

test('mạng hỏng lúc mở link quiz: bấm "Thử lại" vẫn vào đúng quiz', async ({ page, account }) => {
  const quiz = await createQuiz(account.api);
  let down = true;
  await page.route(`**/api/quizzes/${quiz.id}`, (route) => (down ? route.abort() : route.continue()));
  await page.goto(`/?quiz=${quiz.id}`);
  const retry = page.locator('#toasts').getByRole('button', { name: 'Thử lại' });
  await expect(retry).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`quiz=${quiz.id}`));
  down = false;
  await retry.click();
  await expect(page.locator('#intro-title')).toHaveText(quiz.title);
});
