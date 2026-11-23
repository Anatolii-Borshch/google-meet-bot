const { EventEmitter } = require('events');
const { Meeting, createMeetingId } = require('../../domain/meeting');
const { SessionStatus } = require('../../domain/session-status');
const { meetingCode } = require('../../domain/meeting-code');

class SessionCoordinator extends EventEmitter {
  constructor({ url, runner, meetings, clock, logger, addedBy = null }) {
    super();
    const startedAt = clock.now();
    this.id = createMeetingId(startedAt);
    this.url = url;
    this.status = SessionStatus.STARTING;
    this.endReason = null;
    this.addedBy = addedBy;
    this.runner = runner;
    this.meetings = meetings;
    this.logger = logger;
    this.meeting = new Meeting({ id: this.id, url, startedAt });
    this.location = meetings.locate(this.id);
    this.done = new Promise((resolve) => (this.resolveDone = resolve));
    this.bindRunner();
  }

  bindRunner() {
    const { runner, meeting, meetings, logger } = this;
    runner.on('waiting', () => this.setStatus(SessionStatus.WAITING));
    runner.on('joined', () => this.setStatus(SessionStatus.RECORDING));
    runner.on('speakers', (s) => {
      for (const name of meeting.updateSpeakers(s)) {
        logger.info(`participant joined: ${name}`);
        this.emit('participant', name);
      }
      this.emit('speaking', s.speaking, s.at);
    });
    runner.on('text', (t) => {
      for (const { piece, utterance, index } of meeting.addText(t)) {
        meetings.appendTranscriptPiece(meeting.id, piece).catch((err) => logger.error(`transcript write failed: ${err.message}`));
        this.emit('utterance', utterance, index);
      }
    });
    runner.on('interim', (text) => this.emit('interim', text));
    runner.on('ended', async (reason) => {
      await meetings.save(meeting).catch((err) => logger.error(`meeting save failed: ${err.message}`));
      this.endReason = reason;
      logger.info(`summary: ${meeting.participants.size} participants, ${meeting.utterances.length} utterances, saved to ${this.location}`);
      this.setStatus(SessionStatus.ENDED);
      this.resolveDone();
    });
  }

  setStatus(status) {
    this.status = status;
    this.logger.info(`status: ${status}${status === SessionStatus.ENDED ? ` (${this.endReason})` : ''}`);
    this.emit('status', status);
  }

  async start() {
    this.logger.info(`session ${this.id} starting for ${this.url}`);
    try {
      await this.meetings.create(this.meeting);
      await this.runner.start({ url: this.url, recordingPath: this.meetings.recordingPath(this.id) });
    } catch (err) {
      this.logger.error(`bot failed: ${err.message}`);
      throw err;
    }
  }

  stop(reason = 'stop requested') {
    this.logger.info(`stop requested: ${reason}`);
    this.runner.stop(reason).catch((err) => this.logger.error(`stop failed: ${err.message}`));
    return this.done;
  }

  recordAssistantSpeech({ text, start, end }) {
    const { piece, utterance, index } = this.meeting.addAssistantSpeech({ text, start, end });
    this.meetings.appendTranscriptPiece(this.meeting.id, piece).catch((err) => this.logger.error(`transcript write failed: ${err.message}`));
    this.emit('utterance', utterance, index);
    return utterance;
  }

  say(pcm, sampleRate) {
    return this.runner.say(pcm, sampleRate);
  }

  stopSpeaking() {
    return this.runner.stopSpeaking();
  }

  showImage(png) {
    return this.runner.showImage(png);
  }

  clearImage() {
    return this.runner.clearImage();
  }

  setMicrophone(on) {
    return this.runner.setMicrophone(on);
  }

  setCamera(on) {
    return this.runner.setCamera(on);
  }

  get inMeeting() {
    return this.status === SessionStatus.RECORDING;
  }

  get code() {
    return meetingCode(this.url);
  }

  canBeStoppedBy(requester) {
    return Boolean(requester?.organizerOf?.includes(meetingCode(this.url)));
  }

  get active() {
    return this.status !== SessionStatus.ENDED;
  }
}

module.exports = { SessionCoordinator };
