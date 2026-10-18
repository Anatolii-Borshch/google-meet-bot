const readline = require('readline');

function runSession({ startAssistant, url }) {
  if (!url) {
    console.log('Usage: npm start <meet url>');
    process.exit(1);
  }

  let session;
  let started;
  try {
    ({ session, started } = startAssistant.execute({ url }));
  } catch (err) {
    console.error('failed:', err.message);
    process.exit(1);
  }

  session.on('status', (s) => {
    console.log(`[status] ${s}`);
    if (s === 'ended') {
      console.log('ended:', session.endReason, '- saved', session.location);
      process.exit(0);
    }
  });
  session.on('participant', (name) => console.log(`[participant] ${name}`));
  session.on('speaking', (names) => names.length && console.log(`[speaking] ${names.join(', ')}`));
  session.on('utterance', (u) => console.log(`[${u.speaker}] ${u.text}`));

  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    if (line.trim() === 'stop') session.stop('stop command');
  });
  process.on('SIGINT', () => session.stop('Ctrl+C'));

  started.catch((err) => console.error('failed:', err.message));
}

module.exports = { runSession };
