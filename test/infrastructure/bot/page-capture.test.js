const { test } = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const { pageCapture } = require('../../../src/infrastructure/bot/playwright/page-capture');

function browserSandbox() {
  const world = { tiles: [], media: [], intervals: [], reports: [], logs: [], attached: [], worklets: [], queued: 0 };
  const own = new Set();
  class FakeStream {
    constructor({ audio = [], video = [] }) {
      this.id = `s${Math.random()}`;
      this.audio = audio;
      this.video = video;
    }

    getAudioTracks() {
      return this.audio;
    }

    getVideoTracks() {
      return this.video;
    }
  }
  class FakeNode {
    constructor(context) {
      this.context = context;
    }

    connect() {}

    disconnect() {}
  }
  class FakeDestination extends FakeNode {}
  class FakeAudioContext {
    constructor() {
      this.destination = new FakeDestination(this);
      this.audioWorklet = { addModule: async () => {} };
    }

    createGain() {
      return Object.assign(new FakeNode(this), { gain: {} });
    }

    createDynamicsCompressor() {
      const param = () => ({ value: 0 });
      return Object.assign(new FakeNode(this), { threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() });
    }

    createMediaStreamSource(stream) {
      world.attached.push(stream);
      return new FakeNode(this);
    }

    async resume() {}
  }
  const context = {
    AudioContext: FakeAudioContext,
    AudioNode: FakeNode,
    AudioDestinationNode: FakeDestination,
    AudioWorkletNode: class extends FakeNode {
      constructor(ctx) {
        super(ctx);
        this.port = {};
        world.worklets.push(this);
      }
    },
    RTCPeerConnection: class {},
    MediaStream: FakeStream,
    Blob,
    URL,
    JSON,
    Set,
    Map,
    setInterval: (fn) => world.intervals.push(fn),
    document: {
      querySelectorAll: (selector) => (selector === '[data-participant-id]' ? world.tiles : world.media),
    },
    __meetAssistantOwnsTrack: (track) => own.has(track),
    __meetRecorderLog: (line) => world.logs.push(line),
    __meetRecorderPush: () => {},
    btoa: (text) => Buffer.from(text, 'binary').toString('base64'),
    __meetRecorderSpeakers: (speaking, present) => world.reports.push({ speaking: [...speaking], present: [...present] }),
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(`(${pageCapture.toString()})({ limiter: true })`, context);
  return { context, world, own, FakeStream };
}

function track(kind) {
  return { kind, addEventListener() {} };
}

function tile(id, name, { speaking = false, videos = [] } = {}) {
  return {
    getAttribute: () => id,
    hasAttribute: () => false,
    classList: { contains: (c) => speaking && c === 'Oaajhc' },
    querySelector: (selector) => (selector === 'span.notranslate' ? { textContent: name } : null),
    querySelectorAll: (selector) => (selector === 'video' ? videos : []),
  };
}

async function started(world, context, options) {
  await context.__meetRecorderStart(options);
  return () => {
    world.intervals[0]();
    return world.reports[world.reports.length - 1];
  };
}

test('the bot own tile is ignored once it shows the bot camera, even after the camera goes off', async () => {
  const { context, world, own, FakeStream } = browserSandbox();
  const poll = await started(world, context);
  const ownVideo = track('video');
  own.add(ownVideo);
  world.tiles = [tile('p1', 'Alice'), tile('p2', 'Bot Account', { speaking: true, videos: [{ srcObject: new FakeStream({ video: [ownVideo] }) }] })];
  assert.deepStrictEqual(poll(), { speaking: [], present: ['Alice'] });
  world.tiles = [tile('p1', 'Alice', { speaking: true }), tile('p2', 'Bot Account', { speaking: true })];
  assert.deepStrictEqual(poll(), { speaking: ['Alice'], present: ['Alice'] });
  assert.ok(world.logs.some((l) => /own tile detected \(own camera\)/.test(l)));
});

test('a tile with the bot own display name is never reported as a speaker', async () => {
  const { context, world } = browserSandbox();
  const poll = await started(world, context, { selfNames: ['Bot Account'] });
  world.tiles = [tile('p1', 'Alice'), tile('p2', 'Bot Account', { speaking: true })];
  assert.deepStrictEqual(poll(), { speaking: [], present: ['Alice'] });
});

test('media elements playing the bot own voice are not captured', async () => {
  const { context, world, own, FakeStream } = browserSandbox();
  const ownAudio = track('audio');
  own.add(ownAudio);
  const remote = new FakeStream({ audio: [track('audio')] });
  world.media = [{ tagName: 'AUDIO', paused: false, srcObject: new FakeStream({ audio: [ownAudio] }) }, { tagName: 'AUDIO', paused: false, srcObject: remote }];
  await started(world, context);
  assert.deepStrictEqual(world.attached, [remote]);
});

test('a presentation tile is not reported as a participant or speaker', async () => {
  const { context, world } = browserSandbox();
  const poll = await started(world, context);
  world.tiles = [tile('p1', 'Alice'), tile('p9', 'Alice (Presentation)', { speaking: true })];
  assert.deepStrictEqual(poll(), { speaking: [], present: ['Alice'] });
  world.tiles = [tile('p1', 'Alice (Presentation)'), tile('p1', 'Alice', { speaking: true })];
  assert.deepStrictEqual(poll(), { speaking: ['Alice'], present: ['Alice'] });
});

test('reports whether a Meet peer connection is connected', () => {
  const { context } = browserSandbox();
  assert.strictEqual(context.__meetRecorderConnected(), false);
  const pc = new context.RTCPeerConnection();
  pc.connectionState = 'connected';
  assert.strictEqual(context.__meetRecorderConnected(), true);
  pc.connectionState = 'closed';
  assert.strictEqual(context.__meetRecorderConnected(), false);
});

function botMedia(world, context) {
  context.__meetAssistantMedia = { queued: () => world.queued };
  world.tiles = [];
  world.media = [{ tagName: 'AUDIO', paused: false, srcObject: new (context.MediaStream)({ audio: [track('audio')] }) }];
}

function sound(world, level, blocks = 3) {
  for (let i = 0; i < blocks; i++) world.worklets[0].port.onmessage({ data: new Float32Array(4096).fill(level) });
}

test('the tile that lights up when the bot starts talking, with only echo or noise coming in, is the bot own tile', async () => {
  const { context, world } = browserSandbox();
  botMedia(world, context);
  const poll = await started(world, context);
  world.queued = 48000;
  world.tiles = [tile('p1', 'Alice'), tile('p2', 'Menterview', { speaking: true })];
  for (let i = 0; i < 3; i++) {
    sound(world, 0.04);
    assert.deepStrictEqual(poll(), { speaking: [], present: ['Alice', 'Menterview'] });
  }
  sound(world, 0.04);
  assert.deepStrictEqual(poll(), { speaking: [], present: ['Alice'] });
  assert.ok(world.logs.some((l) => /own tile detected \(own voice: "Menterview"\)/.test(l)));
  world.queued = 0;
  world.tiles = [tile('p1', 'Alice', { speaking: true }), tile('p2', 'Menterview', { speaking: true })];
  sound(world, 0.3);
  assert.deepStrictEqual(poll(), { speaking: ['Alice'], present: ['Alice'] });
});

test('a person talking over the bot is reported at once and never taken for the bot', async () => {
  const { context, world } = browserSandbox();
  botMedia(world, context);
  const poll = await started(world, context);
  world.queued = 48000;
  world.tiles = [tile('p1', 'Alice', { speaking: true })];
  sound(world, 0.3);
  assert.deepStrictEqual(poll(), { speaking: ['Alice'], present: ['Alice'] });
  for (let i = 0; i < 8; i++) {
    sound(world, 0);
    assert.deepStrictEqual(poll(), { speaking: ['Alice'], present: ['Alice'] });
  }
  assert.ok(!world.logs.some((l) => /own voice/.test(l)));
});

test('without captured audio a silent speaking tile is still reported', async () => {
  const { context, world } = browserSandbox();
  context.__meetAssistantMedia = { queued: () => world.queued };
  const poll = await started(world, context);
  world.queued = 48000;
  world.tiles = [tile('p1', 'Alice', { speaking: true })];
  for (let i = 0; i < 6; i++) assert.deepStrictEqual(poll(), { speaking: ['Alice'], present: ['Alice'] });
});

test('someone already speaking when the bot starts is never taken for the bot', async () => {
  const { context, world } = browserSandbox();
  botMedia(world, context);
  const poll = await started(world, context);
  world.tiles = [tile('p1', 'Alice', { speaking: true })];
  sound(world, 0);
  assert.deepStrictEqual(poll(), { speaking: ['Alice'], present: ['Alice'] });
  world.queued = 48000;
  for (let i = 0; i < 8; i++) {
    sound(world, 0.02);
    assert.deepStrictEqual(poll(), { speaking: ['Alice'], present: ['Alice'] });
  }
  assert.ok(!world.logs.some((l) => /own tile detected/.test(l)));
  assert.ok(world.logs.some((l) => /"Alice" speaks while the bot talks \(started before the bot/.test(l)));
});
