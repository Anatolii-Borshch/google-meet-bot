const { createHttpApp } = require('./app');

function runServer({ useCases, paths, logger, settings, warnings = [], summary }) {
  const log = logger.child('server');
  const server = createHttpApp({ useCases, paths, logger, settings });

  server.on('error', (err) => {
    log.error(`cannot listen on port ${settings.port}: ${err.message}`);
    process.exit(1);
  });

  server.listen(settings.port, () => {
    log.info(`listening on http://localhost:${settings.port}`);
    if (summary) log.info(summary);
    warnings.forEach((w) => log.warn(w));
  });

  process.on('SIGINT', async () => {
    log.info('shutting down');
    await useCases.stopAllAssistants.execute({ reason: 'server shutdown' });
    log.info('stopped');
    process.exit(0);
  });

  return server;
}

module.exports = { runServer };
