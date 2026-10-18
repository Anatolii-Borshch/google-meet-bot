const SNAP_CHARS = 20;

function charsAt(time, { start, end, length, marks }) {
  const points = [{ at: start, chars: 0 }, ...marks.filter((m) => m.at > start && m.at < end), { at: end, chars: length }];
  if (time <= start) return 0;
  if (time >= end) return length;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (time > b.at) continue;
    const ratio = b.at === a.at ? 1 : (time - a.at) / (b.at - a.at);
    return Math.round(a.chars + ratio * (b.chars - a.chars));
  }
  return length;
}

function snapToBoundary(text, index) {
  let best = null;
  for (let d = 0; d <= SNAP_CHARS; d++) {
    for (const i of [index - d, index + d]) {
      if (i <= 0 || i >= text.length) continue;
      if (/[.!?…]/.test(text[i - 1]) && text[i] === ' ') return i;
      if (best === null && text[i] === ' ') best = i;
    }
  }
  return best;
}

function splitSegment({ text, start, end, marks = [] }, turns, { lagSec = 0.5 } = {}) {
  if (turns.length < 2 || !marks.length) return [{ text, start, end }];
  const shape = { start, end, length: text.length, marks };
  const pieces = [];
  let cursor = 0;
  let pieceStart = start;
  for (let i = 1; i < turns.length; i++) {
    const at = turns[i].from;
    const index = snapToBoundary(text, charsAt(at + lagSec, shape));
    if (index === null || index <= cursor) continue;
    pieces.push({ text: text.slice(cursor, index).trim(), start: pieceStart, end: at });
    cursor = index;
    pieceStart = at;
  }
  pieces.push({ text: text.slice(cursor).trim(), start: pieceStart, end });
  return pieces.filter((p) => p.text);
}

module.exports = { splitSegment, charsAt, snapToBoundary };
