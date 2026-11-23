const { notImplemented } = require('./not-implemented');

class LectureScriptWriter {
  async write() {
    throw notImplemented('LectureScriptWriter', 'write');
  }
}

module.exports = { LectureScriptWriter };
