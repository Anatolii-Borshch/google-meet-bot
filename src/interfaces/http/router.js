class Router {
  constructor() {
    this.routes = [];
  }

  add(method, pattern, handler, { isPublic = false } = {}) {
    this.routes.push({ method, pattern, handler, isPublic });
    return this;
  }

  match(method, pathname) {
    let pathMatched = false;
    for (const route of this.routes) {
      const m = pathname.match(route.pattern);
      if (!m) continue;
      pathMatched = true;
      if (route.method === method) return { handler: route.handler, params: m.groups || {}, isPublic: route.isPublic };
    }
    return pathMatched ? { notAllowed: true } : null;
  }
}

module.exports = { Router };
