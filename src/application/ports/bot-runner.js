const { EventEmitter } = require('events');
const { notImplemented } = require('./not-implemented');

class BotRunner extends EventEmitter {
  async start() {
    throw notImplemented('BotRunner', 'start');
  }

  async stop() {
    throw notImplemented('BotRunner', 'stop');
  }
}

module.exports = { BotRunner };
