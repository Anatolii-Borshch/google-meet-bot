const UNKNOWN_SPEAKER = 'Unknown';

class SpeakerTimeline {
  constructor() {
    this.entries = [];
  }

  record(at, speaking) {
    const last = this.entries[this.entries.length - 1];
    if (!last || last.speaking.join('|') !== speaking.join('|')) this.entries.push({ at, speaking });
  }

  // Name that was speaking longest within [start, end]; ties go to whoever started later
  speakerFor(start, end) {
    const totals = new Map();
    const lastStart = new Map();
    for (let i = 0; i < this.entries.length; i++) {
      const { at, speaking } = this.entries[i];
      const until = this.entries[i + 1]?.at ?? end;
      const overlap = Math.min(until, end) - Math.max(at, start);
      if (overlap <= 0) continue;
      for (const name of speaking) {
        totals.set(name, (totals.get(name) || 0) + overlap);
        lastStart.set(name, at);
      }
    }
    let best = UNKNOWN_SPEAKER;
    let bestTime = 0;
    for (const [name, time] of totals) {
      if (time > bestTime || (time === bestTime && lastStart.get(name) > lastStart.get(best))) {
        best = name;
        bestTime = time;
      }
    }
    return best;
  }

  turns(start, end, minTurnSec) {
    const runs = [];
    for (let i = 0; i < this.entries.length; i++) {
      const { at, speaking } = this.entries[i];
      const from = Math.max(at, start);
      const to = Math.min(this.entries[i + 1]?.at ?? end, end);
      if (to <= from || !speaking.length) continue;
      const previous = runs[runs.length - 1];
      const name = previous && speaking.includes(previous.name) ? previous.name : speaking[0];
      if (previous && previous.name === name) previous.to = to;
      else runs.push({ name, from, to });
    }
    const kept = runs.filter((r) => r.to - r.from >= minTurnSec);
    const merged = [];
    for (const run of kept) {
      const previous = merged[merged.length - 1];
      if (previous && previous.name === run.name) previous.to = run.to;
      else merged.push({ ...run });
    }
    return merged;
  }
}

module.exports = { SpeakerTimeline, UNKNOWN_SPEAKER };
