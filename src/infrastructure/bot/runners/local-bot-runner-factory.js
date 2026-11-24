const fs = require('fs');
const { BotRunnerFactory } = require('../../../application/ports/bot-runner-factory');
const { LocalBotRunner } = require('./local-bot-runner');

class LocalBotRunnerFactory extends BotRunnerFactory {
  constructor({ createTranscriber, profileDir, authFile, headless, audioLimiter = true, botName = null }) {
    super();
    this.createTranscriber = createTranscriber;
    this.profileDir = profileDir;
    this.authFile = authFile;
    this.headless = headless;
    this.audioLimiter = audioLimiter;
    this.botName = botName;
  }

  create({ logger }) {
    return new LocalBotRunner({
      transcriber: this.createTranscriber({ logger: logger.child('stt') }),
      logger,
      botOptions: {
        profileDir: this.profileDir,
        headless: this.headless,
        audioLimiter: this.audioLimiter,
        botName: this.botName,
        authFile: this.authFile && fs.existsSync(this.authFile) ? this.authFile : null,
      },
    });
  }

  capacity() {
    return 1;
  }
}

module.exports = { LocalBotRunnerFactory };
