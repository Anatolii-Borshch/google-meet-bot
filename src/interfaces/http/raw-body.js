const { AppError, ErrorCode } = require('../../application/errors');

const SLIDE_TYPES = Object.freeze({
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/octet-stream': null,
});
const JSON_LIMIT_BYTES = 2 * 1024 * 1024;

function contentTypeOf(req) {
  return String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
}

function slideTypeOf(req) {
  const contentType = contentTypeOf(req);
  if (!Object.prototype.hasOwnProperty.call(SLIDE_TYPES, contentType)) {
    throw new AppError(ErrorCode.UNSUPPORTED, 'send the slides as application/pdf or the PowerPoint (.pptx) type');
  }
  return SLIDE_TYPES[contentType];
}

function tooLarge(maxBytes, res) {
  if (res && !res.headersSent) res.setHeader('Connection', 'close');
  const size = maxBytes >= 1048576 ? `${Math.floor(maxBytes / 1048576)} MB` : `${Math.floor(maxBytes / 1024)} KB`;
  return new AppError(ErrorCode.TOO_LARGE, `the request body is larger than ${size}`);
}

function readRawBody(req, { maxBytes, res = null }) {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > maxBytes) return Promise.reject(tooLarge(maxBytes, res));
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let failed = false;
    req.on('data', (chunk) => {
      if (failed) return;
      size += chunk.length;
      if (size > maxBytes) {
        failed = true;
        chunks.length = 0;
        reject(tooLarge(maxBytes, res));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!failed) resolve(Buffer.concat(chunks, size));
    });
    req.on('error', (err) => {
      if (failed) return;
      failed = true;
      reject(new AppError(ErrorCode.INVALID_INPUT, `upload failed: ${err.message}`));
    });
  });
}

async function readJsonBody(req, { maxBytes = JSON_LIMIT_BYTES, res = null } = {}) {
  const body = await readRawBody(req, { maxBytes, res });
  if (!body.length) return {};
  let value;
  try {
    value = JSON.parse(body.toString('utf8'));
  } catch {
    throw new AppError(ErrorCode.INVALID_INPUT, 'the request body is not valid JSON');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppError(ErrorCode.INVALID_INPUT, 'the request body must be a JSON object');
  return value;
}

module.exports = { readRawBody, readJsonBody, slideTypeOf, SLIDE_TYPES, JSON_LIMIT_BYTES };
