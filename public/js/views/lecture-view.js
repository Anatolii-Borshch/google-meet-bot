import { statusLine, scriptToEditor, slideStarts, controlsFor, formatClock } from '../lecture-format.js';

const STEP_TEXT = { convert: 'Converting slides', render: 'Rendering slides', script: 'Writing the narration', voice: 'Preparing the voice' };

export function createLectureView(doc) {
  const $ = (id) => doc.getElementById(id);
  let scriptKey = null;

  function renderSteps(steps) {
    const list = $('lectureSteps');
    list.textContent = '';
    for (const [step, info] of Object.entries(steps)) {
      const li = doc.createElement('li');
      const mark = info.state === 'done' ? '✓' : info.state === 'failed' ? '✗' : '…';
      li.textContent = `${mark} ${STEP_TEXT[step] || step}${info.ms ? ` (${(info.ms / 1000).toFixed(1)} s)` : ''}`;
      list.append(li);
    }
    list.hidden = !Object.keys(steps).length;
  }

  function renderScript(lecture, editable) {
    const box = $('lectureScript');
    const key = lecture?.script ? `${lecture.id}:${editable}:${JSON.stringify(lecture.script)}` : null;
    if (key !== scriptKey) {
      scriptKey = key;
      box.textContent = '';
      if (lecture?.script) {
        const starts = slideStarts(lecture.timeline);
        scriptToEditor(lecture.script).forEach((row, i) => {
          const block = doc.createElement('div');
          block.className = 'segment';
          block.dataset.segment = i;
          const head = doc.createElement('b');
          const at = starts.get(i);
          head.textContent = `Slide ${row.slide}${typeof at === 'number' ? ` · ${formatClock(at)}` : ''}`;
          const text = doc.createElement('textarea');
          text.rows = Math.min(8, Math.max(2, row.text.split('\n').length));
          text.defaultValue = row.text;
          text.value = row.text;
          text.dataset.slide = row.slide;
          text.readOnly = !editable;
          block.append(head, text);
          box.append(block);
        });
      }
    }
    const current = lecture?.progress?.segment;
    box.querySelectorAll('.segment').forEach((el) => el.classList.toggle('current', Number(el.dataset.segment) === current && ['playing', 'paused'].includes(lecture.status)));
  }

  function render({ session, lecture, isOrganizer, steps, busy, error = '' }) {
    const canControl = Boolean(lecture?.canControl);
    const can = controlsFor(lecture);
    $('lectureHint').textContent = !session
      ? 'Add the assistant to this meeting first.'
      : !lecture && !isOrganizer
        ? 'No lecture yet. The meeting organizer can prepare one here.'
        : '';
    $('lectureState').textContent = statusLine(lecture);
    $('lectureState').className = `lecture-state ${lecture?.status || ''}`;
    $('lectureMessage').textContent = error || (canControl ? lecture.error || lecture.warning || '' : '');
    $('lectureForm').hidden = !(session && isOrganizer && can.newLecture);
    $('lectureSlidesRow').hidden = !canControl || !can.prepare;
    $('lectureControls').hidden = !canControl || (!can.move && !can.stop);
    $('lectureStart').hidden = !can.start;
    $('lecturePause').hidden = !can.pause;
    $('lectureResume').hidden = !can.resume;
    $('lecturePrev').hidden = !can.move;
    $('lectureNext').hidden = !can.move;
    $('lectureStop').hidden = !can.stop;
    $('lectureScriptRow').hidden = !canControl || !can.editScript;
    for (const id of ['lectureStart', 'lecturePause', 'lectureResume', 'lecturePrev', 'lectureNext', 'lectureStop', 'lecturePrepare', 'lectureSaveScript', 'lectureCreate']) $(id).disabled = busy;
    renderSteps(lecture?.status === 'preparing' || Object.values(steps).some((s) => s.state === 'failed') ? steps : {});
    renderScript(canControl ? lecture : null, can.editScript);
  }

  function scriptRows() {
    return [...$('lectureScript').querySelectorAll('textarea')].map((t) => ({ slide: t.dataset.slide, text: t.value }));
  }

  return {
    render,
    scriptRows,
    scriptDirty: () => [...$('lectureScript').querySelectorAll('textarea')].some((t) => !t.readOnly && t.value !== t.defaultValue),
    formValues: () => ({ language: $('lectureLanguage').value, plan: $('lecturePlan').value, text: $('lectureText').value }),
    selectedFile: () => $('lectureFile').files[0] || null,
    clearFile: () => ($('lectureFile').value = ''),
    onCreate: (fn) => {
      $('lectureForm').onsubmit = (e) => {
        e.preventDefault();
        fn();
      };
    },
    onPrepare: (fn) => ($('lecturePrepare').onclick = fn),
    onSaveScript: (fn) => ($('lectureSaveScript').onclick = fn),
    onAction: (fn) => {
      $('lectureStart').onclick = () => fn('start');
      $('lecturePause').onclick = () => fn('pause');
      $('lectureResume').onclick = () => fn('resume');
      $('lectureStop').onclick = () => fn('stop');
      $('lecturePrev').onclick = () => fn('goto', { direction: 'previous' });
      $('lectureNext').onclick = () => fn('goto', { direction: 'next' });
    },
  };
}
