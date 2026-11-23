const { createHttpServer } = require('./server');
const { buildRouter } = require('./routes');
const { createStaticHandler } = require('./static-files');
const { createAuthenticator } = require('./middleware/authenticate');
const { createAuthController } = require('./controllers/auth-controller');
const { createBotsController } = require('./controllers/bots-controller');
const { createConfigController } = require('./controllers/config-controller');
const { createQuestionsController } = require('./controllers/questions-controller');
const { createLectureController } = require('./controllers/lecture-controller');

function createHttpApp({ useCases, settings, paths, logger, events = {} }) {
  const router = buildRouter({
    auth: createAuthController(useCases),
    bots: createBotsController({ ...useCases, logger: logger.child('live') }),
    questions: createQuestionsController(useCases),
    config: createConfigController(settings.publicConfig),
    lectures: createLectureController({ useCases, events: events.lecture, maxUploadBytes: settings.maxUploadBytes, logger: logger.child('lecture-http') }),
  });
  const serveStatic = createStaticHandler({
    rootDir: paths.publicDir,
    index: 'sidepanel.html',
    aliases: { '/sdk/meet.addons.mjs': paths.meetAddonsSdk },
  });
  return createHttpServer({
    router,
    serveStatic,
    authenticateRequest: createAuthenticator(useCases),
    logger: logger.child('http'),
  });
}

module.exports = { createHttpApp };
