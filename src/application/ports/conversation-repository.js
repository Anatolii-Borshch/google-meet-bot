const { notImplemented } = require('./not-implemented');

class ConversationRepository {
  async history() {
    throw notImplemented('ConversationRepository', 'history');
  }

  async append() {
    throw notImplemented('ConversationRepository', 'append');
  }
}

module.exports = { ConversationRepository };
