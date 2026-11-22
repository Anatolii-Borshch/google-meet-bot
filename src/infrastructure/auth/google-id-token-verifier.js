const crypto = require('crypto');
const { IdentityVerifier } = require('../../application/ports/identity-verifier');

const CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
const CLOCK_SKEW_SEC = 60;

const decode = (part) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

class GoogleIdTokenVerifier extends IdentityVerifier {
  constructor({ clientId, fetchImpl = fetch }) {
    super();
    this.clientId = clientId;
    this.fetch = fetchImpl;
    this.keys = new Map();
    this.keysExpireAt = 0;
  }

  async refreshKeys() {
    const res = await this.fetch(CERTS_URL);
    if (!res.ok) throw new Error(`Google certificates unavailable (${res.status})`);
    const { keys } = await res.json();
    const maxAge = Number((res.headers.get('cache-control') || '').match(/max-age=(\d+)/)?.[1]) || 3600;
    this.keys = new Map(keys.map((jwk) => [jwk.kid, crypto.createPublicKey({ key: jwk, format: 'jwk' })]));
    this.keysExpireAt = Date.now() + maxAge * 1000;
  }

  async publicKey(kid) {
    if (Date.now() >= this.keysExpireAt || !this.keys.has(kid)) await this.refreshKeys();
    const key = this.keys.get(kid);
    if (!key) throw new Error('unknown signing key');
    return key;
  }

  async verify(credential) {
    if (!this.clientId) throw new Error('GOOGLE_OAUTH_CLIENT_ID is not configured');
    const parts = String(credential).split('.');
    if (parts.length !== 3) throw new Error('malformed ID token');
    const header = decode(parts[0]);
    const payload = decode(parts[1]);
    if (header.alg !== 'RS256') throw new Error(`unexpected algorithm ${header.alg}`);
    const signed = Buffer.from(`${parts[0]}.${parts[1]}`);
    if (!crypto.verify('RSA-SHA256', signed, await this.publicKey(header.kid), Buffer.from(parts[2], 'base64url'))) {
      throw new Error('invalid signature');
    }
    if (!ISSUERS.includes(payload.iss)) throw new Error('unexpected issuer');
    if (payload.aud !== this.clientId) throw new Error('token was issued for another client');
    if (payload.exp + CLOCK_SKEW_SEC < Date.now() / 1000) throw new Error('token expired');
    return {
      id: payload.sub,
      email: payload.email,
      emailVerified: payload.email_verified === true || payload.email_verified === 'true',
      name: payload.name || payload.email,
      picture: payload.picture || null,
    };
  }
}

module.exports = { GoogleIdTokenVerifier };
