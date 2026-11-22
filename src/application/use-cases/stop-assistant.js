const { AppError, ErrorCode } = require('../errors');

class StopAssistant {
  constructor({ registry }) {
    this.registry = registry;
  }

  execute({ id, reason, requester = null }) {
    const session = this.registry.get(id);
    if (!session) throw new AppError(ErrorCode.NOT_FOUND, 'no such bot');
    if (!session.canBeStoppedBy(requester)) throw new AppError(ErrorCode.FORBIDDEN, 'only the meeting organizer can remove the assistant');
    session.stop(reason);
    return session;
  }
}

module.exports = { StopAssistant };
