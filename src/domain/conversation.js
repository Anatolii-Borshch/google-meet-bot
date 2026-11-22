const Role = Object.freeze({ USER: 'user', ASSISTANT: 'assistant' });

function lastTurns(messages, maxTurns) {
  return maxTurns > 0 ? messages.slice(-maxTurns * 2) : [];
}

module.exports = { Role, lastTurns };
