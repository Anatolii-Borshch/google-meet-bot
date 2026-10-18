const { notImplemented } = require('./not-implemented');

class Logger {
  debug() {
    throw notImplemented('Logger', 'debug');
  }

  info() {
    throw notImplemented('Logger', 'info');
  }

  warn() {
    throw notImplemented('Logger', 'warn');
  }

  error() {
    throw notImplemented('Logger', 'error');
  }

  child() {
    throw notImplemented('Logger', 'child');
  }
}

module.exports = { Logger };
