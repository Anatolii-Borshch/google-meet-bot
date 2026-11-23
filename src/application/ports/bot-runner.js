const { EventEmitter } = require('events');
const { notImplemented } = require('./not-implemented');

class BotRunner extends EventEmitter {
  async start() {
    throw notImplemented('BotRunner', 'start');
  }

  async stop() {
    throw notImplemented('BotRunner', 'stop');
  }

  async say() {
    throw notImplemented('BotRunner', 'say');
  }

  async stopSpeaking() {
    throw notImplemented('BotRunner', 'stopSpeaking');
  }

  async showImage() {
    throw notImplemented('BotRunner', 'showImage');
  }

  async clearImage() {
    throw notImplemented('BotRunner', 'clearImage');
  }

  async setMicrophone() {
    throw notImplemented('BotRunner', 'setMicrophone');
  }

  async setCamera() {
    throw notImplemented('BotRunner', 'setCamera');
  }
}

module.exports = { BotRunner };
