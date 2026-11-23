const { test } = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const { pageCapture } = require('../../../src/infrastructure/bot/playwright/page-capture');

function browserSandbox() {
  const world = { tiles: [], media: [], intervals: [], reports: [], logs: [], attached: [] };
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
