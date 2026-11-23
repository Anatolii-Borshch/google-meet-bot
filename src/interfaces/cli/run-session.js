const readline = require('readline');

const USAGE = 'Usage: npm start -- <meet url> [--lecture <lecture id>]';
const EXIT_GRACE_MS = 5000;
const LECTURE_COMMANDS = 'lecture commands: pause | resume | next | prev | goto <slide> | end (stop the lecture) | stop (leave the meeting)';

function parseArgs(args) {
  const out = { url: null, lectureId: null };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--lecture') out.lectureId = args[++i] || null;
    else if (!out.url) out.url = args[i];
  }
  return out;
}

function lectureController({ useCases, events, session, lectureId }) {
  const requester = () => ({ userId: 'local-cli', email: 'local cli', organizerOf: [session.code] });
  const run = (name, extra = {}) =>
    useCases[name].execute({ lectureId, requester: requester(), ...extra }).catch((err) => console.error(`[lecture] ${name} failed: ${err.message}`));
  events.subscribe(lectureId, (type, data) => {
    if (type === 'status') console.log(`[lecture] ${data.status}${data.pause ? ` (${data.pause.reason}${data.pause.by ? `: ${data.pause.by} is speaking` : ''})` : ''}${data.warning ? ` - ${data.warning}` : ''}`);
    if (type === 'progress') console.log(`[lecture] slide ${data.slide}/${data.slideCount}, sentence ${data.segment + 1}.${data.sentence + 1}`);
  });
  let started = false;
  session.on('status', (status) => {
    if (status !== 'recording' || started) return;
    started = true;
    console.log(`[lecture] starting ${lectureId}`);
    console.log(LECTURE_COMMANDS);
    run('startLecture', { sessionId: session.id });
  });
  return (line) => {
    const [command, arg] = line.trim().split(/\s+/);
    if (command === 'pause') run('pauseLecture');
    else if (command === 'resume') run('resumeLecture');
    else if (command === 'next') run('goToSlide', { direction: 'next' });
    else if (command === 'prev') run('goToSlide', { direction: 'previous' });
    else if (command === 'goto') run('goToSlide', { slide: arg });
    else if (command === 'end') run('stopLecture');
    else return false;
    return true;
  };
}

function runSession({ useCases, events = null, args }) {
  const { url, lectureId } = parseArgs(args);
  if (!url) {
    console.log(USAGE);
    process.exit(1);
  }

  let session;
  let started;
  try {
    ({ session, started } = useCases.startAssistant.execute({ url }));
  } catch (err) {
    console.error('failed:', err.message);
    process.exit(1);
  }

  let input = null;
  session.on('status', (s) => {
    console.log(`[status] ${s}`);
    if (s === 'ended') {
      console.log('ended:', session.endReason, '- saved', session.location);
      input?.close();
      process.exitCode = 0;
      setTimeout(() => process.exit(0), EXIT_GRACE_MS).unref();
    }
  });
  session.on('participant', (name) => console.log(`[participant] ${name}`));
  session.on('speaking', (names) => names.length && console.log(`[speaking] ${names.join(', ')}`));
  session.on('utterance', (u) => console.log(`[${u.speaker}] ${u.text}`));

  const lectureCommand = lectureId && events ? lectureController({ useCases, events, session, lectureId }) : () => false;

  input = readline.createInterface({ input: process.stdin });
  input.on('line', (line) => {
    if (line.trim() === 'stop') session.stop('stop command');
    else lectureCommand(line);
  });
  process.on('SIGINT', () => session.stop('Ctrl+C'));

  started.catch((err) => console.error('failed:', err.message));
}

module.exports = { runSession, parseArgs };
