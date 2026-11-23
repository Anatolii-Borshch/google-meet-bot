const { LectureEvent } = require('../../services/lecture-events');
const { loadControllable, domain } = require('./lecture-access');

class EditLectureScript {
  constructor({ catalog, events, logger }) {
    this.catalog = catalog;
    this.events = events;
    this.logger = logger;
  }

  async execute({ lectureId, script, requester }) {
    const lecture = await loadControllable(this.catalog, lectureId, requester);
    domain(() => lecture.editScript(script));
    await this.catalog.save(lecture);
    this.logger.info(`lecture ${lecture.id} script edited (${lecture.script.sentenceCount()} sentences)`);
    this.events.publish(lecture.id, LectureEvent.STATUS, { status: lecture.status, pause: null, endReason: null, warning: lecture.warning, scriptChanged: true });
    return lecture;
  }
}

module.exports = { EditLectureScript };
