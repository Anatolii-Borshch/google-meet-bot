const { buildContainer } = require('../src/composition/container');
const { runLogin } = require('../src/interfaces/cli/login');

const { useCases } = buildContainer();
runLogin({ signInBotAccount: useCases.signInBotAccount, profileDir: process.argv[2] });
