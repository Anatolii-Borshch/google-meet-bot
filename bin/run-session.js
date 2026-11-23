const { buildContainer } = require('../src/composition/container');
const { runSession } = require('../src/interfaces/cli/run-session');

const { useCases, lectureEvents } = buildContainer();
runSession({ useCases, events: lectureEvents, args: process.argv.slice(2) });
