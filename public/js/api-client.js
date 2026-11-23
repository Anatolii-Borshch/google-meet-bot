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

const PPTX_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

function slideContentType(file) {
  if (/\.pptx$/i.test(file.name)) return PPTX_TYPE;
  if (/\.pdf$/i.test(file.name)) return 'application/pdf';
  return file.type || 'application/octet-stream';
}

export function createApiClient({ onUnauthorized }) {
  async function send(path, { contentType = 'application/json', ...options } = {}) {
    const headers = { 'Content-Type': contentType };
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
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const error = new Error(body.error || res.statusText);
      error.status = res.status;
      throw error;
    }
    return body;
  }

  const lecturePath = (id, action = '') => `/api/lectures/${encodeURIComponent(id)}${action ? `/${action}` : ''}`;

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
    sessionLecture: (sessionId) => request(`/api/sessions/${encodeURIComponent(sessionId)}/lecture`),
    createLecture: (sessionId, { plan, text, language }) => post(`/api/sessions/${encodeURIComponent(sessionId)}/lecture`, { plan, text, language }),
    getLecture: (id) => request(lecturePath(id)),
    uploadSlides: (id, file) => request(lecturePath(id, 'slides'), { method: 'PUT', body: file, contentType: slideContentType(file) }),
    saveScript: (id, script) => request(lecturePath(id, 'script'), { method: 'PUT', body: JSON.stringify({ script }) }),
    lectureAction: (id, action, body) => post(lecturePath(id, action), body),
    lectureEventsUrl: async (id) => {
      const { token } = await post('/api/auth/stream-token');
      return `${lecturePath(id, 'events')}?token=${encodeURIComponent(token)}`;
    },
  };
}
