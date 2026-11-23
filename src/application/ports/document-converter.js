const { notImplemented } = require('./not-implemented');

class DocumentConverter {
  async toPdf() {
    throw notImplemented('DocumentConverter', 'toPdf');
  }
}

module.exports = { DocumentConverter };
