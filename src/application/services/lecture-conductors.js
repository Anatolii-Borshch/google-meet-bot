class LectureConductors {
  constructor() {
    this.byLecture = new Map();
  }

  add(conductor) {
    this.byLecture.set(conductor.lecture.id, conductor);
    return conductor;
  }

  get(lectureId) {
    return this.byLecture.get(lectureId) || null;
  }

  forSession(sessionId) {
    for (const conductor of this.byLecture.values()) if (conductor.sessionId === sessionId) return conductor;
    return null;
  }

  remove(conductor) {
    if (this.byLecture.get(conductor.lecture.id) === conductor) this.byLecture.delete(conductor.lecture.id);
  }

  list() {
    return [...this.byLecture.values()];
  }
}

module.exports = { LectureConductors };
