const { slideTimeline } = require('../../../domain/lecture/slide-timeline');

function presentProgress(lecture) {
  const position = lecture.position;
  return position ? { slide: lecture.currentSlide(), slideCount: lecture.slideCount, segment: position.segment, sentence: position.sentence } : null;
}

function presentLecture(lecture, canControl) {
  const { playback } = lecture;
  const view = {
    id: lecture.id,
    sessionId: lecture.sessionId,
    meetingCode: lecture.meetingCode,
    language: lecture.language,
    status: lecture.status,
    slideCount: lecture.slideCount,
    sourceType: lecture.sourceType,
    progress: presentProgress(lecture),
    pause: playback.pause,
    endReason: playback.endReason,
    canControl: Boolean(canControl),
  };
  if (!canControl) return view;
  return {
    ...view,
    plan: lecture.plan,
    text: lecture.sourceText,
    error: playback.error,
    warning: lecture.warning,
    script: lecture.script ? lecture.script.toJSON() : null,
    timeline: lecture.script ? slideTimeline(lecture.script, lecture.durations) : null,
  };
}

function presentStatus(lecture, canControl) {
  const view = {
    id: lecture.id,
    status: lecture.status,
    slideCount: lecture.slideCount,
    progress: presentProgress(lecture),
    pause: lecture.playback.pause,
    endReason: lecture.playback.endReason,
    canControl: Boolean(canControl),
  };
  return canControl ? { ...view, error: lecture.playback.error, warning: lecture.warning } : view;
}

function presentPrepareStep(data, canControl) {
  return canControl ? data : { step: data.step, state: data.state };
}

module.exports = { presentLecture, presentStatus, presentProgress, presentPrepareStep };
