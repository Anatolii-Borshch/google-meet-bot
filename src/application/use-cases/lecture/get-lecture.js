const { AppError, ErrorCode } = require('../../errors');
const { loadLecture, canControlLecture } = require('./lecture-access');

class GetLecture {
  constructor({ catalog }) {
    this.catalog = catalog;
  }

  async execute({ lectureId = null, sessionId = null, requester = null }) {
    if (!requester?.userId) throw new AppError(ErrorCode.UNAUTHENTICATED, 'sign in required');
    let lecture;
    if (lectureId) lecture = await loadLecture(this.catalog, lectureId);
    else {
      lecture = sessionId ? await this.catalog.findForSession(sessionId) : null;
      if (!lecture) throw new AppError(ErrorCode.NOT_FOUND, 'this meeting has no lecture');
    }
    return { lecture, canControl: canControlLecture(lecture, requester) };
  }
}

module.exports = { GetLecture };
