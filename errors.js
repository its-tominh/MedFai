// Lỗi có mã HTTP và thông điệp tiếng Việt hiển thị trực tiếp cho người dùng.
export class AppError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}
