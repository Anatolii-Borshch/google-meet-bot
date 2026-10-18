const fs = require('fs');
const path = require('path');
const { MeetingRepository } = require('../../../application/ports/meeting-repository');
const { renderMeetingMarkdown } = require('./meeting-markdown');

const SAFE_ID = /^[\w-]+$/;

class FsMeetingRepository extends MeetingRepository {
  constructor({ rootDir = 'meetings' } = {}) {
    super();
    this.rootDir = rootDir;
  }

  locate(id) {
    return path.posix.join(this.rootDir, id);
  }

  recordingPath(id) {
    return path.posix.join(this.locate(id), 'recording.mp3');
  }

  async create(meeting) {
    fs.mkdirSync(this.locate(meeting.id), { recursive: true });
  }

  async appendTranscriptPiece(id, piece) {
    fs.appendFileSync(path.join(this.locate(id), 'transcript.jsonl'), JSON.stringify(piece) + '\n');
  }

  async save(meeting) {
    const dir = this.locate(meeting.id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'meeting.json'), JSON.stringify(meeting.toJSON(), null, 2));
    fs.writeFileSync(path.join(dir, 'meeting.md'), renderMeetingMarkdown(meeting));
  }

  async get(id) {
    if (!SAFE_ID.test(id)) return null;
    const file = path.join(this.locate(id), 'meeting.json');
    if (!fs.existsSync(file)) return null;
    return { id, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  }

  async list() {
    if (!fs.existsSync(this.rootDir)) return [];
    const ids = fs.readdirSync(this.rootDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    const meetings = await Promise.all(ids.map((id) => this.get(id)));
    return meetings.filter(Boolean);
  }
}

module.exports = { FsMeetingRepository };
