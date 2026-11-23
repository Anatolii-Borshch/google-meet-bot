const { EventEmitter } = require('events');

class FakeLiveSession extends EventEmitter {
  constructor({ id = 'session-1', url = 'https://meet.google.com/abc-defg-hij', status = 'recording' } = {}) {
    super();
    this.id = id;
    this.url = url;
    this.code = new URL(url).pathname.slice(1);
    this.status = status;
    this.endReason = null;
    this.calls = [];
    this.narration = [];
    this.pending = null;
    this.audioTime = 10;
    this.meeting = { timeline: { entries: [] } };
    this.failSay = null;
    this.micResult = true;
    this.deviceGate = null;
    this.mic = false;
    this.camera = false;
  }

  get inMeeting() {
    return this.status === 'recording';
  }

  get active() {
    return this.status !== 'ended';
  }

  say(pcm, sampleRate) {
    this.calls.push(['say', pcm.length / 2 / sampleRate]);
    if (this.failSay) return Promise.reject(this.failSay);
    return new Promise((resolve) => {
      this.pending = { resolve, durationSec: pcm.length / 2 / sampleRate };
    });
  }

  get speakingNow() {
    return Boolean(this.pending);
  }

  finishSpeaking() {
    const p = this.pending;
    if (!p) throw new Error('nothing is being said');
    this.pending = null;
    const start = this.audioTime;
    this.audioTime += p.durationSec;
    p.resolve({ start, end: this.audioTime, cut: false });
  }

  async stopSpeaking() {
    this.calls.push(['stopSpeaking']);
    const p = this.pending;
    if (!p) return false;
    this.pending = null;
    p.resolve({ start: this.audioTime, end: this.audioTime + 0.1, cut: true });
    return true;
  }

  async showImage(png) {
    this.calls.push(['showImage', png.toString()]);
  }

  async clearImage() {
    this.calls.push(['clearImage']);
  }

  async setMicrophone(on) {
    this.calls.push(['microphone', on]);
    if (this.deviceGate) await this.deviceGate;
    if (on && !this.micResult) return false;
    this.mic = on;
    return true;
  }

  async setCamera(on) {
    this.calls.push(['camera', on]);
    if (this.deviceGate) await this.deviceGate;
    this.camera = on;
    return true;
  }

  recordAssistantSpeech(utterance) {
    this.narration.push(utterance);
  }

  speak(names) {
    this.meeting.timeline.entries.push({ at: 0, speaking: names });
    this.emit('speaking', names, 0);
  }

  end(reason = 'meeting ended or bot removed') {
    this.status = 'ended';
    this.endReason = reason;
    this.pending = null;
    this.emit('status', 'ended');
  }

  callsOf(kind) {
    return this.calls.filter((c) => c[0] === kind);
  }
}

class FakeTimers {
  constructor() {
    this.handlers = new Map();
    this.next = 1;
  }

  setInterval(fn) {
    const id = this.next++;
    this.handlers.set(id, fn);
    return id;
  }

  clearInterval(id) {
    this.handlers.delete(id);
  }

  tick() {
    for (const fn of this.handlers.values()) fn();
  }

  get active() {
    return this.handlers.size;
  }
}

const settle = async (rounds = 5) => {
  for (let i = 0; i < rounds; i++) await new Promise((r) => setImmediate(r));
};

module.exports = { FakeLiveSession, FakeTimers, settle };
