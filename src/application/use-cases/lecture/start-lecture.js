const { LectureStatus } = require('../../../domain/lecture/lecture-status');
const { AppError, ErrorCode } = require('../../errors');
const { LectureConductor } = require('../../services/lecture-conductor');
const { loadControllable, domain, asAppError } = require('./lecture-access');

class StartLecture {
  constructor({ catalog, registry, conductors, conductorOptions }) {
    this.catalog = catalog;
    this.registry = registry;
    this.conductors = conductors;
    this.conductorOptions = conductorOptions;
  }

  async execute({ lectureId, sessionId = null, requester }) {
    const lecture = await loadControllable(this.catalog, lectureId, requester);
    const session = this.registry.get(sessionId || lecture.sessionId);
    if (!session) throw new AppError(ErrorCode.NOT_FOUND, 'no such meeting');
    if (!requester.organizerOf?.includes(session.code)) throw new AppError(ErrorCode.FORBIDDEN, 'only the meeting organizer can start the lecture');
    if (!session.inMeeting) throw new AppError(ErrorCode.CONFLICT, 'the assistant is not in the meeting yet');
    if (this.conductors.get(lecture.id) || this.conductors.forSession(session.id)) throw new AppError(ErrorCode.CONFLICT, 'a lecture is already running in this meeting');
    if (lecture.status !== LectureStatus.READY) throw new AppError(ErrorCode.CONFLICT, `the lecture is ${lecture.status}; prepare it first`);
    domain(() => lecture.attachTo({ sessionId: session.id, meetingCode: session.code }));
    const conductor = new LectureConductor({ ...this.conductorOptions, lecture, session, onClose: (c) => this.conductors.remove(c) });
    this.conductors.add(conductor);
    try {
      await conductor.start();
    } catch (err) {
      await conductor.shutdown(`the lecture could not start: ${err.message}`).catch(() => {});
      this.conductors.remove(conductor);
      throw asAppError(err);
    }
    return lecture;
  }
}

module.exports = { StartLecture };
