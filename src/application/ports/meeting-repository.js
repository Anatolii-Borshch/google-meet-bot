const { notImplemented } = require('./not-implemented');

class MeetingRepository {
  async create() {
    throw notImplemented('MeetingRepository', 'create');
  }

  async appendTranscriptPiece() {
    throw notImplemented('MeetingRepository', 'appendTranscriptPiece');
  }

  async save() {
    throw notImplemented('MeetingRepository', 'save');
  }

  recordingPath() {
    throw notImplemented('MeetingRepository', 'recordingPath');
  }

  locate() {
    throw notImplemented('MeetingRepository', 'locate');
  }
}

module.exports = { MeetingRepository };
