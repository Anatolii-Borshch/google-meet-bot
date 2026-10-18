const fs = require('fs');
const path = require('path');

const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function resolveInside(rootDir, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const full = path.resolve(rootDir, '.' + decoded);
  return full.startsWith(rootDir + path.sep) ? full : null;
}

function createStaticHandler({ rootDir, index, aliases = {} }) {
  const root = path.resolve(rootDir);
  return (pathname, res) => {
    const file = aliases[pathname] || resolveInside(root, pathname === '/' ? `/${index}` : pathname);
    const type = file && TYPES[path.extname(file)];
    if (!type || !fs.existsSync(file) || !fs.statSync(file).isFile()) return false;
    res.writeHead(200, { 'Content-Type': type });
    fs.createReadStream(file).pipe(res);
    return true;
  };
}

module.exports = { createStaticHandler };
