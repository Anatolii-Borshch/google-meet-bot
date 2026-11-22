const { notImplemented } = require('./not-implemented');

class IdentityVerifier {
  async verify() {
    throw notImplemented('IdentityVerifier', 'verify');
  }
}

module.exports = { IdentityVerifier };
