const { sendJson } = require('../respond');

function createConfigController({ cloudProjectNumber, googleClientId, organizerScopes }) {
  return {
    get: (req, res) => sendJson(res, 200, { cloudProjectNumber, googleClientId, organizerScopes }),
  };
}

module.exports = { createConfigController };
