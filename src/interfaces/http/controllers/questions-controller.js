const { sendJson, readJson } = require('../respond');
const { openEventStream } = require('../sse');
const { clientIdOf } = require('../client-id');

function createQuestionsController({ askQuestion, getConversation }) {
  return {
    ask: async (req, res, params, url) => {
      const { question, sessionId = null } = await readJson(req);
      const events = await askQuestion.execute({ clientId: clientIdOf(req, url), sessionId, question });
      const stream = openEventStream(req, res);
      let closed = false;
      stream.onClose(() => (closed = true));
      try {
        for await (const event of events) {
          if (closed) break;
          stream.push(event.type, event);
        }
      } catch (err) {
        const message = err.status === 429 ? 'The AI quota is used up right now. Please try again later.' : 'The assistant could not answer right now. Please try again.';
        if (!closed) stream.push('error', { error: message });
      }
      res.end();
    },
    history: async (req, res, params, url) => {
      const messages = await getConversation.execute({ clientId: clientIdOf(req, url), sessionId: url.searchParams.get('sessionId') || null });
      sendJson(res, 200, messages);
    },
  };
}

module.exports = { createQuestionsController };
