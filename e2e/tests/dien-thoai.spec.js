// Màn 375px với cảm ứng: phần lớn người chơi mở link quiz bằng điện thoại.
import {
  test, expect, createQuiz, expectModelPainted, leaveCelebration, playQuiz, waitForCamera, waitForGuessModel, waitForStudyModel,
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
