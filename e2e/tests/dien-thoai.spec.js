// Màn 375px với cảm ứng: phần lớn người chơi mở link quiz bằng điện thoại.
import {
  test, expect, createQuiz, leaveCelebration, paintedPercent, playQuiz, waitForGuessModel, waitForStudyModel,
} from '../support/fixtures.js';

test.describe.configure({ timeout: 150_000 });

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
  await expect.poll(() => paintedPercent(page, page.locator('#study-canvas-host'))).toBeGreaterThan(3);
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
  await page.waitForTimeout(2_000);   // camera bay tới vùng được hỏi
  const box = await page.locator('#anatomy-canvas-host').boundingBox();
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height * 0.3);   // giữa ngực
  await expect(prompt).toContainText(/Chính xác!|Đó là .+ Bạn còn 1 lần bấm/);
});
