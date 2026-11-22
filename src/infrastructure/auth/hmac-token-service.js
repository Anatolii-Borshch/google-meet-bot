const crypto = require('crypto');
const { TokenService } = require('../../application/ports/token-service');

const HEADER = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');

class HmacTokenService extends TokenService {
  constructor({ secret, clock }) {
    super();
    this.ephemeral = !secret;
    this.secret = secret || crypto.randomBytes(32).toString('hex');
    this.clock = clock;
  }

  sign(body) {
    return crypto.createHmac('sha256', this.secret).update(body).digest('base64url');
  }

  nowSec() {
    return Math.floor(this.clock.now().getTime() / 1000);
  }

  issue(claims, ttlSec) {
    const iat = this.nowSec();
    const body = `${HEADER}.${Buffer.from(JSON.stringify({ ...claims, iat, exp: iat + ttlSec })).toString('base64url')}`;
    return `${body}.${this.sign(body)}`;
  }

  verify(token) {
    const parts = String(token).split('.');
    if (parts.length !== 3 || parts[0] !== HEADER) return null;
    const expected = Buffer.from(this.sign(`${parts[0]}.${parts[1]}`));
    const given = Buffer.from(parts[2]);
    if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return null;
    try {
      const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      return claims.exp > this.nowSec() ? claims : null;
    } catch {
      return null;
    }
  }
}

module.exports = { HmacTokenService };
