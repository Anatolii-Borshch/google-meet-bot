const { buildContainer } = require('../src/composition/container');
const { runServer } = require('../src/interfaces/http/run-server');

const { useCases, paths, logger, server } = buildContainer();
runServer({ useCases, paths, logger, ...server });
