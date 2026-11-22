const { notImplemented } = require('./not-implemented');

class UserRepository {
  async upsert() {
    throw notImplemented('UserRepository', 'upsert');
  }

  async get() {
    throw notImplemented('UserRepository', 'get');
  }
}

module.exports = { UserRepository };
