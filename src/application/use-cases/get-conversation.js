const { isValidUserId } = require('../../domain/user');
const { AppError, ErrorCode } = require('../errors');

class GetConversation {
  constructor({ registry, conversations }) {
    this.registry = registry;
    this.conversations = conversations;
  }

  async execute({ userId, sessionId = null }) {
    if (!isValidUserId(userId)) throw new AppError(ErrorCode.UNAUTHENTICATED, 'sign in required');
    if (sessionId && !this.registry.get(sessionId)) throw new AppError(ErrorCode.NOT_FOUND, 'no such meeting');
    return this.conversations.history({ scope: sessionId || null, userId });
  }
}

module.exports = { GetConversation };
