// Minimal Google Meet recorder: joins a meeting with a signed-in Chrome profile,
// captures the mixed meeting audio, writes an mp3 and exposes a live audio stream.
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');
const fs = require('fs');
const path = require('path');
const { launchBrowser, CAPTURE_RATE, DEFAULT_PROFILE_DIR, DEFAULT_CHANNEL } = require('./browser');
const { pageCapture } = require('./page-capture');
const { FfmpegEncoder } = require('./ffmpeg-encoder');

const DEFAULTS = {
  url: null,
  profileDir: DEFAULT_PROFILE_DIR,
  authFile: null, // optional storageState json from login (portable to Linux)
  headless: false,
  channel: DEFAULT_CHANNEL,
  botName: 'Recorder Bot', // only used if Meet asks for a guest name
  mp3Path: './recording.mp3', // null disables the mp3
  mp3Bitrate: '128k',
  // Live stream output (null disables). `format` is any ffmpeg muxer:
  // s16le, s16be, f32le, mulaw, alaw, wav, mp3, ogg, webm, ...
  stream: { format: 's16le', sampleRate: 16000, channels: 1, codec: null, ffmpegArgs: [] },
  admitTimeoutMs: 10 * 60_000, // how long to sit in the waiting room
  aloneTimeoutMs: 5 * 60_000, // leave after being alone this long
  audioLimiter: true,
  log: (...a) => console.log('[meet-bot]', ...a),
  debug: () => {},
};

async function visible(locator) {
  return locator.first().isVisible().catch(() => false);
}

async function clickIfVisible(locator) {
  if (await visible(locator)) await locator.first().click().catch(() => {});
}

class MeetBot extends EventEmitter {
  constructor(options = {}) {
    super();
    this.opts = { ...DEFAULTS, ...options };
    if (options.stream !== null) this.opts.stream = { ...DEFAULTS.stream, ...options.stream };
    if (!this.opts.url) throw new Error('url is required');
    this.audio = this.opts.stream ? new PassThrough() : null;
    this.encoder = new FfmpegEncoder({
      inputRate: CAPTURE_RATE,
      mp3Path: this.opts.mp3Path,
      mp3Bitrate: this.opts.mp3Bitrate,
      stream: this.opts.stream,
      output: this.audio,
      log: this.opts.log,
    });
    this.participants = 0;
    this.samples = 0;
    this.stopping = null;
  }

  // Seconds of captured audio so far: the shared clock for speakers and transcripts
  audioTime() {
    return this.samples / CAPTURE_RATE;
  }

  async start() {
    const o = this.opts;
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
        this.emit('pcm', pcm); // raw 48 kHz mono s16le, e.g. for transcription
      });
      await page.exposeFunction('__meetRecorderSpeakers', (speaking, present) => {
        this.emit('speakers', { speaking, present, at: this.audioTime() });
      });
      await page.exposeFunction('__meetRecorderLog', (msg, level) => (level === 'debug' ? o.debug(msg) : o.log(msg)));
      await page.addInitScript(pageCapture, { limiter: o.audioLimiter });

      const url = new URL(o.url);
      url.searchParams.set('hl', 'en'); // selectors below rely on English UI
      o.log('opening', url.href);
      await page.goto(url.href);
      await this.join();

      this.encoder.start();
      await page.evaluate(() => window.__meetRecorderStart());
      o.log('joined, recording');
      this.emit('joined');
      this.monitor();
      // one-shot page dump for diagnosing capture problems
      this.debugTimer = setTimeout(async () => {
        const info = await page.evaluate(() => window.__meetRecorderDebug()).catch((e) => ({ error: e.message }));
        o.debug('capture diagnostics:', JSON.stringify(info));
      }, 20_000);
    } catch (err) {
      await this.stop(`join failed: ${err.message}`);
      throw err;
    }
  }

  async join() {
    const { page, opts: o } = this;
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
      // first click, or re-ask after Meet's "no one responded" timeout
      if (await visible(joinBtn)) {
        const label = await joinBtn.first().innerText();
        await joinBtn.first().click().catch(() => {});
        o.log(clicks++ ? `asking again (${label})` : `clicked "${label}"`);
        if (/ask/i.test(label)) this.emit('waiting');
      }
      await page.waitForTimeout(2000);
    }
    if (!(await visible(leaveBtn))) throw new Error('timed out waiting to be admitted');
    await clickIfVisible(page.getByRole('button', { name: /turn off microphone/i }));
  }

  monitor() {
    const { page, opts: o } = this;
    const leaveBtn = page.getByRole('button', { name: /leave call/i });
    let aloneSince = null;
    let misses = 0;

    const tick = async () => {
      if (this.stopping) return;
      try {
        // Leave button gone for a few ticks => meeting ended or we were removed
        misses = (await visible(leaveBtn)) ? 0 : misses + 1;
        if (misses >= 3) return this.stop('meeting ended or bot removed');

        const n = await page.evaluate(() =>
          new Set([...document.querySelectorAll('[data-participant-id]')].map((e) => e.getAttribute('data-participant-id'))).size);
        if (n !== this.participants) {
          this.participants = n;
          o.log('participants:', n);
          this.emit('participants', n);
        }
        // n === 0 means the selector found nothing (UI changed) - don't treat it as alone
        if (n === 1) {
          aloneSince ??= Date.now();
          if (Date.now() - aloneSince >= o.aloneTimeoutMs) return this.stop('alone in meeting');
        } else {
          aloneSince = null;
        }
      } catch (err) {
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
      this.opts.log('leaving:', reason);
      if (this.page && !this.page.isClosed()) {
        await this.page.getByRole('button', { name: /leave call/i }).first().click({ timeout: 3000 }).catch(() => {});
      }
      await this.context?.close().catch(() => {});
      const encoded = this.encoder.started;
      await this.encoder.end();
      if (encoded && this.opts.mp3Path) this.opts.log('saved', path.resolve(this.opts.mp3Path));
      this.emit('ended', reason);
    })();
    return this.stopping;
  }
}

module.exports = { MeetBot, DEFAULTS };
