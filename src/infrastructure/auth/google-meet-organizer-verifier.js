const { OrganizerVerifier } = require('../../application/ports/organizer-verifier');

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SPACES_URL = 'https://meet.googleapis.com/v2/spaces/';
const SCOPES = ['openid', 'https://www.googleapis.com/auth/meetings.space.readonly'];

const subjectOf = (idToken) => {
  try {
    return JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8')).sub || null;
  } catch {
    return null;
  }
};

class GoogleMeetOrganizerVerifier extends OrganizerVerifier {
  constructor({ clientId, clientSecret, logger, fetchImpl = fetch }) {
    super();
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.logger = logger;
    this.fetch = fetchImpl;
  }

  scopes() {
    return SCOPES;
  }

  async exchange(authorizationCode) {
    if (!this.clientId || !this.clientSecret) throw new Error('GOOGLE_OAUTH_CLIENT_ID / GOOGLE_OAUTH_CLIENT_SECRET are not configured');
    const res = await this.fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: authorizationCode,
        client_id: this.clientId,
        client_secret: this.clientSecret,
        redirect_uri: 'postmessage',
        grant_type: 'authorization_code',
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.access_token) throw new Error(`code exchange failed (${res.status} ${body.error || ''})`.trim());
    return body;
  }

  async verify({ authorizationCode, meetingCode }) {
    const { access_token: accessToken, id_token: idToken } = await this.exchange(authorizationCode);
    const userId = subjectOf(idToken);
    const res = await this.fetch(SPACES_URL + encodeURIComponent(meetingCode), { headers: { Authorization: `Bearer ${accessToken}` } });
    if (res.status === 403 || res.status === 404) {
      this.logger.info(`meet space ${meetingCode}: ${res.status}`);
      return { userId, isOrganizer: false };
    }
    if (!res.ok) throw new Error(`Meet API ${res.status}`);
    const space = await res.json();
    this.logger.info(`meet space ${meetingCode}: fields [${Object.keys(space).join(', ')}]`);
    return { userId, isOrganizer: Boolean(space.config) };
  }
}

module.exports = { GoogleMeetOrganizerVerifier };
