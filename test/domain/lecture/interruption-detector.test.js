const { test } = require('node:test');
const assert = require('node:assert');
const { InterruptionDetector } = require('../../../src/domain/lecture/interruption-detector');
const { readJson } = require('../../support/fixtures');

const { thresholdSec, ignore, cases } = readJson('interruption-cases.json');

function run(steps, options = { thresholdSec, ignore }) {
  const detector = new InterruptionDetector(options);
  const found = [];
  for (const step of steps) found.push(...detector.observe({ at: step.t, speaking: step.speaking, playing: step.playing }));
  return found;
}

for (const c of cases) {
  test(`interruption: ${c.name}`, () => {
    assert.deepStrictEqual(run(c.steps), c.expected);
  });
}

test('pause and resume restarts the timer for someone still speaking', () => {
  const found = run([
    { t: 0, speaking: [], playing: true },
    { t: 1, speaking: ['Anna'] },
    { t: 2.5 },
    { t: 2.6, playing: false },
    { t: 5, playing: true },
    { t: 6 },
    { t: 6.5 },
  ]);
  assert.deepStrictEqual(found, [{ by: 'Anna', at: 2.5 }, { by: 'Anna', at: 6.5 }]);
});

test('two people interrupting are reported separately', () => {
  const found = run([
    { t: 0, speaking: [], playing: true },
    { t: 1, speaking: ['Anna'] },
    { t: 2, speaking: ['Anna', 'Boris'] },
    { t: 2.5 },
    { t: 3.5 },
  ]);
  assert.deepStrictEqual(found, [{ by: 'Anna', at: 2.5 }, { by: 'Boris', at: 3.5 }]);
});

test('a custom threshold is honoured', () => {
  const steps = [{ t: 0, speaking: ['Anna'], playing: true }, { t: 0.9 }, { t: 1 }];
  assert.deepStrictEqual(run(steps, { thresholdSec: 1 }), [{ by: 'Anna', at: 1 }]);
});
