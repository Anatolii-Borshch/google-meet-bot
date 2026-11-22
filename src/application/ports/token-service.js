const { notImplemented } = require('./not-implemented');

class TokenService {
  issue() {
    throw notImplemented('TokenService', 'issue');
  }

  verify() {
    throw notImplemented('TokenService', 'verify');
  }
}

module.exports = { TokenService };
