const { test } = require('node:test');
const assert = require('node:assert');
const { NarrationMixer } = require('../../../src/infrastructure/bot/playwright/narration-mixer');
const { resample } = require('../../../src/infrastructure/audio/pcm');
const { tonePcm } = require('../../support/fixtures');

const RATE = 48000;
const CHUNK = 4096;

function captureChunks(total, value = 0) {
  const chunks = [];
  for (let start = 0; start < total; start += CHUNK) {
    const n = Math.min(CHUNK, total - start);
    const buf = Buffer.alloc(n * 2);
    for (let i = 0; i < n; i++) buf.writeInt16LE(value, i * 2);
    chunks.push({ start, buf });
  }
  return chunks;
}

test('narration is summed into captured audio at its start sample', () => {
  const tone = resample(tonePcm(), 24000, RATE);
  const mixer = new NarrationMixer();
  const startSample = 10_000;
  mixer.add(startSample, tone);
  const out = Buffer.concat(captureChunks(3 * RATE, 100).map(({ start, buf }) => mixer.mix(buf, start)));
  assert.strictEqual(out.length, 3 * RATE * 2);
  assert.strictEqual(out.readInt16LE((startSample - 1) * 2), 100);
  for (const i of [0, 1, 500, 12_345, tone.length / 2 - 1]) {
    assert.strictEqual(out.readInt16LE((startSample + i) * 2), Math.max(-32768, Math.min(32767, tone.readInt16LE(i * 2) + 100)));
  }
  assert.strictEqual(out.readInt16LE((startSample + tone.length / 2) * 2), 100);
  assert.strictEqual(mixer.segments.length, 0);
});

test('chunks without narration are returned untouched', () => {
  const mixer = new NarrationMixer();
  const chunk = Buffer.alloc(CHUNK * 2, 1);
  assert.strictEqual(mixer.mix(chunk, 0), chunk);
  mixer.add(RATE, Buffer.alloc(100));
  assert.strictEqual(mixer.mix(chunk, 0), chunk);
  assert.notStrictEqual(mixer.mix(chunk, RATE - 10), chunk);
});

test('a cut narration is truncated to what was played', () => {
  const tone = resample(tonePcm(), 24000, RATE);
  const mixer = new NarrationMixer();
  const segment = mixer.add(0, tone);
  mixer.truncate(segment, 1000);
  const out = mixer.mix(Buffer.alloc(4000), 0);
  assert.strictEqual(out.readInt16LE(999 * 2), tone.readInt16LE(999 * 2));
  assert.strictEqual(out.readInt16LE(1000 * 2), 0);
  mixer.truncate(segment, -5);
  assert.strictEqual(segment.pcm.length, 0);
  mixer.add(0, tone);
  mixer.clear();
  assert.strictEqual(mixer.segments.length, 0);
});
