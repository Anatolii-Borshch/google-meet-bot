const { test } = require('node:test');
const assert = require('node:assert');
const { MeetControls } = require('../../../src/infrastructure/bot/playwright/meet-controls');
const { FakeLogger } = require('../../support/fakes');

function fakeMeetPage({ mic = false, camera = false, missing = [], stuck = [] } = {}) {
  const state = { microphone: mic, camera };
  const clicks = [];
  const labelFor = (device) => `Turn ${state[device] ? 'off' : 'on'} ${device} (ctrl + ${device === 'microphone' ? 'd' : 'e'})`;
  const devices = ['microphone', 'camera'].filter((d) => !missing.includes(d));
  const page = {
    getByRole(role, { name }) {
      const matches = () => devices.filter((d) => name.test(labelFor(d)));
      const locator = {
        first: () => locator,
        isVisible: async () => matches().length > 0,
        click: async () => {
          const [device] = matches();
          clicks.push(device);
          if (device && !stuck.includes(device)) state[device] = !state[device];
        },
        waitFor: async () => {
          if (!matches().length) throw new Error('timeout');
        },
      };
      return locator;
    },
  };
  return { page, state, clicks };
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
