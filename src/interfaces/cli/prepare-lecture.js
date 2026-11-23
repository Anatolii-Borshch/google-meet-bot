const fs = require('fs');
const { slideTimeline } = require('../../domain/lecture/slide-timeline');
const { formatClock } = require('../../domain/clock-format');

const USAGE = 'Usage: npm run prepare-lecture -- <plan.txt> <text.txt> <slides.pdf|pptx> [language]';
const CLI_REQUESTER = Object.freeze({ userId: 'local-cli', email: 'local cli', organizerOf: [] });

function describeStep({ step, state, ms, error }) {
  if (state === 'done') return `[${step}] done in ${ms} ms`;
  if (state === 'failed') return `[${step}] failed: ${error}`;
  return `[${step}] ${state}`;
}

function printScript(lecture) {
  const { marks, totalSec } = slideTimeline(lecture.script, lecture.durations);
  const startOf = new Map(marks.map((m) => [m.segment, m.at]));
  lecture.script.segments.forEach((segment, i) => {
    const at = startOf.has(i) ? startOf.get(i) : undefined;
    const when = at === undefined ? '' : at === null ? ' (time unknown)' : ` at ${formatClock(at)}`;
    console.log(`\n--- slide ${segment.slide}/${lecture.slideCount}${when}`);
    segment.sentences.forEach((s) => console.log(`  ${s}`));
  });
  console.log('\nTimeline:');
  marks.forEach((m) => console.log(`  slide ${m.slide}: ${m.at === null ? 'unknown' : formatClock(m.at)}`));
  console.log(`  total: ${totalSec === null ? 'unknown (only the first sentences were voiced)' : formatClock(totalSec)}`);
}

async function prepareLectureCli({ useCases, events, args, requester = CLI_REQUESTER }) {
  const [planFile, textFile, slidesFile, language = 'en'] = args;
  if (!planFile || !textFile || !slidesFile) {
    console.log(USAGE);
    return 1;
  }
  try {
    const plan = fs.readFileSync(planFile, 'utf8');
    const text = fs.readFileSync(textFile, 'utf8');
    const bytes = fs.readFileSync(slidesFile);
    const lecture = await useCases.createLecture.execute({ plan, text, language, requester });
    console.log(`lecture ${lecture.id} (${language})`);
    const unsubscribe = events.subscribe(lecture.id, (type, data) => type === 'prepare-step' && console.log(describeStep(data)));
    try {
      await useCases.uploadLectureSlides.execute({ lectureId: lecture.id, bytes, requester });
      const { done } = await useCases.prepareLecture.execute({ lectureId: lecture.id, requester });
      const prepared = await done;
      if (prepared.status !== 'ready') {
        console.error(`prepare failed: ${prepared.playback.error}`);
        return 1;
      }
      printScript(prepared);
      if (prepared.warning) console.log(`\nwarning: ${prepared.warning}`);
      console.log(`\nsaved lecture ${prepared.id}`);
      return 0;
    } finally {
      unsubscribe();
    }
  } catch (err) {
    console.error(`failed: ${err.message}`);
    return 1;
  }
}

module.exports = { prepareLectureCli, CLI_REQUESTER };
