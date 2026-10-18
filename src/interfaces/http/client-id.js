function clientIdOf(req, url) {
  return req.headers['x-client-id'] || url.searchParams.get('client') || null;
}

function requesterOf(req, url) {
  return { clientId: clientIdOf(req, url), isMeetingOrganizer: false };
}

module.exports = { clientIdOf, requesterOf };
