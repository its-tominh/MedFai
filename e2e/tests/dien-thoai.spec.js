// Màn 375px với cảm ứng: phần lớn người chơi mở link quiz bằng điện thoại.
import {
  test, expect, QUESTIONS, createQuiz, expectModelPainted, leaveCelebration, playQuiz, waitForCamera, waitForGuessModel, waitForStudyModel,
} from '../support/fixtures.js';

const SCREENS = ['#study', '#guessing', '#bo-cau-hoi', '#tao-quiz', '#ca-truc'];

for (const hash of SCREENS) {
  test(`trang ${hash} không bị tràn ngang`, async ({ page }) => {
    await page.goto(`/${hash}`);
    await expect(page.locator('main > section:visible')).toHaveCount(1);
    await page.waitForLoadState('networkidle');
    const [content, screen] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    expect(content).toBeLessThanOrEqual(screen);
  });
}

test('làm quiz bằng cách chạm, nút đáp án đủ lớn, lưu được điểm', async ({ page, account }) => {
  const quiz = await createQuiz(account.api);
  await page.goto(`/?quiz=${quiz.id}`);
  await page.locator('#start-btn').tap();
  for (const option of await page.locator('#q-options .option').all()) {
    expect((await option.boundingBox()).height).toBeGreaterThanOrEqual(44);
  }
  await playQuiz(page, [true, true, true, true, true]);
  await expect(page.locator('#result-detail')).toContainText('Đúng 5/5 câu');
  await leaveCelebration(page);
  await page.locator('#lead-name').fill('Lê Thị Chạm');
  await page.locator('#lead-consent').check();
  await page.locator('#lead-submit').tap();
  await expect(page.locator('#lead-done')).toContainText('hạng #1');
});

test('Study: mô hình 3D hiện, mở được bài và quay lại', async ({ page }) => {
  await page.goto('/#study');
  await waitForStudyModel(page);
  await page.locator('#study-stage').scrollIntoViewIfNeeded();
  await expectModelPainted(page, '#study-canvas-host');
  await page.locator('#study-map [data-ward]').first().tap();
  await page.locator('#study-map [data-node]').first().tap();
  const title = page.locator('#study-detail-title');
  await expect(title).toBeInViewport();
  await page.locator('#study-detail [data-close]').tap();
  await expect(title).toBeHidden();
});

test('Guessing: chạm vào mô hình để trả lời', async ({ page }) => {
  await page.goto('/#guessing');
  await waitForGuessModel(page);
  await page.locator('#part-side [data-set]').first().tap();
  const prompt = page.locator('#part-prompt');
  await expect(prompt).toContainText('Câu 1/10');
  await page.locator('#anatomy-stage').scrollIntoViewIfNeeded();
  await waitForCamera(page);
  const box = await page.locator('#anatomy-canvas-host').boundingBox();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height * 0.3);   // giữa ngực
  await expect(prompt).toContainText(/Chính xác!|Đó là .+ Bạn còn 1 lần bấm/);
});

for (const hash of ['#study', '#guessing', '#bo-cau-hoi', '#tao-quiz']) {
  test(`trang ${hash}: cuộn xuống thì thanh trên cùng thu thành một hàng và vẫn ở lại`, async ({ page }) => {
    await page.goto(`/${hash}`);
    await expect(page.locator('main > section:visible')).toHaveCount(1);
    await page.waitForLoadState('networkidle');
    const before = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.evaluate(() => window.scrollTo(0, 400));
    const bar = page.locator('.topbar');
    await expect(bar).toHaveClass(/is-compact/);
    const box = await bar.boundingBox();
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.height).toBeLessThanOrEqual(70);
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(before);
  });
}

test('Guessing: vừa mở trang đã thấy nút Chơi ngay, bấm là vào câu 1', async ({ page }) => {
  await page.goto('/#guessing');
  const play = page.getByRole('button', { name: 'Chơi ngay' });
  await expect(play).toBeInViewport({ ratio: 0.95 });
  await play.tap();
  await expect(page.locator('#part-prompt')).toContainText('Câu 1/10');
});

test('người mới: không có hộp mời, nút Hướng dẫn được làm nổi, mèo chào rồi tự tắt', async ({ page }) => {
  await page.addInitScript(() => localStorage.removeItem('qlv_tour_invited'));
  await page.goto('/#study');
  await expect(page.locator('#companion-bubble')).toBeVisible();
  await expect(page.locator('#open-tour-btn')).toHaveClass(/is-inviting/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#companion-bubble')).toBeHidden({ timeout: 5_000 });
  await page.locator('#open-tour-btn').tap();
  await expect(page.locator('#tour-popover')).toBeVisible();
  await expect(page.locator('#open-tour-btn')).not.toHaveClass(/is-inviting/);
});

test('điện thoại: màn chào hiện lại mỗi lần tải trang, mô hình 3D tải xong ngay phía sau', async ({ page }) => {
  await page.addInitScript(() => { window.keepIntro = true; });
  await page.goto('/#study');
  const intro = page.locator('#editorial-intro');
  await expect(intro).toBeVisible();
  await expect(page.locator('#study-3d-loading')).toBeHidden();
  await expect(intro).toBeVisible();
  await page.getByRole('button', { name: 'Vào ngay' }).tap();
  await expect(intro).toBeHidden();
  await page.reload();
  await expect(intro).toBeVisible();
});

test('Study: Nhãn tên và Tách rời nằm trong nút Công cụ, không đè lên mô hình', async ({ page }) => {
  await page.goto('/#study');
  await expect(page.locator('#study-3d-loading')).toBeHidden();
  const names = page.getByRole('button', { name: 'Nhãn tên' });
  await expect(names).toBeHidden();
  await page.locator('#study-tools-label').tap();
  await names.tap();
  await expect(names).toBeHidden();
  await expect(page.locator('#study-labels-btn')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#study-tools-label').tap();
  await page.getByRole('button', { name: 'Tách rời' }).tap();
  await expect(page.locator('#study-apart-bar')).toBeVisible();
});

test('Study: nút Bắt đầu học nằm trong màn đầu; bốn tab Guessing mỗi tab một dòng', async ({ page }) => {
  await page.goto('/#study');
  await expect(page.locator('#study-map button').first()).toBeVisible();
  await expect(page.locator('#study-continue')).toBeInViewport({ ratio: 0.95 });
  await page.goto('/#guessing');
  await expect(page.locator('#guess-tabs button').first()).toHaveText('Bộ phận');
  const lines = await page.locator('#guess-tabs button').evaluateAll((buttons) => buttons.map((button) => {
    const range = document.createRange();
    range.selectNodeContents(button);
    return range.getClientRects().length;
  }));
  expect(lines).toEqual([1, 1, 1, 1]);
});

// iPhone 13 Pro Max rộng 428px: nút Đăng nhập từng rớt xuống hàng hai ở khoảng 421 đến 459px.
test('link quiz: thanh trên cùng luôn một hàng, kể cả khi tên tài khoản dài', async ({ page, account }) => {
  const quiz = await createQuiz(account.api);
  await page.goto(`/?quiz=${quiz.id}`);
  await expect(page.locator('#start-btn')).toBeVisible();
  for (const name of ['Đăng nhập', 'Nguyễn Văn An Bình']) {
    await page.locator('#account-btn-label').evaluate((label, text) => { label.textContent = text; }, name);
    for (const width of [320, 375, 421, 428, 440, 459, 485, 505, 520]) {
      await page.setViewportSize({ width, height: 746 });
      expect((await page.locator('.topbar').boundingBox()).height, `${name}, ${width}px`).toBeLessThan(80);
    }
  }
});

test('đang làm quiz: không có nút Chọn quiz khác, thông báo không che nút Câu tiếp', async ({ page, account }) => {
  const quiz = await createQuiz(account.api);
  await page.goto(`/?quiz=${quiz.id}`);
  await page.locator('#start-btn').tap();
  await expect(page.locator('#q-options .option').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Chọn quiz khác' })).toHaveCount(0);
  await page.locator('#boost-shield').tap();
  await expect(page.locator('#toasts .toast')).toHaveCount(1);
  await page.waitForTimeout(450);
  await page.locator('#q-options [data-choice="1"]').tap();
  await expect(page.locator('#next-btn')).toBeVisible();
  await expect(page.locator('#toasts .toast')).toHaveCount(0, { timeout: 500 });
});

test('đang làm quiz: điểm và nhãn thưởng chuỗi dài nhất vẫn nằm trong lề', async ({ page, account }) => {
  const quiz = await createQuiz(account.api);
  await page.goto(`/?quiz=${quiz.id}`);
  await page.locator('#start-btn').tap();
  await expect(page.locator('#q-options .option').first()).toBeVisible();
  await page.evaluate(() => {
    const set = (id, text) => { document.getElementById(id).textContent = text; };
    set('q-number', '10'); set('q-total', '10'); set('q-score', '4980'); set('q-streak', '10'); set('q-streak-bonus', '+240');
    document.getElementById('q-streak-bonus').hidden = false;
  });
  for (const width of [320, 341, 359, 360, 375, 390, 401, 428, 440, 441, 460]) {
    await page.setViewportSize({ width, height: 700 });
    const spare = await page.evaluate(() => {
      const hud = document.querySelector('.hud');
      return hud.getBoundingClientRect().right - hud.lastElementChild.getBoundingClientRect().right;
    });
    expect(spare, `${width}px`).toBeGreaterThanOrEqual(-0.5);
  }
});

test('tên có 3 chữ số liền nhau: nói rõ lý do, không bảo gửi lại', async ({ page, account }) => {
  const quiz = await createQuiz(account.api);
  await page.goto(`/?quiz=${quiz.id}`);
  await page.locator('#start-btn').tap();
  await playQuiz(page, [true, true, true, true, true]);
  await leaveCelebration(page);
  await page.locator('#lead-name').fill('An 2024');
  await page.locator('#lead-consent').check();
  await page.locator('#lead-submit').tap();
  await expect(page.locator('#lead-error')).toHaveText('Họ tên không được có từ 3 chữ số liền nhau.');
  await page.locator('#lead-name').fill('An');
  await page.locator('#lead-submit').tap();
  await expect(page.locator('#lead-done')).toContainText('hạng #1');
});

test('nằm ngang: thông báo khi đang chơi không che đáp án', async ({ page, account }) => {
  await page.setViewportSize({ width: 667, height: 331 });
  const quiz = await createQuiz(account.api);
  await page.goto(`/?quiz=${quiz.id}`);
  await page.locator('#start-btn').tap();
  await expect(page.locator('#q-options .option').first()).toBeVisible();
  await page.locator('#boost-shield').tap();
  const toast = await page.locator('.toast').last().boundingBox();
  const option = await page.locator('#q-options .option').first().boundingBox();
  expect(toast.y + toast.height).toBeLessThanOrEqual(option.y);
});

test('Study: nút Quay lại đóng bài trước khi rời trang', async ({ page }) => {
  await page.goto('/#guessing');
  await page.locator('.nav-btn[data-nav="study"]').tap();
  await waitForStudyModel(page);
  const title = page.locator('#study-detail-title');
  const open = async () => {
    if (await page.locator('#study-map [data-ward]').first().isVisible()) await page.locator('#study-map [data-ward]').first().tap();
    await page.locator('#study-map [data-node]').first().tap();
    await expect(title).toBeVisible();
  };
  await open();
  await page.goBack();
  await expect(title).toBeHidden();
  await expect(page).toHaveURL(/#study$/);
  await open();
  await page.locator('#study-detail [data-close]').tap();
  await expect(title).toBeHidden();
  // Khoa vẫn đang mở: Quay lại về danh sách khoa trước, lần nữa mới rời Study.
  await page.goBack();
  await expect(page).toHaveURL(/#study$/);
  await expect(page.locator('#study-map [data-ward]').first()).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#guessing$/);
});

test('Khám phá: tìm bộ phận chỉ có ở cơ thể nữ thì gợi ý đổi cơ thể', async ({ page }) => {
  await page.goto('/#guessing');
  await expect(page.locator('#anatomy-loading')).toBeHidden({ timeout: 60_000 });
  await page.locator('[data-guess-tab="explore"]').tap();
  const results = page.locator('#anatomy-search-results');
  await page.locator('#anatomy-search').fill('thận');
  await expect(results).toContainText('Thận (phải)');
  await expect(results).not.toContainText('Thanh quản');
  await page.locator('#anatomy-search').fill('tử cung');
  await results.locator('[data-other-sex]').tap();
  await expect(results.locator('[data-part-key="uterus"]')).toBeVisible({ timeout: 60_000 });
});

test('Mèo bác sĩ: nút Quay lại đóng khung chat, vẫn ở nguyên trang', async ({ page }) => {
  await page.goto('/#guessing');
  await page.locator('.nav-btn[data-nav="study"]').tap();
  await page.locator('#companion-cat').tap();
  await expect(page.locator('#companion-chat')).toBeVisible();
  await page.goBack();
  await expect(page.locator('#companion-chat')).toBeHidden();
  await expect(page).toHaveURL(/#study$/);
});

test('câu hỏi dài: đồng hồ dính mép trên khi cuộn', async ({ page, account }) => {
  const questions = QUESTIONS.map((q) => ({ ...q, question: `${'Bệnh nhân nam 45 tuổi đau vùng trước cánh tay. '.repeat(5)}${q.question}`, options: q.options.map((o) => (q.options.length === 4 ? `${o}, xét khi người bệnh nằm ngửa và để tay dọc theo thân mình` : o)) }));
  const quiz = await createQuiz(account.api, { questions });
  await page.setViewportSize({ width: 375, height: 560 });
  await page.goto(`/?quiz=${quiz.id}`);
  await page.locator('#start-btn').tap();
  await expect(page.locator('#q-options .option').first()).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  await expect(page.locator('.timer')).toBeInViewport({ ratio: 1 });
});
