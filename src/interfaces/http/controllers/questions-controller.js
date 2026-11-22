const { sendJson, readJson } = require('../respond');
const { openEventStream } = require('../sse');

const QUOTA_MESSAGE = 'The AI quota is used up right now. Please try again later.';
const FAILURE_MESSAGE = 'The assistant could not answer right now. Please try again.';

function createQuestionsController({ askQuestion, getConversation }) {
  return {
    ask: async (req, res, { requester }) => {
      const { question, sessionId = null } = await readJson(req);
      const events = await askQuestion.execute({ userId: requester.userId, sessionId, question });
      const stream = openEventStream(req, res);
      let closed = false;
      stream.onClose(() => (closed = true));
      try {
        for await (const event of events) {
          if (closed) break;
          stream.push(event.type, event);
        }
      } catch (err) {
        if (!closed) stream.push('error', { error: err.status === 429 ? QUOTA_MESSAGE : FAILURE_MESSAGE });
      }
      res.end();
    },
    history: async (req, res, { url, requester }) => {
      const messages = await getConversation.execute({ userId: requester.userId, sessionId: url.searchParams.get('sessionId') || null });
      sendJson(res, 200, messages);
    },
  };
}

module.exports = { createQuestionsController };
