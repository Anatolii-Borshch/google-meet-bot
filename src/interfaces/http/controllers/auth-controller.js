const { sendJson, readJson } = require('../respond');
const { presentUser } = require('../presenters/user-presenter');

function createAuthController({ signIn, verifyOrganizer, issueStreamToken }) {
  return {
    signIn: async (req, res) => {
      const { credential } = await readJson(req);
      const { token, user } = await signIn.execute({ credential });
      sendJson(res, 200, { token, user: presentUser(user, []) });
    },
    me: (req, res, { claims }) => sendJson(res, 200, { user: presentUser({ id: claims.sub, ...claims }, claims.org || []) }),
    verifyOrganizer: async (req, res, { claims }) => {
      const { code, meetingUrl } = await readJson(req);
      const { token, isOrganizer } = await verifyOrganizer.execute({ claims, authorizationCode: code, meetingUrl });
      sendJson(res, 200, { token, isOrganizer });
    },
    streamToken: (req, res, { claims }) => sendJson(res, 200, issueStreamToken.execute({ claims })),
  };
}

module.exports = { createAuthController };
