const DEVICE_BUTTONS = Object.freeze({
  microphone: { turnOn: /turn on microphone/i, turnOff: /turn off microphone/i },
  camera: { turnOn: /turn on camera/i, turnOff: /turn off camera/i },
});

async function isVisible(locator) {
  return locator.first().isVisible().catch(() => false);
}

class MeetControls {
  constructor({ page, logger, timeoutMs = 3000 }) {
    this.page = page;
    this.logger = logger;
    this.timeoutMs = timeoutMs;
  }

  button(name) {
    return this.page.getByRole('button', { name });
  }

  async set(device, on) {
    const labels = DEVICE_BUTTONS[device];
    if (!labels) throw new Error(`unknown device "${device}"`);
    const action = on ? labels.turnOn : labels.turnOff;
    const done = on ? labels.turnOff : labels.turnOn;
    if (await isVisible(this.button(done))) return true;
    const target = this.button(action);
    if (!(await isVisible(target))) {
      this.logger?.warn(`${device} button not found (expected a button matching ${action})`);
      return false;
    }
    await target.first().click({ timeout: this.timeoutMs }).catch(() => {});
    const ok = await this.button(done).first().waitFor({ state: 'visible', timeout: this.timeoutMs }).then(() => true, () => false);
    this.logger?.info(`${device} ${on ? 'on' : 'off'}${ok ? '' : ' (not confirmed by the Meet UI)'}`);
    return ok;
  }

  setMicrophone(on) {
    return this.set('microphone', on);
  }

  setCamera(on) {
    return this.set('camera', on);
  }
}

class PageMediaChannel {
  constructor(page) {
    this.page = page;
  }

  push(b64) {
    return this.page.evaluate((data) => window.__meetAssistantMedia.push(data), b64);
  }

  flush() {
    return this.page.evaluate(() => window.__meetAssistantMedia.flush());
  }

  queued() {
    return this.page.evaluate(() => window.__meetAssistantMedia.queued());
  }

  show(b64) {
    return this.page.evaluate((data) => window.__meetAssistantMedia.show(data), b64);
  }

  clear() {
    return this.page.evaluate(() => window.__meetAssistantMedia.clear());
  }
}

module.exports = { MeetControls, PageMediaChannel, DEVICE_BUTTONS };
