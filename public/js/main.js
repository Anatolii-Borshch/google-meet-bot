import { createApiClient } from './api-client.js';
import { createGoogleAuth } from './google-auth.js';
import { detectMeetingUrl } from './meet-sdk.js';
import { openSessionStream } from './session-stream.js';
import { tokenClaims } from './session-token.js';
import { createPanelView } from './views/panel-view.js';
import { createAskView } from './views/ask-view.js';
import { createLectureView } from './views/lecture-view.js';
import { createLecturePanel } from './lecture-panel.js';
import { codeOf } from './meeting-code.js';

const DISCOVERY_MS = 5000;
const view = createPanelView(document);
const askView = createAskView(document, { onCite: (seconds) => view.scrollToTime(seconds) });
const api = createApiClient({ onUnauthorized: () => signOut() });
const lecturePanel = createLecturePanel({ api, view: createLectureView(document) });
const state = { config: {}, meetUrl: null, user: null, session: null, speaking: new Set(), conversationScope: undefined, asking: false };
let googleAuth = null;
let stream = null;
let discovery = null;

const render = () => {
  view.render(state);
  if (state.user) lecturePanel.setContext({ session: state.session, user: state.user, meetUrl: state.meetUrl });
};
const findActive = (bots, code) => bots.find((b) => b.status !== 'ended' && (!code || codeOf(b.url) === code));

function stopDiscovery() {
  clearInterval(discovery);
  discovery = null;
}

function startDiscovery() {
  if (discovery || !state.meetUrl || !state.user) return;
  discovery = setInterval(async () => {
    const bots = await api.listBots().catch(() => null);
    if (!bots) return stopDiscovery();
    const current = findActive(bots, codeOf(state.meetUrl));
    if (current && current.id !== state.session?.id) subscribe(current);
  }, DISCOVERY_MS);
}

async function loadConversation() {
  const scope = state.session?.id || null;
  if (scope === state.conversationScope) return;
  state.conversationScope = scope;
  const code = state.meetUrl && codeOf(state.meetUrl);
  askView.setScope(
    scope
      ? `Answers use the transcript of ${code || 'this meeting'}, then the web. Only you see your questions.`
      : 'General questions. Add the assistant to ask about this meeting. Only you see your questions.',
  );
  try {
    askView.showHistory(await api.conversation(scope));
  } catch (err) {
    askView.showHistory([]);
    view.showError(err.message);
  }
}

function subscribe(session) {
  stopDiscovery();
  state.session = session;
  stream?.close();
  view.clearTranscript();
  stream = openSessionStream(() => api.eventsUrl(session.id), {
    snapshot: (s) => {
      state.session = s;
      s.utterances.forEach(view.renderUtterance);
      render();
    },
    status: (data) => {
      Object.assign(state.session, data);
      if (state.session.status === 'ended') {
        stream.close();
        startDiscovery();
      }
      view.setInterim('');
      render();
    },
    utterance: (u) => {
      state.session.utterances[u.index] = u;
      view.renderUtterance(u, u.index);
      view.setInterim('');
    },
    interim: ({ text }) => view.setInterim(text),
    participant: ({ name }) => {
      state.session.participants.push(name);
      render();
    },
    speaking: ({ names }) => {
      state.speaking = new Set(names);
      render();
    },
  });
  render();
  loadConversation();
}

async function enterApp() {
  state.user = tokenClaims();
  if (!state.user) return showSignIn();
  view.showError('');
  view.showSignedIn(state.user);
  render();
  const bots = await api.listBots().catch((err) => (view.showError(err.message), null));
  if (!state.user) return;
  const current = bots && findActive(bots, state.meetUrl && codeOf(state.meetUrl));
  if (current) {
    state.meetUrl ||= current.url;
    subscribe(current);
  } else {
    loadConversation();
    if (bots) startDiscovery();
  }
}

async function showSignIn() {
  view.showSignedOut();
  if (!state.config.googleClientId) return view.showError('Sign-in is not configured on the server (GOOGLE_OAUTH_CLIENT_ID).');
  try {
    await googleAuth.renderSignIn(view.signInContainer());
  } catch (err) {
    view.showError(err.message);
  }
}

function signOut() {
  stopDiscovery();
  stream?.close();
  stream = null;
  api.signOut();
  googleAuth?.disableAutoSelect();
  lecturePanel.reset();
  Object.assign(state, { user: null, session: null, conversationScope: undefined });
  view.clearTranscript();
  showSignIn();
}

async function handleCredential(credential) {
  view.showError('');
  try {
    await api.signIn(credential);
    await enterApp();
  } catch (err) {
    view.showError(err.message);
  }
}

view.onTab((tab) => view.showTab(tab));
view.onSignOut(() => signOut());

view.onVerifyOrganizer(async () => {
  view.setBusy('verifyOrganizer', true);
  view.setOrganizerStatus('Waiting for Google…');
  try {
    const code = await googleAuth.requestCode(state.config.organizerScopes || [], state.user.email);
    const isOrganizer = await api.verifyOrganizer(code, state.meetUrl);
    state.user = tokenClaims();
    view.setOrganizerStatus(isOrganizer ? '' : 'Google says you are not the organizer of this meeting.');
    if (state.session) Object.assign(state.session, { canStop: (await api.getBot(state.session.id)).canStop });
    render();
  } catch (err) {
    view.setOrganizerStatus(err.message);
  } finally {
    view.setBusy('verifyOrganizer', false);
  }
});

view.onAdd(async () => {
  view.showError('');
  const url = state.meetUrl || view.manualUrl();
  if (!codeOf(url)) return view.showError('Enter a Google Meet link');
  state.meetUrl = url;
  view.setBusy('add', true);
  try {
    subscribe(await api.startBot(url));
  } catch (err) {
    view.showError(err.message);
  } finally {
    view.setBusy('add', false);
  }
});

view.onStop(async () => {
  view.setBusy('stop', true);
  try {
    await api.stopBot(state.session.id);
  } catch (err) {
    view.showError(err.message);
  } finally {
    view.setBusy('stop', false);
  }
});

askView.onSubmit(async (question) => {
  if (state.asking) return;
  state.asking = true;
  askView.setBusy(true);
  askView.addQuestion(question);
  const answer = askView.startAnswer();
  try {
    await api.ask(question, state.session?.id || null, {
      token: ({ text }) => answer.token(text),
      sources: ({ sources }) => answer.sources(sources),
      error: ({ error }) => answer.fail(error),
      done: () => answer.done(),
    });
  } catch (err) {
    answer.fail(err.message);
  } finally {
    state.asking = false;
    askView.setBusy(false);
  }
});

async function boot() {
  state.config = await api.config().catch(() => ({}));
  state.meetUrl = await detectMeetingUrl({ cloudProjectNumber: state.config.cloudProjectNumber, onError: view.showError });
  if (!state.meetUrl) view.showManualInput();
  googleAuth = createGoogleAuth({ clientId: state.config.googleClientId, onCredential: handleCredential });
  googleAuth.preload().catch(() => {});
  if (tokenClaims()) await enterApp();
  else await showSignIn();
}

boot();
