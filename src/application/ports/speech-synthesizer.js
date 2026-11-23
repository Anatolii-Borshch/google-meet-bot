const { notImplemented } = require('./not-implemented');

class SpeechSynthesizer {
  async synthesize() {
    throw notImplemented('SpeechSynthesizer', 'synthesize');
  }
}

module.exports = { SpeechSynthesizer };
