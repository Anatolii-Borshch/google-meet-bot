const { notImplemented } = require('./not-implemented');

class BotAccount {
  async signIn() {
    throw notImplemented('BotAccount', 'signIn');
  }
}

module.exports = { BotAccount };
