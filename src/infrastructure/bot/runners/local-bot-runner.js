const { BotRunner } = require('../../../application/ports/bot-runner');
const { MeetBot } = require('../playwright/meet-bot');

class LocalBotRunner extends BotRunner {
  constructor({ transcriber, logger, botOptions = {} }) {
    super();
    this.transcriber = transcriber;
    this.botLog = logger.child('bot');
    this.sttLog = logger.child('stt');
    this.botOptions = botOptions;
    this.bot = null;
    this.audio = null;
    this.stopReason = null;
  }

  async start({ url, recordingPath }) {
    if (this.stopReason) return;
    const { botLog, sttLog } = this;
    const stt = this.transcriber;
    const bot = (this.bot = new MeetBot({
      ...this.botOptions,
      url,
      mp3Path: recordingPath,
      log: (...a) => botLog.info(...a),
      debug: (...a) => botLog.debug(...a),
    }));
    this.audio = bot.audio;
    this.audio?.resume();

    bot.on('waiting', () => this.emit('waiting'));
    bot.on('joined', () => {
      this.emit('joined');
      stt.start().catch((err) => sttLog.error(`start failed: ${err.message}`));
    });
    bot.on('pcm', (pcm) => stt.write(pcm));
    bot.on('speakers', (s) => this.emit('speakers', s));
    bot.on('ended', async (reason) => {
      await stt.stop().catch((err) => sttLog.warn(`stop failed: ${err.message}`));
      sttLog.info('disconnected');
      this.emit('ended', reason);
    });
    stt.on('text', (t) => this.emit('text', t));
    stt.on('interim', (t) => this.emit('interim', t.text));
    stt.on('log', (m) => sttLog.info(m));
    stt.on('error', (err) => sttLog.error(err.message));

    await bot.start();
  }

  async stop(reason) {
    if (this.bot) return this.bot.stop(reason);
    if (this.stopReason) return;
    this.stopReason = reason;
    this.emit('ended', reason);
  }
}

module.exports = { LocalBotRunner };
