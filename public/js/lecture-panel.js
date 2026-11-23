import { openSessionStream } from './session-stream.js';
import { editorToScript } from './lecture-format.js';
import { codeOf } from './meeting-code.js';

const POLL_MS = 5000;
const OVER = ['finished', 'stopped'];

export function createLecturePanel({ api, view, pollMs = POLL_MS, timers = globalThis }) {
  const state = { session: null, user: null, meetUrl: null, lecture: null, steps: {}, busy: false, error: '' };
  let stream = null;
  let poll = null;
  let loading = null;

  const isOrganizer = () => {
    const code = codeOf(state.session?.url || state.meetUrl || '');
    return Boolean(code && state.user?.org?.includes(code));
  };

  const render = () =>
    view.render({ session: state.session, lecture: state.lecture, isOrganizer: isOrganizer(), steps: state.steps, busy: state.busy, error: state.error });

  function closeStream() {
    stream?.close();
    stream = null;
  }

  function stopPolling() {
    if (poll) timers.clearInterval(poll);
    poll = null;
  }

  function startPolling() {
    if (poll || !state.session) return;
    poll = timers.setInterval(() => load(), pollMs);
  }

  function updatePolling() {
    if (state.session && (!state.lecture || OVER.includes(state.lecture.status))) startPolling();
    else stopPolling();
  }

  function apply(data) {
    state.lecture = state.lecture && state.lecture.id === data.id ? { ...state.lecture, ...data } : data;
    if (data.status !== 'preparing' && data.status !== 'draft') state.steps = {};
    updatePolling();
    render();
  }

  function watch(lecture) {
    if (state.lecture?.id !== lecture.id) {
      closeStream();
      state.steps = {};
      state.lecture = lecture;
    } else if (!stream) state.lecture = lecture;
    if (!stream) {
      stream = openSessionStream(() => api.lectureEventsUrl(lecture.id), {
        snapshot: apply,
        status: apply,
        progress: (data) => {
          if (state.lecture) state.lecture.progress = data;
          render();
        },
        interrupted: () => render(),
        'prepare-step': (data) => {
          state.steps[data.step] = data;
          render();
        },
      });
    }
    updatePolling();
    render();
  }

  async function load() {
    const sessionId = state.session?.id;
    if (!sessionId) return;
    try {
      const lecture = await api.sessionLecture(sessionId);
      if (state.session?.id === sessionId && lecture.id !== state.lecture?.id) watch(lecture);
    } catch (err) {
      if (err.status !== 404 && state.session?.id === sessionId) {
        state.error = err.message;
        render();
      }
    }
  }

  function setContext({ session, user, meetUrl }) {
    const changed = session?.id !== state.session?.id || user?.sub !== state.user?.sub || user?.org?.join() !== state.user?.org?.join();
    Object.assign(state, { session, user, meetUrl });
    if (changed) {
      closeStream();
      stopPolling();
      Object.assign(state, { lecture: null, steps: {}, error: '' });
      loading = load().then(updatePolling);
    }
    render();
    return loading;
  }

  async function run(fn) {
    if (state.busy) return;
    const sessionId = state.session?.id;
    state.busy = true;
    state.error = '';
    render();
    try {
      const lecture = await fn();
      if (lecture && state.session?.id === sessionId && (!stream || lecture.id !== state.lecture?.id)) watch(lecture);
    } catch (err) {
      state.error = err.message;
    } finally {
      state.busy = false;
      render();
    }
  }

  view.onCreate(() =>
    run(async () => {
      const values = view.formValues();
      if (!values.text.trim()) throw new Error('Paste the lecture text first.');
      return api.createLecture(state.session.id, values);
    }),
  );

  view.onPrepare(() =>
    run(async () => {
      const file = view.selectedFile();
      if (!file && !state.lecture.sourceType) throw new Error('Choose a PDF or PowerPoint file first.');
      if (file) {
        await api.uploadSlides(state.lecture.id, file);
        view.clearFile();
      }
      state.steps = {};
      return api.lectureAction(state.lecture.id, 'prepare');
    }),
  );

  view.onSaveScript(() => run(() => api.saveScript(state.lecture.id, editorToScript(view.scriptRows()))));

  view.onAction((action, body = {}) =>
    run(async () => {
      const id = state.lecture.id;
      if (action === 'start' && view.scriptDirty()) await api.saveScript(id, editorToScript(view.scriptRows()));
      return api.lectureAction(id, action, action === 'start' ? { sessionId: state.session?.id } : body);
    }),
  );

  return {
    setContext,
    reset: () => {
      closeStream();
      stopPolling();
      Object.assign(state, { session: null, user: null, lecture: null, steps: {}, error: '' });
      render();
    },
  };
}
