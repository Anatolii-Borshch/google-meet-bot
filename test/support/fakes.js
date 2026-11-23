const { SpeechSynthesizer, DocumentConverter, SlideRenderer, LectureScriptWriter, LectureRepository, Logger, Clock } = require('../../src/application/ports');
const { Lecture, isValidLectureId, SOURCE_TYPES } = require('../../src/domain/lecture/lecture');

class FakeLogger extends Logger {
  constructor(lines = []) {
    super();
    this.lines = lines;
  }

  child() {
    return this;
  }

  debug(...args) {
    this.lines.push(['debug', args.join(' ')]);
  }

  info(...args) {
    this.lines.push(['info', args.join(' ')]);
  }

  warn(...args) {
    this.lines.push(['warn', args.join(' ')]);
  }

  error(...args) {
    this.lines.push(['error', args.join(' ')]);
  }
}

class FakeClock extends Clock {
  constructor(start = '2026-11-22T17:00:00.000Z') {
    super();
    this.ms = new Date(start).getTime();
  }

  now() {
    return new Date(this.ms);
  }

  advance(ms) {
    this.ms += ms;
  }
}

class FakeSpeechSynthesizer extends SpeechSynthesizer {
  constructor({ sampleRate = 24000, secondsPerChar = 0.01, fail = () => false } = {}) {
    super();
    this.sampleRate = sampleRate;
    this.secondsPerChar = secondsPerChar;
    this.fail = fail;
    this.calls = [];
  }

  async synthesize({ text, language, voice } = {}) {
    this.calls.push({ text, language, voice });
    if (this.fail(text)) throw new Error('tts failed');
    const samples = Math.max(1, Math.round(text.length * this.secondsPerChar * this.sampleRate));
    const pcm = Buffer.alloc(samples * 2);
    return { pcm, sampleRate: this.sampleRate, durationSec: samples / this.sampleRate };
  }
}

class FakeDocumentConverter extends DocumentConverter {
  constructor({ pdf = null } = {}) {
    super();
    this.pdf = pdf;
    this.calls = [];
  }

  async toPdf({ file, type }) {
    this.calls.push({ type, size: file.length });
    if (type === 'pdf') return file;
    if (this.pdf) return this.pdf;
    throw new Error('PowerPoint slides need LibreOffice');
  }
}

class FakeSlideRenderer extends SlideRenderer {
  constructor({ count = 6, fail = false } = {}) {
    super();
    this.count = count;
    this.fail = fail;
    this.calls = 0;
  }

  async render() {
    this.calls++;
    if (this.fail) throw new Error('render failed');
    return Array.from({ length: this.count }, (_, i) => Buffer.from(`png-${i + 1}`));
  }
}

class FakeLectureScriptWriter extends LectureScriptWriter {
  constructor({ script, fail = false } = {}) {
    super();
    this.script = script;
    this.fail = fail;
    this.calls = [];
  }

  async write(args) {
    this.calls.push(args);
    if (this.fail) throw new Error('script writer failed');
    return this.script;
  }
}

class InMemoryLectureRepository extends LectureRepository {
  constructor() {
    super();
    this.lectures = new Map();
    this.uploads = new Map();
    this.sources = new Map();
    this.slides = new Map();
  }

  check(id) {
    if (!isValidLectureId(id)) throw new Error('invalid lecture id');
  }

  async save(lecture) {
    this.check(lecture.id);
    this.lectures.set(lecture.id, JSON.stringify(lecture.toJSON()));
  }

  async get(id) {
    const json = isValidLectureId(id) && this.lectures.get(id);
    return json ? Lecture.fromJSON(JSON.parse(json)) : null;
  }

  async findLatestBySession(sessionId) {
    let latest = null;
    for (const json of this.lectures.values()) {
      const data = JSON.parse(json);
      if (sessionId && data.sessionId === sessionId && (!latest || data.createdAt > latest.createdAt)) latest = data;
    }
    return latest ? this.get(latest.id) : null;
  }

  async saveUpload(id, { type, bytes }) {
    this.check(id);
    if (!SOURCE_TYPES.includes(type)) throw new Error(`unsupported slides type "${type}"`);
    this.uploads.set(id, { type, bytes: Buffer.from(bytes) });
  }

  async readUpload(id) {
    this.check(id);
    return this.uploads.get(id) || null;
  }

  async saveSource(id, pdf) {
    this.check(id);
    this.sources.set(id, Buffer.from(pdf));
  }

  async readSource(id) {
    this.check(id);
    return this.sources.get(id) || null;
  }

  async saveSlides(id, pngs) {
    this.check(id);
    this.slides.set(id, pngs.map((p) => Buffer.from(p)));
  }

  async readSlide(id, n) {
    this.check(id);
    if (!Number.isInteger(n) || n < 1) return null;
    return this.slides.get(id)?.[n - 1] || null;
  }
}

module.exports = {
  FakeLogger,
  FakeClock,
  FakeSpeechSynthesizer,
  FakeDocumentConverter,
  FakeSlideRenderer,
  FakeLectureScriptWriter,
  InMemoryLectureRepository,
};
