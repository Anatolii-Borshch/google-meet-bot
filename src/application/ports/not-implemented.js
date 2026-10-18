function notImplemented(port, method) {
  return new Error(`${port}.${method}() not implemented`);
}

module.exports = { notImplemented };
