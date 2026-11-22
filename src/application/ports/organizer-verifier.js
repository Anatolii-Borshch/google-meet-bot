const { notImplemented } = require('./not-implemented');

class OrganizerVerifier {
  async verify() {
    throw notImplemented('OrganizerVerifier', 'verify');
  }

  scopes() {
    throw notImplemented('OrganizerVerifier', 'scopes');
  }
}

module.exports = { OrganizerVerifier };
