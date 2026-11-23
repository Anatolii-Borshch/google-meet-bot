const { test } = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { createHttpServer } = require('../../../src/interfaces/http/server');
const { buildRouter } = require('../../../src/interfaces/http/routes');
const { createLectureController } = require('../../../src/interfaces/http/controllers/lecture-controller');
const { presentLecture, presentPrepareStep } = require('../../../src/interfaces/http/presenters/lecture-presenter');
const { AppError, ErrorCode } = require('../../../src/application/errors');
const { lectureSetup, readyLecture, ORGANIZER, GUEST } = require('../../support/lecture-setup');
const { FakeLiveSession } = require('../../support/fake-session');
const { FakeLogger } = require('../../support/fakes');
const { readFixture, readText } = require('../../support/fixtures');

const PPTX = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const USERS = { organizer: ORGANIZER, guest: GUEST };
const unused = new Proxy({}, { get: () => () => {} });

async function startServer({ maxUploadBytes = 1024 * 1024 } = {}) {
  const session = new FakeLiveSession();
  const setup = lectureSetup({ sessions: [session] });
  const logger = new FakeLogger();
  const lectures = createLectureController({ useCases: setup.useCases, events: setup.events, maxUploadBytes, logger });
  const router = buildRouter({ auth: unused, bots: unused, questions: unused, config: unused, lectures });
  const authenticateRequest = (req, url) => {
    const who = (req.headers.authorization || '').replace(/^Bearer /, '') || url.searchParams.get('token');
    if (!USERS[who]) throw new AppError(ErrorCode.UNAUTHENTICATED, 'sign in required');
    return { claims: {}, requester: USERS[who] };
  };
  const server = createHttpServer({ router, serveStatic: () => false, authenticateRequest, logger });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { as = 'organizer', json, body, type } = {}) => {
    const headers = as ? { Authorization: `Bearer ${as}` } : {};
    if (json !== undefined) headers['Content-Type'] = 'application/json';
    if (type) headers['Content-Type'] = type;
    const res = await fetch(base + path, { method, headers, body: json !== undefined ? JSON.stringify(json) : body });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  return { server, base, call, setup, session, close: () => new Promise((r) => server.close(r)) };
}

function openStream(base, path) {
  const events = [];
  let req;
  const ready = new Promise((resolve, reject) => {
    req = http.get(base + path, (res) => {
      let buffer = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        buffer += chunk;
        let end;
        while ((end = buffer.indexOf('\n\n')) !== -1) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const type = /^event: (.+)$/m.exec(block)?.[1];
          const data = /^data: (.+)$/m.exec(block)?.[1];
          if (type) events.push({ type, data: JSON.parse(data) });
        }
      });
      resolve();
    });
    req.on('error', reject);
  });
  return { events, ready, close: () => req.destroy() };
}

async function until(condition) {
  for (let i = 0; i < 100; i++) {
    if (condition()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('timed out');
}

test('presenter hides plan, text, script and errors from non-organizers', async () => {
  const setup = lectureSetup();
  const lecture = await readyLecture(setup);
  const full = presentLecture(lecture, true);
  const guest = presentLecture(lecture, false);
  assert.strictEqual(full.canControl, true);
  assert.strictEqual(full.script.segments.length, 6);
  assert.strictEqual(full.timeline.marks.length, 6);
  assert.ok(full.plan.length > 0 && full.text.length > 0);
  assert.deepStrictEqual(guest.progress, { slide: 1, slideCount: 6, segment: 0, sentence: 0 });
  for (const key of ['plan', 'text', 'script', 'error', 'warning', 'timeline']) assert.ok(!(key in guest), key);
  assert.deepStrictEqual(presentPrepareStep({ step: 'convert', state: 'failed', error: 'C:\\secret path' }, false), { step: 'convert', state: 'failed' });
});

test('organizer flow over HTTP: create, upload, prepare, start, pause, goto, stop', async () => {
  const { call, close, session } = await startServer();
  try {
    const created = await call('POST', `/api/sessions/${session.id}/lecture`, { json: { plan: readText('plan-uk.txt'), text: readText('lecture-uk.txt'), language: 'uk' } });
    assert.strictEqual(created.status, 201);
    const id = created.body.id;
    assert.strictEqual(created.body.canControl, true);

    assert.strictEqual((await call('PUT', `/api/lectures/${id}/slides`, { type: 'text/plain', body: 'x' })).status, 415);
    const wrong = await call('PUT', `/api/lectures/${id}/slides`, { type: PPTX, body: readFixture('slides-uk.pdf') });
    assert.strictEqual(wrong.status, 415);
    const uploaded = await call('PUT', `/api/lectures/${id}/slides`, { type: 'application/pdf', body: readFixture('slides-uk.pdf') });
    assert.strictEqual(uploaded.status, 200);
    assert.strictEqual(uploaded.body.sourceType, 'pdf');

    const prepared = await call('POST', `/api/lectures/${id}/prepare`);
    assert.strictEqual(prepared.status, 202);
    let view;
    for (let i = 0; i < 50 && (!view || view.status !== 'ready'); i++) view = (await call('GET', `/api/lectures/${id}`)).body;
    assert.strictEqual(view.status, 'ready');
    assert.strictEqual(view.script.segments.length, 6);

    const edited = await call('PUT', `/api/lectures/${id}/script`, { json: { script: view.script } });
    assert.strictEqual(edited.status, 200);
    assert.strictEqual((await call('PUT', `/api/lectures/${id}/script`, { json: { script: { segments: [] } } })).status, 400);

    const started = await call('POST', `/api/lectures/${id}/start`, { json: { sessionId: session.id } });
    assert.strictEqual(started.status, 200);
    assert.strictEqual(started.body.status, 'playing');
    assert.strictEqual((await call('POST', `/api/lectures/${id}/start`, { json: { sessionId: session.id } })).status, 409);
    assert.strictEqual((await call('POST', `/api/sessions/${session.id}/lecture`, { json: { text: 'another', language: 'uk' } })).status, 409);
    assert.strictEqual((await call('POST', `/api/lectures/${id}/goto`, { type: 'application/json', body: 'null' })).status, 400);
    assert.strictEqual((await call('POST', `/api/lectures/${id}/pause`)).body.pause.reason, 'organizer');
    assert.strictEqual((await call('POST', `/api/lectures/${id}/goto`, { json: { slide: 3 } })).body.progress.slide, 3);
    assert.strictEqual((await call('POST', `/api/lectures/${id}/goto`, { json: { direction: 'sideways' } })).status, 400);
    assert.strictEqual((await call('POST', `/api/lectures/${id}/resume`)).body.status, 'playing');
    assert.strictEqual((await call('POST', `/api/lectures/${id}/stop`)).body.status, 'stopped');
    assert.strictEqual((await call('GET', `/api/sessions/${session.id}/lecture`)).body.id, id);
  } finally {
    await close();
  }
});

test('non-organizers get 403 on every control but can read progress; anonymous gets 401', async () => {
  const { call, close, setup, session } = await startServer();
  try {
    const lecture = await readyLecture(setup);
    const id = lecture.id;
    assert.strictEqual((await call('POST', `/api/sessions/${session.id}/lecture`, { as: 'guest', json: { text: 't', language: 'uk' } })).status, 403);
    assert.strictEqual((await call('PUT', `/api/lectures/${id}/slides`, { as: 'guest', type: 'application/pdf', body: readFixture('slides-uk.pdf') })).status, 403);
    assert.strictEqual((await call('PUT', `/api/lectures/${id}/script`, { as: 'guest', json: { script: lecture.script.toJSON() } })).status, 403);
    for (const action of ['prepare', 'start', 'pause', 'resume', 'stop', 'goto']) {
      const res = await call('POST', `/api/lectures/${id}/${action}`, { as: 'guest', json: { slide: 2, sessionId: session.id } });
      assert.strictEqual(res.status, 403, action);
    }
    const view = await call('GET', `/api/sessions/${session.id}/lecture`, { as: 'guest' });
    assert.strictEqual(view.status, 200);
    assert.strictEqual(view.body.canControl, false);
    assert.strictEqual(view.body.script, undefined);
    assert.strictEqual((await call('GET', `/api/lectures/${id}`, { as: null })).status, 401);
    assert.strictEqual((await call('GET', '/api/lectures/lecture-none', { as: 'guest' })).status, 404);
  } finally {
    await close();
  }
});

test('uploads over the size limit get 413', async () => {
  const { call, close, setup } = await startServer({ maxUploadBytes: 1000 });
  try {
    const lecture = await setup.useCases.createLecture.execute({ sessionId: 'session-1', text: 'text', language: 'uk', requester: ORGANIZER });
    const res = await call('PUT', `/api/lectures/${lecture.id}/slides`, { type: 'application/pdf', body: readFixture('slides-uk.pdf') });
    assert.strictEqual(res.status, 413);
  } finally {
    await close();
  }
});

test('SSE sends a snapshot, then status, progress and interrupted events', async () => {
  const { base, call, close, setup, session } = await startServer();
  const lecture = await readyLecture(setup);
  const guest = openStream(base, `/api/lectures/${lecture.id}/events?token=guest`);
  const organizer = openStream(base, `/api/lectures/${lecture.id}/events?token=organizer`);
  try {
    await guest.ready;
    await organizer.ready;
    await until(() => guest.events.length >= 1 && organizer.events.length >= 1);
    assert.strictEqual(guest.events[0].type, 'snapshot');
    assert.strictEqual(guest.events[0].data.status, 'ready');
    assert.strictEqual(guest.events[0].data.script, undefined);
    assert.strictEqual(organizer.events[0].data.script.segments.length, 6);
    await call('POST', `/api/lectures/${lecture.id}/start`, { json: { sessionId: session.id } });
    await until(() => guest.events.some((e) => e.type === 'status' && e.data.status === 'playing'));
    await until(() => guest.events.some((e) => e.type === 'progress'));
    session.speak(['Anna']);
    setup.clock.advance(2000);
    setup.timers.tick();
    await until(() => guest.events.some((e) => e.type === 'interrupted'));
    assert.deepStrictEqual(guest.events.find((e) => e.type === 'interrupted').data, { by: 'Anna' });
    await until(() => guest.events.some((e) => e.type === 'status' && e.data.status === 'paused'));
    const paused = guest.events.filter((e) => e.type === 'status').pop().data;
    assert.deepStrictEqual(paused.pause, { reason: 'interrupted', by: 'Anna' });
    for (const e of guest.events) for (const key of ['plan', 'text', 'script', 'error', 'warning']) assert.ok(!(key in e.data), `${e.type} leaks ${key}`);
    assert.ok('warning' in organizer.events.filter((e) => e.type === 'status').pop().data);
    assert.ok(setup.events.listenerCount(lecture.id) >= 2);
    guest.close();
    organizer.close();
    await until(() => setup.events.listenerCount(lecture.id) === 0);
    await call('POST', `/api/lectures/${lecture.id}/stop`);
  } finally {
    guest.close();
    organizer.close();
    await close();
  }
});
