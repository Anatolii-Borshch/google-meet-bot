import { renderMarkdown } from './markdown.js';

export function createAskView(doc, { onCite }) {
  const $ = (id) => doc.getElementById(id);
  const list = $('messages');

  const scrollDown = () => (list.scrollTop = list.scrollHeight);

  function bubble(role) {
    const el = doc.createElement('div');
    el.className = `msg ${role}`;
    list.append(el);
    return el;
  }

  function fillAnswer(el, text, sources = []) {
    el.innerHTML = renderMarkdown(text);
    el.querySelectorAll('.cite').forEach((b) => (b.onclick = () => onCite(Number(b.dataset.t))));
    if (!sources.length) return;
    const box = doc.createElement('div');
    box.className = 'sources';
    for (const s of sources) {
      if (!/^https?:\/\//.test(s.url)) continue;
      const a = doc.createElement('a');
      a.href = s.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = s.title || s.url;
      box.append(a);
    }
    el.append(box);
  }

  function addQuestion(text) {
    bubble('user').textContent = text;
    scrollDown();
  }

  function startAnswer() {
    const el = bubble('assistant');
    el.classList.add('pending');
    el.textContent = 'Thinking…';
    let text = '';
    let sources = [];
    scrollDown();
    return {
      token(t) {
        text += t;
        el.classList.remove('pending');
        fillAnswer(el, text, sources);
        scrollDown();
      },
      sources(s) {
        sources = s;
        fillAnswer(el, text, sources);
      },
      fail(message) {
        el.classList.remove('pending');
        el.classList.add('error');
        el.textContent = message;
      },
      done() {
        el.classList.remove('pending');
        if (!text) el.textContent = 'No answer was returned.';
      },
    };
  }

  function showHistory(messages) {
    list.textContent = '';
    for (const m of messages) {
      if (m.role === 'user') bubble('user').textContent = m.text;
      else fillAnswer(bubble('assistant'), m.text, m.sources);
    }
    scrollDown();
  }

  function onSubmit(fn) {
    const input = $('question');
    $('askForm').onsubmit = (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      fn(text);
    };
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        $('askForm').requestSubmit();
      }
    };
  }

  return {
    addQuestion,
    startAnswer,
    showHistory,
    onSubmit,
    setScope: (text) => ($('askScope').textContent = text),
    setBusy: (busy) => {
      $('question').disabled = busy;
      $('send').disabled = busy;
      if (!busy) $('question').focus();
    },
  };
}
