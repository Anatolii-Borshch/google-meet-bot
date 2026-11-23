const { AppError, ErrorCode } = require('../../errors');
const { loadControllable, domainAsync } = require('./lecture-access');

class ResumeLecture {
  constructor({ catalog, conductors }) {
    this.catalog = catalog;
    this.conductors = conductors;
  }

  async execute({ lectureId, requester }) {
    const lecture = await loadControllable(this.catalog, lectureId, requester);
    const conductor = this.conductors.get(lecture.id);
    if (!conductor) throw new AppError(ErrorCode.CONFLICT, 'the lecture is not running');
    if (!conductor.session.inMeeting) throw new AppError(ErrorCode.CONFLICT, 'the assistant is not in the meeting');
    await domainAsync(() => conductor.resume());
    return lecture;
  }
}

module.exports = { ResumeLecture };
