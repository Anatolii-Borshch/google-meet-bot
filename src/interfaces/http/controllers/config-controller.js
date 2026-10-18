const { sendJson } = require('../respond');

function createConfigController({ cloudProjectNumber }) {
  return {
    get: (req, res) => sendJson(res, 200, { cloudProjectNumber }),
  };
}

module.exports = { createConfigController };
