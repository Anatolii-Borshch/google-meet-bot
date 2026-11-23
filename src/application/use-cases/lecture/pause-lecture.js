const { AppError, ErrorCode } = require('../../errors');
const { loadControllable, domainAsync } = require('./lecture-access');

class PauseLecture {
  constructor({ catalog, conductors }) {
    this.catalog = catalog;
    this.conductors = conductors;
  }

  async execute({ lectureId, requester }) {
    const lecture = await loadControllable(this.catalog, lectureId, requester);
    const conductor = this.conductors.get(lecture.id);
    if (!conductor) throw new AppError(ErrorCode.CONFLICT, 'the lecture is not running');
    await domainAsync(() => conductor.pause());
    return lecture;
  }
}

module.exports = { PauseLecture };
