const { Router } = require('./router');

const LECTURE = '\\/api\\/lectures\\/(?<id>[a-z0-9-]+)';

function buildRouter({ auth, bots, questions, config, lectures }) {
  const lecture = (suffix) => new RegExp(`^${LECTURE}${suffix}$`);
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
    .add('GET', /^\/api\/conversation$/, questions.history)
    .add('POST', /^\/api\/sessions\/(?<id>[^/]+)\/lecture$/, lectures.create)
    .add('GET', /^\/api\/sessions\/(?<id>[^/]+)\/lecture$/, lectures.forSession)
    .add('GET', lecture(''), lectures.get)
    .add('PUT', lecture('\\/slides'), lectures.upload)
    .add('PUT', lecture('\\/script'), lectures.editScript)
    .add('POST', lecture('\\/prepare'), lectures.prepare)
    .add('POST', lecture('\\/start'), lectures.start)
    .add('POST', lecture('\\/pause'), lectures.pause)
    .add('POST', lecture('\\/resume'), lectures.resume)
    .add('POST', lecture('\\/stop'), lectures.stop)
    .add('POST', lecture('\\/goto'), lectures.goto)
    .add('GET', lecture('\\/events'), lectures.events, { acceptsStreamToken: true });
}

module.exports = { buildRouter };
