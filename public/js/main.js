import { createApiClient } from './api-client.js';
import { detectMeetingUrl } from './meet-sdk.js';
import { openSessionStream } from './session-stream.js';
import { createPanelView } from './views/panel-view.js';
import { createAskView } from './views/ask-view.js';
import { codeOf } from './meeting-code.js';

const view = createPanelView(document);
const askView = createAskView(document, { onCite: (seconds) => view.scrollToTime(seconds) });
const api = createApiClient({ onUnauthorized: () => view.showTokenInput() });
const DISCOVERY_MS = 5000;
const state = { meetUrl: null, session: null, speaking: new Set(), conversationScope: undefined, asking: false };
let stream = null;
let discovery = null;

const findActive = (bots, code) => bots.find((b) => b.status !== 'ended' && (!code || codeOf(b.url) === code));

function stopDiscovery() {
  clearInterval(discovery);
  discovery = null;
}

function startDiscovery() {
  if (discovery || !state.meetUrl) return;
  discovery = setInterval(async () => {
    const bots = await api.listBots().catch(() => null);
    if (!bots) return stopDiscovery();
    const current = findActive(bots, codeOf(state.meetUrl));
    if (current && current.id !== state.session?.id) subscribe(current);
  }, DISCOVERY_MS);
}

const render = () => view.render(state);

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
  stream = openSessionStream(api.eventsUrl(session.id), {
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

async function detectMeeting() {
  const { cloudProjectNumber } = await api.config().catch(() => ({}));
  const url = await detectMeetingUrl({ cloudProjectNumber, onError: view.showError });
  if (!url) view.showManualInput();
  return url;
}

view.onTab((tab) => view.showTab(tab));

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

view.onTokenChange(() => {
  api.setToken(view.tokenValue());
  view.hideTokenInput();
  state.conversationScope = undefined;
  init();
});

async function init() {
  state.meetUrl = state.meetUrl || (await detectMeeting());
  render();
  const bots = await api.listBots().catch((err) => (view.showError(err.message), null));
  const current = bots && findActive(bots, state.meetUrl && codeOf(state.meetUrl));
  if (current) {
    state.meetUrl ||= current.url;
    subscribe(current);
  } else {
    loadConversation();
    if (bots) startDiscovery();
  }
}

init();
