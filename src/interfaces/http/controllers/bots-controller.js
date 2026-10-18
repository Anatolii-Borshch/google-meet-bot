const { sendJson, readJson } = require('../respond');
const { openEventStream } = require('../sse');
const { requesterOf } = require('../client-id');

function streamSession(req, res, session, requester, logger) {
  const stream = openEventStream(req, res);
  stream.push('snapshot', session.viewFor(requester));
  const handlers = {
    status: (status) => stream.push('status', { status, endReason: session.endReason }),
    utterance: (u, index) => stream.push('utterance', { index, ...u }),
    interim: (text) => stream.push('interim', { text }),
    participant: (name) => stream.push('participant', { name }),
    speaking: (names) => stream.push('speaking', { names }),
  };
  for (const [event, handler] of Object.entries(handlers)) session.on(event, handler);
  const viewers = () => session.listenerCount('status');
  logger.info(`panel connected to ${session.id} (${viewers()} viewing)`);
  stream.onClose(() => {
    for (const [event, handler] of Object.entries(handlers)) session.off(event, handler);
    logger.info(`panel disconnected from ${session.id} (${viewers()} viewing)`);
  });
}

function createBotsController({ startAssistant, stopAssistant, getSession, listSessions, logger }) {
  return {
    list: (req, res, params, url) => {
      const requester = requesterOf(req, url);
      sendJson(res, 200, listSessions.execute().map((s) => s.viewFor(requester)));
    },
    start: async (req, res, params, url) => {
      const requester = requesterOf(req, url);
      const { url: meetUrl = '' } = await readJson(req);
      const { session, created } = startAssistant.execute({ url: meetUrl, clientId: requester.clientId });
      sendJson(res, created ? 201 : 200, session.viewFor(requester));
    },
    get: (req, res, { id }, url) => sendJson(res, 200, getSession.execute({ id }).viewFor(requesterOf(req, url))),
    stop: (req, res, { id }, url) => {
      const requester = requesterOf(req, url);
      sendJson(res, 202, stopAssistant.execute({ id, reason: 'stopped from panel', requester }).viewFor(requester));
    },
    events: (req, res, { id }, url) => streamSession(req, res, getSession.execute({ id }), requesterOf(req, url), logger),
  };
}

module.exports = { createBotsController };
