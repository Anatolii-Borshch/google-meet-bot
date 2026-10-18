const { AppError, ErrorCode } = require('../../application/errors');

const STATUS_BY_CODE = {
  [ErrorCode.INVALID_INPUT]: 400,
  [ErrorCode.NOT_FOUND]: 404,
  [ErrorCode.FORBIDDEN]: 403,
  [ErrorCode.BUSY]: 409,
};

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function sendError(res, err) {
  const status = err instanceof AppError ? STATUS_BY_CODE[err.code] || 400 : 500;
  sendJson(res, status, { error: err.message });
}

function readJson(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => (data += c));
    req.on('end', () => {
      try {
        resolve(JSON.parse(data || '{}'));
      } catch {
        resolve({});
      }
    });
  });
}

module.exports = { sendJson, sendError, readJson };
