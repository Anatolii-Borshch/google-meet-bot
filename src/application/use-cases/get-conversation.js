const { isValidClientId } = require('../../domain/conversation');
const { AppError, ErrorCode } = require('../errors');

class GetConversation {
  constructor({ registry, conversations }) {
    this.registry = registry;
    this.conversations = conversations;
  }

  async execute({ clientId, sessionId = null }) {
    if (!isValidClientId(clientId)) throw new AppError(ErrorCode.INVALID_INPUT, 'missing client id');
    if (sessionId && !this.registry.get(sessionId)) throw new AppError(ErrorCode.NOT_FOUND, 'no such meeting');
    return this.conversations.history({ scope: sessionId || null, clientId });
  }
}

module.exports = { GetConversation };
