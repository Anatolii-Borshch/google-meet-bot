const { test } = require('node:test');
const assert = require('node:assert');
const { LectureScript, validateScript } = require('../../../src/domain/lecture/lecture-script');
const { LectureError, LectureErrorKind } = require('../../../src/domain/lecture/lecture-error');
const { readJson, readText } = require('../../support/fixtures');

const valid = readJson('script-valid.json');

test('valid fixture parses and matches the lecture text paragraph by paragraph', () => {
  const script = LectureScript.parse(valid.script, valid.slideCount);
  assert.strictEqual(script.segments.length, 6);
  assert.deepStrictEqual(script.segments.map((s) => s.slide), [1, 2, 3, 4, 5, 6]);
  const paragraphs = readText('lecture-uk.txt').split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
  assert.deepStrictEqual(script.segments.map((s) => s.sentences.join(' ')), paragraphs);
  assert.strictEqual(script.sentenceCount(), 21);
});

for (const c of readJson('script-invalid.json')) {
  test(`invalid fixture is rejected: ${c.name}`, () => {
    assert.ok(validateScript(c.script, c.slideCount).length > 0);
    assert.throws(() => LectureScript.parse(c.script, c.slideCount), (err) => err instanceof LectureError && err.kind === LectureErrorKind.INVALID);
  });
}

test('the same slide may continue in the next segment', () => {
  const script = LectureScript.parse({ segments: [{ slide: 1, sentences: ['a'] }, { slide: 1, sentences: ['b'] }, { slide: 3, sentences: ['c'] }] }, 3);
  assert.deepStrictEqual(script.segments.map((s) => s.slide), [1, 1, 3]);
});

test('sentences are trimmed and whitespace-only sentences rejected', () => {
  assert.deepStrictEqual(LectureScript.parse({ segments: [{ slide: 1, sentences: ['  hi  '] }] }, 1).segments[0].sentences, ['hi']);
  assert.throws(() => LectureScript.parse({ segments: [{ slide: 1, sentences: ['   '] }] }, 1), LectureError);
});

test('slide count must be a positive integer', () => {
  assert.throws(() => LectureScript.parse(valid.script, 0), LectureError);
  assert.throws(() => LectureScript.parse(valid.script, 2.5), LectureError);
});

test('overlong sentences are rejected', () => {
  assert.throws(() => LectureScript.parse({ segments: [{ slide: 1, sentences: ['x'.repeat(1501)] }] }, 1), LectureError);
});

test('navigation helpers', () => {
  const script = LectureScript.parse(valid.script, valid.slideCount);
  assert.deepStrictEqual(script.after({ segment: 0, sentence: 0 }), { segment: 0, sentence: 1 });
  assert.deepStrictEqual(script.after({ segment: 0, sentence: 3 }), { segment: 1, sentence: 0 });
  assert.strictEqual(script.after({ segment: 5, sentence: 3 }), null);
  assert.strictEqual(script.firstSegmentFrom(4), 3);
  assert.strictEqual(script.firstSegmentFrom(7), -1);
  assert.ok(script.has({ segment: 5, sentence: 3 }));
  assert.ok(!script.has({ segment: 5, sentence: 4 }));
  assert.ok(!script.has({ segment: 6, sentence: 0 }));
  assert.deepStrictEqual(LectureScript.parse(script.toJSON(), 6).toJSON(), script.toJSON());
});
