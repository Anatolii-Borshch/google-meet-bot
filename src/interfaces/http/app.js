const { createHttpServer } = require('./server');
const { buildRouter } = require('./routes');
const { createStaticHandler } = require('./static-files');
const { createApiTokenGuard } = require('./middleware/api-token');
const { createBotsController } = require('./controllers/bots-controller');
const { createConfigController } = require('./controllers/config-controller');
const { createQuestionsController } = require('./controllers/questions-controller');

function createHttpApp({ useCases, settings, paths, logger }) {
  const router = buildRouter({
    bots: createBotsController({ ...useCases, logger: logger.child('live') }),
    questions: createQuestionsController(useCases),
    config: createConfigController({ cloudProjectNumber: settings.cloudProjectNumber }),
  });
  const serveStatic = createStaticHandler({
    rootDir: paths.publicDir,
    index: 'sidepanel.html',
    aliases: { '/sdk/meet.addons.mjs': paths.meetAddonsSdk },
  });
  return createHttpServer({ router, serveStatic, guardApi: createApiTokenGuard(settings.apiToken), logger: logger.child('http') });
}

module.exports = { createHttpApp };
