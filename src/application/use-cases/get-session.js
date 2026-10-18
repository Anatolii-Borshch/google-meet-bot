const { AppError, ErrorCode } = require('../errors');

class GetSession {
  constructor({ registry }) {
    this.registry = registry;
  }

  execute({ id }) {
    const session = this.registry.get(id);
    if (!session) throw new AppError(ErrorCode.NOT_FOUND, 'no such bot');
    return session;
  }
}

module.exports = { GetSession };
