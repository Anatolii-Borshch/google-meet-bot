class Router {
  constructor() {
    this.routes = [];
  }

  add(method, pattern, handler, { isPublic = false, acceptsStreamToken = false } = {}) {
    this.routes.push({ method, pattern, handler, isPublic, acceptsStreamToken });
    return this;
  }

  match(method, pathname) {
    let pathMatched = false;
    for (const route of this.routes) {
      const m = pathname.match(route.pattern);
      if (!m) continue;
      pathMatched = true;
      if (route.method === method) return { route, params: m.groups || {} };
    }
    return pathMatched ? { notAllowed: true } : null;
  }
}

module.exports = { Router };
