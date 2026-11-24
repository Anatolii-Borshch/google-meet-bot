const { test } = require('node:test');
const assert = require('node:assert');
const { MeetCallState } = require('../../../src/infrastructure/bot/playwright/meet-call-state');

function fakePage({ leave = 'visible', endScreen = false, connected = false, dialogs = [] } = {}) {
  return {
    getByRole(role, { name, includeHidden = false }) {
      const isLeave = name.test('Leave call');
      const isEnd = name.test('Return to home screen');
      const inDom = isLeave ? leave !== 'none' : isEnd && endScreen;
      const visible = isLeave ? leave === 'visible' : isEnd && endScreen;
      const locator = {
        first: () => locator,
        count: async () => ((includeHidden ? inDom : visible) ? 1 : 0),
        isVisible: async () => visible,
      };
      return locator;
    },
    evaluate: async (fn) => (fn.toString().includes('__meetRecorderConnected') ? connected : dialogs),
  };
}

test('the bot is in the call while the leave button is visible', async () => {
  assert.deepStrictEqual(await new MeetCallState({ page: fakePage() }).read(), { ended: false, inCall: true, controlsHidden: false });
});

test('hidden call controls do not count as leaving the meeting', async () => {
  const hidden = await new MeetCallState({ page: fakePage({ leave: 'hidden' }) }).read();
  assert.deepStrictEqual(hidden, { ended: false, inCall: true, controlsHidden: true });
  const unmounted = await new MeetCallState({ page: fakePage({ leave: 'none', connected: true }) }).read();
  assert.deepStrictEqual(unmounted, { ended: false, inCall: true, controlsHidden: true });
});

test('the end screen or a call without controls and connection means the bot left', async () => {
  const removed = await new MeetCallState({ page: fakePage({ leave: 'none', endScreen: true, connected: true }) }).read();
  assert.strictEqual(removed.ended, true);
  assert.strictEqual(removed.inCall, false);
  const gone = await new MeetCallState({ page: fakePage({ leave: 'none' }) }).read();
  assert.deepStrictEqual(gone, { ended: false, inCall: false, controlsHidden: false });
});

test('lists the open dialogs for diagnostics', async () => {
  const state = new MeetCallState({ page: fakePage({ dialogs: ['Others may see your video differently'] }) });
  assert.deepStrictEqual(await state.openDialogs(), ['Others may see your video differently']);
});
