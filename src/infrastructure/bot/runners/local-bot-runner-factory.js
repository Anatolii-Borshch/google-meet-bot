const fs = require('fs');
const { BotRunnerFactory } = require('../../../application/ports/bot-runner-factory');
const { LocalBotRunner } = require('./local-bot-runner');

class LocalBotRunnerFactory extends BotRunnerFactory {
  constructor({ createTranscriber, profileDir, authFile, headless, audioLimiter = true }) {
    super();
    this.createTranscriber = createTranscriber;
    this.profileDir = profileDir;
    this.authFile = authFile;
    this.headless = headless;
    this.audioLimiter = audioLimiter;
  }

  create({ logger }) {
    return new LocalBotRunner({
      transcriber: this.createTranscriber(),
      logger,
      botOptions: {
        profileDir: this.profileDir,
        headless: this.headless,
        audioLimiter: this.audioLimiter,
        authFile: this.authFile && fs.existsSync(this.authFile) ? this.authFile : null,
        stream: { format: 's16le', sampleRate: 16000, channels: 1 },
      },
    });
  }

  capacity() {
    return 1;
  }
}

module.exports = { LocalBotRunnerFactory };
