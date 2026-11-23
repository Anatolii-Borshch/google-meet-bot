const STATUS = {
  draft: 'Draft',
  preparing: 'Preparing…',
  ready: 'Ready',
  playing: 'Playing',
  paused: 'Paused',
  finished: 'Finished',
  stopped: 'Stopped',
};

export function formatClock(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = String(total % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export function statusLine(lecture) {
  if (!lecture) return '';
  const { status, progress, pause, slideCount, endReason } = lecture;
  const slide = progress ? `Slide ${progress.slide}/${progress.slideCount || slideCount}` : '';
  if (status === 'paused' && pause?.reason === 'interrupted' && pause.by) return `Paused — ${pause.by} is speaking${slide ? ` · ${slide}` : ''}`;
  if (status === 'paused') return `Paused by the organizer${slide ? ` · ${slide}` : ''}`;
  if (status === 'playing') return slide || 'Playing';
  if (status === 'ready') return `Ready · ${slideCount} slides`;
  if (status === 'stopped') return `Stopped${endReason ? ` (${endReason})` : ''}`;
  return STATUS[status] || status;
}

export function scriptToEditor(script) {
  return (script?.segments || []).map((s) => ({ slide: s.slide, text: s.sentences.join('\n') }));
}

export function editorToScript(rows) {
  return {
    segments: rows
      .map((r) => ({ slide: Number(r.slide), sentences: r.text.split('\n').map((t) => t.trim()).filter(Boolean) }))
      .filter((s) => s.sentences.length),
  };
}

export function slideStarts(timeline) {
  const out = new Map();
  for (const mark of timeline?.marks || []) out.set(mark.segment, mark.at);
  return out;
}

export function controlsFor(lecture) {
  const status = lecture?.status;
  return {
    start: status === 'ready',
    pause: status === 'playing',
    resume: status === 'paused',
    move: status === 'ready' || status === 'playing' || status === 'paused',
    stop: status === 'ready' || status === 'playing' || status === 'paused' || status === 'preparing',
    prepare: status === 'draft' || status === 'ready',
    editScript: status === 'ready',
    newLecture: !lecture || status === 'finished' || status === 'stopped',
  };
}
