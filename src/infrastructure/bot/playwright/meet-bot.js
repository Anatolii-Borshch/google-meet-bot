const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');
const { launchBrowser, CAPTURE_RATE, DEFAULT_PROFILE_DIR, DEFAULT_CHANNEL } = require('./browser');
const { pageCapture } = require('./page-capture');
const { Mp3Encoder } = require('./mp3-encoder');

const DEFAULTS = {
  url: null,
  profileDir: DEFAULT_PROFILE_DIR,
  authFile: null,
  headless: false,
  channel: DEFAULT_CHANNEL,
  botName: 'Recorder Bot',
  mp3Path: null,
  mp3Bitrate: '128k',
  admitTimeoutMs: 10 * 60_000,
  aloneTimeoutMs: 5 * 60_000,
  audioLimiter: true,
};

async function visible(locator) {
  return locator.first().isVisible().catch(() => false);
}

async function clickIfVisible(locator) {
  if (await visible(locator)) await locator.first().click().catch(() => {});
}

class MeetBot extends EventEmitter {
  constructor({ logger, ...options }) {
    super();
    this.opts = { ...DEFAULTS, ...options };
    if (!this.opts.url) throw new Error('url is required');
    this.logger = logger;
    this.encoder = new Mp3Encoder({ inputRate: CAPTURE_RATE, path: this.opts.mp3Path, bitrate: this.opts.mp3Bitrate, logger });
    this.participants = 0;
    this.samples = 0;
    this.stopping = null;
  }

  audioTime() {
    return this.samples / CAPTURE_RATE;
  }

  async start() {
    const { opts: o, logger } = this;
    try {
      this.context = await launchBrowser(o);
      this.context.on('close', () => this.stop('browser closed'));
      if (o.authFile) {
        const { cookies } = JSON.parse(fs.readFileSync(o.authFile, 'utf8'));
        await this.context.addCookies(cookies);
      }
      const page = (this.page = this.context.pages()[0] || (await this.context.newPage()));
      await page.exposeFunction('__meetRecorderPush', (b64) => {
        if (this.stopping) return;
        const pcm = Buffer.from(b64, 'base64');
        this.samples += pcm.length / 2;
        this.encoder.write(pcm);
        this.emit('pcm', pcm);
      });
      await page.exposeFunction('__meetRecorderSpeakers', (speaking, present) => {
        this.emit('speakers', { speaking, present, at: this.audioTime() });
      });
      await page.exposeFunction('__meetRecorderLog', (msg, level) => (level === 'debug' ? logger.debug(msg) : logger.info(msg)));
      await page.addInitScript(pageCapture, { limiter: o.audioLimiter });

      const url = new URL(o.url);
      url.searchParams.set('hl', 'en');
      logger.info('opening', url.href);
      await page.goto(url.href);
      await this.join();

      this.encoder.start();
      await page.evaluate(() => window.__meetRecorderStart());
      logger.info('joined, recording');
      this.emit('joined');
      this.monitor();
      this.debugTimer = setTimeout(async () => {
        const info = await page.evaluate(() => window.__meetRecorderDebug()).catch((e) => ({ error: e.message }));
        logger.debug('capture diagnostics:', JSON.stringify(info));
      }, 20_000);
    } catch (err) {
      await this.stop(`join failed: ${err.message}`);
      throw err;
    }
  }

  async join() {
    const { page, opts: o, logger } = this;
    const joinBtn = page.getByRole('button', { name: /^(join now|ask to join)$/i });
    const leaveBtn = page.getByRole('button', { name: /leave call/i });
    const rejected = page.getByText(/denied your request|removed you from|can't join this call|meeting has ended/i);

    await joinBtn.first().waitFor({ timeout: 60_000 });
    await clickIfVisible(page.getByRole('button', { name: /^(got it|dismiss)$/i }));
    const nameInput = page.getByRole('textbox', { name: /your name/i });
    if (await visible(nameInput)) await nameInput.first().fill(o.botName);
    await clickIfVisible(page.getByRole('button', { name: /turn off microphone/i }));
    await clickIfVisible(page.getByRole('button', { name: /turn off camera/i }));

    const deadline = Date.now() + o.admitTimeoutMs;
    let clicks = 0;
    while (Date.now() < deadline) {
      if (await visible(leaveBtn)) break;
      if (await visible(rejected)) throw new Error(`not admitted: ${await rejected.first().innerText()}`);
      if (await visible(joinBtn)) {
        const label = await joinBtn.first().innerText();
        await joinBtn.first().click().catch(() => {});
        logger.info(clicks++ ? `asking again (${label})` : `clicked "${label}"`);
        if (/ask/i.test(label)) this.emit('waiting');
      }
      await page.waitForTimeout(2000);
    }
    if (!(await visible(leaveBtn))) throw new Error('timed out waiting to be admitted');
    await clickIfVisible(page.getByRole('button', { name: /turn off microphone/i }));
  }

  monitor() {
    const { page, opts: o, logger } = this;
    const leaveBtn = page.getByRole('button', { name: /leave call/i });
    let aloneSince = null;
    let misses = 0;

    const tick = async () => {
      if (this.stopping) return;
      try {
        misses = (await visible(leaveBtn)) ? 0 : misses + 1;
        if (misses >= 3) return this.stop('meeting ended or bot removed');

        const n = await page.evaluate(() =>
          new Set([...document.querySelectorAll('[data-participant-id]')].map((e) => e.getAttribute('data-participant-id'))).size);
        if (n !== this.participants) {
          this.participants = n;
          logger.info('participants:', n);
        }
        if (n === 1) {
          aloneSince ??= Date.now();
          if (Date.now() - aloneSince >= o.aloneTimeoutMs) return this.stop('alone in meeting');
        } else {
          aloneSince = null;
        }
      } catch {
        if (page.isClosed()) return this.stop('browser closed');
      }
      this.timer = setTimeout(tick, 2000);
    };
    tick();
  }

  stop(reason = 'stop requested') {
    if (this.stopping) return this.stopping;
    this.stopping = (async () => {
      clearTimeout(this.timer);
      clearTimeout(this.debugTimer);
      this.logger.info('leaving:', reason);
      if (this.page && !this.page.isClosed()) {
        await this.page.getByRole('button', { name: /leave call/i }).first().click({ timeout: 3000 }).catch(() => {});
      }
      await this.context?.close().catch(() => {});
      const encoded = this.encoder.started;
      await this.encoder.end();
      if (encoded) this.logger.info('saved', path.resolve(this.opts.mp3Path));
      this.emit('ended', reason);
    })();
    return this.stopping;
  }
}

module.exports = { MeetBot };
