import { getToken, setToken } from './session-token.js';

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
    const headers = { 'Content-Type': 'application/json' };
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(path, { ...options, headers });
    if (res.status === 401) {
      onUnauthorized();
      throw new Error('Please sign in again');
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

  const post = (path, body) => request(path, { method: 'POST', body: JSON.stringify(body || {}) });
  const sessionQuery = (sessionId) => (sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : '');

  return {
    config: () => request('/api/config'),
    signIn: async (credential) => {
      const { token, user } = await post('/api/auth/google', { credential });
      setToken(token);
      return user;
    },
    verifyOrganizer: async (code, meetingUrl) => {
      const { token, isOrganizer } = await post('/api/auth/organizer', { code, meetingUrl });
      setToken(token);
      return isOrganizer;
    },
    signOut: () => setToken(null),
    listBots: () => request('/api/bots'),
    getBot: (id) => request(`/api/bots/${id}`),
    startBot: (url) => post('/api/bots', { url }),
    stopBot: (id) => request(`/api/bots/${id}`, { method: 'DELETE' }),
    conversation: (sessionId) => request(`/api/conversation${sessionQuery(sessionId)}`),
    ask,
    eventsUrl: async (id) => {
      const { token } = await post('/api/auth/stream-token');
      return `/api/bots/${id}/events?token=${encodeURIComponent(token)}`;
    },
  };
}
