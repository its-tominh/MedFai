import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT || 4310);
const CI = Boolean(process.env.CI);
// Máy chạy CI và máy không có card đồ hoạ vẫn vẽ được WebGL bằng bộ xử lý.
const launchOptions = { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] };

export default defineConfig({
  testDir: './tests',
  outputDir: './test-results',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  workers: CI ? 2 : undefined,
  // Máy CI vẽ mô hình 3D bằng bộ xử lý nên mỗi cú bấm trong Study có thể mất vài giây.
  timeout: 300_000,
  expect: { timeout: 30_000 },
  reporter: CI ? [['github'], ['list'], ['html', { open: 'never' }]] : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    screenshot: 'only-on-failure',
    trace: 'on-first-retry',
    launchOptions,
  },
  projects: [
    { name: 'may-tinh', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } }, testIgnore: /dien-thoai|mo-hinh-3d/ },
    // Mỗi lúc một test 3D và khung nhỏ hơn: hai mô hình cùng vẽ bằng bộ xử lý sẽ làm nhau quá giờ.
    { name: 'mo-hinh-3d', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } }, testMatch: /mo-hinh-3d/, workers: 1 },
    { name: 'dien-thoai', use: { ...devices['Pixel 7'], viewport: { width: 375, height: 740 } }, testMatch: /dien-thoai/ },
  ],
  webServer: {
    command: 'node support/server.js',
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,   // luôn là máy chủ test với database tạm, không bao giờ là máy chủ đang mở sẵn
    timeout: 90_000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    env: { E2E_PORT: String(PORT) },
  },
});
