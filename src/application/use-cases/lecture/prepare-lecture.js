const { LectureStatus } = require('../../../domain/lecture/lecture-status');
const { LectureScript } = require('../../../domain/lecture/lecture-script');
const { LectureEvent } = require('../../services/lecture-events');
const { loadControllable, domain } = require('./lecture-access');

const PrepareStep = Object.freeze({ CONVERT: 'convert', RENDER: 'render', SCRIPT: 'script', VOICE: 'voice' });

class StaleRun extends Error {}

class PrepareLecture {
  constructor({ catalog, repository, converter, renderer, scriptWriter, speech, events, logger, presynthSentences = 3, timeoutMs = 10 * 60_000 }) {
    this.catalog = catalog;
    this.repository = repository;
    this.converter = converter;
    this.renderer = renderer;
    this.scriptWriter = scriptWriter;
    this.speech = speech;
    this.events = events;
    this.logger = logger;
    this.presynthSentences = presynthSentences;
    this.timeoutMs = timeoutMs;
    this.runs = new Map();
  }

  async execute({ lectureId, requester }) {
    const lecture = await loadControllable(this.catalog, lectureId, requester);
    domain(() => lecture.startPreparing());
    const run = { id: Symbol(lecture.id), deadline: Date.now() + this.timeoutMs };
    this.runs.set(lecture.id, run);
    await this.catalog.save(lecture).catch(() => {});
    this.publishStatus(lecture);
    const done = this.run(lecture, run);
    done.catch((err) => this.logger.error(`lecture ${lecture.id} prepare crashed: ${err.message}`));
    return { lecture, done };
  }

  isCurrent(lecture, run) {
    return this.runs.get(lecture.id) === run && lecture.status === LectureStatus.PREPARING;
  }

  publishStatus(lecture) {
    this.events.publish(lecture.id, LectureEvent.STATUS, { status: lecture.status, error: lecture.playback.error, warning: lecture.warning });
  }

  withDeadline(promise, run, step) {
    const left = run.deadline - Date.now();
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`preparation timed out during the ${step} step`)), Math.max(0, left));
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }

  async step(lecture, run, step, fn) {
    if (!this.isCurrent(lecture, run)) throw new StaleRun();
    const started = Date.now();
    this.events.publish(lecture.id, LectureEvent.PREPARE_STEP, { step, state: 'started' });
    try {
      const result = await this.withDeadline(Promise.resolve().then(fn), run, step);
      if (!this.isCurrent(lecture, run)) throw new StaleRun();
      this.events.publish(lecture.id, LectureEvent.PREPARE_STEP, { step, state: 'done', ms: Date.now() - started });
      return result;
    } catch (err) {
      if (!(err instanceof StaleRun)) this.events.publish(lecture.id, LectureEvent.PREPARE_STEP, { step, state: 'failed', error: err.message });
      throw err;
    }
  }

  async run(lecture, run) {
    const started = Date.now();
    try {
      const upload = await this.repository.readUpload(lecture.id);
      if (!upload) throw new Error('the slides were not uploaded');
      const pdf = await this.step(lecture, run, PrepareStep.CONVERT, () => this.converter.toPdf({ file: upload.bytes, type: upload.type }));
      await this.repository.saveSource(lecture.id, pdf);
      const pngs = await this.step(lecture, run, PrepareStep.RENDER, () => this.renderer.render(pdf));
      lecture.setSlideCount(pngs.length);
      await this.repository.saveSlides(lecture.id, pngs);
      const raw = await this.step(lecture, run, PrepareStep.SCRIPT, () =>
        this.scriptWriter.write({ plan: lecture.plan, text: lecture.sourceText, pdf, language: lecture.language, slideCount: pngs.length }));
      const script = raw instanceof LectureScript ? raw : LectureScript.parse(raw, pngs.length);
      const voiced = await this.presynthesize(lecture, run, script);
      if (!this.isCurrent(lecture, run)) throw new StaleRun();
      lecture.prepared(script);
      for (const { position, durationSec } of voiced.durations) lecture.recordDuration(position, durationSec);
      lecture.setWarning(voiced.warning);
      await this.catalog.save(lecture).catch(() => {});
      this.logger.info(`lecture ${lecture.id} ready: ${lecture.slideCount} slides, ${lecture.script.sentenceCount()} sentences in ${Date.now() - started} ms`);
    } catch (err) {
      if (err instanceof StaleRun) return lecture;
      if (this.isCurrent(lecture, run)) lecture.prepareFailed(err.message);
      this.logger.warn(`lecture ${lecture.id} prepare failed: ${err.message}`);
      await this.catalog.save(lecture).catch(() => {});
    } finally {
      if (this.runs.get(lecture.id) === run) this.runs.delete(lecture.id);
    }
    this.publishStatus(lecture);
    return lecture;
  }

  async presynthesize(lecture, run, script) {
    const durations = [];
    if (this.presynthSentences <= 0) return { durations, warning: null };
    try {
      await this.step(lecture, run, PrepareStep.VOICE, async () => {
        let position = { segment: 0, sentence: 0 };
        for (let i = 0; position && i < this.presynthSentences; i++) {
          const audio = await this.speech.get(script.sentenceAt(position), lecture.language);
          durations.push({ position, durationSec: audio.durationSec });
          position = script.after(position);
        }
      });
      return { durations, warning: null };
    } catch (err) {
      if (err instanceof StaleRun) throw err;
      return { durations, warning: `the voice could not be prepared: ${err.message}` };
    }
  }

}

module.exports = { PrepareLecture, PrepareStep };
