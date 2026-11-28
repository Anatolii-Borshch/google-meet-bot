const { test } = require('node:test');
const assert = require('node:assert');
const vm = require('vm');
const { resolveObjectURL } = require('buffer');
const { pageMedia } = require('../../../src/infrastructure/bot/playwright/page-media');

function browserSandbox() {
  const world = { modules: [], intervals: [], draws: [], node: null, closed: 0, logs: [] };
  class FakeTrack {
    constructor(kind, source = null) {
      this.kind = kind;
      this.source = source;
    }

    clone() {
      return new FakeTrack(this.kind, this.source || this);
    }
  }
  const audioTrack = new FakeTrack('audio');
  const videoTrack = new FakeTrack('video');
  class FakeAudioContext {
    constructor(options) {
      this.sampleRate = options.sampleRate;
      this.audioWorklet = { addModule: async (url) => world.modules.push(url) };
    }

    createMediaStreamDestination() {
      return { stream: { getAudioTracks: () => [audioTrack] } };
    }

    async resume() {}
  }
  class FakeWorkletNode {
    constructor(ctx, name, options) {
      this.name = name;
      this.options = options;
      this.posted = [];
      this.port = { postMessage: (m, transfer) => this.posted.push(transfer ? structuredClone(m, { transfer }) : m), onmessage: null };
      world.node = this;
    }

    connect(target) {
      this.target = target;
    }
  }
  const ctx2d = {
    createLinearGradient: () => ({ addColorStop() {} }),
    fillRect() {},
    fillText() {},
    drawImage: (...args) => world.draws.push(args.slice(1)),
  };
  const context = {
    AudioWorkletNode: FakeWorkletNode,
    MediaStream: class {
      constructor(tracks) {
        this.tracks = tracks;
      }
    },
    Blob,
    URL,
    atob,
    Uint8Array,
    Float32Array,
    Math,
    JSON,
    Promise,
    setInterval: (fn) => world.intervals.push(fn),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    createImageBitmap: async () => {
      if (world.bitmapGate) await world.bitmapGate;
      return { width: 960, height: 540, close: () => world.closed++ };
    },
    document: {
      createElement: () => ({ getContext: () => ctx2d, captureStream: (fps) => ((world.fps = fps), { getVideoTracks: () => [videoTrack] }) }),
    },
    navigator: { mediaDevices: { getUserMedia: async () => 'original' } },
  };
  context.window = context;
  context.AudioContext = FakeAudioContext;
  context.__meetRecorderLog = (line) => world.logs.push(line);
  vm.createContext(context);
  vm.runInContext(`(${pageMedia.toString()})({ reportEvery: 8, flushTimeoutMs: 50 })`, context);
  return { context, world, audioTrack, videoTrack };
}

const plain = (value) => JSON.parse(JSON.stringify(value));

function pcmBase64(values) {
  const buf = Buffer.alloc(values.length * 2);
  values.forEach((v, i) => buf.writeInt16LE(v, i * 2));
  return buf.toString('base64');
}

test('getUserMedia returns clones of the same managed tracks every time', async () => {
  const { context, world, audioTrack, videoTrack } = browserSandbox();
  const gum = context.navigator.mediaDevices.getUserMedia;
  const first = await gum({ audio: { deviceId: 'x' }, video: true });
  const second = await gum({ audio: true });
  assert.deepStrictEqual(plain(first.tracks.map((t) => t.kind)), ['audio', 'video']);
  assert.strictEqual(first.tracks[0].source, audioTrack);
  assert.strictEqual(first.tracks[1].source, videoTrack);
  assert.strictEqual(second.tracks[0].source, audioTrack);
  assert.notStrictEqual(first.tracks[0], second.tracks[0]);
  assert.strictEqual(await gum({}), 'original');
  assert.strictEqual(world.modules.length, 1);
  assert.strictEqual(world.node.name, 'meet-assistant-voice');
  assert.strictEqual(world.fps, 5);
  assert.strictEqual(world.intervals.length, 1);
  assert.ok(world.logs.some((l) => /getUserMedia -> audio\+video/.test(l)));
});

test('tracks handed to Meet and their clones are reported as the bot own tracks', async () => {
  const { context, audioTrack } = browserSandbox();
  const owns = context.__meetAssistantOwnsTrack;
  const stream = await context.navigator.mediaDevices.getUserMedia({ audio: true, video: true });
  assert.ok(stream.tracks.every((t) => owns(t)));
  assert.ok(owns(audioTrack));
  assert.strictEqual(owns({ kind: 'audio' }), false);
  assert.strictEqual(owns(null), false);
});

test('push decodes PCM, queued follows the worklet and flush drops the rest', async () => {
  const { context, world } = browserSandbox();
  const media = context.__meetAssistantMedia;
  assert.strictEqual(await media.flush(), 0);
  assert.strictEqual(await media.push(pcmBase64([16384, -32768, 0, 32767])), 4);
  const samples = world.node.posted[0];
  assert.deepStrictEqual(Array.from(samples), [0.5, -1, 0, 32767 / 32768]);
  world.node.port.onmessage({ data: { played: 3 } });
  assert.strictEqual(media.queued(), 1);
  await media.push(pcmBase64(new Array(100).fill(1)));
  assert.strictEqual(media.queued(), 101);
  const flushing = media.flush();
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(world.node.posted[world.node.posted.length - 1], 'flush');
  await media.push(pcmBase64([1, 2]));
  world.node.port.onmessage({ data: { played: 5, dropped: 99, flushed: true } });
  assert.strictEqual(await flushing, 99);
  assert.strictEqual(media.queued(), 2);
  world.node.port.onmessage({ data: { played: 7 } });
  assert.strictEqual(media.queued(), 0);
});

test('flush falls back to the estimate when the worklet does not answer', async () => {
  const { context } = browserSandbox();
  const media = context.__meetAssistantMedia;
  await media.push(pcmBase64(new Array(10).fill(1)));
  assert.strictEqual(await media.flush(), 10);
});

test('a slower show cannot overwrite a newer show or a clear', async () => {
  const { context, world } = browserSandbox();
  const media = context.__meetAssistantMedia;
  let release;
  world.bitmapGate = new Promise((r) => (release = r));
  const first = media.show(Buffer.from('slide 1').toString('base64'));
  await new Promise((r) => setImmediate(r));
  await media.clear();
  world.bitmapGate = null;
  release();
  assert.strictEqual(await first, false);
  assert.strictEqual(world.closed, 1);
  assert.strictEqual(world.draws.length, 0);
});

test('a failed audio setup is retried and does not block the camera', async () => {
  const { context, world } = browserSandbox();
  let fail = true;
  const AC = context.AudioContext;
  const original = AC.prototype.createMediaStreamDestination;
  AC.prototype.createMediaStreamDestination = function () {
    if (fail) throw new Error('no audio');
    return original.call(this);
  };
  const gum = context.navigator.mediaDevices.getUserMedia;
  const video = await gum({ video: true });
  assert.strictEqual(video.tracks[0].kind, 'video');
  await assert.rejects(() => gum({ audio: true }), /no audio/);
  fail = false;
  const audio = await gum({ audio: true });
  assert.strictEqual(audio.tracks[0].kind, 'audio');
  assert.ok(world.logs.some((l) => /audio setup failed: no audio/.test(l)));
});

test('show draws the slide letterboxed at 1280x720 and clear returns to the card', async () => {
  const { context, world } = browserSandbox();
  const media = context.__meetAssistantMedia;
  await media.clear();
  await media.show(Buffer.from('png bytes').toString('base64'));
  assert.deepStrictEqual(world.draws[world.draws.length - 1], [0, 0, 1280, 720]);
  await media.show(Buffer.from('second').toString('base64'));
  assert.strictEqual(world.closed, 1);
  const drawsBefore = world.draws.length;
  await media.clear();
  assert.strictEqual(world.closed, 2);
  world.intervals[0]();
  assert.strictEqual(world.draws.length, drawsBefore);
});

test('the worklet plays queued samples, reports progress and flushes instantly', async () => {
  const { context, world } = browserSandbox();
  await context.navigator.mediaDevices.getUserMedia({ audio: true });
  const source = await resolveObjectURL(world.modules[0]).text();
  const registered = {};
  const worklet = {
    registerProcessor: (name, cls) => (registered[name] = cls),
    AudioWorkletProcessor: class {
      constructor() {
        this.port = { sent: [], postMessage: (m) => this.port.sent.push(m), onmessage: null };
      }
    },
    Float32Array,
  };
  vm.createContext(worklet);
  vm.runInContext(source, worklet);
  const processor = new registered['meet-assistant-voice']();
  const block = () => [[new Float32Array(128)]];
  processor.port.onmessage({ data: Float32Array.from([0.1, 0.2, 0.3]) });
  let out = block();
  processor.process([], out);
  assert.deepStrictEqual(Array.from(out[0][0].slice(0, 4)).map((v) => +v.toFixed(3)), [0.1, 0.2, 0.3, 0]);
  assert.deepStrictEqual(plain(processor.port.sent.pop()), { played: 3 });
  processor.port.onmessage({ data: new Float32Array(1000).fill(0.5) });
  processor.process([], block());
  assert.strictEqual(processor.port.sent.length, 0);
  processor.port.onmessage({ data: 'flush' });
  assert.deepStrictEqual(plain(processor.port.sent.pop()), { played: 131, dropped: 872, flushed: true });
  out = block();
  processor.process([], out);
  assert.ok(Array.from(out[0][0]).every((v) => v === 0));
});
