function requesterFromClaims(claims) {
  return { userId: claims.sub, email: claims.email, organizerOf: claims.org || [] };
}

module.exports = { requesterFromClaims };
