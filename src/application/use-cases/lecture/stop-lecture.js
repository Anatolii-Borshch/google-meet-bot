const { LectureStatus } = require('../../../domain/lecture/lecture-status');
const { LectureEvent } = require('../../services/lecture-events');
const { loadControllable, domain, domainAsync } = require('./lecture-access');

class StopLecture {
  constructor({ catalog, conductors, events }) {
    this.catalog = catalog;
    this.conductors = conductors;
    this.events = events;
  }

  async execute({ lectureId, requester }) {
    const lecture = await loadControllable(this.catalog, lectureId, requester);
    const conductor = this.conductors.get(lecture.id);
    if (conductor) {
      await domainAsync(() => conductor.stop('stopped by the organizer'));
      return lecture;
    }
    if (lecture.status === LectureStatus.PREPARING) domain(() => lecture.prepareFailed('preparation was cancelled'));
    else domain(() => lecture.playback.stop('stopped by the organizer'));
    await this.catalog.save(lecture);
    this.events.publish(lecture.id, LectureEvent.STATUS, { status: lecture.status, pause: null, endReason: lecture.playback.endReason, error: lecture.playback.error, warning: lecture.warning });
    return lecture;
  }
}

module.exports = { StopLecture };
