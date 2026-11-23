const LectureStatus = Object.freeze({
  DRAFT: 'draft',
  PREPARING: 'preparing',
  READY: 'ready',
  PLAYING: 'playing',
  PAUSED: 'paused',
  FINISHED: 'finished',
  STOPPED: 'stopped',
});

const PauseReason = Object.freeze({ ORGANIZER: 'organizer', INTERRUPTED: 'interrupted' });

const isLive = (status) => status === LectureStatus.PLAYING || status === LectureStatus.PAUSED;
const isOver = (status) => status === LectureStatus.FINISHED || status === LectureStatus.STOPPED;

module.exports = { LectureStatus, PauseReason, isLive, isOver };
