const { EventEmitter } = require('events');

const LectureEvent = Object.freeze({ STATUS: 'status', PROGRESS: 'progress', INTERRUPTED: 'interrupted', PREPARE_STEP: 'prepare-step' });

class LectureEvents {
  constructor({ logger = null } = {}) {
    this.emitter = new EventEmitter();
    this.emitter.setMaxListeners(0);
    this.logger = logger;
  }

  publish(lectureId, type, data = {}) {
    for (const handler of this.emitter.listeners(lectureId)) {
      try {
        handler(type, data);
      } catch (err) {
        this.logger?.warn(`lecture event handler failed: ${err.message}`);
      }
    }
  }

  subscribe(lectureId, handler) {
    this.emitter.on(lectureId, handler);
    return () => this.emitter.off(lectureId, handler);
  }

  listenerCount(lectureId) {
    return this.emitter.listenerCount(lectureId);
  }
}

module.exports = { LectureEvents, LectureEvent };
