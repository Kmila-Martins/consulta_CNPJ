export class AppError extends Error {
  constructor(code, message, status = 500, extra = {}) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    Object.assign(this, extra);
  }
}
