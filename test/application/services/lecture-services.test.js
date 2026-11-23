const { test } = require('node:test');
const assert = require('node:assert');
const { LectureCatalog } = require('../../../src/application/services/lecture-catalog');
const { LectureEvents } = require('../../../src/application/services/lecture-events');
const { SpeechCache } = require('../../../src/application/services/speech-cache');
const { Lecture } = require('../../../src/domain/lecture/lecture');
const { InMemoryLectureRepository, FakeLogger, FakeSpeechSynthesizer } = require('../../support/fakes');
const { readJson } = require('../../support/fixtures');

const NOW = new Date('2026-11-22T17:00:00Z');

function readyLecture(id, sessionId = 'session-1') {
  const lecture = Lecture.create({ id, sessionId, ownerId: 'owner-123', language: 'uk', sourceText: 'text', now: NOW });
  lecture.attachSlides({ sourceType: 'pdf' });
  lecture.startPreparing();
  lecture.setSlideCount(6);
  lecture.prepared(readJson('script-valid.json').script);
  return lecture;
}

test('catalog keeps one instance per lecture and recovers interrupted states', async () => {
  const repository = new InMemoryLectureRepository();
  const playing = readyLecture('lecture-play');
  playing.playback.start();
  playing.playback.goToSlide(3, 6);
  await repository.save(playing);
  const preparing = Lecture.create({ id: 'lecture-prep', ownerId: 'owner-123', language: 'uk', sourceText: 'text', now: NOW });
  preparing.attachSlides({ sourceType: 'pdf' });
  preparing.startPreparing();
  await repository.save(preparing);

  const catalog = new LectureCatalog({ repository, logger: new FakeLogger() });
  const a = await catalog.get('lecture-play');
  assert.strictEqual(a, await catalog.get('lecture-play'));
  assert.strictEqual(a.status, 'ready');
  assert.deepStrictEqual(a.position, { segment: 2, sentence: 0 });
  assert.match(a.warning, /server restarted; press Start to continue from slide 3/);
  const b = await catalog.get('lecture-prep');
  assert.strictEqual(b.status, 'draft');
  assert.match(b.playback.error, /restart/);
  assert.strictEqual(await catalog.get('lecture-none'), null);
});

test('catalog finds the newest lecture of a session, loaded or stored', async () => {
  const repository = new InMemoryLectureRepository();
  await repository.save(readyLecture('lecture-stored'));
  const catalog = new LectureCatalog({ repository, logger: new FakeLogger() });
  assert.strictEqual((await catalog.findForSession('session-1')).id, 'lecture-stored');
  await catalog.add(readyLecture('lecture-newer'));
  assert.strictEqual((await catalog.findForSession('session-1')).id, 'lecture-newer');
  assert.strictEqual(await catalog.findForSession('session-9'), null);
});

test('catalog save errors are logged and rethrown', async () => {
  const repository = new InMemoryLectureRepository();
  repository.save = async () => {
    throw new Error('disk full');
  };
  const logger = new FakeLogger();
  const catalog = new LectureCatalog({ repository, logger });
  await assert.rejects(() => catalog.save(readyLecture('lecture-full')), /disk full/);
  assert.ok(logger.lines.some(([level, line]) => level === 'error' && /disk full/.test(line)));
});

test('events are delivered per lecture and unsubscribe works', () => {
  const events = new LectureEvents();
  const got = [];
  const off = events.subscribe('lecture-a', (type, data) => got.push([type, data]));
  events.publish('lecture-a', 'status', { status: 'ready' });
  events.publish('lecture-b', 'status', { status: 'ready' });
  assert.strictEqual(events.listenerCount('lecture-a'), 1);
  off();
  events.publish('lecture-a', 'status', { status: 'playing' });
  assert.deepStrictEqual(got, [['status', { status: 'ready' }]]);
  assert.strictEqual(events.listenerCount('lecture-a'), 0);
});

test('speech cache reuses results, forgets failures and stays bounded', async () => {
  const synthesizer = new FakeSpeechSynthesizer({ fail: (text) => text === 'bad' });
  const cache = new SpeechCache({ synthesizer, voice: 'Kore', maxEntries: 2 });
  const first = await cache.get('one', 'uk');
  assert.strictEqual(await cache.get('one', 'uk'), first);
  assert.strictEqual(synthesizer.calls.length, 1);
  assert.strictEqual(synthesizer.calls[0].voice, 'Kore');
  await cache.get('one', 'en');
  assert.strictEqual(synthesizer.calls.length, 2);
  await assert.rejects(() => cache.get('bad', 'uk'), /tts failed/);
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(cache.has('bad', 'uk'), false);
  await cache.get('two', 'uk');
  await cache.get('three', 'uk');
  assert.strictEqual(cache.entries.size, 2);
  assert.strictEqual(cache.has('one', 'uk'), false);
});
