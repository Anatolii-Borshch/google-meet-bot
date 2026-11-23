function isWav(buf) {
  return buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WAVE';
}

function parseWav(buf) {
  if (!isWav(buf)) throw new Error('not a WAV file');
  let offset = 12;
  let format = null;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('latin1', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ') {
      format = { audioFormat: buf.readUInt16LE(body), channels: buf.readUInt16LE(body + 2), sampleRate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    } else if (id === 'data') {
      if (!format) throw new Error('WAV data before format');
      if (![1, 0xfffe].includes(format.audioFormat) || format.bits !== 16) throw new Error('only 16-bit PCM WAV is supported');
      const data = buf.subarray(body, Math.min(buf.length, body + size));
      return { pcm: format.channels > 1 ? downmix(data, format.channels) : data, sampleRate: format.sampleRate };
    }
    offset = body + size + (size % 2);
  }
  throw new Error('WAV has no data');
}

function downmix(pcm, channels) {
  const frames = Math.floor(pcm.length / 2 / channels);
  const out = Buffer.alloc(frames * 2);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += pcm.readInt16LE((i * channels + c) * 2);
    out.writeInt16LE(Math.round(sum / channels), i * 2);
  }
  return out;
}

function wavFile(pcm, sampleRate) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'latin1');
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVEfmt ', 8, 'latin1');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'latin1');
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

function evenBytes(pcm) {
  return pcm.length % 2 ? pcm.subarray(0, pcm.length - 1) : pcm;
}

function resample(pcm, fromRate, toRate) {
  const input = evenBytes(pcm);
  if (fromRate === toRate) return Buffer.from(input);
  const n = input.length / 2;
  if (!n) return Buffer.alloc(0);
  const outLength = Math.max(1, Math.round((n * toRate) / fromRate));
  const out = Buffer.alloc(outLength * 2);
  const step = fromRate / toRate;
  for (let i = 0; i < outLength; i++) {
    const pos = i * step;
    const a = Math.min(n - 1, Math.floor(pos));
    const b = Math.min(n - 1, a + 1);
    const frac = pos - a;
    const v = input.readInt16LE(a * 2) * (1 - frac) + input.readInt16LE(b * 2) * frac;
    out.writeInt16LE(Math.round(v), i * 2);
  }
  return out;
}

const clamp16 = (v) => (v > 32767 ? 32767 : v < -32768 ? -32768 : v);

function mixInto(target, targetStart, source, sourceStart) {
  const from = Math.max(targetStart, sourceStart);
  const to = Math.min(targetStart + Math.floor(target.length / 2), sourceStart + Math.floor(source.length / 2));
  for (let s = from; s < to; s++) {
    const ti = (s - targetStart) * 2;
    target.writeInt16LE(clamp16(target.readInt16LE(ti) + source.readInt16LE((s - sourceStart) * 2)), ti);
  }
  return Math.max(0, to - from);
}

function durationSec(pcm, sampleRate) {
  return Math.floor(pcm.length / 2) / sampleRate;
}

module.exports = { isWav, parseWav, wavFile, resample, mixInto, durationSec, evenBytes };
