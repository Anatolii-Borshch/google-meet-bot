const { ContextBuilder } = require('../ports/context-builder');
const { FullTranscriptContext } = require('./full-transcript-context');
const { ASSISTANT_SPEAKER } = require('../../domain/meeting');
const { LectureStatus: S } = require('../../domain/lecture/lecture-status');

const STARTED = [S.PLAYING, S.PAUSED, S.FINISHED, S.STOPPED];

function clip(text, maxChars) {
  return text.length <= maxChars ? text : `${text.slice(0, maxChars)}\n(… cut to ${maxChars} characters)`;
}

function describeProgress(lecture) {
  const slide = lecture.currentSlide();
  if (lecture.status === S.PLAYING) return `being delivered now, at slide ${slide} of ${lecture.slideCount}`;
  if (lecture.status === S.PAUSED) return `paused at slide ${slide} of ${lecture.slideCount}`;
  if (lecture.status === S.FINISHED) return 'finished';
  return `stopped at slide ${slide} of ${lecture.slideCount}`;
}

class TranscriptAndLectureContext extends ContextBuilder {
  constructor({ maxChars = 200_000, lectureShare = 0.4 } = {}) {
    super();
    this.lectureChars = Math.floor(maxChars * lectureShare);
    this.full = new FullTranscriptContext({ maxChars });
    this.shared = new FullTranscriptContext({ maxChars: maxChars - this.lectureChars });
  }

  build(meeting, { live = false, lecture = null } = {}) {
    if (!lecture || !lecture.script || !STARTED.includes(lecture.status)) return this.full.build(meeting, { live });
    const transcript = this.shared.build(meeting, { live });
    const script = lecture.script.segments.map((s) => `[slide ${s.slide}] ${s.sentences.join(' ')}`).join('\n');
    const section = [
      `Lecture (${lecture.language}, ${lecture.slideCount} slides, ${describeProgress(lecture)}).`,
      `The lines by "${ASSISTANT_SPEAKER}" in the transcript are this lecture being read aloud.`,
      '',
      'Lecture plan:',
      lecture.plan || '(none)',
      '',
      'Lecture script by slide:',
      script,
    ].join('\n');
    return `${transcript}\n\n${clip(section, this.lectureChars)}`;
  }
}

module.exports = { TranscriptAndLectureContext };
