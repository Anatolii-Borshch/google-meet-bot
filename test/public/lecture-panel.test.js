const { test } = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { pathToFileURL } = require('url');

const PUBLIC = path.join(__dirname, '..', '..', 'public', 'js');
const load = (file) => import(pathToFileURL(path.join(PUBLIC, file)).href);

class FakeEventSource {
  static instances = [];
  static CLOSED = 2;

  constructor(url) {
    this.url = url;
    this.listeners = {};
    this.closed = false;
    FakeEventSource.instances.push(this);
  }

  addEventListener(type, fn) {
    this.listeners[type] = fn;
  }

  emit(type, data) {
    this.listeners[type]?.({ data: JSON.stringify(data) });
  }

  close() {
    this.closed = true;
  }
}

function fakeView() {
  const handlers = {};
  const view = {
    renders: [],
    errors: [],
    rows: [],
    file: null,
    values: { language: 'uk', plan: 'plan', text: 'text' },
    dirty: false,
    render: (s) => view.renders.push(JSON.parse(JSON.stringify(s))),
    scriptRows: () => view.rows,
    scriptDirty: () => view.dirty,
    formValues: () => view.values,
    selectedFile: () => view.file,
    clearFile: () => (view.file = null),
    onCreate: (fn) => (handlers.create = fn),
    onPrepare: (fn) => (handlers.prepare = fn),
    onSaveScript: (fn) => (handlers.save = fn),
    onAction: (fn) => (handlers.action = fn),
    last: () => view.renders[view.renders.length - 1],
  };
  return { view, handlers };
}

const settle = () => new Promise((r) => setTimeout(r, 5));

function fakeTimers() {
  const handlers = new Map();
  let next = 1;
  return {
    setInterval: (fn) => (handlers.set(next, fn), next++),
    clearInterval: (id) => handlers.delete(id),
    active: () => handlers.size,
    fire: async () => {
      for (const fn of [...handlers.values()]) fn();
      await settle();
    },
  };
}

test('status lines and script editing helpers', async () => {
  const f = await load('lecture-format.js');
  assert.strictEqual(f.statusLine({ status: 'paused', pause: { reason: 'interrupted', by: 'Anna' }, progress: { slide: 4, slideCount: 12 } }), 'Paused — Anna is speaking · Slide 4/12');
  assert.strictEqual(f.statusLine({ status: 'playing', progress: { slide: 4, slideCount: 12 } }), 'Slide 4/12');
  assert.strictEqual(f.statusLine({ status: 'paused', pause: { reason: 'organizer' } }), 'Paused by the organizer');
  assert.strictEqual(f.statusLine({ status: 'ready', slideCount: 6 }), 'Ready · 6 slides');
  assert.strictEqual(f.statusLine({ status: 'stopped', endReason: 'meeting ended' }), 'Stopped (meeting ended)');
  const script = { segments: [{ slide: 1, sentences: ['A.', 'B.'] }, { slide: 2, sentences: ['C.'] }] };
  const rows = f.scriptToEditor(script);
  assert.deepStrictEqual(rows, [{ slide: 1, text: 'A.\nB.' }, { slide: 2, text: 'C.' }]);
  rows[0].text = ' A. \n\n B2. ';
  rows[1].text = '   ';
  assert.deepStrictEqual(f.editorToScript(rows.map((r) => ({ ...r, slide: String(r.slide) }))), { segments: [{ slide: 1, sentences: ['A.', 'B2.'] }] });
  assert.strictEqual(f.formatClock(102), '1:42');
  assert.deepStrictEqual(f.controlsFor({ status: 'paused' }).resume, true);
  assert.deepStrictEqual(f.controlsFor(null).newLecture, true);
});

test('panel loads the lecture of the session, follows SSE and sends controls', async () => {
  globalThis.EventSource = FakeEventSource;
  const { createLecturePanel } = await load('lecture-panel.js');
  const calls = [];
  const lecture = { id: 'lecture-1', status: 'ready', canControl: true, sourceType: 'pdf', slideCount: 6, progress: { slide: 1, slideCount: 6, segment: 0, sentence: 0 } };
  const api = {
    sessionLecture: async (id) => (calls.push(['sessionLecture', id]), lecture),
    lectureEventsUrl: async (id) => `/api/lectures/${id}/events?token=t`,
    lectureAction: async (id, action, body) => (calls.push([action, body]), { ...lecture, status: action === 'start' ? 'playing' : lecture.status }),
    saveScript: async (id, script) => (calls.push(['saveScript', script]), lecture),
    uploadSlides: async (id, file) => calls.push(['upload', file.name]),
    createLecture: async (sessionId, values) => (calls.push(['create', sessionId, values.text]), { ...lecture, status: 'draft' }),
  };
  const { view, handlers } = fakeView();
  const panel = createLecturePanel({ api, view, timers: fakeTimers() });
  const session = { id: 'session-1', url: 'https://meet.google.com/abc-defg-hij' };
  await panel.setContext({ session, user: { sub: 'u1', org: ['abc-defg-hij'] }, meetUrl: session.url });
  await settle();
  assert.deepStrictEqual(calls[0], ['sessionLecture', 'session-1']);
  assert.strictEqual(view.last().isOrganizer, true);
  assert.strictEqual(view.last().lecture.id, 'lecture-1');
  const source = FakeEventSource.instances[FakeEventSource.instances.length - 1];
  assert.match(source.url, /\/api\/lectures\/lecture-1\/events/);

  source.emit('status', { ...lecture, status: 'paused', pause: { reason: 'interrupted', by: 'Anna' } });
  assert.deepStrictEqual(view.last().lecture.pause, { reason: 'interrupted', by: 'Anna' });
  source.emit('progress', { slide: 3, slideCount: 6, segment: 2, sentence: 0 });
  assert.strictEqual(view.last().lecture.progress.slide, 3);
  source.emit('prepare-step', { step: 'render', state: 'started' });
  assert.deepStrictEqual(view.last().steps.render, { step: 'render', state: 'started' });

  view.dirty = true;
  view.rows = [{ slide: '2', text: 'Edited.' }];
  await handlers.action('start');
  view.dirty = false;
  await handlers.action('goto', { direction: 'next' });
  view.rows = [{ slide: '1', text: 'Hello.\nWorld.' }];
  await handlers.save();
  view.file = { name: 'deck.pptx' };
  await handlers.prepare();
  assert.deepStrictEqual(calls.slice(1), [
    ['saveScript', { segments: [{ slide: 2, sentences: ['Edited.'] }] }],
    ['start', { sessionId: 'session-1' }],
    ['goto', { direction: 'next' }],
    ['saveScript', { segments: [{ slide: 1, sentences: ['Hello.', 'World.'] }] }],
    ['upload', 'deck.pptx'],
    ['prepare', undefined],
  ]);
  api.lectureAction = async () => Promise.reject(new Error('only the meeting organizer can control the lecture'));
  await handlers.action('pause');
  assert.strictEqual(view.last().error, 'only the meeting organizer can control the lecture');
  assert.strictEqual(view.last().busy, false);
  panel.reset();
  assert.strictEqual(source.closed, true);
  delete globalThis.EventSource;
});

test('a guest panel without a lecture polls and picks up a lecture created later', async () => {
  globalThis.EventSource = FakeEventSource;
  const { createLecturePanel } = await load('lecture-panel.js');
  const notFound = Object.assign(new Error('this meeting has no lecture'), { status: 404 });
  let lecture = null;
  const api = {
    sessionLecture: async () => (lecture ? lecture : Promise.reject(notFound)),
    lectureEventsUrl: async (id) => `/api/lectures/${id}/events`,
  };
  const { view, handlers } = fakeView();
  const timers = fakeTimers();
  const panel = createLecturePanel({ api, view, timers });
  const session = { id: 'session-1', url: 'https://meet.google.com/abc-defg-hij' };
  await panel.setContext({ session, user: { sub: 'u2', org: [] }, meetUrl: session.url });
  assert.strictEqual(view.last().isOrganizer, false);
  assert.strictEqual(view.last().lecture, null);
  assert.strictEqual(view.last().error, '');
  assert.strictEqual(timers.active(), 1);
  lecture = { id: 'lecture-9', status: 'playing', canControl: false, progress: { slide: 2, slideCount: 6 } };
  await timers.fire();
  assert.strictEqual(view.last().lecture.id, 'lecture-9');
  assert.strictEqual(timers.active(), 0);
  view.values = { language: 'uk', plan: '', text: '  ' };
  await handlers.create();
  assert.match(view.last().error, /lecture text/);
  panel.reset();
  delete globalThis.EventSource;
});

test('panel modules parse in a module context', async () => {
  for (const file of ['views/lecture-view.js', 'api-client.js', 'views/panel-view.js']) await load(file);
});
