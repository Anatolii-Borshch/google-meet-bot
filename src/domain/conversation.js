const Role = Object.freeze({ USER: 'user', ASSISTANT: 'assistant' });

const CLIENT_ID = /^[A-Za-z0-9_-]{8,64}$/;

function isValidClientId(id) {
  return typeof id === 'string' && CLIENT_ID.test(id);
}

function lastTurns(messages, maxTurns) {
  return maxTurns > 0 ? messages.slice(-maxTurns * 2) : [];
}

module.exports = { Role, isValidClientId, lastTurns };
