const { notImplemented } = require('./not-implemented');

class ContextBuilder {
  build() {
    throw notImplemented('ContextBuilder', 'build');
  }
}

module.exports = { ContextBuilder };
