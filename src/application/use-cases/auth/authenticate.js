const { AppError, ErrorCode } = require('../../errors');
const { TokenPurpose } = require('./token-claims');

class Authenticate {
  constructor({ tokens }) {
    this.tokens = tokens;
  }

  execute({ token, purpose = TokenPurpose.ACCESS }) {
    const claims = token ? this.tokens.verify(token) : null;
    if (!claims || claims.typ !== purpose) throw new AppError(ErrorCode.UNAUTHENTICATED, 'sign in required');
    return claims;
  }
}

module.exports = { Authenticate };
