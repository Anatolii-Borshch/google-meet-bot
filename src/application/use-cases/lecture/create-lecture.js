const { randomUUID } = require('crypto');
const { Lecture } = require('../../../domain/lecture/lecture');
const { meetingCode } = require('../../../domain/meeting-code');
const { AppError, ErrorCode } = require('../../errors');
const { LectureEvent } = require('../../services/lecture-events');
const { domain } = require('./lecture-access');
const { LectureStatus } = require('../../../domain/lecture/lecture-status');

const BUSY = [LectureStatus.PREPARING, LectureStatus.PLAYING, LectureStatus.PAUSED];

class CreateLecture {
  constructor({ registry, catalog, events, clock, logger, newId = randomUUID }) {
    this.registry = registry;
    this.catalog = catalog;
    this.events = events;
    this.clock = clock;
    this.logger = logger;
    this.newId = newId;
  }

  async execute({ sessionId = null, plan = '', text, language, requester }) {
    if (!requester?.userId) throw new AppError(ErrorCode.UNAUTHENTICATED, 'sign in required');
    let code = null;
    if (sessionId !== null) {
      const session = this.registry.get(sessionId);
      if (!session) throw new AppError(ErrorCode.NOT_FOUND, 'no such meeting');
      code = meetingCode(session.url);
      if (!requester.organizerOf?.includes(code)) throw new AppError(ErrorCode.FORBIDDEN, 'only the meeting organizer can create a lecture');
      const current = await this.catalog.findForSession(sessionId);
      if (current && BUSY.includes(current.status)) throw new AppError(ErrorCode.CONFLICT, `the current lecture is ${current.status}; stop it first`);
    }
    const lecture = domain(() =>
      Lecture.create({ id: this.newId(), sessionId, meetingCode: code, ownerId: requester.userId, language, plan, sourceText: text, now: this.clock.now() }));
    await this.catalog.add(lecture);
    this.logger.info(`lecture ${lecture.id} created${code ? ` for ${code}` : ''} (${lecture.language}, ${lecture.sourceText.length} chars)`);
    this.events.publish(lecture.id, LectureEvent.STATUS, { status: lecture.status });
    return lecture;
  }
}

module.exports = { CreateLecture };
