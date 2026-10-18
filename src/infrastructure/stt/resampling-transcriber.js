const { Transcriber } = require('../../application/ports/transcriber');

const RATE = 16000;

class ResamplingTranscriber extends Transcriber {
  constructor(options = {}) {
    super();
    this.opts = options;
    this.samples = 0; // 16 kHz samples sent so far
    this.rest = Buffer.alloc(0); // leftover 48 kHz bytes not divisible into 3-sample groups
    this.segmentStart = null;
    this.pending = '';
    this.marks = [];
    this.lastEnd = 0;
    this.stopped = false;
  }

  time() {
    return this.samples / RATE;
  }

  async start() {
    await this.connect();
  }

  // 48 kHz mono s16le -> 16 kHz by averaging every 3 samples
  write(pcm48) {
    if (this.stopped) return;
    const buf = this.rest.length ? Buffer.concat([this.rest, pcm48]) : pcm48;
    const groups = Math.floor(buf.length / 6);
    const out = Buffer.alloc(groups * 2);
    for (let i = 0; i < groups; i++) {
      const o = i * 6;
      out.writeInt16LE(Math.round((buf.readInt16LE(o) + buf.readInt16LE(o + 2) + buf.readInt16LE(o + 4)) / 3), i * 2);
    }
    this.rest = buf.subarray(groups * 6);
    this.samples += groups;
    if (groups) this.send(out);
  }

  // Providers without timestamps: a segment starts shortly before its first interim result
  interim(text) {
    if (this.segmentStart === null) this.segmentStart = Math.max(this.lastEnd, this.time() - 1.5);
    this.pending = text;
    this.marks.push({ at: this.time(), chars: text.trim().length });
    this.emit('interim', { text });
  }

  text(text, start, end) {
    if (!text || !text.trim()) return;
    const final = text.trim();
    end ??= this.time();
    start ??= this.segmentStart ?? Math.max(this.lastEnd, end - 5);
    const scale = this.pending.trim() ? final.length / this.pending.trim().length : 1;
    const marks = this.marks.map((m) => ({ at: m.at, chars: Math.min(final.length, Math.round(m.chars * scale)) }));
    this.segmentStart = null;
    this.pending = '';
    this.marks = [];
    this.lastEnd = end;
    this.emit('text', { text: final, start, end, marks });
  }

  flushPending() {
    if (this.pending.trim()) this.text(this.pending);
  }

  async stop() {
    this.stopped = true;
    await this.close();
  }

  connect() {
    throw new Error('connect() not implemented');
  }

  send() {
    throw new Error('send() not implemented');
  }

  async close() {}
}

module.exports = { ResamplingTranscriber, RATE };
