// Đăng ký, đăng nhập bằng mật khẩu và mã email, quên mật khẩu, đăng xuất.
import { test, expect, logIn, newPerson, openAccountMenu, readMailCode } from '../support/fixtures.js';

test('đăng ký tài khoản mới, tải lại trang vẫn đăng nhập, rồi đăng xuất', async ({ page }) => {
  const person = newPerson();
  await page.goto('/');
  await openAccountMenu(page);
  await page.getByRole('tab', { name: 'Mật khẩu' }).click();
  await page.locator('#show-account-form').click();
  await page.locator('#account-email').fill(person.email);
  await page.locator('#account-display-name').fill(person.name);
  await page.locator('#account-password').fill(person.password);
  await page.getByRole('button', { name: 'Tạo & đăng nhập' }).click();
  await expect(page.locator('#account-btn')).toHaveText(person.name);

  const session = (await page.context().cookies()).find((c) => c.name === 'qlv_admin_session');
  expect(session.httpOnly, 'Cookie đăng nhập phải là HttpOnly').toBe(true);

  await page.reload();
  await expect(page.locator('#account-btn')).toHaveText(person.name);

  await openAccountMenu(page);
  await page.locator('#admin-logout').click();
  await expect(page.locator('#account-btn')).toHaveText('Đăng nhập');
  await page.reload();
  await expect(page.locator('#account-btn')).toHaveText('Đăng nhập');
  expect((await page.request.get('/api/admin/me')).status()).toBe(401);
});

test('sai mật khẩu thì báo lỗi, đúng mật khẩu thì vào được', async ({ page, account }) => {
  await page.goto('/');
  await openAccountMenu(page);
  await page.getByRole('tab', { name: 'Mật khẩu' }).click();
  await page.locator('#admin-username').fill(account.username);
  await page.locator('#admin-password').fill('sai-mat-khau');
  await page.locator('#admin-form button[type="submit"]').click();
  await expect(page.locator('#admin-status')).toContainText('không đúng');
  await expect(page.locator('#account-btn')).toHaveText('Đăng nhập');

  await page.locator('#admin-password').fill(account.password);
  await page.locator('#admin-form button[type="submit"]').click();
  await expect(page.locator('#account-btn')).toHaveText(account.name);
});

test('không đăng ký trùng email đã có', async ({ page, account }) => {
  await page.goto('/');
  await openAccountMenu(page);
  await page.getByRole('tab', { name: 'Mật khẩu' }).click();
  await page.locator('#show-account-form').click();
  await page.locator('#account-email').fill(account.email);
  await page.locator('#account-display-name').fill('Người khác');
  await page.locator('#account-password').fill('mat-khau-khac-456');
  await page.getByRole('button', { name: 'Tạo & đăng nhập' }).click();
  await expect(page.locator('#admin-status')).toContainText('đã được sử dụng');
  await expect(page.locator('#account-btn')).toHaveText('Đăng nhập');
});

test('đăng nhập bằng mã gửi qua email, mã sai bị từ chối', async ({ page }) => {
  const { email } = newPerson();
  await page.goto('/');
  await openAccountMenu(page);
  await page.getByRole('tab', { name: 'Mã Email' }).click();
  await page.locator('#otp-email').fill(email);
  await page.locator('#otp-send-btn').click();
  await expect(page.locator('#otp-target-email')).toHaveText(email);

  const code = await readMailCode(page.request, email);
  const wrong = code === '111111' ? '222222' : '111111';
  await page.locator('#otp-code').fill(wrong);
  await page.getByRole('button', { name: 'Xác nhận đăng nhập' }).click();
  await expect(page.locator('#admin-status')).toContainText('không đúng');

  await page.locator('#otp-code').fill(code);
  await page.getByRole('button', { name: 'Xác nhận đăng nhập' }).click();
  await expect(page.locator('#account-menu')).toBeHidden();
  await openAccountMenu(page);
  await expect(page.locator('#auth-member-sub')).toContainText(`${email} (đã xác minh)`);
});

test('quên mật khẩu: đặt lại bằng mã email, mật khẩu cũ và phiên cũ hết dùng được', async ({ page, account, otherDevice }) => {
  // Email phải được xác minh từ trước: lần xác minh đầu tiên vốn đã gỡ mọi phiên cũ theo một đường khác.
  const { api, email, password: first } = account;
  expect((await api.post('/api/auth/email/request-verify', { data: { email } })).status()).toBe(200);
  expect((await api.post('/api/auth/email/confirm', { data: { email, code: await readMailCode(api, email) } })).status()).toBe(200);
  const oldDevice = await otherDevice();
  await oldDevice.goto('/');
  await logIn(oldDevice, account);

  await page.goto('/');
  await openAccountMenu(page);
  await page.getByRole('tab', { name: 'Mật khẩu' }).click();
  await page.locator('#show-forgot-form').click();
  await page.locator('#forgot-identifier').fill(account.email);
  await page.locator('#forgot-send-btn').click();
  await expect(page.locator('#forgot-confirm-box')).toBeVisible();
  await page.locator('#forgot-code').fill(await readMailCode(page.request, account.email));
  await page.locator('#forgot-new-password').fill('mat-khau-moi-789');
  await page.locator('#forgot-confirm-btn').click();
  await expect(page.locator('#account-btn')).toHaveText(account.name);

  await oldDevice.reload();
  await expect(oldDevice.locator('#account-btn')).toHaveText('Đăng nhập');
  const login = (password) => page.request.post('/api/admin/login', { data: { identifier: account.username, password } });
  expect((await login(first)).status()).toBe(401);
  expect((await login('mat-khau-moi-789')).status()).toBe(200);
});

test('đang chờ mã email mà tải lại trang thì vẫn nhập được mã', async ({ page }) => {
  const { email } = newPerson();
  await page.goto('/');
  await openAccountMenu(page);
  await page.getByRole('tab', { name: 'Mã Email' }).click();
  await page.locator('#otp-email').fill(email);
  await page.locator('#otp-send-btn').click();
  await expect(page.locator('#otp-target-email')).toHaveText(email);
  const code = await readMailCode(page.request, email);

  await page.reload();
  await openAccountMenu(page);
  await expect(page.locator('#otp-target-email')).toHaveText(email);
  await page.locator('#otp-code').fill(code);
  await page.getByRole('button', { name: 'Xác nhận đăng nhập' }).click();
  await expect(page.locator('#account-menu')).toBeHidden();
  await expect(page.locator('#account-btn')).not.toHaveText('Đăng nhập');
});

test('mất mạng khi mở trang hay khi đăng xuất thì tài khoản vẫn hiện đúng', async ({ page, account }) => {
  await page.goto('/');
  await logIn(page, account);
  await page.route('**/api/admin/logout', (route) => route.abort());
  await openAccountMenu(page);
  await page.locator('#admin-logout').click();
  await expect(page.locator('#toasts')).toContainText('Thử lại');
  await expect(page.locator('#account-btn')).toHaveText(account.name);

  let down = true;
  await page.route('**/api/admin/me', (route) => (down ? route.abort() : route.continue()));
  await page.reload();
  await page.waitForTimeout(500);
  down = false;
  await expect(page.locator('#account-btn')).toHaveText(account.name, { timeout: 10_000 });
});
