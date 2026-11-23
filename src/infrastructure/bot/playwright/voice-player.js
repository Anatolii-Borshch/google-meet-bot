const { resample } = require('../../audio/pcm');

const sleepFor = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class VoicePlayer {
  constructor({ channel, clock, mixer, rate = 48000, chunkMs = 100, maxQueuedSec = 1.5, pollMs = 50, stallMs = 2000, sleep = sleepFor, logger }) {
    this.channel = channel;
    this.clock = clock;
    this.mixer = mixer;
    this.rate = rate;
    this.chunkSamples = Math.round((rate * chunkMs) / 1000);
    this.maxQueued = Math.round(rate * maxQueuedSec);
    this.pollMs = pollMs;
    this.stallMs = stallMs;
    this.sleep = sleep;
    this.logger = logger;
    this.current = null;
  }

  get speaking() {
    return Boolean(this.current);
  }

  async wait(turn, ms, watch) {
    await this.sleep(ms);
    if (turn.cut) return;
    const queued = await this.channel.queued();
    if (queued < watch.queued) {
      watch.stalledMs = 0;
      watch.queued = queued;
      return;
    }
    watch.stalledMs += ms;
    watch.queued = queued;
    if (watch.stalledMs >= this.stallMs) throw new Error(`playback stalled for ${Math.round(watch.stalledMs)} ms`);
  }

  async say(pcm, sampleRate) {
    if (this.current) await this.stop();
    const data = resample(pcm, sampleRate, this.rate);
    const total = data.length / 2;
    const turn = { cut: false, sent: 0, played: null, stopped: null };
    this.current = turn;
    const startSample = this.clock();
    const segment = this.mixer.add(startSample, data);
    const watch = { queued: Infinity, stalledMs: 0 };
    let failure = null;
    try {
      while (turn.sent < total && !turn.cut) {
        const end = Math.min(total, turn.sent + this.chunkSamples);
        const piece = data.subarray(turn.sent * 2, end * 2);
        turn.sent = end;
        let queued = await this.channel.push(piece.toString('base64'));
        watch.queued = queued;
        while (!turn.cut && queued > this.maxQueued) {
          await this.wait(turn, ((queued - this.maxQueued / 2) / this.rate) * 1000, watch);
          queued = watch.queued;
        }
      }
      watch.queued = Infinity;
      while (!turn.cut) {
        const queued = watch.queued === Infinity ? await this.channel.queued() : watch.queued;
        if (queued <= 0) break;
        watch.queued = Math.min(watch.queued, queued);
        await this.wait(turn, Math.max(10, Math.min(this.pollMs, (queued / this.rate) * 1000)), watch);
      }
    } catch (err) {
      failure = err;
      if (!turn.cut) {
        turn.cut = true;
        await this.channel.flush().catch(() => {});
      }
    } finally {
      if (this.current === turn) this.current = null;
    }
    if (turn.stopped) await turn.stopped;
    if (failure) {
      this.mixer.truncate(segment, turn.played ?? 0);
      throw new Error(`voice playback failed: ${failure.message}`);
    }
    const played = turn.cut ? Math.min(total, turn.played ?? 0) : total;
    if (played < total) this.mixer.truncate(segment, played);
    return { start: startSample / this.rate, end: (startSample + played) / this.rate, cut: turn.cut };
  }

  async stop() {
    const turn = this.current;
    if (!turn) return false;
    this.current = null;
    turn.cut = true;
    turn.stopped = this.channel
      .flush()
      .then((dropped) => {
        turn.played = Math.max(0, turn.sent - dropped);
      })
      .catch((err) => {
        turn.played = turn.sent;
        this.logger?.warn(`voice flush failed: ${err.message}`);
      });
    await turn.stopped;
    return true;
  }
}

module.exports = { VoicePlayer };
