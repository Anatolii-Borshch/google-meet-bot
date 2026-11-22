const { AppError, ErrorCode } = require('../../../application/errors');
const { TokenPurpose } = require('../../../application/use-cases/auth/token-claims');
const { requesterFromClaims } = require('../requester');

function createAuthenticator({ authenticate }) {
  return (req, url, route) => {
    const bearer = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const streamToken = route.acceptsStreamToken ? url.searchParams.get('token') : null;
    let claims;
    if (bearer) claims = authenticate.execute({ token: bearer, purpose: TokenPurpose.ACCESS });
    else if (streamToken) claims = authenticate.execute({ token: streamToken, purpose: TokenPurpose.STREAM });
    else throw new AppError(ErrorCode.UNAUTHENTICATED, 'sign in required');
    return { claims, requester: requesterFromClaims(claims) };
  };
}

module.exports = { createAuthenticator };
