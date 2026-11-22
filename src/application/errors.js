const ErrorCode = Object.freeze({
  INVALID_INPUT: 'invalid_input',
  UNAUTHENTICATED: 'unauthenticated',
  FORBIDDEN: 'forbidden',
  NOT_FOUND: 'not_found',
  BUSY: 'busy',
  UNAVAILABLE: 'unavailable',
});

class AppError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

module.exports = { AppError, ErrorCode };
