const { test } = require('node:test');
const assert = require('node:assert');
const { Lecture, isValidLectureId } = require('../../../src/domain/lecture/lecture');
const { LectureStatus: S } = require('../../../src/domain/lecture/lecture-status');
const { LectureError } = require('../../../src/domain/lecture/lecture-error');
const { readJson, readText } = require('../../support/fixtures');

const fixture = readJson('script-valid.json');
const now = new Date('2026-11-22T17:00:00Z');

function draft(overrides = {}) {
  return Lecture.create({ id: 'lecture-0001', ownerId: 'user-123456', language: 'uk', plan: readText('plan-uk.txt'), sourceText: readText('lecture-uk.txt'), now, ...overrides });
}

test('create validates input', () => {
  const l = draft({ sessionId: 's1', meetingCode: 'abc-defg-hij' });
  assert.strictEqual(l.status, S.DRAFT);
  assert.strictEqual(l.createdAt, now.toISOString());
  assert.throws(() => draft({ id: '../etc' }), LectureError);
  assert.throws(() => draft({ ownerId: 'x' }), LectureError);
  assert.throws(() => draft({ language: 'Ukrainian' }), LectureError);
  assert.throws(() => draft({ sourceText: '   ' }), LectureError);
  assert.throws(() => draft({ plan: 42 }), LectureError);
  assert.throws(() => draft({ sourceText: 'x'.repeat(200_001) }), LectureError);
});

test('lecture ids are strict', () => {
  assert.ok(isValidLectureId('3f2b8c1e-aaaa-4bbb-8ccc-1234567890ab'));
  for (const bad of ['', 'abc', '../../x', 'ABCDEF1', 'a/bcdefg', 'abc def g', 'x'.repeat(65)]) assert.ok(!isValidLectureId(bad), bad);
});

test('slides, prepare, script edit and round trip', () => {
  const l = draft();
  assert.throws(() => l.startPreparing(), LectureError);
  l.attachSlides({ sourceType: 'pdf' });
  l.startPreparing();
  l.setSlideCount(6);
  l.prepared(fixture.script);
  assert.strictEqual(l.status, S.READY);
  assert.strictEqual(l.currentSlide(), 1);
  l.recordDuration({ segment: 0, sentence: 1 }, 2.12345);
  l.recordDuration({ segment: 9, sentence: 0 }, 1);
  assert.deepStrictEqual(l.durations, [[null, 2.123]]);
  l.editScript({ segments: [{ slide: 2, sentences: ['Edited.'] }] });
  assert.strictEqual(l.currentSlide(), 2);
  assert.deepStrictEqual(l.durations, []);
  const copy = Lecture.fromJSON(JSON.parse(JSON.stringify(l.toJSON())));
  assert.deepStrictEqual(copy.toJSON(), l.toJSON());
  assert.throws(() => l.editScript({ segments: [{ slide: 7, sentences: ['x'] }] }), LectureError);
});

test('slides are rejected while preparing or playing and reset a ready lecture', () => {
  const l = draft();
  assert.throws(() => l.attachSlides({ sourceType: 'docx' }), LectureError);
  l.attachSlides({ sourceType: 'pptx' });
  l.startPreparing();
  l.setSlideCount(6);
  assert.ok(!l.canAcceptSlides());
  assert.throws(() => l.attachSlides({ sourceType: 'pdf' }), LectureError);
  l.prepared(fixture.script);
  l.attachSlides({ sourceType: 'pdf' });
  assert.strictEqual(l.status, S.DRAFT);
  assert.strictEqual(l.slideCount, 0);
  assert.strictEqual(l.script, null);
});

test('slide count is checked and a prepared script must fit it', () => {
  const l = draft();
  l.attachSlides({ sourceType: 'pdf' });
  l.startPreparing();
  assert.throws(() => l.setSlideCount(0), LectureError);
  assert.throws(() => l.setSlideCount(501), LectureError);
  l.setSlideCount(3);
  assert.throws(() => l.prepared(fixture.script), LectureError);
  assert.strictEqual(l.status, S.PREPARING);
});

test('attach to a session only when not running', () => {
  const l = draft();
  l.attachTo({ sessionId: 's2', meetingCode: 'abc-defg-hij' });
  assert.strictEqual(l.meetingCode, 'abc-defg-hij');
  l.attachSlides({ sourceType: 'pdf' });
  l.startPreparing();
  l.setSlideCount(6);
  l.prepared(fixture.script);
  l.playback.start();
  assert.throws(() => l.attachTo({ sessionId: 's3', meetingCode: 'xyz-defg-hij' }), LectureError);
  assert.ok(l.isOwnedBy('user-123456'));
  assert.ok(!l.isOwnedBy(null));
});
