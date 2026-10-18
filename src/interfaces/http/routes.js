const { Router } = require('./router');

function buildRouter({ bots, questions, config }) {
  return new Router()
    .add('GET', /^\/api\/config$/, config.get, { isPublic: true })
    .add('GET', /^\/api\/bots$/, bots.list)
    .add('POST', /^\/api\/bots$/, bots.start)
    .add('GET', /^\/api\/bots\/(?<id>[^/]+)$/, bots.get)
    .add('DELETE', /^\/api\/bots\/(?<id>[^/]+)$/, bots.stop)
    .add('GET', /^\/api\/bots\/(?<id>[^/]+)\/events$/, bots.events)
    .add('POST', /^\/api\/questions$/, questions.ask)
    .add('GET', /^\/api\/conversation$/, questions.history);
}

module.exports = { buildRouter };
