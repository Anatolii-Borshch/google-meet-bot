const DEVICE_BUTTONS = Object.freeze({
  microphone: { turnOn: /turn on microphone/i, turnOff: /turn off microphone/i, key: 'd' },
  camera: { turnOn: /turn on camera/i, turnOff: /turn off camera/i, key: 'e' },
});

function shortcutFor(label, key) {
  const match = /\(\s*(ctrl|control|⌘|cmd|command)\s*\+\s*([a-z])\s*\)/i.exec(label || '');
  if (!match) return `Control+${key}`;
  return `${/^c(trl|ontrol)$/i.test(match[1]) ? 'Control' : 'Meta'}+${match[2].toLowerCase()}`;
}

async function isVisible(locator) {
  return locator.first().isVisible().catch(() => false);
}

async function countOf(locator) {
  return locator.count().catch(() => 0);
}

class MeetControls {
  constructor({ page, logger, timeoutMs = 3000 }) {
    this.page = page;
    this.logger = logger;
    this.timeoutMs = timeoutMs;
  }

  button(name, includeHidden = false) {
    return this.page.getByRole('button', { name, includeHidden });
  }

  async reveal() {
    const size = await this.page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight })).catch(() => null);
    if (!size || !size.w || !size.h) return;
    await this.page.mouse.move(Math.round(size.w / 2), Math.round(size.h / 2)).catch(() => {});
    await this.page.mouse.move(Math.round(size.w / 2), Math.max(0, size.h - 40), { steps: 5 }).catch(() => {});
    await this.page.waitForTimeout(400).catch(() => {});
  }

  async set(device, on) {
    const labels = DEVICE_BUTTONS[device];
    if (!labels) throw new Error(`unknown device "${device}"`);
    const action = on ? labels.turnOn : labels.turnOff;
    const done = on ? labels.turnOff : labels.turnOn;
    if (await isVisible(this.button(done))) return true;
    if (!(await isVisible(this.button(action)))) await this.reveal();
    if (await isVisible(this.button(done))) return true;

    if (await isVisible(this.button(action))) {
      await this.button(action).first().click({ timeout: this.timeoutMs }).catch(() => {});
      const ok = await this.button(done).first().waitFor({ state: 'visible', timeout: this.timeoutMs }).then(() => true, () => false);
      this.logger?.info(`${device} ${on ? 'on' : 'off'}${ok ? '' : ' (not confirmed by the Meet UI)'}`);
      return ok;
    }

    const hidden = this.button(action, true);
    const before = await countOf(hidden);
    if (!before) {
      this.logger?.warn(`${device} button not found (expected a button matching ${action})`);
      return false;
    }
    const key = shortcutFor(await hidden.first().getAttribute('aria-label', { timeout: this.timeoutMs }).catch(() => null), labels.key);
    await this.page.keyboard.press(key).catch(() => {});
    const ok = await this.changed(hidden, before);
    this.logger?.info(`${device} ${on ? 'on' : 'off'} with ${key}, the Meet controls are hidden${ok ? '' : ' (not confirmed by the Meet UI)'}`);
    return ok;
  }

  async changed(locator, before) {
    const deadline = Date.now() + this.timeoutMs;
    for (;;) {
      if ((await countOf(locator)) < before) return true;
      if (Date.now() >= deadline) return false;
      await this.page.waitForTimeout(100).catch(() => {});
    }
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

module.exports = { MeetControls, PageMediaChannel, DEVICE_BUTTONS, shortcutFor };
