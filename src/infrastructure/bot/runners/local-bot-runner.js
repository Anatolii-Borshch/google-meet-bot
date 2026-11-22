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
    this.stopReason = null;
  }

  async start({ url, recordingPath }) {
    if (this.stopReason) return;
    const { botLog, sttLog } = this;
    const stt = this.transcriber;
    const bot = (this.bot = new MeetBot({ ...this.botOptions, url, mp3Path: recordingPath, logger: botLog }));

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
}

module.exports = { LocalBotRunner };
