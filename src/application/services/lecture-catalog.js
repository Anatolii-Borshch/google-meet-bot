const { LectureStatus } = require('../../domain/lecture/lecture-status');

class LectureCatalog {
  constructor({ repository, logger }) {
    this.repository = repository;
    this.logger = logger;
    this.loaded = new Map();
  }

  async add(lecture) {
    await this.repository.save(lecture);
    this.loaded.set(lecture.id, lecture);
    return lecture;
  }

  async get(id) {
    if (this.loaded.has(id)) return this.loaded.get(id);
    let lecture;
    try {
      lecture = await this.repository.get(id);
    } catch (err) {
      this.logger?.error(err.message);
      return null;
    }
    if (!lecture) return null;
    if (this.loaded.has(id)) return this.loaded.get(id);
    this.recover(lecture);
    this.loaded.set(id, lecture);
    return lecture;
  }

  async findForSession(sessionId) {
    if (!sessionId) return null;
    let best = null;
    for (const lecture of this.loaded.values()) {
      if (lecture.sessionId === sessionId && (!best || lecture.createdAt >= best.createdAt)) best = lecture;
    }
    const stored = await this.repository.findLatestBySession(sessionId).catch(() => null);
    if (stored && (!best || stored.createdAt > best.createdAt)) return this.get(stored.id);
    return best;
  }

  recover(lecture) {
    if (lecture.status === LectureStatus.PREPARING) lecture.prepareFailed('preparation was interrupted by a restart');
    else if (lecture.status === LectureStatus.PLAYING || lecture.status === LectureStatus.PAUSED) {
      lecture.playback.detach();
      lecture.setWarning(`the server restarted; press Start to continue from slide ${lecture.currentSlide()}`);
    } else return;
    this.logger?.info(`lecture ${lecture.id} recovered as ${lecture.status}`);
  }

  async save(lecture) {
    try {
      await this.repository.save(lecture);
    } catch (err) {
      this.logger?.error(`lecture ${lecture.id} save failed: ${err.message}`);
      throw err;
    }
  }
}

module.exports = { LectureCatalog };
