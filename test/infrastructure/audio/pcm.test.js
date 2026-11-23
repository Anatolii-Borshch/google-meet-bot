const { test } = require('node:test');
const assert = require('node:assert');
const { isWav, parseWav, wavFile, resample, mixInto, durationSec, evenBytes } = require('../../../src/infrastructure/audio/pcm');
const { readFixture, tonePcm } = require('../../support/fixtures');

test('parses the 24 kHz tone fixture', () => {
  const wav = readFixture('tone-24k.wav');
  assert.ok(isWav(wav));
  const { pcm, sampleRate } = parseWav(wav);
  assert.strictEqual(sampleRate, 24000);
  assert.strictEqual(pcm.length, tonePcm().length);
  assert.ok(Math.abs(durationSec(pcm, sampleRate) - 1) < 0.01);
});

test('wavFile and parseWav round trip', () => {
  const pcm = tonePcm();
  const { pcm: back, sampleRate } = parseWav(wavFile(pcm, 24000));
  assert.strictEqual(sampleRate, 24000);
  assert.ok(back.equals(pcm));
});

test('stereo WAV is downmixed and non-WAV is rejected', () => {
  const stereo = Buffer.alloc(8);
  stereo.writeInt16LE(1000, 0);
  stereo.writeInt16LE(3000, 2);
  stereo.writeInt16LE(-2000, 4);
  stereo.writeInt16LE(-4000, 6);
  const wav = wavFile(stereo, 8000);
  wav.writeUInt16LE(2, 22);
  const { pcm } = parseWav(wav);
  assert.deepStrictEqual([pcm.readInt16LE(0), pcm.readInt16LE(2)], [2000, -3000]);
  assert.throws(() => parseWav(Buffer.from('not a wav at all')), /not a WAV/);
});

test('resampling 24 kHz to 48 kHz doubles the length and keeps the tone', () => {
  const pcm = tonePcm();
  const out = resample(pcm, 24000, 48000);
  assert.strictEqual(out.length / 2, (pcm.length / 2) * 2);
  assert.strictEqual(out.readInt16LE(4), pcm.readInt16LE(2));
  assert.ok(resample(pcm, 24000, 24000).equals(pcm));
  assert.strictEqual(resample(Buffer.alloc(0), 24000, 48000).length, 0);
  assert.strictEqual(evenBytes(Buffer.alloc(5)).length, 4);
});

test('mixInto sums overlapping samples with clipping', () => {
  const target = Buffer.alloc(10);
  for (let i = 0; i < 5; i++) target.writeInt16LE(30000, i * 2);
  const source = Buffer.alloc(6);
  for (let i = 0; i < 3; i++) source.writeInt16LE(10000, i * 2);
  const mixed = mixInto(target, 100, source, 103);
  assert.strictEqual(mixed, 2);
  assert.deepStrictEqual([0, 1, 2, 3, 4].map((i) => target.readInt16LE(i * 2)), [30000, 30000, 30000, 32767, 32767]);
  assert.strictEqual(mixInto(target, 100, source, 200), 0);
});
