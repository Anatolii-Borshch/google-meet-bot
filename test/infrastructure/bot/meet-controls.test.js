const { test } = require('node:test');
const assert = require('node:assert');
const { MeetControls, shortcutFor } = require('../../../src/infrastructure/bot/playwright/meet-controls');
const { FakeLogger } = require('../../support/fakes');

const SHORTCUTS = { 'Control+d': 'microphone', 'Control+e': 'camera' };

function fakeMeetPage({ mic = false, camera = false, missing = [], stuck = [], controls = 'visible', staleLabels = [] } = {}) {
  const state = { microphone: mic, camera };
  const clicks = [];
  const keys = [];
  let shown = controls === 'visible';
  const labelFor = (device) => `Turn ${state[device] ? 'off' : 'on'} ${device} (ctrl + ${device === 'microphone' ? 'd' : 'e'})`;
  const devices = ['microphone', 'camera'].filter((d) => !missing.includes(d));
  const toggle = (device) => {
    if (device && !stuck.includes(device)) state[device] = !state[device];
  };
  const page = {
    getByRole(role, { name, includeHidden = false }) {
      const inDom = () => devices.filter((d) => name.test(labelFor(d)));
      const visible = () => (shown ? inDom() : []);
      const matches = () => (includeHidden ? [...inDom(), ...staleLabels.filter((l) => name.test(l))] : visible());
      const locator = {
        first: () => locator,
        count: async () => matches().length,
        isVisible: async () => visible().length > 0,
        getAttribute: async () => (inDom()[0] ? labelFor(inDom()[0]) : null),
        click: async () => {
          const [device] = visible();
          clicks.push(device);
          toggle(device);
        },
        waitFor: async () => {
          if (!visible().length) throw new Error('timeout');
        },
      };
      return locator;
    },
    evaluate: async () => ({ w: 1280, h: 720 }),
    mouse: {
      move: async () => {
        if (controls === 'auto-hide') shown = true;
      },
    },
    keyboard: {
      press: async (key) => {
        keys.push(key);
        toggle(SHORTCUTS[key]);
      },
    },
    waitForTimeout: async () => {},
  };
  return { page, state, clicks, keys };
}

test('turns the microphone and camera on and off with the Meet buttons', async () => {
  const { page, state, clicks } = fakeMeetPage();
  const controls = new MeetControls({ page, logger: new FakeLogger(), timeoutMs: 10 });
  assert.strictEqual(await controls.setMicrophone(true), true);
  assert.strictEqual(await controls.setCamera(true), true);
  assert.deepStrictEqual(state, { microphone: true, camera: true });
  assert.strictEqual(await controls.setMicrophone(true), true);
  assert.deepStrictEqual(clicks, ['microphone', 'camera']);
  assert.strictEqual(await controls.setMicrophone(false), true);
  assert.strictEqual(state.microphone, false);
});

test('reports a missing or unresponsive button instead of throwing', async () => {
  const logger = new FakeLogger();
  const missing = fakeMeetPage({ missing: ['camera'] });
  assert.strictEqual(await new MeetControls({ page: missing.page, logger, timeoutMs: 10 }).setCamera(true), false);
  assert.ok(logger.lines.some(([level, line]) => level === 'warn' && /camera button not found/.test(line)));
  const stuck = fakeMeetPage({ stuck: ['microphone'] });
  assert.strictEqual(await new MeetControls({ page: stuck.page, logger, timeoutMs: 10 }).setMicrophone(true), false);
  await assert.rejects(() => new MeetControls({ page: stuck.page }).set('speaker', true), /unknown device/);
});

test('moves the mouse to bring back auto-hidden Meet controls before clicking', async () => {
  const { page, state, clicks, keys } = fakeMeetPage({ mic: true, controls: 'auto-hide' });
  const controls = new MeetControls({ page, logger: new FakeLogger(), timeoutMs: 10 });
  assert.strictEqual(await controls.setMicrophone(false), true);
  assert.strictEqual(state.microphone, false);
  assert.deepStrictEqual(clicks, ['microphone']);
  assert.deepStrictEqual(keys, []);
});

test('uses the Meet keyboard shortcut when the controls stay hidden', async () => {
  const logger = new FakeLogger();
  const { page, state, keys } = fakeMeetPage({ mic: true, controls: 'hidden', staleLabels: ['Turn on microphone'] });
  const controls = new MeetControls({ page, logger, timeoutMs: 10 });
  assert.strictEqual(await controls.setMicrophone(false), true);
  assert.strictEqual(await controls.setMicrophone(true), true);
  assert.strictEqual(await controls.setCamera(true), true);
  assert.deepStrictEqual(state, { microphone: true, camera: true });
  assert.deepStrictEqual(keys, ['Control+d', 'Control+d', 'Control+e']);
  assert.ok(logger.lines.some(([level, line]) => level === 'info' && /microphone off with Control\+d/.test(line)));
});

test('reports a hidden button that does not react to its shortcut', async () => {
  const { page } = fakeMeetPage({ controls: 'hidden', stuck: ['microphone'] });
  const logger = new FakeLogger();
  assert.strictEqual(await new MeetControls({ page, logger, timeoutMs: 10 }).setMicrophone(true), false);
  assert.ok(logger.lines.some(([, line]) => /not confirmed/.test(line)));
});

test('reads the keyboard shortcut from the Meet button label', () => {
  assert.strictEqual(shortcutFor('Turn off microphone (ctrl + d)', 'd'), 'Control+d');
  assert.strictEqual(shortcutFor('Turn on camera (CTRL + E)', 'e'), 'Control+e');
  assert.strictEqual(shortcutFor('Turn off microphone (⌘ + d)', 'd'), 'Meta+d');
  assert.strictEqual(shortcutFor(null, 'e'), 'Control+e');
  assert.strictEqual(shortcutFor('Turn on camera', 'e'), 'Control+e');
});
