function slideTimeline(script, durations = [], { gapSec = 0 } = {}) {
  const marks = [];
  let at = 0;
  let known = true;
  script.segments.forEach((segment, i) => {
    const last = marks[marks.length - 1];
    if (!last || last.slide !== segment.slide) marks.push({ slide: segment.slide, segment: i, at: known ? +at.toFixed(2) : null });
    segment.sentences.forEach((_, j) => {
      const d = durations[i] && durations[i][j];
      if (typeof d === 'number' && d >= 0) at += d + gapSec;
      else known = false;
    });
  });
  return { marks, totalSec: known ? +at.toFixed(2) : null };
}

module.exports = { slideTimeline };
