const { buildContainer } = require('../src/composition/container');
const { createHttpApp } = require('../src/interfaces/http/app');

const container = buildContainer();
const { config, useCases, paths } = container;
const logger = container.logger.child('server');

const server = createHttpApp({
  useCases,
  paths,
  logger: container.logger,
  settings: { apiToken: config.http.apiToken, cloudProjectNumber: config.meetAddon.cloudProjectNumber },
});

server.on('error', (err) => {
  logger.error(`cannot listen on port ${config.http.port}: ${err.message}`);
  process.exit(1);
});

server.listen(config.http.port, () => {
  logger.info(`listening on http://localhost:${config.http.port}`);
  logger.info(`bot runner: ${config.bot.runner}, stt: ${config.stt.provider}, storage: ${config.storage.provider}`);
  if (!config.http.apiToken) logger.warn('API_TOKEN is empty: the API is open to anyone who can reach this server');
  const projectNumber = config.meetAddon.cloudProjectNumber;
  if (!projectNumber) logger.warn('CLOUD_PROJECT_NUMBER is empty: the panel cannot detect the meeting inside Meet');
  else if (!/^\d+$/.test(projectNumber)) logger.warn(`CLOUD_PROJECT_NUMBER "${projectNumber}" is not a project number (digits only, not the project ID): the add-on will fail to start in Meet`);
});

process.on('SIGINT', async () => {
  logger.info('shutting down');
  await useCases.stopAllAssistants.execute({ reason: 'server shutdown' });
  logger.info('stopped');
  process.exit(0);
});
