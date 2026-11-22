const fs = require('fs');
const path = require('path');
const { UserRepository } = require('../../../application/ports/user-repository');

class FsUserRepository extends UserRepository {
  constructor({ file = 'data/users.json', clock }) {
    super();
    this.file = file;
    this.clock = clock;
  }

  readAll() {
    if (!fs.existsSync(this.file)) return {};
    return JSON.parse(fs.readFileSync(this.file, 'utf8'));
  }

  async upsert(user) {
    const users = this.readAll();
    const now = this.clock.now().toISOString();
    users[user.id] = { ...users[user.id], ...user, firstSeen: users[user.id]?.firstSeen || now, lastSignIn: now };
    fs.mkdirSync(path.dirname(path.resolve(this.file)), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(users, null, 2));
    return users[user.id];
  }

  async get(id) {
    return this.readAll()[id] || null;
  }
}

module.exports = { FsUserRepository };
