const { LectureStatus: S, PauseReason } = require('./lecture-status');
const { badState, invalid } = require('./lecture-error');

const START = Object.freeze({ segment: 0, sentence: 0 });
const MOVABLE = [S.READY, S.PLAYING, S.PAUSED];

class LecturePlayback {
  constructor({ status = S.DRAFT, position = null, pause = null, error = null, endReason = null } = {}, script = null) {
    this.status = status;
    this.position = position ? { ...position } : null;
    this.pause = pause ? { ...pause } : null;
    this.error = error;
    this.endReason = endReason;
    this.script = script;
  }

  expect(action, ...allowed) {
    if (!allowed.includes(this.status)) throw badState(`cannot ${action} a lecture that is ${this.status}`);
  }

  reset() {
    this.expect('change the slides of', S.DRAFT, S.READY);
    Object.assign(this, { status: S.DRAFT, position: null, pause: null, error: null, script: null });
  }

  startPreparing() {
    this.expect('prepare', S.DRAFT, S.READY);
    this.status = S.PREPARING;
    this.error = null;
  }

  prepared(script) {
    this.expect('finish preparing', S.PREPARING);
    Object.assign(this, { status: S.READY, script, position: { ...START }, error: null });
  }

  prepareFailed(message) {
    this.expect('fail preparing', S.PREPARING);
    Object.assign(this, { status: S.DRAFT, script: null, position: null, error: message });
  }

  replaceScript(script) {
    this.expect('edit the script of', S.READY);
    Object.assign(this, { script, position: { ...START } });
  }

  start() {
    this.expect('start', S.READY);
    this.status = S.PLAYING;
  }

  pauseFor({ reason = PauseReason.ORGANIZER, by = null } = {}) {
    if (!Object.values(PauseReason).includes(reason)) throw invalid(`unknown pause reason "${reason}"`);
    if (this.status === S.PAUSED) return false;
    this.expect('pause', S.PLAYING);
    this.status = S.PAUSED;
    this.pause = { reason, by: reason === PauseReason.INTERRUPTED ? by : null };
    return true;
  }

  resume() {
    this.expect('resume', S.PAUSED);
    this.status = S.PLAYING;
    this.pause = null;
  }

  advance() {
    this.expect('advance', S.PLAYING);
    const before = this.script.slideAt(this.position);
    const next = this.script.after(this.position);
    if (!next) {
      Object.assign(this, { status: S.FINISHED, endReason: 'finished' });
      return { finished: true, slideChanged: false };
    }
    this.position = next;
    return { finished: false, slideChanged: this.script.slideAt(next) !== before };
  }

  moveTo(segment) {
    this.expect('move', ...MOVABLE);
    if (segment < 0 || segment >= this.script.segments.length) return false;
    this.position = { segment, sentence: 0 };
    return true;
  }

  next() {
    this.expect('move', ...MOVABLE);
    return this.moveTo(this.position.segment + 1);
  }

  previous() {
    this.expect('move', ...MOVABLE);
    return this.moveTo(Math.max(0, this.position.segment - 1));
  }

  goToSlide(slide, slideCount) {
    this.expect('move', ...MOVABLE);
    if (!Number.isInteger(slide) || slide < 1 || slide > slideCount) throw invalid(`slide must be an integer in 1..${slideCount}`);
    const segment = this.script.firstSegmentFrom(slide);
    if (segment < 0) throw invalid(`slide ${slide} and the slides after it have no narration`);
    return this.moveTo(segment);
  }

  detach() {
    this.expect('detach', S.PLAYING, S.PAUSED);
    Object.assign(this, { status: S.READY, pause: null });
  }

  stop(reason = 'stopped') {
    this.expect('stop', ...MOVABLE);
    Object.assign(this, { status: S.STOPPED, pause: null, endReason: reason });
  }

  currentSlide() {
    return this.script && this.position ? this.script.slideAt(this.position) : null;
  }

  toJSON() {
    return { status: this.status, position: this.position, pause: this.pause, error: this.error, endReason: this.endReason };
  }
}

module.exports = { LecturePlayback };
