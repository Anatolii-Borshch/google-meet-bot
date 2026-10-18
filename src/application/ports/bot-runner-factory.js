const { notImplemented } = require('./not-implemented');

class BotRunnerFactory {
  create() {
    throw notImplemented('BotRunnerFactory', 'create');
  }

  capacity() {
    throw notImplemented('BotRunnerFactory', 'capacity');
  }
}

module.exports = { BotRunnerFactory };
