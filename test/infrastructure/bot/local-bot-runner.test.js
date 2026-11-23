const { test } = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const { LocalBotRunner } = require('../../../src/infrastructure/bot/runners/local-bot-runner');
const { FakeLogger } = require('../../support/fakes');

class FakeMeetBot extends EventEmitter {
  constructor(options) {
    super();
    this.options = options;
    this.calls = [];
  }

  async start() {
    this.calls.push(['start']);
    this.emit('joined');
  }

  async stop(reason) {
    this.calls.push(['stop', reason]);
    this.emit('ended', reason);
  }

  async say(pcm, rate) {
    this.calls.push(['say', pcm.length, rate]);
    return { start: 1, end: 2, cut: false };
  }

  async stopSpeaking() {
    this.calls.push(['stopSpeaking']);
    return true;
  }

  async showImage(png) {
    this.calls.push(['showImage', png.length]);
  }

  async clearImage() {
    this.calls.push(['clearImage']);
  }

  async setMicrophone(on) {
    this.calls.push(['setMicrophone', on]);
    return true;
  }

  async setCamera(on) {
    this.calls.push(['setCamera', on]);
    return true;
  }
}

class FakeTranscriber extends EventEmitter {
  async start() {}
  async stop() {}
  write() {}
}

function makeRunner() {
  let bot = null;
  const runner = new LocalBotRunner({
    transcriber: new FakeTranscriber(),
    logger: new FakeLogger(),
    createBot: (options) => (bot = new FakeMeetBot(options)),
  });
  return { runner, bot: () => bot };
}

test('media commands are forwarded to the bot', async () => {
  const { runner, bot } = makeRunner();
  await runner.start({ url: 'https://meet.google.com/abc-defg-hij', recordingPath: 'x.mp3' });
  assert.deepStrictEqual(await runner.say(Buffer.alloc(480), 24000), { start: 1, end: 2, cut: false });
  assert.strictEqual(await runner.stopSpeaking(), true);
  await runner.showImage(Buffer.from('png'));
  await runner.clearImage();
  assert.strictEqual(await runner.setMicrophone(1), true);
  assert.strictEqual(await runner.setCamera(false), true);
  assert.deepStrictEqual(bot().calls.slice(1), [
    ['say', 480, 24000],
    ['stopSpeaking'],
    ['showImage', 3],
    ['clearImage'],
    ['setMicrophone', true],
    ['setCamera', false],
  ]);
  assert.strictEqual(bot().options.mp3Path, 'x.mp3');
});

test('media commands validate input and are safe before the bot exists', async () => {
  const { runner } = makeRunner();
  await assert.rejects(() => runner.say(Buffer.alloc(4), 24000), /not in the meeting/);
  await assert.rejects(() => runner.showImage(Buffer.from('png')), /not in the meeting/);
  assert.strictEqual(await runner.stopSpeaking(), false);
  assert.strictEqual(await runner.setMicrophone(false), false);
  assert.strictEqual(await runner.setCamera(false), false);
  await runner.clearImage();
  await runner.start({ url: 'https://meet.google.com/abc-defg-hij', recordingPath: null });
  await assert.rejects(() => runner.say(Buffer.alloc(0), 24000), /no audio/);
  await assert.rejects(() => runner.say(Buffer.alloc(4), 100), /sample rate/);
  await assert.rejects(() => runner.showImage(Buffer.alloc(0)), /no image/);
});
