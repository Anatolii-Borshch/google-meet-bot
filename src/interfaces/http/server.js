const http = require('http');
const { AppError } = require('../../application/errors');
const { sendJson, sendError } = require('./respond');

function clientIp(req) {
  return req.headers['cf-connecting-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;
}

function logApiRequest(logger, req, res, pathname, startedAt) {
  const status = res.statusCode;
  if (req.method === 'GET' && status < 400) return;
  const line = `${req.method} ${pathname} ${status} ${Date.now() - startedAt}ms from ${clientIp(req)}`;
  if (status >= 500) logger.error(line);
  else if (status >= 400) logger.warn(line);
  else logger.info(line);
}

function createHttpServer({ router, serveStatic, authenticateRequest, logger }) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;
    const startedAt = Date.now();
    try {
      if (serveStatic(pathname, res)) return;
      if (!pathname.startsWith('/api/')) return sendJson(res, 404, { error: 'not found' });
      res.on('finish', () => logApiRequest(logger, req, res, pathname, startedAt));
      const match = router.match(req.method, pathname);
      if (!match) return sendJson(res, 404, { error: 'not found' });
      if (match.notAllowed) return sendJson(res, 405, { error: 'method not allowed' });
      const auth = match.route.isPublic ? { claims: null, requester: null } : authenticateRequest(req, url, match.route);
      await match.route.handler(req, res, { params: match.params, url, ...auth });
    } catch (err) {
      if (!(err instanceof AppError)) logger.error(`${req.method} ${pathname} failed:`, err);
      if (res.headersSent) return res.end();
      sendError(res, err);
    }
  });
}

module.exports = { createHttpServer };
