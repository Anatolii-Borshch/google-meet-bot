const { BotRunner } = require('../../../application/ports/bot-runner');
const { MeetBot } = require('../playwright/meet-bot');

class LocalBotRunner extends BotRunner {
  constructor({ transcriber, logger, botOptions = {}, createBot = (options) => new MeetBot(options) }) {
    super();
    this.transcriber = transcriber;
    this.botLog = logger.child('bot');
    this.sttLog = logger.child('stt');
    this.botOptions = botOptions;
    this.createBot = createBot;
    this.bot = null;
    this.stopReason = null;
  }

  async start({ url, recordingPath }) {
    if (this.stopReason) return;
    const { botLog, sttLog } = this;
    const stt = this.transcriber;
    const bot = (this.bot = this.createBot({ ...this.botOptions, url, mp3Path: recordingPath, logger: botLog }));

    bot.on('waiting', () => this.emit('waiting'));
    bot.on('joined', () => {
      this.emit('joined');
      stt.start().catch((err) => sttLog.error(`start failed: ${err.message}`));
    });
    bot.on('pcm', (pcm) => stt.write(pcm));
    bot.on('speakers', (s) => this.emit('speakers', s));
    bot.on('ended', async (reason) => {
      await stt.stop().catch((err) => sttLog.warn(`stop failed: ${err.message}`));
      this.emit('ended', reason);
    });
    stt.on('text', (t) => this.emit('text', t));
    stt.on('interim', (t) => this.emit('interim', t.text));

    await bot.start();
  }

  async stop(reason) {
    if (this.bot) return this.bot.stop(reason);
    if (this.stopReason) return;
    this.stopReason = reason;
    this.emit('ended', reason);
  }

  requireBot() {
    if (!this.bot) throw new Error('the bot is not in the meeting');
    return this.bot;
  }

  async say(pcm, sampleRate) {
    if (!Buffer.isBuffer(pcm) || !pcm.length) throw new Error('no audio to play');
    if (!Number.isInteger(sampleRate) || sampleRate < 8000) throw new Error(`unsupported sample rate ${sampleRate}`);
    return this.requireBot().say(pcm, sampleRate);
  }

  async stopSpeaking() {
    return this.bot ? this.bot.stopSpeaking() : false;
  }

  async showImage(png) {
    if (!Buffer.isBuffer(png) || !png.length) throw new Error('no image to show');
    return this.requireBot().showImage(png);
  }

  async clearImage() {
    if (this.bot) await this.bot.clearImage();
  }

  async setMicrophone(on) {
    return this.bot ? this.bot.setMicrophone(Boolean(on)) : false;
  }

  async setCamera(on) {
    return this.bot ? this.bot.setCamera(Boolean(on)) : false;
  }
}

module.exports = { LocalBotRunner };
