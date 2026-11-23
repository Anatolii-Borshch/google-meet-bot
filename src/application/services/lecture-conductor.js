const { LectureStatus: S, PauseReason } = require('../../domain/lecture/lecture-status');
const { InterruptionDetector } = require('../../domain/lecture/interruption-detector');
const { ASSISTANT_SPEAKER } = require('../../domain/meeting');
const { LectureEvent } = require('./lecture-events');

const MAX_SILENT_CUTS = 3;
const DEFAULT_TIMERS = { setInterval: (fn, ms) => setInterval(fn, ms), clearInterval: (id) => clearInterval(id) };

class LectureConductor {
  constructor({ lecture, session, repository, speech, catalog, events, clock, logger, interruptSec = 1.5, tickMs = 250, timers = DEFAULT_TIMERS, onClose = () => {} }) {
    this.lecture = lecture;
    this.session = session;
    this.repository = repository;
    this.speech = speech;
    this.catalog = catalog;
    this.events = events;
    this.clock = clock;
    this.logger = logger;
    this.tickMs = tickMs;
    this.timers = timers;
    this.onClose = onClose;
    this.detector = new InterruptionDetector({ thresholdSec: interruptSec, ignore: [ASSISTANT_SPEAKER] });
    this.generation = 0;
    this.shownSlide = null;
    this.loop = null;
    this.rekick = false;
    this.closed = false;
    this.detached = false;
    this.ticker = null;
    this.handlers = null;
    this.deviceQueue = Promise.resolve();
    this.devices = { camera: null, microphone: null };
  }

  get playback() {
    return this.lecture.playback;
  }

  get sessionId() {
    return this.session.id;
  }

  nowSec() {
    return this.clock.now().getTime() / 1000;
  }

  currentSpeakers() {
    const entries = this.session.meeting?.timeline?.entries || [];
    return entries.length ? entries[entries.length - 1].speaking : [];
  }

  async start() {
    this.playback.start();
    this.subscribe();
    this.detector.observe({ at: this.nowSec(), speaking: this.currentSpeakers(), playing: true });
    this.logger.info(`lecture ${this.lecture.id} started in ${this.session.id}`);
    this.publishStatus();
    await this.showSlide(this.playback.currentSlide());
    await this.syncDevices();
    if (this.closed) return;
    await this.save();
    this.kick();
  }

  subscribe() {
    this.handlers = {
      speaking: (names) => this.observe({ speaking: names }),
      status: (status) => status === 'ended' && this.shutdown(`the meeting ended (${this.session.endReason || 'unknown'})`),
    };
    for (const [event, handler] of Object.entries(this.handlers)) this.session.on(event, handler);
    this.ticker = this.timers.setInterval(() => this.observe({}), this.tickMs);
  }

  unsubscribe() {
    if (this.ticker !== null) this.timers.clearInterval(this.ticker);
    this.ticker = null;
    if (this.handlers) for (const [event, handler] of Object.entries(this.handlers)) this.session.off(event, handler);
    this.handlers = null;
  }

  observe(update) {
    if (this.closed) return;
    const found = this.detector.observe({ at: this.nowSec(), ...update });
    if (found.length && this.lecture.status === S.PLAYING) this.interrupt(found[0].by).catch((err) => this.logger.error(`interrupt failed: ${err.message}`));
  }

  wanted() {
    const live = !this.closed && !this.detached;
    return { camera: live, microphone: live && this.lecture.status === S.PLAYING };
  }

  syncDevices() {
    this.deviceQueue = this.deviceQueue.then(() => this.applyDevices()).catch((err) => this.logger.error(`lecture ${this.lecture.id}: device update failed: ${err.message}`));
    return this.deviceQueue;
  }

  async setDevice(device, on) {
    const ok = await this.media(`${device} ${on ? 'on' : 'off'}`, () => (device === 'camera' ? this.session.setCamera(on) : this.session.setMicrophone(on)));
    this.devices[device] = on;
    return ok !== false && ok !== null;
  }

  async applyDevices() {
    for (let round = 0; round < 3 && !this.detached; round++) {
      const want = this.wanted();
      if (this.devices.microphone !== want.microphone && !want.microphone) await this.setDevice('microphone', false);
      if (this.devices.camera !== want.camera) await this.setDevice('camera', want.camera);
      if (this.devices.microphone !== want.microphone && want.microphone) {
        const ok = await this.setDevice('microphone', true);
        if (!ok && this.wanted().microphone) {
          await this.fail('the microphone could not be turned on in Meet');
          continue;
        }
      }
      const now = this.wanted();
      if (now.camera === this.devices.camera && now.microphone === this.devices.microphone) return;
    }
  }

  async pauseNow(reason, by = null) {
    if (!this.playback.pauseFor({ reason, by })) return false;
    this.generation++;
    const stopping = this.media('stop speaking', () => this.session.stopSpeaking());
    this.detector.observe({ at: this.nowSec(), playing: false });
    this.publishStatus();
    await stopping;
    await this.syncDevices();
    await this.save();
    return true;
  }

  async interrupt(by) {
    if (this.lecture.status !== S.PLAYING) return;
    this.logger.info(`lecture ${this.lecture.id} paused: ${by} is speaking`);
    this.events.publish(this.lecture.id, LectureEvent.INTERRUPTED, { by });
    await this.pauseNow(PauseReason.INTERRUPTED, by);
  }

  async pause() {
    if (this.lecture.status === S.PAUSED) return;
    this.playback.expect('pause', S.PLAYING);
    this.logger.info(`lecture ${this.lecture.id} paused by the organizer`);
    await this.pauseNow(PauseReason.ORGANIZER);
  }

  async resume() {
    this.playback.resume();
    this.lecture.setWarning(null);
    this.detector.observe({ at: this.nowSec(), speaking: this.currentSpeakers(), playing: true });
    this.logger.info(`lecture ${this.lecture.id} resumed`);
    this.publishStatus();
    this.syncDevices();
    await this.save();
    this.kick();
  }

  async move(action) {
    const moved = action(this.playback);
    if (!moved) return false;
    this.generation++;
    if (this.lecture.status === S.PLAYING) await this.media('stop speaking', () => this.session.stopSpeaking());
    else await this.showSlide(this.playback.currentSlide());
    this.publishProgress();
    await this.save();
    return true;
  }

  async stop(reason = 'stopped') {
    this.playback.stop(reason);
    this.logger.info(`lecture ${this.lecture.id} stopped: ${reason}`);
    await this.close({ media: true });
  }

  async shutdown(reason) {
    if (this.closed) return;
    this.detached = true;
    if (this.lecture.status === S.PLAYING || this.lecture.status === S.PAUSED) {
      this.playback.detach();
      this.lecture.setWarning(`${reason}; press Start to continue from slide ${this.lecture.currentSlide()}`);
    }
    this.logger.info(`lecture ${this.lecture.id} detached: ${reason}`);
    await this.close({ media: false });
  }

  async close({ media }) {
    if (this.closed) return;
    this.closed = true;
    this.generation++;
    this.unsubscribe();
    if (media && !this.detached) {
      await this.media('stop speaking', () => this.session.stopSpeaking());
      await this.media('clear image', () => this.session.clearImage());
      await this.syncDevices();
    }
    this.publishStatus();
    await this.save();
    this.onClose(this);
  }

  async media(what, fn) {
    try {
      return await fn();
    } catch (err) {
      this.logger.warn(`lecture ${this.lecture.id}: ${what} failed: ${err.message}`);
      return null;
    }
  }

  async showSlide(slide) {
    if (!slide || this.closed) return;
    const png = await this.repository.readSlide(this.lecture.id, slide).catch(() => null);
    if (this.closed) return;
    if (!png) {
      this.logger.warn(`lecture ${this.lecture.id}: slide ${slide} image is missing`);
      return;
    }
    await this.media(`show slide ${slide}`, () => this.session.showImage(png));
    this.shownSlide = slide;
    this.publishProgress();
  }

  kick() {
    if (this.closed) return;
    if (this.loop) {
      this.rekick = true;
      return;
    }
    this.loop = this.run()
      .catch((err) => {
        this.logger.error(`lecture ${this.lecture.id} loop failed: ${err.message}`);
        return this.fail(`the lecture stopped unexpectedly: ${err.message}`);
      })
      .finally(() => {
        this.loop = null;
        if (this.rekick) {
          this.rekick = false;
          this.kick();
        }
      });
  }

  stale(generation) {
    return this.closed || generation !== this.generation || this.lecture.status !== S.PLAYING;
  }

  prefetch(position) {
    const next = this.lecture.script.after(position);
    if (next) this.speech.get(this.lecture.script.sentenceAt(next), this.lecture.language).catch(() => {});
  }

  async run() {
    const { lecture } = this;
    let silentCuts = 0;
    while (!this.closed && lecture.status === S.PLAYING) {
      const generation = this.generation;
      const position = { ...lecture.position };
      const slide = lecture.script.slideAt(position);
      if (slide !== this.shownSlide) await this.showSlide(slide);
      if (this.stale(generation)) continue;
      const text = lecture.script.sentenceAt(position);
      let audio;
      try {
        audio = await this.speech.get(text, lecture.language);
      } catch (err) {
        if (!this.stale(generation)) await this.fail(`the voice could not be generated: ${err.message}`);
        continue;
      }
      this.prefetch(position);
      await this.deviceQueue;
      if (this.stale(generation)) continue;
      let result;
      try {
        result = await this.session.say(audio.pcm, audio.sampleRate);
      } catch (err) {
        if (!this.stale(generation)) await this.fail(`the bot could not speak: ${err.message}`);
        continue;
      }
      if (result.cut || this.stale(generation)) {
        if (!this.stale(generation) && ++silentCuts >= MAX_SILENT_CUTS) await this.fail('playback was cut repeatedly');
        continue;
      }
      silentCuts = 0;
      this.record(text, result);
      lecture.recordDuration(position, audio.durationSec);
      const { finished } = this.playback.advance();
      if (finished) {
        this.logger.info(`lecture ${lecture.id} finished`);
        await this.close({ media: true });
        return;
      }
      this.publishProgress();
      await this.save();
    }
  }

  record(text, { start, end }) {
    try {
      this.session.recordAssistantSpeech({ text, start, end });
    } catch (err) {
      this.logger.warn(`lecture ${this.lecture.id}: narration not added to the transcript: ${err.message}`);
    }
  }

  async fail(message) {
    if (this.closed) return;
    this.logger.warn(`lecture ${this.lecture.id}: ${message}`);
    this.lecture.setWarning(message);
    if (this.lecture.status === S.PLAYING) {
      this.playback.pauseFor({ reason: PauseReason.ORGANIZER });
      this.generation++;
      this.detector.observe({ at: this.nowSec(), playing: false });
      this.syncDevices();
    }
    this.publishStatus();
    await this.save();
  }

  publishStatus() {
    const { lecture } = this;
    this.events.publish(lecture.id, LectureEvent.STATUS, {
      status: lecture.status,
      pause: lecture.playback.pause,
      endReason: lecture.playback.endReason,
      warning: lecture.warning,
    });
  }

  publishProgress() {
    const { lecture } = this;
    const position = lecture.position;
    if (!position) return;
    this.events.publish(lecture.id, LectureEvent.PROGRESS, {
      slide: lecture.currentSlide(),
      slideCount: lecture.slideCount,
      segment: position.segment,
      sentence: position.sentence,
    });
  }

  async save() {
    await this.catalog.save(this.lecture).catch(() => {});
  }

  async settled() {
    while (this.loop) await this.loop;
  }
}

module.exports = { LectureConductor };
