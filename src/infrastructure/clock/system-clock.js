const { Clock } = require('../../application/ports/clock');

class SystemClock extends Clock {
  now() {
    return new Date();
  }
}

module.exports = { SystemClock };
