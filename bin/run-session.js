const { buildContainer } = require('../src/composition/container');
const { runSession } = require('../src/interfaces/cli/run-session');

const { useCases } = buildContainer();
runSession({ startAssistant: useCases.startAssistant, url: process.argv[2] });
