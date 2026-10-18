const { meetingCode } = require('../../domain/meeting-code');

class SessionRegistry {
  constructor() {
    this.sessions = new Map();
  }

  add(session) {
    this.sessions.set(session.id, session);
    return session;
  }

  get(id) {
    return this.sessions.get(id) || null;
  }

  list() {
    return [...this.sessions.values()];
  }

  active() {
    return this.list().filter((s) => s.active);
  }

  findActiveByCode(code) {
    return this.active().find((s) => meetingCode(s.url) === code) || null;
  }
}

module.exports = { SessionRegistry };
