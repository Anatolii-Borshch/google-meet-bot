const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { FsLectureRepository } = require('../../../src/infrastructure/storage/fs/fs-lecture-repository');
const { lectureRepositoryContract, makeLecture } = require('../../contracts/lecture-repository-contract');
const { InMemoryLectureRepository } = require('../../support/fakes');
const { makeTempDir, removeDir } = require('../../support/temp-dir');

lectureRepositoryContract('InMemoryLectureRepository', async () => ({ repo: new InMemoryLectureRepository(), cleanup: async () => {} }));

lectureRepositoryContract('FsLectureRepository', async () => {
  const dir = makeTempDir('lectures-');
  return { repo: new FsLectureRepository({ rootDir: dir }), cleanup: async () => removeDir(dir) };
});

test('FsLectureRepository lays out lecture.json, upload, source.pdf and slides/NN.png', async () => {
  const dir = makeTempDir('lectures-');
  try {
    const repo = new FsLectureRepository({ rootDir: dir });
    const id = 'lecture-layout';
    await repo.save(makeLecture(id));
    await repo.saveUpload(id, { type: 'pdf', bytes: Buffer.from('%PDF-1.4') });
    await repo.saveSource(id, Buffer.from('%PDF-1.4'));
    await repo.saveSlides(id, Array.from({ length: 12 }, () => Buffer.from('png')));
    const files = fs.readdirSync(path.join(dir, id)).sort();
    assert.deepStrictEqual(files, ['lecture.json', 'slides', 'source.pdf', 'upload.pdf']);
    const slides = fs.readdirSync(path.join(dir, id, 'slides'));
    assert.ok(slides.includes('01.png') && slides.includes('12.png'));
    assert.ok(!fs.readdirSync(path.join(dir, id)).some((f) => f.endsWith('.tmp')));
  } finally {
    removeDir(dir);
  }
});

test('FsLectureRepository skips broken lecture.json files when searching', async () => {
  const dir = makeTempDir('lectures-');
  try {
    const repo = new FsLectureRepository({ rootDir: dir });
    await repo.save(makeLecture('lecture-good'));
    fs.mkdirSync(path.join(dir, 'lecture-bad1'));
    fs.writeFileSync(path.join(dir, 'lecture-bad1', 'lecture.json'), '{not json');
    fs.mkdirSync(path.join(dir, 'NOT_VALID'));
    assert.strictEqual((await repo.findLatestBySession('session-1')).id, 'lecture-good');
  } finally {
    removeDir(dir);
  }
});

test('FsLectureRepository with a missing root finds nothing', async () => {
  const dir = makeTempDir('lectures-');
  try {
    const repo = new FsLectureRepository({ rootDir: path.join(dir, 'missing') });
    assert.strictEqual(await repo.findLatestBySession('session-1'), null);
    assert.strictEqual(await repo.get('lecture-none'), null);
  } finally {
    removeDir(dir);
  }
});
