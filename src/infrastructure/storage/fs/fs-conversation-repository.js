const fs = require('fs');
const path = require('path');
const { ConversationRepository } = require('../../../application/ports/conversation-repository');

const SAFE_ID = /^[\w-]+$/;
const GENERAL = 'general';

class FsConversationRepository extends ConversationRepository {
  constructor({ rootDir = 'conversations' } = {}) {
    super();
    this.rootDir = rootDir;
  }

  file({ scope, clientId }) {
    const dir = scope || GENERAL;
    if (!SAFE_ID.test(dir) || !SAFE_ID.test(clientId)) throw new Error('invalid conversation key');
    return path.join(this.rootDir, dir, `${clientId}.jsonl`);
  }

  async history(key) {
    const file = this.file(key);
    if (!fs.existsSync(file)) return [];
    return fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  }

  async append(key, messages) {
    const file = this.file(key);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, messages.map((m) => JSON.stringify(m) + '\n').join(''));
  }
}

module.exports = { FsConversationRepository };
