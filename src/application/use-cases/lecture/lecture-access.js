const { AppError, ErrorCode } = require('../../errors');
const { LectureError, LectureErrorKind } = require('../../../domain/lecture/lecture-error');

function canControlLecture(lecture, requester) {
  if (!requester) return false;
  if (lecture.meetingCode) return Boolean(requester.organizerOf?.includes(lecture.meetingCode));
  return lecture.isOwnedBy(requester.userId);
}

async function loadLecture(catalog, id) {
  const lecture = typeof id === 'string' ? await catalog.get(id) : null;
  if (!lecture) throw new AppError(ErrorCode.NOT_FOUND, 'no such lecture');
  return lecture;
}

async function loadControllable(catalog, id, requester) {
  const lecture = await loadLecture(catalog, id);
  if (!canControlLecture(lecture, requester)) throw new AppError(ErrorCode.FORBIDDEN, 'only the meeting organizer can control the lecture');
  return lecture;
}

function asAppError(err) {
  if (!(err instanceof LectureError)) return err;
  return new AppError(err.kind === LectureErrorKind.STATE ? ErrorCode.CONFLICT : ErrorCode.INVALID_INPUT, err.message);
}

function domain(fn) {
  try {
    return fn();
  } catch (err) {
    throw asAppError(err);
  }
}

async function domainAsync(fn) {
  try {
    return await fn();
  } catch (err) {
    throw asAppError(err);
  }
}

module.exports = { canControlLecture, loadLecture, loadControllable, asAppError, domain, domainAsync };
