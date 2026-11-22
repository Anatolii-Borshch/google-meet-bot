const { meetingCode } = require('../../../domain/meeting-code');
const { AppError, ErrorCode } = require('../../errors');
const { accessClaims } = require('./token-claims');

class VerifyOrganizer {
  constructor({ organizerVerifier, tokens, sessionTtlSec, logger }) {
    this.organizerVerifier = organizerVerifier;
    this.tokens = tokens;
    this.sessionTtlSec = sessionTtlSec;
    this.logger = logger;
  }

  async execute({ claims, authorizationCode, meetingUrl }) {
    const code = meetingCode(meetingUrl);
    if (!code) throw new AppError(ErrorCode.INVALID_INPUT, 'not a Google Meet URL');
    if (!authorizationCode) throw new AppError(ErrorCode.INVALID_INPUT, 'missing Google authorization');
    let result;
    try {
      result = await this.organizerVerifier.verify({ authorizationCode, meetingCode: code });
    } catch (err) {
      this.logger.warn(`organizer check failed for ${claims.email} in ${code}: ${err.message}`);
      throw new AppError(ErrorCode.UNAVAILABLE, 'Google could not confirm the meeting organizer right now');
    }
    if (result.userId && result.userId !== claims.sub) {
      this.logger.warn(`organizer check for ${claims.email} used another Google account`);
      throw new AppError(ErrorCode.FORBIDDEN, 'authorize with the same Google account you signed in with');
    }
    const others = (claims.org || []).filter((c) => c !== code);
    const organizerOf = result.isOrganizer ? [...others, code] : others;
    this.logger.info(`${claims.email} is ${result.isOrganizer ? '' : 'not '}the organizer of ${code}`);
    return { isOrganizer: result.isOrganizer, token: this.tokens.issue(accessClaims(claims, organizerOf), this.sessionTtlSec) };
  }
}

module.exports = { VerifyOrganizer };
