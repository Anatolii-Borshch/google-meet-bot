const { test } = require('node:test');
const assert = require('node:assert');
const { Lecture } = require('../../src/domain/lecture/lecture');

const NOW = new Date('2026-11-22T17:00:00.000Z');

function makeLecture(id, { sessionId = 'session-1', createdAt = NOW } = {}) {
  return Lecture.create({ id, sessionId, ownerId: 'owner-123', language: 'en', plan: 'plan', sourceText: 'text', now: createdAt });
}

function lectureRepositoryContract(name, create) {
  test(`${name}: save and get round trip`, async () => {
    const { repo, cleanup } = await create();
    try {
      const lecture = makeLecture('lecture-aaaa');
      await repo.save(lecture);
      const loaded = await repo.get('lecture-aaaa');
      assert.deepStrictEqual(loaded.toJSON(), lecture.toJSON());
      assert.strictEqual(await repo.get('lecture-zzzz'), null);
      assert.strictEqual(await repo.get('../escape'), null);
    } finally {
      await cleanup();
    }
  });

  test(`${name}: finds the latest lecture of a session`, async () => {
    const { repo, cleanup } = await create();
    try {
      await repo.save(makeLecture('lecture-old1', { createdAt: new Date('2026-11-22T10:00:00Z') }));
      await repo.save(makeLecture('lecture-new1', { createdAt: new Date('2026-11-22T11:00:00Z') }));
      await repo.save(makeLecture('lecture-othr', { sessionId: 'session-2', createdAt: new Date('2026-11-22T12:00:00Z') }));
      assert.strictEqual((await repo.findLatestBySession('session-1')).id, 'lecture-new1');
      assert.strictEqual(await repo.findLatestBySession('session-9'), null);
      assert.strictEqual(await repo.findLatestBySession(null), null);
    } finally {
      await cleanup();
    }
  });

  test(`${name}: uploads replace each other, sources and slides are stored`, async () => {
    const { repo, cleanup } = await create();
    try {
      const id = 'lecture-bbbb';
      await repo.save(makeLecture(id));
      assert.strictEqual(await repo.readUpload(id), null);
      await repo.saveUpload(id, { type: 'pptx', bytes: Buffer.from('PK\u0003\u0004 deck') });
      await repo.saveUpload(id, { type: 'pdf', bytes: Buffer.from('%PDF-1.4 a') });
      const upload = await repo.readUpload(id);
      assert.strictEqual(upload.type, 'pdf');
      assert.strictEqual(upload.bytes.toString(), '%PDF-1.4 a');
      await assert.rejects(() => repo.saveUpload(id, { type: 'exe', bytes: Buffer.from('x') }));

      assert.strictEqual(await repo.readSource(id), null);
      await repo.saveSource(id, Buffer.from('%PDF-1.4 b'));
      assert.strictEqual((await repo.readSource(id)).toString(), '%PDF-1.4 b');

      await repo.saveSlides(id, [Buffer.from('one'), Buffer.from('two'), Buffer.from('three')]);
      assert.strictEqual((await repo.readSlide(id, 1)).toString(), 'one');
      assert.strictEqual((await repo.readSlide(id, 3)).toString(), 'three');
      assert.strictEqual(await repo.readSlide(id, 4), null);
      assert.strictEqual(await repo.readSlide(id, 0), null);
      await repo.saveSlides(id, [Buffer.from('new')]);
      assert.strictEqual((await repo.readSlide(id, 1)).toString(), 'new');
      assert.strictEqual(await repo.readSlide(id, 2), null);
    } finally {
      await cleanup();
    }
  });

  test(`${name}: invalid ids are refused on write`, async () => {
    const { repo, cleanup } = await create();
    try {
      await assert.rejects(() => repo.saveUpload('../etc', { type: 'pdf', bytes: Buffer.from('%PDF-') }));
      await assert.rejects(() => repo.saveSource('..\\x', Buffer.from('%PDF-')));
      await assert.rejects(() => repo.saveSlides('A/B', []));
    } finally {
      await cleanup();
    }
  });
}

module.exports = { lectureRepositoryContract, makeLecture };
