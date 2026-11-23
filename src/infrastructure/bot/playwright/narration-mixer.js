const { mixInto } = require('../../audio/pcm');

class NarrationMixer {
  constructor() {
    this.segments = [];
  }

  add(startSample, pcm) {
    const segment = { start: startSample, pcm };
    this.segments.push(segment);
    return segment;
  }

  truncate(segment, samples) {
    const keep = Math.max(0, Math.min(segment.pcm.length / 2, Math.round(samples)));
    segment.pcm = segment.pcm.subarray(0, keep * 2);
  }

  mix(chunk, chunkStart) {
    const chunkEnd = chunkStart + chunk.length / 2;
    this.segments = this.segments.filter((s) => s.start + s.pcm.length / 2 > chunkStart);
    const overlapping = this.segments.filter((s) => s.start < chunkEnd);
    if (!overlapping.length) return chunk;
    const out = Buffer.from(chunk);
    for (const s of overlapping) mixInto(out, chunkStart, s.pcm, s.start);
    return out;
  }

  clear() {
    this.segments = [];
  }
}

module.exports = { NarrationMixer };
