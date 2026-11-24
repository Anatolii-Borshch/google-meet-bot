const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');
const { launchBrowser, CAPTURE_RATE, DEFAULT_PROFILE_DIR, DEFAULT_CHANNEL } = require('./browser');
const { pageCapture } = require('./page-capture');
const { pageMedia } = require('./page-media');
const { Mp3Encoder } = require('./mp3-encoder');
const { NarrationMixer } = require('./narration-mixer');
const { VoicePlayer } = require('./voice-player');
const { MeetControls, PageMediaChannel } = require('./meet-controls');
const { MeetCallState, LEAVE_CALL } = require('./meet-call-state');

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
    this.opts = { ...DEFAULTS, ...options, botName: options.botName || DEFAULTS.botName };
    this.configuredName = options.botName || null;
    if (!this.opts.url) throw new Error('url is required');
    this.logger = logger;
    this.encoder = new Mp3Encoder({ inputRate: CAPTURE_RATE, path: this.opts.mp3Path, bitrate: this.opts.mp3Bitrate, logger });
    this.participants = 0;
    this.samples = 0;
    this.stopping = null;
    this.joined = false;
    this.mixer = new NarrationMixer();
    this.voice = null;
    this.controls = null;
    this.media = null;
    this.selfNames = [];
    this.call = null;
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
        const chunkStart = this.samples;
        this.samples += pcm.length / 2;
        this.encoder.write(this.mixer.mix(pcm, chunkStart));
        this.emit('pcm', pcm);
      });
      await page.exposeFunction('__meetRecorderSpeakers', (speaking, present) => {
        this.emit('speakers', { speaking, present, at: this.audioTime() });
      });
      await page.exposeFunction('__meetRecorderLog', (msg, level) => (level === 'debug' ? logger.debug(msg) : logger.info(msg)));
      await page.addInitScript(pageMedia, { label: 'Meet Assistant' });
      await page.addInitScript(pageCapture, { limiter: o.audioLimiter });
      this.media = new PageMediaChannel(page);
      this.controls = new MeetControls({ page, logger });
      this.call = new MeetCallState({ page });
      this.voice = new VoicePlayer({ channel: this.media, clock: () => this.samples, mixer: this.mixer, rate: CAPTURE_RATE, logger });

      const url = new URL(o.url);
      url.searchParams.set('hl', 'en');
      logger.info('opening', url.href);
      await page.goto(url.href);
      await this.join();

      this.encoder.start();
      await page.evaluate((selfNames) => window.__meetRecorderStart({ selfNames }), this.selfNames);
      logger.info('joined, recording');
      this.joined = true;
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
    const leaveBtn = page.getByRole('button', { name: LEAVE_CALL });
    const rejected = page.getByText(/denied your request|removed you from|can't join this call|meeting has ended/i);

    await joinBtn.first().waitFor({ timeout: 60_000 });
    await clickIfVisible(page.getByRole('button', { name: /^(got it|dismiss)$/i }));
    const nameInput = page.getByRole('textbox', { name: /your name/i });
    if (await visible(nameInput)) {
      await nameInput.first().fill(o.botName);
      this.selfNames = [o.botName];
    } else {
      this.selfNames = [...new Set([this.configuredName, await this.accountName()].filter(Boolean))];
    }
    if (this.selfNames.length) logger.info(`joining as ${this.selfNames.map((n) => `"${n}"`).join(' or ')}`);
    else logger.warn('own display name not found: set BOT_NAME to the bot account name shown in Meet, otherwise the bot hears itself as a participant');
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

  async accountName() {
    const label = await this.page
      .locator('[aria-label^="Google Account:"]')
      .first()
      .getAttribute('aria-label', { timeout: 2000 })
      .catch(() => null);
    const name = /^Google Account:\s*([^\n(]+)/.exec(label || '')?.[1].trim();
    return name || null;
  }

  ensureInMeeting() {
    if (!this.joined || this.stopping) throw new Error('the bot is not in the meeting');
  }

  async say(pcm, sampleRate) {
    this.ensureInMeeting();
    return this.voice.say(pcm, sampleRate);
  }

  async stopSpeaking() {
    return this.voice ? this.voice.stop() : false;
  }

  async showImage(png) {
    this.ensureInMeeting();
    await this.media.show(Buffer.from(png).toString('base64'));
  }

  async clearImage() {
    if (!this.media || !this.page || this.page.isClosed()) return;
    await this.media.clear();
  }

  async setMicrophone(on) {
    if (!on && (!this.joined || this.stopping)) return false;
    this.ensureInMeeting();
    return this.controls.setMicrophone(on);
  }

  async setCamera(on) {
    if (!on && (!this.joined || this.stopping)) return false;
    this.ensureInMeeting();
    return this.controls.setCamera(on);
  }

  monitor() {
    const { page, opts: o, logger } = this;
    let aloneSince = null;
    let misses = 0;
    let controlsHidden = false;

    const tick = async () => {
      if (this.stopping) return;
      try {
        const call = await this.call.read();
        if (call.ended) return this.stop('meeting ended or bot removed');
        misses = call.inCall ? 0 : misses + 1;
        if (misses >= 3) return this.stop('meeting ended or bot removed');
        if (call.controlsHidden !== controlsHidden) {
          controlsHidden = call.controlsHidden;
          if (controlsHidden) {
            const dialogs = await this.call.openDialogs();
            logger.warn(`the Meet call controls are hidden (${dialogs.length ? `open dialog: ${dialogs.join(', ')}` : 'no dialog open'}); still in the call`);
          } else logger.info('the Meet call controls are visible again');
        }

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
      this.joined = false;
      clearTimeout(this.timer);
      clearTimeout(this.debugTimer);
      await this.voice?.stop().catch(() => {});
      this.logger.info('leaving:', reason);
      if (this.page && !this.page.isClosed()) {
        await this.controls?.reveal();
        await this.page.getByRole('button', { name: LEAVE_CALL }).first().click({ timeout: 3000 }).catch(() => {});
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
