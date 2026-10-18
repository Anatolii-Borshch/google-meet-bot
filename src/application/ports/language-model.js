const { notImplemented } = require('./not-implemented');

class LanguageModel {
  async *stream() {
    throw notImplemented('LanguageModel', 'stream');
  }
}

module.exports = { LanguageModel };
