const { test } = require('node:test');
const assert = require('node:assert');
const { parseArgs } = require('../../../src/interfaces/cli/run-session');

test('parses the meeting URL and the optional lecture id', () => {
  assert.deepStrictEqual(parseArgs(['https://meet.google.com/abc-defg-hij']), { url: 'https://meet.google.com/abc-defg-hij', lectureId: null });
  assert.deepStrictEqual(parseArgs(['https://meet.google.com/abc-defg-hij', '--lecture', 'lecture-1234']), { url: 'https://meet.google.com/abc-defg-hij', lectureId: 'lecture-1234' });
  assert.deepStrictEqual(parseArgs(['--lecture', 'lecture-1234', 'https://meet.google.com/x']), { url: 'https://meet.google.com/x', lectureId: 'lecture-1234' });
  assert.deepStrictEqual(parseArgs([]), { url: null, lectureId: null });
});
