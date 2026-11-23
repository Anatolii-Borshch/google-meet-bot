const { test } = require('node:test');
const assert = require('node:assert');
const { VoicePlayer } = require('../../../src/infrastructure/bot/playwright/voice-player');
const { NarrationMixer } = require('../../../src/infrastructure/bot/playwright/narration-mixer');
const { FakeLogger } = require('../../support/fakes');
const { tonePcm } = require('../../support/fixtures');

const RATE = 48000;

function realtimeChannel() {
  const ch = {
    pushed: 0,
    played: 0,
    maxQueued: 0,
    pushes: [],
    flushes: 0,
    fail: null,
    onSleep: null,
    async push(b64) {
      if (ch.fail) throw ch.fail;
      const n = Buffer.from(b64, 'base64').length / 2;
      ch.pushes.push(n);
      ch.pushed += n;
      ch.maxQueued = Math.max(ch.maxQueued, ch.pushed - ch.played);
      return ch.pushed - ch.played;
    },
    async flush() {
      ch.flushes++;
      const dropped = ch.pushed - ch.played;
      ch.pushed = ch.played;
      return dropped;
    },
    async queued() {
      return ch.pushed - ch.played;
    },
  };
  const sleep = async (ms) => {
    ch.played = Math.min(ch.pushed, ch.played + Math.round((ms * RATE) / 1000));
    if (ch.onSleep) await ch.onSleep();
  };
  return { ch, sleep };
}

function makePlayer(clockSample = 4800) {
  const { ch, sleep } = realtimeChannel();
  const mixer = new NarrationMixer();
  const player = new VoicePlayer({ channel: ch, clock: () => clockSample, mixer, rate: RATE, sleep, logger: new FakeLogger() });
  return { ch, mixer, player };
}

test('plays the whole sentence in 100 ms chunks with back-pressure', async () => {
  const { ch, mixer, player } = makePlayer();
  const result = await player.say(tonePcm(), 24000);
  assert.deepStrictEqual(result, { start: 0.1, end: 1.1, cut: false });
  assert.strictEqual(ch.pushes.length, 10);
  assert.ok(ch.pushes.every((n) => n === 4800));
  assert.ok(ch.maxQueued <= RATE * 1.5 + 4800);
  assert.strictEqual(ch.pushed, ch.played);
  assert.strictEqual(mixer.segments[0].pcm.length, RATE * 2);
  assert.strictEqual(player.speaking, false);
});

test('stopSpeaking cuts playback, flushes the queue and truncates the narration', async () => {
  const { ch, mixer, player } = makePlayer(0);
  let stopped = null;
  ch.onSleep = async () => {
    if (!stopped && ch.played >= 9600) stopped = player.stop();
  };
  const result = await player.say(tonePcm(), 24000);
  assert.strictEqual(await stopped, true);
  assert.strictEqual(result.cut, true);
  assert.strictEqual(ch.flushes, 1);
  const playedSamples = Math.round(result.end * RATE);
  assert.ok(playedSamples >= 9600 && playedSamples < RATE, `played ${playedSamples}`);
  assert.strictEqual(mixer.segments[0].pcm.length, playedSamples * 2);
  assert.strictEqual(ch.pushed, ch.played);
  assert.strictEqual(await player.stop(), false);
});

test('a new sentence stops the previous one first', async () => {
  const { ch, player } = makePlayer(0);
  let second = null;
  ch.onSleep = async () => {
    if (!second) second = player.say(tonePcm(), 24000);
  };
  const first = await player.say(tonePcm(), 24000);
  ch.onSleep = null;
  assert.strictEqual(first.cut, true);
  assert.strictEqual((await second).cut, false);
});

test('long sentences are held to the queue limit', async () => {
  const { ch, player } = makePlayer();
  const long = Buffer.concat([tonePcm(), tonePcm(), tonePcm(), tonePcm()]);
  const result = await player.say(long, 24000);
  assert.strictEqual(result.cut, false);
  assert.ok(ch.maxQueued <= RATE * 1.5 + 4800, `queued ${ch.maxQueued}`);
  assert.ok(Math.abs(result.end - result.start - 4) < 1e-9);
});

test('playback that stops moving is reported as stalled and flushed', async () => {
  const { ch, mixer, player } = makePlayer();
  player.sleep = async () => {};
  player.stallMs = 200;
  player.pollMs = 50;
  await assert.rejects(() => player.say(tonePcm(), 24000), /playback stalled/);
  assert.strictEqual(ch.flushes, 1);
  assert.strictEqual(mixer.segments[0].pcm.length, 0);
  assert.strictEqual(player.speaking, false);
});

test('a failing page rejects and leaves no narration behind', async () => {
  const { ch, mixer, player } = makePlayer();
  ch.fail = new Error('Target page, context or browser has been closed');
  await assert.rejects(() => player.say(tonePcm(), 24000), /voice playback failed: Target page/);
  assert.strictEqual(mixer.segments[0].pcm.length, 0);
  assert.strictEqual(player.speaking, false);
});
