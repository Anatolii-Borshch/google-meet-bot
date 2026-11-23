const { test } = require('node:test');
const assert = require('node:assert');
const { slideTimeline } = require('../../../src/domain/lecture/slide-timeline');
const { LectureScript } = require('../../../src/domain/lecture/lecture-script');
const { readJson } = require('../../support/fixtures');

const fixture = readJson('script-valid.json');
const script = LectureScript.parse(fixture.script, fixture.slideCount);

test('marks one entry per slide change with cumulative start times', () => {
  const durations = script.segments.map((s) => s.sentences.map(() => 2));
  const { marks, totalSec } = slideTimeline(script, durations);
  assert.deepStrictEqual(marks.map((m) => [m.slide, m.at]), [[1, 0], [2, 8], [3, 14], [4, 22], [5, 28], [6, 34]]);
  assert.strictEqual(totalSec, 42);
});

test('a gap between sentences is added after each sentence', () => {
  const durations = script.segments.map((s) => s.sentences.map(() => 1));
  const { marks, totalSec } = slideTimeline(script, durations, { gapSec: 0.5 });
  assert.strictEqual(marks[1].at, 6);
  assert.strictEqual(totalSec, 31.5);
});

test('unknown durations make later marks unknown', () => {
  const durations = [[1, 1, 1, 1], [2, null, 2]];
  const { marks, totalSec } = slideTimeline(script, durations);
  assert.deepStrictEqual(marks.map((m) => m.at), [0, 4, null, null, null, null]);
  assert.strictEqual(totalSec, null);
});

test('consecutive segments on the same slide form one mark', () => {
  const s = LectureScript.parse({ segments: [{ slide: 1, sentences: ['a'] }, { slide: 1, sentences: ['b'] }, { slide: 2, sentences: ['c'] }] }, 2);
  const { marks } = slideTimeline(s, [[1.234], [2], [3]]);
  assert.deepStrictEqual(marks, [{ slide: 1, segment: 0, at: 0 }, { slide: 2, segment: 2, at: 3.23 }]);
});
