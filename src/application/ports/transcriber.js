const { EventEmitter } = require('events');
const { notImplemented } = require('./not-implemented');

class Transcriber extends EventEmitter {
  async start() {
    throw notImplemented('Transcriber', 'start');
  }

  write() {
    throw notImplemented('Transcriber', 'write');
  }

  async stop() {
    throw notImplemented('Transcriber', 'stop');
  }
}

module.exports = { Transcriber };
