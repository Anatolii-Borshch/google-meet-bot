const EPSILON = 1e-9;

class InterruptionDetector {
  constructor({ thresholdSec = 1.5, ignore = [] } = {}) {
    this.thresholdSec = thresholdSec;
    this.ignore = new Set(ignore);
    this.playing = false;
    this.playingSince = 0;
    this.since = new Map();
    this.reported = new Set();
  }

  observe({ at, speaking, playing }) {
    if (speaking !== undefined) this.updateSpeakers(speaking, at);
    if (playing !== undefined && playing !== this.playing) {
      this.playing = playing;
      this.playingSince = at;
      this.reported.clear();
    }
    if (!this.playing) return [];
    const found = [];
    for (const [name, since] of this.since) {
      if (this.reported.has(name)) continue;
      if (at - Math.max(since, this.playingSince) >= this.thresholdSec - EPSILON) {
        this.reported.add(name);
        found.push({ by: name, at });
      }
    }
    return found;
  }

  updateSpeakers(speaking, at) {
    const now = new Set(speaking.filter((name) => !this.ignore.has(name)));
    for (const name of [...this.since.keys()]) {
      if (now.has(name)) continue;
      this.since.delete(name);
      this.reported.delete(name);
    }
    for (const name of now) if (!this.since.has(name)) this.since.set(name, at);
  }
}

module.exports = { InterruptionDetector };
