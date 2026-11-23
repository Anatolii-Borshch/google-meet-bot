const fs = require('fs');
const path = require('path');
const { LectureRepository } = require('../../../application/ports/lecture-repository');
const { Lecture, isValidLectureId, SOURCE_TYPES } = require('../../../domain/lecture/lecture');

const slideName = (n) => `${String(n).padStart(2, '0')}.png`;

function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

const readIfExists = (file) => (fs.existsSync(file) ? fs.readFileSync(file) : null);

class FsLectureRepository extends LectureRepository {
  constructor({ rootDir = 'lectures' } = {}) {
    super();
    this.rootDir = rootDir;
  }

  dir(id) {
    if (!isValidLectureId(id)) throw new Error('invalid lecture id');
    return path.join(this.rootDir, id);
  }

  async save(lecture) {
    const dir = this.dir(lecture.id);
    fs.mkdirSync(dir, { recursive: true });
    writeAtomic(path.join(dir, 'lecture.json'), JSON.stringify(lecture.toJSON(), null, 2));
  }

  async get(id) {
    if (!isValidLectureId(id)) return null;
    const data = readIfExists(path.join(this.dir(id), 'lecture.json'));
    if (!data) return null;
    try {
      return Lecture.fromJSON(JSON.parse(data.toString('utf8')));
    } catch (err) {
      throw new Error(`lecture ${id} is unreadable: ${err.message}`);
    }
  }

  async findLatestBySession(sessionId) {
    if (!sessionId || !fs.existsSync(this.rootDir)) return null;
    let latest = null;
    for (const entry of fs.readdirSync(this.rootDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || !isValidLectureId(entry.name)) continue;
      const data = readIfExists(path.join(this.rootDir, entry.name, 'lecture.json'));
      if (!data) continue;
      let json;
      try {
        json = JSON.parse(data.toString('utf8'));
      } catch {
        continue;
      }
      if (json.sessionId === sessionId && (!latest || json.createdAt > latest.createdAt)) latest = json;
    }
    return latest ? this.get(latest.id) : null;
  }

  async saveUpload(id, { type, bytes }) {
    if (!SOURCE_TYPES.includes(type)) throw new Error(`unsupported slides type "${type}"`);
    const dir = this.dir(id);
    fs.mkdirSync(dir, { recursive: true });
    writeAtomic(path.join(dir, `upload.${type}`), bytes);
    for (const t of SOURCE_TYPES) if (t !== type) fs.rmSync(path.join(dir, `upload.${t}`), { force: true });
  }

  async readUpload(id) {
    const dir = this.dir(id);
    for (const type of SOURCE_TYPES) {
      const bytes = readIfExists(path.join(dir, `upload.${type}`));
      if (bytes) return { type, bytes };
    }
    return null;
  }

  async saveSource(id, pdf) {
    const dir = this.dir(id);
    fs.mkdirSync(dir, { recursive: true });
    writeAtomic(path.join(dir, 'source.pdf'), pdf);
  }

  async readSource(id) {
    return readIfExists(path.join(this.dir(id), 'source.pdf'));
  }

  async saveSlides(id, pngs) {
    const slides = path.join(this.dir(id), 'slides');
    fs.rmSync(slides, { recursive: true, force: true });
    fs.mkdirSync(slides, { recursive: true });
    pngs.forEach((png, i) => fs.writeFileSync(path.join(slides, slideName(i + 1)), png));
  }

  async readSlide(id, n) {
    if (!Number.isInteger(n) || n < 1) return null;
    return readIfExists(path.join(this.dir(id), 'slides', slideName(n)));
  }
}

module.exports = { FsLectureRepository };
