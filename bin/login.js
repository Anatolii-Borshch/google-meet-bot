const { buildContainer } = require('../src/composition/container');
const { runLogin } = require('../src/interfaces/cli/login');

const { botAccount } = buildContainer();
runLogin({ botAccount, profileDir: process.argv[2] });
