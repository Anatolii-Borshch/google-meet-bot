const { LectureScript } = require('./lecture-script');
const { LecturePlayback } = require('./lecture-playback');
const { LectureStatus, isLive } = require('./lecture-status');
const { invalid, badState } = require('./lecture-error');
const { isValidUserId } = require('../user');

const LECTURE_ID = /^[a-z0-9][a-z0-9-]{5,63}$/;
const LANGUAGE = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/;
const SOURCE_TYPES = ['pdf', 'pptx'];
const MAX_PLAN_CHARS = 20_000;
const MAX_TEXT_CHARS = 200_000;
const MAX_SLIDES = 500;

const isValidLectureId = (id) => typeof id === 'string' && LECTURE_ID.test(id);

function checkInput({ language, plan, sourceText }) {
  if (typeof language !== 'string' || !LANGUAGE.test(language)) throw invalid('language must be a code such as "uk" or "en"');
  if (typeof plan !== 'string' || plan.length > MAX_PLAN_CHARS) throw invalid(`the plan must be text up to ${MAX_PLAN_CHARS} characters`);
  if (typeof sourceText !== 'string' || !sourceText.trim()) throw invalid('the lecture text is empty');
  if (sourceText.length > MAX_TEXT_CHARS) throw invalid(`the lecture text is longer than ${MAX_TEXT_CHARS} characters`);
}

class Lecture {
  constructor({ id, sessionId = null, meetingCode = null, ownerId, language, plan = '', sourceText, slideCount = 0, sourceType = null, script = null, durations = [], warning = null, createdAt = null, playback = {} }) {
    this.id = id;
    this.sessionId = sessionId;
    this.meetingCode = meetingCode;
    this.ownerId = ownerId;
    this.language = language;
    this.plan = plan;
    this.sourceText = sourceText;
    this.slideCount = slideCount;
    this.sourceType = sourceType;
    this.durations = durations;
    this.warning = warning;
    this.createdAt = createdAt;
    this.playback = new LecturePlayback(playback, script);
  }

  static create({ id, sessionId = null, meetingCode = null, ownerId, language, plan = '', sourceText, now }) {
    if (!isValidLectureId(id)) throw invalid('invalid lecture id');
    if (!isValidUserId(ownerId)) throw invalid('invalid owner');
    checkInput({ language, plan, sourceText });
    return new Lecture({ id, sessionId, meetingCode, ownerId, language, plan: plan.trim(), sourceText: sourceText.trim(), createdAt: now.toISOString() });
  }

  static fromJSON(json) {
    const script = json.script ? LectureScript.parse(json.script, json.slideCount) : null;
    return new Lecture({ ...json, script, playback: json.playback || {} });
  }

  get status() {
    return this.playback.status;
  }

  get script() {
    return this.playback.script;
  }

  get position() {
    return this.playback.position;
  }

  currentSlide() {
    return this.playback.currentSlide();
  }

  attachSlides({ sourceType }) {
    if (!SOURCE_TYPES.includes(sourceType)) throw invalid(`slides must be one of: ${SOURCE_TYPES.join(', ')}`);
    this.playback.reset();
    Object.assign(this, { slideCount: 0, sourceType, durations: [], warning: null });
  }

  canAcceptSlides() {
    return this.status === LectureStatus.DRAFT || this.status === LectureStatus.READY;
  }

  startPreparing() {
    if (!this.sourceType) throw badState('upload the slides first');
    this.playback.startPreparing();
  }

  setSlideCount(slideCount) {
    if (this.status !== LectureStatus.PREPARING) throw badState(`cannot change the slides of a lecture that is ${this.status}`);
    if (!Number.isInteger(slideCount) || slideCount < 1) throw invalid('the slides have no pages');
    if (slideCount > MAX_SLIDES) throw invalid(`more than ${MAX_SLIDES} slides`);
    this.slideCount = slideCount;
  }

  setWarning(message) {
    this.warning = message || null;
  }

  prepared(rawScript) {
    const script = rawScript instanceof LectureScript ? LectureScript.parse(rawScript.toJSON(), this.slideCount) : LectureScript.parse(rawScript, this.slideCount);
    this.playback.prepared(script);
    this.durations = [];
    this.warning = null;
  }

  prepareFailed(message) {
    this.playback.prepareFailed(message);
  }

  editScript(rawScript) {
    const script = LectureScript.parse(rawScript, this.slideCount);
    this.playback.replaceScript(script);
    this.durations = [];
  }

  attachTo({ sessionId, meetingCode }) {
    if (isLive(this.status)) throw badState('the lecture is running in another meeting');
    Object.assign(this, { sessionId, meetingCode });
  }

  recordDuration({ segment, sentence }, seconds) {
    if (!this.script || !this.script.has({ segment, sentence })) return;
    while (this.durations.length <= segment) this.durations.push([]);
    const row = this.durations[segment];
    while (row.length < sentence) row.push(null);
    row[sentence] = +seconds.toFixed(3);
  }

  isOwnedBy(userId) {
    return Boolean(userId) && this.ownerId === userId;
  }

  toJSON() {
    return {
      id: this.id,
      sessionId: this.sessionId,
      meetingCode: this.meetingCode,
      ownerId: this.ownerId,
      language: this.language,
      plan: this.plan,
      sourceText: this.sourceText,
      slideCount: this.slideCount,
      sourceType: this.sourceType,
      script: this.script ? this.script.toJSON() : null,
      durations: this.durations,
      warning: this.warning,
      createdAt: this.createdAt,
      playback: this.playback.toJSON(),
    };
  }
}

module.exports = { Lecture, isValidLectureId, SOURCE_TYPES };
