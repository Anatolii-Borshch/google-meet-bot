const { meetingCode, meetingUrl } = require('../../domain/meeting-code');
const { AppError, ErrorCode } = require('../errors');
const { SessionCoordinator } = require('../services/session-coordinator');

class StartAssistant {
  constructor({ registry, runnerFactory, meetings, clock, logger }) {
    this.registry = registry;
    this.runnerFactory = runnerFactory;
    this.meetings = meetings;
    this.clock = clock;
    this.logger = logger;
  }

  execute({ url, clientId = null }) {
    const code = meetingCode(url);
    if (!code) throw new AppError(ErrorCode.INVALID_INPUT, 'not a Google Meet URL');
    const existing = this.registry.findActiveByCode(code);
    if (existing) {
      this.logger.debug(`reusing active session ${existing.id} for ${code}`);
      return { session: existing, created: false, started: Promise.resolve() };
    }
    if (this.registry.active().length >= this.runnerFactory.capacity()) {
      this.logger.warn(`rejected ${code}: all bots busy`);
      throw new AppError(ErrorCode.BUSY, 'bot is busy in another meeting');
    }
    const logger = this.logger.child(code);
    const session = new SessionCoordinator({
      url: meetingUrl(code),
      runner: this.runnerFactory.create({ logger }),
      meetings: this.meetings,
      clock: this.clock,
      logger,
      addedBy: clientId,
    });
    this.registry.add(session);
    const started = session.start();
    started.catch(() => {});
    return { session, created: true, started };
  }
}

module.exports = { StartAssistant };
