const { notImplemented } = require('./not-implemented');

class Clock {
  now() {
    throw notImplemented('Clock', 'now');
  }
}

module.exports = { Clock };
