const { isEmailAllowed } = require('../../../domain/user');
const { AppError, ErrorCode } = require('../../errors');
const { accessClaims } = require('./token-claims');

class SignIn {
  constructor({ identityVerifier, users, tokens, allowlist, sessionTtlSec, logger }) {
    this.identityVerifier = identityVerifier;
    this.users = users;
    this.tokens = tokens;
    this.allowlist = allowlist;
    this.sessionTtlSec = sessionTtlSec;
    this.logger = logger;
  }

  async execute({ credential }) {
    if (!credential) throw new AppError(ErrorCode.INVALID_INPUT, 'missing Google credential');
    let identity;
    try {
      identity = await this.identityVerifier.verify(credential);
    } catch (err) {
      this.logger.warn(`sign-in rejected: ${err.message}`);
      throw new AppError(ErrorCode.UNAUTHENTICATED, 'Google sign-in could not be verified');
    }
    if (!identity.emailVerified) throw new AppError(ErrorCode.UNAUTHENTICATED, 'the Google account email is not verified');
    if (!isEmailAllowed(identity.email, this.allowlist)) {
      this.logger.warn(`sign-in denied for ${identity.email}`);
      throw new AppError(ErrorCode.FORBIDDEN, 'this Google account is not allowed to use the assistant');
    }
    const user = { id: identity.id, email: identity.email, name: identity.name, picture: identity.picture };
    await this.users.upsert(user);
    this.logger.info(`signed in ${user.email}`);
    const token = this.tokens.issue(accessClaims({ sub: user.id, ...user }), this.sessionTtlSec);
    return { token, user };
  }
}

module.exports = { SignIn };
