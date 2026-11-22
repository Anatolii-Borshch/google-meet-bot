const TokenPurpose = Object.freeze({ ACCESS: 'access', STREAM: 'stream' });

function accessClaims({ sub, email, name, picture }, organizerOf = []) {
  return { sub, email, name, picture, org: organizerOf, typ: TokenPurpose.ACCESS };
}

module.exports = { TokenPurpose, accessClaims };
