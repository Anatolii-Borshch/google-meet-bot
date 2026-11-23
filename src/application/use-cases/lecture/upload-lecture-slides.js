const { sniffSlideType } = require('../../../domain/lecture/slide-file');
const { AppError, ErrorCode } = require('../../errors');
const { LectureEvent } = require('../../services/lecture-events');
const { loadControllable, domain } = require('./lecture-access');

class UploadLectureSlides {
  constructor({ catalog, repository, events, logger, maxBytes }) {
    this.catalog = catalog;
    this.repository = repository;
    this.events = events;
    this.logger = logger;
    this.maxBytes = maxBytes;
  }

  async execute({ lectureId, type = null, bytes, requester }) {
    const lecture = await loadControllable(this.catalog, lectureId, requester);
    if (!Buffer.isBuffer(bytes) || !bytes.length) throw new AppError(ErrorCode.INVALID_INPUT, 'the file is empty');
    if (bytes.length > this.maxBytes) throw new AppError(ErrorCode.TOO_LARGE, `the file is larger than ${Math.floor(this.maxBytes / 1048576)} MB`);
    const sniffed = sniffSlideType(bytes);
    if (!sniffed || (type && type !== sniffed)) throw new AppError(ErrorCode.UNSUPPORTED, 'upload a PDF or PowerPoint (.pptx) file');
    if (!lecture.canAcceptSlides()) throw new AppError(ErrorCode.CONFLICT, `cannot change the slides of a lecture that is ${lecture.status}`);
    await this.repository.saveUpload(lecture.id, { type: sniffed, bytes });
    domain(() => lecture.attachSlides({ sourceType: sniffed }));
    await this.catalog.save(lecture);
    this.logger.info(`lecture ${lecture.id}: ${sniffed} slides uploaded (${Math.round(bytes.length / 1024)} KB)`);
    this.events.publish(lecture.id, LectureEvent.STATUS, { status: lecture.status });
    return lecture;
  }
}

module.exports = { UploadLectureSlides };
