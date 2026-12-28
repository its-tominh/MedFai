// Study: mở bài, trả lời, tìm kiếm, ôn tập, đồng bộ giữa hai máy, và Ca trực hôm nay.
import { readFileSync } from 'node:fs';
import { test, expect, logIn } from '../support/fixtures.js';

const data = (name) => JSON.parse(readFileSync(new URL(`../../frontend/data/${name}.json`, import.meta.url), 'utf8'));
const roadmap = data('study-roadmap');
const lessons = new Map(roadmap.stages.flatMap((s) => [s, ...s.topics]).map((l) => [l.id, l]));
const [ward] = data('study-departments').blocks.flatMap((b) => b.departments);
const wardLesson = lessons.get(ward.lessons[0]);

async function openFirstLesson(page) {
  await page.goto('/#study');
  await page.locator(`#study-map [data-ward="${ward.id}"]`).click();
  await expect(page.locator('#study-ward-title')).toHaveText(ward.title);
  await page.locator(`#study-map [data-node="${wardLesson.id}"]`).click();
  await expect(page.locator('#study-detail-title')).toHaveText(wardLesson.title);
}

async function answerLessonQuiz(page, right) {
  const { quiz } = wardLesson;
  await page.locator('#study-tab-test').click();
  const box = page.locator('#study-panel-test [data-quiz="0"]');
  await box.locator(`[data-answer="${right ? quiz.answer : quiz.options.findIndex((_, i) => i !== quiz.answer)}"]`).click();
  await expect(box.locator('.study-quiz-result')).toContainText(right ? 'Chính xác.' : `Chưa đúng. Đáp án: ${quiz.options[quiz.answer]}.`);
}

const status = (page, value) => page.locator(`#study-detail [name="study-status"][value="${value}"]`);

test('mở bài trong một khoa, trả lời câu hỏi, tải lại trang vẫn còn tiến độ', async ({ page }) => {
  await openFirstLesson(page);
  await expect(status(page, 'none')).toBeChecked();
  await answerLessonQuiz(page, true);
  await expect(status(page, 'none')).not.toBeChecked();

  await page.locator('#study-detail .study-status label').filter({ hasText: 'Đã nắm' }).click();
  await expect(page.locator('#study-progress-text')).toContainText('1 trên ');
  await page.reload();
  await expect(page.locator('#study-progress-text')).toContainText('1 trên ');
});

test('trả lời sai thì hiện đáp án đúng và bài vào mục cần ôn', async ({ page }) => {
  await openFirstLesson(page);
  await answerLessonQuiz(page, false);
  await expect(page.locator('#study-review')).toBeEnabled();
});

test('tìm bài có dấu, không dấu và tên tiếng Anh', async ({ page }) => {
  await page.goto('/#study');
  const search = page.locator('#study-search');
  const hit = page.locator('#study-map [data-node="tim"]');
  for (const query of ['tim', 'heart']) {
    await search.fill(query);
    await expect(hit, `Tìm "${query}"`).toBeVisible();
  }
  await search.fill('co nhi dau');
  await expect(page.locator('#study-map [data-node]').first()).toBeVisible();
  await search.fill('zzzz khong co');
  await expect(page.locator('#study-map')).toContainText('Không có bài nào khớp');
});

test('kiểm tra cả khoa tới màn kết quả', async ({ page }) => {
  await page.goto('/#study');
  await page.locator(`#study-map [data-ward="${ward.id}"]`).click();
  await page.locator('[data-ward-test]').click();
  const chip = page.locator('#study-detail .study-detail-head .chip');
  const total = Number((await chip.textContent()).match(/Câu 1\/(\d+)/)[1]);
  expect(total).toBeGreaterThan(2);
  for (let i = 1; i <= total; i += 1) {
    await expect(chip).toHaveText(`Câu ${i}/${total}`);
    await page.waitForTimeout(450);   // trang bỏ qua cú bấm ngay khi câu vừa hiện
    await page.locator('#study-detail [data-answer]').first().click();
    await page.waitForTimeout(450);
    await page.locator('[data-review-next]').click();
  }
  await expect(chip).toHaveText('Xong lượt ôn');
  await expect(page.locator('#study-detail-title')).toContainText(`/${total} câu`);
});

test('tiến độ học theo tài khoản sang máy khác', async ({ page, account, otherDevice }) => {
  await openFirstLesson(page);
  await logIn(page, account);
  const synced = page.waitForResponse((res) => res.url().endsWith('/api/progress/sync') && res.ok()
    && res.request().postData().includes(wardLesson.id));
  await page.locator('#study-detail .study-status label').filter({ hasText: 'Đã nắm' }).click();
  await synced;

  const second = await otherDevice();
  await second.goto('/#study');
  await expect(second.locator('#study-progress-text')).toContainText('0 trên ');
  await logIn(second, account);
  await expect(second.locator('#study-progress-text')).toContainText('1 trên ');
});

test('trực trọn một ca, chuỗi ngày học bắt đầu từ 1', async ({ page }) => {
  const { cases } = data('shift-cases');
  await page.goto('/#study');
  await page.locator('#shift-open').click();
  const panel = page.locator('#shift-panel');
  const patient = await panel.locator('#shift-title').textContent();
  const info = cases.find((c) => c.patient === patient);
  await panel.locator('[data-act="locate"]').click();
  await panel.locator('[data-act="reveal"]').click();
  await expect(panel.locator('#shift-title')).toHaveText(info.disease);
  await panel.locator('[data-act="quiz"]').click();

  for (const [i, question] of info.questions.entries()) {
    await expect(panel).toContainText(question.question);
    if (i === 1) {
      // Thoát giữa chừng rồi quay lại thì làm tiếp đúng câu đó.
      await page.reload();
      await expect(panel).toContainText(question.question);
    }
    await panel.locator(`[data-answer="${question.answer}"]`).click();
    await expect(panel).toContainText(question.explain);
    await panel.locator('[data-act="next"]').click();
  }
  const dialog = page.locator('.celebrate-cta');
  await expect(dialog).toBeVisible();
  await page.getByRole('button', { name: 'Xem kết quả ca' }).click();
  await page.locator('#shift-exit').click();
  await expect(page.locator('#shift-card-kicker')).toHaveText('Đã trực hôm nay');
  await expect(page.locator('#shift-card-streak')).toHaveText('Chuỗi 1 ngày');
  await expect(page.locator('#shift-card-note')).toContainText('Đúng 3/4 câu');
});

test('máy tính: màn chào chỉ hiện lần đầu, không hiện khi vào thẳng Study', async ({ page }) => {
  await page.addInitScript(() => { window.keepIntro = true; });
  const intro = page.locator('#editorial-intro');
  await page.goto('/#study');
  await expect(page.locator('#study-map button').first()).toBeVisible();
  await expect(intro).toHaveCount(0);
  await page.goto('/?lan-dau');
  await expect(intro).toBeVisible();
  await page.getByRole('button', { name: 'Vào ngay' }).click();
  await expect(intro).toBeHidden();
  await page.goto('/?lan-sau');
  await expect(page.locator('#study-map button').first()).toBeVisible();
  await expect(intro).toHaveCount(0);
});

test('mở lại trang: mã và nội dung bài học lấy từ bộ nhớ của trình duyệt, không tải lại', async ({ page, context }) => {
  await context.unrouteAll();   // Playwright tắt bộ nhớ đệm khi có chặn địa chỉ
  const load = async () => {
    await page.goto('/#study');
    await expect(page.locator('#study-3d-loading')).toBeHidden();
    return page.evaluate(() => performance.getEntriesByType('resource')
      .filter(({ name }) => /\/r-[0-9a-f]{10}\/|style\.css/.test(name)).map(({ name, transferSize }) => ({ name, transferSize })));
  };
  const first = await load();
  expect(first.length).toBeGreaterThan(30);
  const addresses = first.map(({ name }) => name);
  expect(addresses).toHaveLength(new Set(addresses).size);   // tệp tải trước phải được dùng lại, không tải hai lần
  await page.goto('about:blank');
  expect((await load()).filter(({ transferSize }) => transferSize > 0)).toEqual([]);
});
