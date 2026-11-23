const fs = require('fs');
const path = require('path');

const TMP_ROOT = path.join(__dirname, '..', '..', '.tmp');

function makeTempDir(prefix = 'test-') {
  fs.mkdirSync(TMP_ROOT, { recursive: true });
  return fs.mkdtempSync(path.join(TMP_ROOT, prefix));
}

function removeDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

module.exports = { makeTempDir, removeDir, TMP_ROOT };
