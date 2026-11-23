const LectureErrorKind = Object.freeze({ INVALID: 'invalid', STATE: 'state' });

class LectureError extends Error {
  constructor(kind, message, details = []) {
    super(message);
    this.kind = kind;
    this.details = details;
  }
}

const invalid = (message, details) => new LectureError(LectureErrorKind.INVALID, message, details);
const badState = (message) => new LectureError(LectureErrorKind.STATE, message);

module.exports = { LectureError, LectureErrorKind, invalid, badState };
