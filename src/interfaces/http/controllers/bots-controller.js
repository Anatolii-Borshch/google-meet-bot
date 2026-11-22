const { sendJson, readJson } = require('../respond');
const { openEventStream } = require('../sse');
const { presentSession } = require('../presenters/session-presenter');

function streamSession(req, res, session, requester, logger) {
  const stream = openEventStream(req, res);
  stream.push('snapshot', presentSession(session, requester));
  const handlers = {
    status: (status) => stream.push('status', { status, endReason: session.endReason }),
    utterance: (u, index) => stream.push('utterance', { index, ...u }),
    interim: (text) => stream.push('interim', { text }),
    participant: (name) => stream.push('participant', { name }),
    speaking: (names) => stream.push('speaking', { names }),
  };
  for (const [event, handler] of Object.entries(handlers)) session.on(event, handler);
  const viewers = () => session.listenerCount('status');
  logger.info(`${requester.email} connected to ${session.id} (${viewers()} viewing)`);
  stream.onClose(() => {
    for (const [event, handler] of Object.entries(handlers)) session.off(event, handler);
    logger.info(`${requester.email} disconnected from ${session.id} (${viewers()} viewing)`);
  });
}

function createBotsController({ startAssistant, stopAssistant, getSession, listSessions, logger }) {
  return {
    list: (req, res, { requester }) => sendJson(res, 200, listSessions.execute().map((s) => presentSession(s, requester))),
    start: async (req, res, { requester }) => {
      const { url = '' } = await readJson(req);
      const { session, created } = startAssistant.execute({ url, userId: requester.userId });
      sendJson(res, created ? 201 : 200, presentSession(session, requester));
    },
    get: (req, res, { params, requester }) => sendJson(res, 200, presentSession(getSession.execute({ id: params.id }), requester)),
    stop: (req, res, { params, requester }) => {
      const session = stopAssistant.execute({ id: params.id, reason: `removed by ${requester.email}`, requester });
      sendJson(res, 202, presentSession(session, requester));
    },
    events: (req, res, { params, requester }) => streamSession(req, res, getSession.execute({ id: params.id }), requester, logger),
  };
}

module.exports = { createBotsController };
