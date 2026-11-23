const { notImplemented } = require('./not-implemented');

class SlideRenderer {
  async render() {
    throw notImplemented('SlideRenderer', 'render');
  }
}

module.exports = { SlideRenderer };
