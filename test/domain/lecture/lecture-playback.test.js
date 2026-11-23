const { test } = require('node:test');
const assert = require('node:assert');
const { LecturePlayback } = require('../../../src/domain/lecture/lecture-playback');
const { LectureScript } = require('../../../src/domain/lecture/lecture-script');
const { LectureStatus: S, PauseReason } = require('../../../src/domain/lecture/lecture-status');
const { LectureError, LectureErrorKind } = require('../../../src/domain/lecture/lecture-error');
const { readJson } = require('../../support/fixtures');

const fixture = readJson('script-valid.json');
const script = () => LectureScript.parse(fixture.script, fixture.slideCount);
const isState = (err) => err instanceof LectureError && err.kind === LectureErrorKind.STATE;

function ready() {
  const p = new LecturePlayback();
  p.startPreparing();
  p.prepared(script());
  return p;
}

function playing() {
  const p = ready();
  p.start();
  return p;
}

test('draft -> preparing -> ready', () => {
  const p = new LecturePlayback();
  assert.strictEqual(p.status, S.DRAFT);
  p.startPreparing();
  assert.strictEqual(p.status, S.PREPARING);
  p.prepared(script());
  assert.strictEqual(p.status, S.READY);
  assert.deepStrictEqual(p.position, { segment: 0, sentence: 0 });
  assert.strictEqual(p.currentSlide(), 1);
});

test('a failed prepare returns to draft with the error', () => {
  const p = new LecturePlayback();
  p.startPreparing();
  p.prepareFailed('converter missing');
  assert.strictEqual(p.status, S.DRAFT);
  assert.strictEqual(p.error, 'converter missing');
  assert.strictEqual(p.script, null);
});

test('ready can be prepared again and reset for new slides', () => {
  const p = ready();
  p.startPreparing();
  assert.strictEqual(p.status, S.PREPARING);
  p.prepared(script());
  p.reset();
  assert.strictEqual(p.status, S.DRAFT);
  assert.strictEqual(p.script, null);
});

test('ready -> playing -> paused(organizer) -> playing', () => {
  const p = playing();
  assert.strictEqual(p.status, S.PLAYING);
  assert.ok(p.pauseFor({ reason: PauseReason.ORGANIZER }));
  assert.strictEqual(p.status, S.PAUSED);
  assert.deepStrictEqual(p.pause, { reason: 'organizer', by: null });
  p.resume();
  assert.strictEqual(p.status, S.PLAYING);
  assert.strictEqual(p.pause, null);
});

test('interrupted pause keeps the position so resume replays the sentence', () => {
  const p = playing();
  p.advance();
  p.pauseFor({ reason: PauseReason.INTERRUPTED, by: 'Anna' });
  assert.deepStrictEqual(p.pause, { reason: 'interrupted', by: 'Anna' });
  assert.deepStrictEqual(p.position, { segment: 0, sentence: 1 });
  p.resume();
  assert.deepStrictEqual(p.position, { segment: 0, sentence: 1 });
});

test('pausing twice is a no-op and keeps the first reason', () => {
  const p = playing();
  p.pauseFor({ reason: PauseReason.INTERRUPTED, by: 'Anna' });
  assert.strictEqual(p.pauseFor({ reason: PauseReason.ORGANIZER }), false);
  assert.strictEqual(p.pause.by, 'Anna');
});

test('an unknown pause reason is rejected', () => {
  assert.throws(() => playing().pauseFor({ reason: 'lunch' }), LectureError);
});

test('advance reports slide changes and finishes after the last sentence', () => {
  const p = playing();
  const changes = [];
  let r;
  do {
    r = p.advance();
    if (r.slideChanged) changes.push(p.currentSlide());
  } while (!r.finished);
  assert.deepStrictEqual(changes, [2, 3, 4, 5, 6]);
  assert.strictEqual(p.status, S.FINISHED);
  assert.strictEqual(p.endReason, 'finished');
});

test('next, previous and goToSlide move to the start of a segment', () => {
  const p = playing();
  p.advance();
  assert.ok(p.next());
  assert.deepStrictEqual(p.position, { segment: 1, sentence: 0 });
  assert.ok(p.previous());
  assert.deepStrictEqual(p.position, { segment: 0, sentence: 0 });
  assert.ok(p.previous());
  assert.deepStrictEqual(p.position, { segment: 0, sentence: 0 });
  assert.ok(p.goToSlide(5, 6));
  assert.deepStrictEqual(p.position, { segment: 4, sentence: 0 });
  assert.ok(p.next());
  assert.strictEqual(p.next(), false);
  assert.deepStrictEqual(p.position, { segment: 5, sentence: 0 });
});

test('goToSlide validates the slide number', () => {
  const p = playing();
  assert.throws(() => p.goToSlide(0, 6), LectureError);
  assert.throws(() => p.goToSlide(7, 6), LectureError);
  assert.throws(() => p.goToSlide(1.5, 6), LectureError);
});

test('goToSlide skips to the next narrated slide', () => {
  const p = new LecturePlayback();
  p.startPreparing();
  p.prepared(LectureScript.parse({ segments: [{ slide: 1, sentences: ['a'] }, { slide: 3, sentences: ['b'] }] }, 4));
  p.goToSlide(2, 4);
  assert.strictEqual(p.currentSlide(), 3);
  assert.throws(() => p.goToSlide(4, 4), LectureError);
});

test('moving works while paused and ready', () => {
  const p = ready();
  p.goToSlide(3, 6);
  assert.strictEqual(p.currentSlide(), 3);
  p.start();
  p.pauseFor();
  p.goToSlide(2, 6);
  assert.strictEqual(p.currentSlide(), 2);
  assert.strictEqual(p.status, S.PAUSED);
});

test('stop from ready, playing and paused; stopped is terminal', () => {
  for (const make of [ready, playing, () => { const p = playing(); p.pauseFor(); return p; }]) {
    const p = make();
    p.stop('stopped by organizer');
    assert.strictEqual(p.status, S.STOPPED);
    assert.strictEqual(p.endReason, 'stopped by organizer');
    assert.throws(() => p.start(), isState);
    assert.throws(() => p.resume(), isState);
    assert.throws(() => p.next(), isState);
    assert.throws(() => p.stop(), isState);
  }
});

test('invalid transitions are rejected', () => {
  const draft = new LecturePlayback();
  assert.throws(() => draft.start(), isState);
  assert.throws(() => draft.pauseFor(), isState);
  assert.throws(() => draft.stop(), isState);
  assert.throws(() => draft.prepared(script()), isState);
  assert.throws(() => draft.goToSlide(1, 6), isState);
  const r = ready();
  assert.throws(() => r.resume(), isState);
  assert.throws(() => r.advance(), isState);
  const p = playing();
  assert.throws(() => p.start(), isState);
  assert.throws(() => p.startPreparing(), isState);
  assert.throws(() => p.reset(), isState);
  assert.throws(() => p.replaceScript(script()), isState);
  const preparing = new LecturePlayback();
  preparing.startPreparing();
  assert.throws(() => preparing.startPreparing(), isState);
  assert.throws(() => preparing.start(), isState);
});

test('detach returns a live lecture to ready at the same position', () => {
  const pb = playing();
  pb.advance();
  pb.pauseFor({ reason: 'interrupted', by: 'Anna' });
  pb.detach();
  assert.strictEqual(pb.status, 'ready');
  assert.strictEqual(pb.pause, null);
  assert.deepStrictEqual(pb.position, { segment: 0, sentence: 1 });
  pb.start();
  assert.deepStrictEqual(pb.position, { segment: 0, sentence: 1 });
  pb.detach();
  assert.throws(() => pb.detach(), /cannot detach a lecture that is ready/);
});

test('state survives a JSON round trip', () => {
  const p = playing();
  p.advance();
  p.pauseFor({ reason: 'interrupted', by: 'Boris' });
  const copy = new LecturePlayback(JSON.parse(JSON.stringify(p.toJSON())), script());
  assert.strictEqual(copy.status, S.PAUSED);
  assert.deepStrictEqual(copy.position, { segment: 0, sentence: 1 });
  assert.deepStrictEqual(copy.pause, { reason: 'interrupted', by: 'Boris' });
  copy.resume();
  assert.strictEqual(copy.status, S.PLAYING);
});
