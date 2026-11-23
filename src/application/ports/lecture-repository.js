const { notImplemented } = require('./not-implemented');

class LectureRepository {
  async save() {
    throw notImplemented('LectureRepository', 'save');
  }

  async get() {
    throw notImplemented('LectureRepository', 'get');
  }

  async findLatestBySession() {
    throw notImplemented('LectureRepository', 'findLatestBySession');
  }

  async saveUpload() {
    throw notImplemented('LectureRepository', 'saveUpload');
  }

  async readUpload() {
    throw notImplemented('LectureRepository', 'readUpload');
  }

  async saveSource() {
    throw notImplemented('LectureRepository', 'saveSource');
  }

  async readSource() {
    throw notImplemented('LectureRepository', 'readSource');
  }

  async saveSlides() {
    throw notImplemented('LectureRepository', 'saveSlides');
  }

  async readSlide() {
    throw notImplemented('LectureRepository', 'readSlide');
  }
}

module.exports = { LectureRepository };
