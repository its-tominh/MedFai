// Chụp mô hình 3D ở tab Khám phá từ 4 góc và cận cảnh ngực, để so sánh trước và sau khi sửa ánh sáng, vật liệu, file .glb.
// Cần máy chủ đang chạy và Playwright (không nằm trong package.json):
//   npm install --no-save playwright && npx playwright install chromium
//   node scripts/capture3d.js [thư mục ảnh] [địa chỉ web]
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const outDir = resolve(process.argv[2] || '../anh-3d');
const baseUrl = process.argv[3] || 'http://localhost:3000';
const VIEWS = { front: 'truoc', back: 'sau', left: 'trai', right: 'phai' };
const CAMERA_SETTLE_MS = 1500;

const { chromium } = await import('playwright').catch(() => {
  console.error('Chưa có Playwright. Chạy: npm install --no-save playwright && npx playwright install chromium');
  process.exit(1);
});

await mkdir(outDir, { recursive: true });
const browser = await chromium.launch();
const problems = [];
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
  page.on('pageerror', (err) => problems.push(err.message));
  // Trình điều khiển đồ họa phần mềm hay cảnh báo ReadPixels khi chụp ảnh, không liên quan tới mã của MedFai.
  page.on('console', (msg) => {
    if (['error', 'warning'].includes(msg.type()) && !msg.text().includes('GL Driver Message')) problems.push(msg.text());
  });
  await page.addInitScript(() => {
    localStorage.setItem('qlv_companion', JSON.stringify({ hidden: true, rx: 0, ry: 1 }));
    sessionStorage.setItem('qv_tour_prompted', '1');
  });
  await page.goto(`${baseUrl}/#guessing`);
  await page.click('#quick-enter-btn');
  await page.locator('#editorial-intro').waitFor({ state: 'hidden' });
  await page.click('[data-guess-tab="explore"]');
  await page.locator('#anatomy-loading').waitFor({ state: 'hidden', timeout: 120_000 });
  await page.click('[data-layer-preset="musculoskeletal"]');

  const stage = page.locator('#anatomy-stage');
  const shoot = async (name) => {
    await page.waitForTimeout(CAMERA_SETTLE_MS);
    await stage.screenshot({ path: resolve(outDir, `${name}.png`) });
    console.log(`Đã chụp ${name}.png`);
  };
  for (const [view, name] of Object.entries(VIEWS)) {
    await page.click(`#anatomy-stage [data-cam="${view}"]`);
    await shoot(name);
  }
  await page.click('#anatomy-stage [data-cam="front"]');
  await page.waitForTimeout(CAMERA_SETTLE_MS);
  await page.fill('#anatomy-search', 'cơ ngực');
  await page.locator('#anatomy-search-results [data-part-key="chest_muscles_l"]').click();
  await shoot('can-canh-nguc');
} finally {
  await browser.close();
}
console.log(problems.length ? `Cảnh báo và lỗi trong console:\n${[...new Set(problems)].join('\n')}` : 'Console sạch.');
