import { codeOf } from '../meeting-code.js';

const STATUS_TEXT = { starting: 'Starting…', waiting: 'Waiting to be admitted', recording: 'Recording', ended: 'Ended' };

export function createPanelView(doc) {
  const $ = (id) => doc.getElementById(id);

  function renderUtterance(u, index) {
    let el = doc.querySelector(`[data-i="${index}"]`);
    if (!el) {
      el = doc.createElement('p');
      el.className = 'u';
      el.dataset.i = index;
      el.append(doc.createElement('b'), doc.createElement('span'));
      $('transcript').append(el);
    }
    el.dataset.start = u.start;
    el.firstChild.textContent = u.speaker;
    el.lastChild.textContent = u.text;
    if (!$('transcriptTab').hidden) el.scrollIntoView({ block: 'end' });
  }

  function render({ meetUrl, session, speaking }) {
    const s = session?.status;
    const active = s && s !== 'ended';
    $('add').hidden = active;
    $('stop').hidden = !active || !session.canStop;
    $('owner').hidden = !active || session.canStop;
    $('status').hidden = !s;
    $('status').className = `status ${s || ''}`;
    $('statusText').textContent = (STATUS_TEXT[s] || '') + (s === 'ended' && session.endReason ? ` (${session.endReason})` : '');
    $('meeting').textContent = meetUrl ? `Meeting: ${codeOf(meetUrl)}` : '';
    const people = session?.participants || [];
    $('people').textContent = people.length
      ? 'Participants: ' + people.map((p) => (speaking.has(p) ? `🔊 ${p}` : p)).join(', ')
      : '';
  }

  function showTab(name) {
    for (const tab of ['transcript', 'ask']) {
      $(`${tab}Tab`).hidden = tab !== name;
      $(`${tab}TabButton`).classList.toggle('active', tab === name);
      $(`${tab}TabButton`).setAttribute('aria-selected', String(tab === name));
    }
  }

  function scrollToTime(seconds) {
    showTab('transcript');
    let target = null;
    for (const el of doc.querySelectorAll('#transcript .u')) {
      if (Number(el.dataset.start) <= seconds + 0.5) target = el;
    }
    target ??= doc.querySelector('#transcript .u');
    if (!target) return;
    target.scrollIntoView({ block: 'center' });
    target.classList.add('flash');
    setTimeout(() => target.classList.remove('flash'), 1500);
  }

  return {
    render,
    renderUtterance,
    showTab,
    scrollToTime,
    showError: (msg) => ($('error').textContent = msg || ''),
    showManualInput: () => ($('manual').hidden = false),
    showTokenInput: () => ($('tokenRow').hidden = false),
    hideTokenInput: () => ($('tokenRow').hidden = true),
    clearTranscript: () => ($('transcript').textContent = ''),
    setInterim: (text) => ($('interim').textContent = text),
    setBusy: (button, busy) => ($(button).disabled = busy),
    manualUrl: () => $('url').value.trim(),
    tokenValue: () => $('token').value,
    onAdd: (fn) => ($('add').onclick = fn),
    onStop: (fn) => ($('stop').onclick = fn),
    onTokenChange: (fn) => ($('token').onchange = fn),
    onTab: (fn) => {
      $('transcriptTabButton').onclick = () => fn('transcript');
      $('askTabButton').onclick = () => fn('ask');
    },
  };
}
