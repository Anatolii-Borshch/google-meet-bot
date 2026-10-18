const ErrorCode = Object.freeze({
  INVALID_INPUT: 'invalid_input',
  NOT_FOUND: 'not_found',
  FORBIDDEN: 'forbidden',
  BUSY: 'busy',
});

class AppError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

module.exports = { AppError, ErrorCode };
