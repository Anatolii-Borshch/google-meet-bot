const { Router } = require('./router');

function buildRouter({ auth, bots, questions, config }) {
  return new Router()
    .add('GET', /^\/api\/config$/, config.get, { isPublic: true })
    .add('POST', /^\/api\/auth\/google$/, auth.signIn, { isPublic: true })
    .add('GET', /^\/api\/auth\/me$/, auth.me)
    .add('POST', /^\/api\/auth\/organizer$/, auth.verifyOrganizer)
    .add('POST', /^\/api\/auth\/stream-token$/, auth.streamToken)
    .add('GET', /^\/api\/bots$/, bots.list)
    .add('POST', /^\/api\/bots$/, bots.start)
    .add('GET', /^\/api\/bots\/(?<id>[^/]+)$/, bots.get)
    .add('DELETE', /^\/api\/bots\/(?<id>[^/]+)$/, bots.stop)
    .add('GET', /^\/api\/bots\/(?<id>[^/]+)\/events$/, bots.events, { acceptsStreamToken: true })
    .add('POST', /^\/api\/questions$/, questions.ask)
    .add('GET', /^\/api\/conversation$/, questions.history);
}

module.exports = { buildRouter };
