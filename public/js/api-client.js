import { getClientId } from './client-id.js';

const TOKEN_KEY = 'token';

function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function setToken(value) {
  try {
    localStorage.setItem(TOKEN_KEY, value);
  } catch {}
}

function headers() {
  return { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}`, 'X-Client-Id': getClientId() };
}

function parseEvent(block) {
  let type = 'message';
  const data = [];
  for (const line of block.split('\n')) {
    if (line.startsWith('event:')) type = line.slice(6).trim();
    else if (line.startsWith('data:')) data.push(line.slice(5).trim());
  }
  return data.length ? { type, data: JSON.parse(data.join('\n')) } : null;
}

export function createApiClient({ onUnauthorized }) {
  async function send(path, options = {}) {
    const res = await fetch(path, { ...options, headers: headers() });
    if (res.status === 401) {
      onUnauthorized();
      throw new Error('API token required');
    }
    return res;
  }

  async function request(path, options) {
    const res = await send(path, options);
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || res.statusText);
    return body;
  }

  async function ask(question, sessionId, handlers) {
    const res = await send('/api/questions', { method: 'POST', body: JSON.stringify({ question, sessionId }) });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || res.statusText);
    }
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      let end;
      while ((end = buffer.indexOf('\n\n')) !== -1) {
        const event = parseEvent(buffer.slice(0, end));
        buffer = buffer.slice(end + 2);
        if (event) handlers[event.type]?.(event.data);
      }
    }
  }

  const sessionQuery = (sessionId) => (sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : '');

  return {
    setToken,
    config: () => request('/api/config'),
    listBots: () => request('/api/bots'),
    startBot: (url) => request('/api/bots', { method: 'POST', body: JSON.stringify({ url }) }),
    stopBot: (id) => request(`/api/bots/${id}`, { method: 'DELETE' }),
    conversation: (sessionId) => request(`/api/conversation${sessionQuery(sessionId)}`),
    ask,
    eventsUrl: (id) => `/api/bots/${id}/events?token=${encodeURIComponent(getToken())}&client=${encodeURIComponent(getClientId())}`,
  };
}
