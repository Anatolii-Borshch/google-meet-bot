const { test } = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const { SessionCoordinator } = require('../../../src/application/services/session-coordinator');
const { FakeLogger, FakeClock } = require('../../support/fakes');

class FakeRunner extends EventEmitter {
  constructor() {
    super();
    this.calls = [];
  }

  async start() {}
  async stop() {}

  async say(pcm, rate) {
    this.calls.push(['say', rate]);
    return { start: 0, end: 1, cut: false };
  }

  async stopSpeaking() {
    this.calls.push(['stopSpeaking']);
  }

  async showImage() {
    this.calls.push(['showImage']);
  }

  async clearImage() {
    this.calls.push(['clearImage']);
  }

  async setMicrophone(on) {
    this.calls.push(['setMicrophone', on]);
  }

  async setCamera(on) {
    this.calls.push(['setCamera', on]);
  }
}

function fakeMeetings() {
  const pieces = [];
  return {
    pieces,
    locate: (id) => `meetings/${id}`,
    create: async () => {},
    save: async () => {},
    recordingPath: () => null,
    appendTranscriptPiece: async (id, piece) => pieces.push(piece),
  };
}

function makeSession() {
  const runner = new FakeRunner();
  const meetings = fakeMeetings();
  const session = new SessionCoordinator({ url: 'https://meet.google.com/abc-defg-hij', runner, meetings, clock: new FakeClock(), logger: new FakeLogger() });
  return { session, runner, meetings };
}

test('assistant speech is stored, persisted and broadcast as an utterance', async () => {
  const { session, meetings } = makeSession();
  const seen = [];
  session.on('utterance', (u, index) => seen.push([u.speaker, u.text, index]));
  session.recordAssistantSpeech({ text: 'Доброго дня, колеги!', start: 12, end: 14.75 });
  await new Promise((r) => setImmediate(r));
  assert.deepStrictEqual(seen, [['Meet Assistant', 'Доброго дня, колеги!', 0]]);
  assert.deepStrictEqual(meetings.pieces, [{ speaker: 'Meet Assistant', text: 'Доброго дня, колеги!', start: 12, end: 14.75 }]);
});

test('speaking events carry the bot audio time and media commands reach the runner', async () => {
  const { session, runner } = makeSession();
  const speaking = [];
  session.on('speaking', (names, at) => speaking.push([names, at]));
  runner.emit('speakers', { speaking: ['Anna'], present: ['Anna'], at: 3.5 });
  assert.deepStrictEqual(speaking, [[['Anna'], 3.5]]);
  await session.say(Buffer.alloc(2), 24000);
  await session.stopSpeaking();
  await session.showImage(Buffer.from('p'));
  await session.clearImage();
  await session.setMicrophone(true);
  await session.setCamera(false);
  assert.deepStrictEqual(runner.calls, [['say', 24000], ['stopSpeaking'], ['showImage'], ['clearImage'], ['setMicrophone', true], ['setCamera', false]]);
  assert.strictEqual(session.code, 'abc-defg-hij');
  assert.strictEqual(session.inMeeting, false);
  runner.emit('joined');
  assert.strictEqual(session.inMeeting, true);
});
