const { test } = require('node:test');
const assert = require('node:assert');
const { buildContainer } = require('../../src/composition/container');
const { loadConfig } = require('../../src/infrastructure/config/env');

const SAFE_ENV = { USERS_FILE: '.tmp/users.json', MEETINGS_DIR: '.tmp/meetings', CONVERSATIONS_DIR: '.tmp/conversations', LECTURES_DIR: '.tmp/lectures' };

test('container wires the lecture use cases and reports lecture config warnings', () => {
  const container = buildContainer(loadConfig(SAFE_ENV));
  for (const name of ['createLecture', 'uploadLectureSlides', 'prepareLecture', 'getLecture']) {
    assert.strictEqual(typeof container.useCases[name].execute, 'function', name);
  }
  assert.strictEqual(typeof container.lectureEvents.subscribe, 'function');
  assert.ok(container.server.warnings.some((w) => /TTS_MODEL/.test(w)));
  assert.ok(container.server.warnings.some((w) => /SOFFICE_PATH/.test(w)));
});

test('an unknown provider name fails fast', () => {
  assert.throws(() => buildContainer(loadConfig({ ...SAFE_ENV, TTS_PROVIDER: 'nope' })), /unknown text-to-speech provider "nope"/);
});
