// Kiểm thử phân loại lỗi kho ảnh Unsplash. Chạy: npm test (không gọi mạng).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '../errors.js';
import { unsplashErrorFor } from '../aiAgent.js';

const is = (err, status, pattern) => {
  assert.ok(err instanceof AppError);
  assert.equal(err.status, status);
  assert.match(err.message, pattern);
};

describe('unsplashErrorFor — báo đúng nguyên nhân lỗi Unsplash', () => {
  test('hết hạn mức: 429, hoặc 403 kèm X-Ratelimit-Remaining 0 / "Rate Limit Exceeded" → 429', () => {
    is(unsplashErrorFor({ status: 429 }), 429, /hết lượt tìm/);
    is(unsplashErrorFor({ status: 403, remaining: '0' }), 429, /50 lượt\/giờ/);
    is(unsplashErrorFor({ status: 403, remaining: null, body: 'Rate Limit Exceeded' }), 429, /hết lượt tìm/);
  });

  test('sai hoặc bị thu hồi key: 401, hoặc 403 còn lượt → 503 nhắc kiểm tra UNSPLASH_ACCESS_KEY', () => {
    is(unsplashErrorFor({ status: 401 }), 503, /UNSPLASH_ACCESS_KEY không hợp lệ/);
    is(unsplashErrorFor({ status: 403, remaining: '42', body: 'OAuth error' }), 503, /UNSPLASH_ACCESS_KEY/);
  });

  test('quá 10 giây, mất mạng và lỗi máy chủ Unsplash → 502 với câu riêng', () => {
    is(unsplashErrorFor({ timeout: true }), 502, /quá 10 giây/);
    is(unsplashErrorFor({ network: true }), 502, /Không kết nối được/);
    is(unsplashErrorFor({ status: 500 }), 502, /HTTP 500/);
  });
});
