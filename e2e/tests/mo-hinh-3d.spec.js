// Mô hình 3D trong Study và Guessing. Chạy trên WebGL thật (vẽ bằng bộ xử lý khi máy không có card đồ hoạ).
import {
  test, expect, expectModelPainted, leaveCelebration, waitForCamera, waitForGuessModel, waitForStudyModel,
} from '../support/fixtures.js';

async function openGuessing(page, tab) {
  await page.goto('/#guessing');
  if (tab) await page.locator(`[data-guess-tab="${tab}"]`).click();
  await waitForGuessModel(page);
}

async function clickMiddle(page, host) {
  const box = await page.locator(host).boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

// Tên hiện ra khi rê chuột vào giữa khung; rê qua lại vì trang chỉ dò tên khi con trỏ di chuyển.
async function nameAtMiddle(page) {
  const box = await page.locator('#anatomy-canvas-host').boundingBox();
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x + 3, y + 3);
  await page.mouse.move(x, y);
  await page.waitForTimeout(300);
  return page.locator('#anatomy-tooltip-vi').textContent();
}

async function searchPart(page, query, name) {
  await page.locator('#anatomy-search').fill(query);
  await page.locator('.anatomy-search-item').filter({ has: page.locator('span', { hasText: new RegExp(`^${name}$`) }) }).first().click();
  await expect(page.locator('#anatomy-part-vi')).toHaveText(name);
}

const visibleParts = async (page) => parseInt(await page.locator('#anatomy-visible-count').textContent(), 10);

test('Study: mô hình hiện lên, bấm vào cơ thể thì mở bài tương ứng', async ({ page }) => {
  await page.goto('/#study');
  await waitForStudyModel(page);
  await expectModelPainted(page, '#study-canvas-host');
  await page.locator('#study-stage').scrollIntoViewIfNeeded();
  await clickMiddle(page, '#study-canvas-host');
  await expect(page.locator('#study-detail-title')).not.toBeEmpty();
});

test('Study: tải mô hình hỏng thì báo lỗi, bài học vẫn mở được, bấm Thử lại thì chạy', async ({ page }) => {
  await page.route('**/models/*.glb*', (route) => route.abort());
  await page.goto('/#study');
  await expect(page.locator('#study-3d-error')).toBeVisible({ timeout: 60_000 });
  await page.locator('#study-map [data-ward]').first().click();
  await page.locator('#study-map [data-node]').first().click();
  await expect(page.locator('#study-detail-title')).toBeVisible();
  await page.unroute('**/models/*.glb*');
  await page.locator('#study-3d-retry').click();
  await waitForStudyModel(page);
});

test('Khám phá: tìm bộ phận thì camera tới đúng chỗ, rê chuột vào giữa khung hiện đúng tên', async ({ page }) => {
  await openGuessing(page, 'explore');
  await expectModelPainted(page, '#anatomy-canvas-host');
  await page.locator('[data-solo="skeleton"]').click();
  await searchPart(page, 'xương ức', 'Xương ức');
  await page.locator('#anatomy-stage').scrollIntoViewIfNeeded();
  await expect.poll(() => nameAtMiddle(page), { timeout: 30_000 }).toMatch(/xương ức/i);   // rê chuột đọc tên từng phần: "Thân xương ức"
});

test('Khám phá: bật tắt lớp, tách rời và đổi nam nữ', async ({ page }) => {
  await openGuessing(page, 'explore');
  await page.locator('[data-layer-preset="all"]').click();
  const all = await visibleParts(page);
  await page.locator('[data-solo="skeleton"]').click();
  const bones = await visibleParts(page);
  expect(bones).toBeGreaterThan(20);
  expect(bones).toBeLessThan(all);

  await page.locator('#anatomy-explode-toggle').click();
  await expect(page.locator('#anatomy-explode-val')).toHaveText('100%');
  await expect(page.locator('#anatomy-stage')).toHaveClass(/is-table/);
  await page.locator('#anatomy-explode-toggle').click();
  await expect(page.locator('#anatomy-explode-val')).toHaveText('0%');

  await page.locator('#anatomy-sex-switch label').filter({ hasText: 'Cơ thể nữ' }).click();
  await waitForGuessModel(page);
  await page.locator('#anatomy-search').fill('tử cung');
  await expect(page.locator('.anatomy-search-item').first()).toContainText('Tử cung');
});

test('Lát cắt: ảnh cắt hiện ra, đổi kiểu CT và đổi hướng cắt', async ({ page }) => {
  await openGuessing(page, 'explore');
  await page.locator('#slice-toggle').click();
  await expect(page.locator('#slice-view')).toBeVisible({ timeout: 60_000 });
  const title = page.locator('#slice-title');
  await expect(title).not.toBeEmpty({ timeout: 30_000 });
  await expectModelPainted(page, '#slice-canvas');
  await page.locator('[data-look="ct"]').click();
  await expect(page.locator('[data-look="ct"]')).toHaveAttribute('aria-pressed', 'true');
  const before = await title.textContent();
  await page.locator('#slice-planes label').filter({ hasText: 'Đứng dọc' }).click();
  await expect(title).not.toHaveText(before);
  await page.locator('#slice-toggle').click();
  await expect(page.locator('#slice-view')).toBeHidden();
});

// Bộ câu hỏi rút gọn: khung nhìn đặt ngay xương ức nên bấm vào giữa khung luôn trúng xương ức.
const SMALL_SET = {
  roundSize: 2,
  sets: [{
    id: 'xuong', title: 'Bộ thử', solid: ['skeleton'], ghost: {}, frame: ['sternum'],
    questions: [
      { id: 'uc', question: 'Hỏi xương ức?', keys: ['sternum'], view: 'front', hint: 'Giữa ngực.', explain: 'Xương ức ở giữa ngực.' },
      { id: 'so', question: 'Hỏi xương sọ?', keys: ['skull'], view: 'front', hint: 'Trên cùng.', explain: 'Xương sọ ở trên cùng.' },
    ],
  }],
};

test('Đoán bộ phận: bấm trúng được điểm, bấm sai được báo tên, xong lượt có kết quả', async ({ page }) => {
  await page.route('**/data/guess-parts.json', (route) => route.fulfill({ json: SMALL_SET }));
  await openGuessing(page);
  await page.locator('#part-side [data-set="xuong"]').click();
  const prompt = page.locator('#part-prompt');
  for (let i = 1; i <= 2; i += 1) {
    await expect(prompt).toContainText(`Câu ${i}/2`);
    await page.locator('#anatomy-stage').scrollIntoViewIfNeeded();
    await waitForCamera(page);
    await clickMiddle(page, '#anatomy-canvas-host');
    if (await prompt.getByText('Hỏi xương ức?').count()) {
      await expect(prompt).toContainText(/Chính xác! .*xương ức/i);
      await expect(prompt).toContainText('100 điểm');
    } else {
      await expect(prompt).toContainText(/Đó là .*xương ức\. Bạn còn 1 lần bấm\./i);
      await prompt.locator('[data-act="skip"]').click();
      await expect(prompt).toContainText('Đáp án: Xương sọ');
    }
    if (i === 1) {
      await page.waitForTimeout(450);
      await prompt.locator('[data-act="next"]').click();
    }
  }
  await leaveCelebration(page);
  await expect(page.locator('#part-side')).toContainText('Chưa đúng');
});

test('Thi chạy trạm: đủ 10 trạm, chọn tên rồi có kết quả', async ({ page }) => {
  await openGuessing(page);
  await page.locator('#part-side label').filter({ hasText: 'Thi chạy trạm' }).click();
  await page.locator('#part-side [data-set="xuong"]').click();
  for (let i = 1; i <= 10; i += 1) {
    await expect(page.locator('#part-prompt')).toContainText(`Trạm ${i}/10`);
    await expect(page.locator('[data-station-choice]')).toHaveCount(4);
    await page.waitForTimeout(450);
    await page.locator('[data-station-choice="0"]').click();
    await page.locator('#station-next').click();
  }
  await leaveCelebration(page);
  await expect(page.locator('#part-prompt [data-station-act="replay"]')).toBeVisible();
});

test('Đoán bệnh: thu một dấu hiệu, chọn chẩn đoán đúng thì lưu thẻ bệnh', async ({ page }) => {
  await openGuessing(page, 'cases');
  const { cases, layers } = await (await page.request.get('/data/guess-cases.json')).json();
  const marker = page.locator('#case-markers [data-clue]:visible').first();
  const roller = page.locator('#layer-roller');
  await roller.focus();
  for (let i = 0; i < layers.length && !(await marker.isVisible()); i += 1) {
    await roller.press(i ? 'ArrowDown' : 'Home');
    await page.waitForTimeout(700);
  }
  await marker.click();
  const patient = await page.locator('#case-prompt').textContent();
  const info = cases.find((c) => patient.includes(c.patient));
  await page.locator('#case-side [data-option]').filter({ hasText: info.disease }).click();
  await leaveCelebration(page);
  const saved = await page.evaluate(() => localStorage.getItem('qlv_guess_cases'));
  expect(saved).toContain(info.id);
});

test('Mô phỏng: kịch bản chạy và dừng được', async ({ page }) => {
  await openGuessing(page, 'sim');
  await page.locator('#sim-bar button').filter({ hasText: /^Não$/ }).click();   // theo một giọt máu lên não
  await expect(page.locator('#sim-caption')).toContainText('Chặng');
  const play = page.locator('#sim-play');
  const time = () => page.locator('#sim-time').inputValue().then(Number);
  if (await play.textContent() === 'Chạy') await play.click();
  const start = await time();
  await expect.poll(time, { timeout: 30_000 }).not.toBe(start);
  await play.click();
  const stopped = await time();
  await page.waitForTimeout(1_000);
  expect(await time()).toBe(stopped);
});

test('chuyển qua lại Guessing và Study nhiều lần, khung 3D vẫn mở được', async ({ page }) => {
  await page.goto('/#study');
  await waitForStudyModel(page);
  for (let i = 0; i < 3; i += 1) {
    await page.locator('[data-nav="guessing"]').click();
    await waitForGuessModel(page);
    await page.locator('[data-nav="study"]').click();
    await waitForStudyModel(page);
  }
  await expectModelPainted(page, '#study-canvas-host');
});

test('máy không có WebGL: báo rõ lý do, bài học vẫn dùng được', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function getContext(type, ...rest) {
      return /webgl/.test(type) ? null : original.call(this, type, ...rest);
    };
  });
  await page.goto('/#guessing');
  await expect(page.locator('#anatomy-error-text')).toContainText(/WebGL|Không khởi động được khung 3D/);
  await page.locator('[data-nav="study"]').click();
  await expect(page.locator('#study-3d-error-text')).toContainText('WebGL');
  await page.locator('#study-map [data-ward]').first().click();
  await page.locator('#study-map [data-node]').first().click();
  await expect(page.locator('#study-detail-title')).toBeVisible();
});

test('Đoán bộ phận: tải lại trang vẫn ở đúng câu đang làm', async ({ page }) => {
  await page.goto('/#guessing');
  await waitForGuessModel(page);
  await page.locator('#part-side [data-set]').first().click();
  const prompt = page.locator('#part-prompt');
  await expect(prompt).toContainText('Câu 1/10');
  const asked = await prompt.textContent();
  await page.reload();
  await waitForGuessModel(page);
  await expect(prompt).toHaveText(asked);
});
