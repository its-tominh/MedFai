// Phần dùng chung của mọi test: trình duyệt cách ly khỏi Internet, tài khoản mẫu, quiz mẫu và các thao tác lặp lại.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test as base, expect } from '@playwright/test';

export { expect };

const MODULES = fileURLToPath(new URL('../node_modules/', import.meta.url));
const CDN = 'https://cdn.jsdelivr.net/npm/';
const PASSWORD = 'mat-khau-test-123';
// Bấm đáp án ngay khi câu vừa hiện thì trang cố ý bỏ qua (chống bấm đúp).
const STRAY_CLICK_MS = 450;

let ipSeq = 0;
// Mỗi trình duyệt một địa chỉ riêng, như những người dùng khác nhau.
function nextIp(workerIndex) {
  ipSeq += 1;
  return `10.${workerIndex % 250}.${Math.floor(ipSeq / 250)}.${(ipSeq % 250) + 1}`;
}

async function serveCdn(route) {
  const match = /^((?:@[^/]+\/)?[^@/]+)@([^/]+)\/([^?]+)/.exec(route.request().url().slice(CDN.length));
  const [, name, version, file] = match || [];
  const installed = name && JSON.parse(await readFile(path.join(MODULES, name, 'package.json'), 'utf8').catch(() => '{}')).version;
  if (installed !== version) throw new Error(`Trang cần ${name}@${version} nhưng e2e/package.json đang có ${installed || 'không có gì'}. Hãy cài đúng phiên bản đó trong e2e/.`);
  const contentType = file.endsWith('.js') ? 'text/javascript' : file.endsWith('.json') ? 'application/json' : 'application/octet-stream';
  await route.fulfill({ path: path.join(MODULES, name, file), contentType, headers: { 'access-control-allow-origin': '*' } });
}

// Chuẩn bị một trình duyệt: thư viện 3D lấy từ node_modules, mọi địa chỉ ngoài khác bị chặn.
export async function prepareContext(context, baseURL, errors) {
  await context.route((url) => url.origin !== new URL(baseURL).origin && /^https?:$/.test(url.protocol), (route) => (
    route.request().url().startsWith(CDN) ? serveCdn(route) : route.abort()));
  await context.addInitScript(() => {
    if (!location.protocol.startsWith('http')) return;    // trang trắng lúc mới mở không có localStorage
    localStorage.setItem('qlv_intro_seen', 'true');       // bỏ màn chào và lời mời xem hướng dẫn
    sessionStorage.setItem('qv_tour_prompted', '1');
  });
  context.on('weberror', (e) => errors.push(e.error().stack || String(e.error())));
}

export const test = base.extend({
  extraHTTPHeaders: async ({}, use, info) => use({ 'x-forwarded-for': nextIp(info.workerIndex) }),

  // Lỗi JavaScript trên trang luôn làm test trượt, kể cả khi giao diện trông vẫn bình thường.
  pageErrors: async ({}, use) => {
    const errors = [];
    await use(errors);
    expect(errors, 'Trang có lỗi JavaScript').toEqual([]);
  },

  context: async ({ context, baseURL, pageErrors }, use) => {
    await prepareContext(context, baseURL, pageErrors);
    await use(context);
  },

  // Mở thêm một trình duyệt khác hẳn (máy khác, người khác) trong cùng một test.
  otherDevice: async ({ browser, baseURL, pageErrors, contextOptions, viewport }, use, info) => {
    const opened = [];
    await use(async () => {
      const context = await browser.newContext({
        ...contextOptions, baseURL, viewport, locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh',
        extraHTTPHeaders: { 'x-forwarded-for': nextIp(info.workerIndex) },
      });
      opened.push(context);
      await prepareContext(context, baseURL, pageErrors);
      return context.newPage();
    });
    await Promise.all(opened.map((context) => context.close()));
  },

  // Tài khoản mới tạo qua API, chưa đăng nhập trên trang.
  account: async ({ playwright, baseURL, extraHTTPHeaders }, use) => {
    const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders });
    const account = newPerson();
    const res = await api.post('/api/admin/register', { data: { ...account, name: undefined, displayName: account.name } });
    expect(res.status(), await res.text()).toBe(201);
    await use({ ...account, api });
    await api.dispose();
  },
});

export function newPerson() {
  const id = randomBytes(5).toString('hex');
  return { name: `Sinh viên ${id}`, username: `sv_${id}`, email: `sv.${id}@example.com`, password: PASSWORD };
}

// ---------- Đăng nhập ----------

export async function openAccountMenu(page) {
  await page.locator('#account-btn').click();
  await expect(page.locator('#account-menu')).toBeVisible();
}

export async function logIn(page, { username, password, name }) {
  await openAccountMenu(page);
  await page.getByRole('tab', { name: 'Mật khẩu' }).click();
  await page.locator('#admin-username').fill(username);
  await page.locator('#admin-password').fill(password);
  await page.locator('#admin-form button[type="submit"]').click();
  await expect(page.locator('#account-btn')).toHaveText(name);
}

// Mã 6 số mà máy chủ test giữ lại thay vì gửi email thật.
export async function readMailCode(request, to) {
  let code = null;
  await expect.poll(async () => {
    code = (await (await request.get(`/__e2e/mail?to=${encodeURIComponent(to)}`)).json()).code;
    return code;
  }).toMatch(/^\d{6}$/);
  return code;
}

// ---------- Quiz ----------

export const QUESTIONS = [
  { questionType: 'single', question: 'Cơ nào gấp cẳng tay vào cánh tay?', options: ['Cơ tam đầu', 'Cơ nhị đầu', 'Cơ delta', 'Cơ thang'], correctIndex: 1, explanation: 'Cơ nhị đầu cánh tay gấp khuỷu.' },
  { questionType: 'boolean', question: 'Tim người có bốn buồng.', options: ['Đúng', 'Sai'], correctIndex: 0, explanation: 'Hai tâm nhĩ và hai tâm thất.' },
  { questionType: 'multiple', question: 'Những xương nào thuộc chi trên?', options: ['Xương cánh tay', 'Xương đùi', 'Xương trụ', 'Xương mác'], correctIndices: [0, 2], explanation: 'Xương đùi và xương mác thuộc chi dưới.' },
  { questionType: 'single', question: 'Xương dài nhất cơ thể là xương nào?', options: ['Xương chày', 'Xương cánh tay', 'Xương đùi', 'Xương quay'], correctIndex: 2, explanation: 'Xương đùi dài nhất.' },
  { questionType: 'single', question: 'Cơ quan nào tiết ra mật?', options: ['Gan', 'Tụy', 'Lách', 'Thận'], correctIndex: 0, explanation: 'Gan tiết mật, túi mật chỉ chứa.' },
];

export async function createQuiz(api, extra = {}) {
  const title = `Quiz thử ${randomBytes(4).toString('hex')}`;
  const res = await api.post('/api/quizzes', { data: { title, status: 'published', questions: QUESTIONS, ...extra } });
  expect(res.status(), await res.text()).toBe(201);
  return (await res.json()).quiz;
}

export const rightChoices = (q) => q.correctIndices || [q.correctIndex];
export const wrongChoices = (q) => [q.options.findIndex((_, i) => !rightChoices(q).includes(i))];

export async function waitForQuestion(page, number) {
  await expect(page.locator('#q-number')).toHaveText(String(number));
  await expect(page.locator('#q-feedback')).toBeEmpty();
  await page.waitForTimeout(STRAY_CLICK_MS);
}

export async function pickAnswer(page, question, choices) {
  for (const choice of choices) await page.locator(`#q-options [data-choice="${choice}"]`).click();
  if (question.questionType === 'multiple') await page.locator('#submit-multi-btn').click();
}

// Làm hết quiz; `plan[i]` = true là trả lời đúng, false là trả lời sai. Trả về tổng điểm trang tự tính.
export async function playQuiz(page, plan, from = 0) {
  for (let i = from; i < plan.length; i += 1) {
    const q = QUESTIONS[i];
    await waitForQuestion(page, i + 1);
    await pickAnswer(page, q, plan[i] ? rightChoices(q) : wrongChoices(q));
    await expect(page.locator('#q-feedback')).toContainText(plan[i] ? 'Chính xác!' : 'Chưa đúng rồi!');
  }
  return toNumber(await page.locator('#q-score').textContent());
}

export async function leaveCelebration(page) {
  const dialog = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Tiếp tục' }) });
  await dialog.getByRole('button', { name: 'Tiếp tục' }).click();
  await expect(dialog).toBeHidden();
}

export const toNumber = (text) => Number(text.replace(/\D/g, ''));

// ---------- Mô hình 3D ----------

export async function waitForModel(page, { loading, error }) {
  await expect(page.locator(loading)).toBeHidden({ timeout: 120_000 });
  await expect(page.locator(error)).toBeHidden();
}

export const waitForStudyModel = (page) => waitForModel(page, { loading: '#study-3d-loading', error: '#study-3d-error' });
export const waitForGuessModel = (page) => waitForModel(page, { loading: '#anatomy-loading', error: '#anatomy-error' });

// Khung trống hoặc mô hình không vẽ được thì tỉ lệ này gần bằng 0.
const MIN_PAINTED = 3;

// Phần trăm điểm ảnh khác màu nền trong vùng đang hiện: khung 3D trống thì gần bằng 0.
async function paintedPercent(page, locator) {
  const shot = (await locator.screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const { data: px } = ctx.getImageData(0, 0, img.width, img.height);
    let painted = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (Math.max(px[i], px[i + 1], px[i + 2]) - Math.min(px[i], px[i + 1], px[i + 2]) > 60) painted += 1;
    }
    return (painted * 400) / px.length;
  }, shot);
}

export async function expectModelPainted(page, selector) {
  await expect.poll(() => paintedPercent(page, page.locator(selector)), { timeout: 90_000 }).toBeGreaterThan(MIN_PAINTED);
}

// Đợi camera bay tới vùng được hỏi: hai ảnh chụp cách nhau nửa giây phải giống hệt nhau.
export async function waitForCamera(page) {
  await page.waitForTimeout(2_000);
  let last = null;
  await expect.poll(async () => {
    const shot = (await page.locator('#anatomy-canvas-host').screenshot()).toString('base64');
    const still = shot === last;
    last = shot;
    return still;
  }, { intervals: [500], timeout: 60_000 }).toBe(true);
}
