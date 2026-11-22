const { TokenPurpose } = require('./token-claims');

const STREAM_TOKEN_TTL_SEC = 60;

class IssueStreamToken {
  constructor({ tokens }) {
    this.tokens = tokens;
  }

  execute({ claims }) {
    const token = this.tokens.issue({ sub: claims.sub, email: claims.email, org: claims.org || [], typ: TokenPurpose.STREAM }, STREAM_TOKEN_TTL_SEC);
    return { token };
  }
}

module.exports = { IssueStreamToken };
