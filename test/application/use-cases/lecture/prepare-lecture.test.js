const { test } = require('node:test');
const assert = require('node:assert');
const { lectureSetup, readyLecture, ORGANIZER, GUEST } = require('../../../support/lecture-setup');
const { readText, readFixture } = require('../../../support/fixtures');
const { ErrorCode } = require('../../../../src/application/errors');

const code = (c) => (err) => err.code === c;

test('create: organizer of the meeting creates a lecture, others are refused', async () => {
  const setup = lectureSetup();
  const { createLecture } = setup.useCases;
  const lecture = await createLecture.execute({ sessionId: 'session-1', plan: 'p', text: 'some text', language: 'uk', requester: ORGANIZER });
  assert.strictEqual(lecture.meetingCode, 'abc-defg-hij');
  assert.strictEqual(lecture.status, 'draft');
  assert.ok(await setup.repository.get(lecture.id));
  await assert.rejects(() => createLecture.execute({ sessionId: 'session-1', text: 't', language: 'uk', requester: GUEST }), code(ErrorCode.FORBIDDEN));
  await assert.rejects(() => createLecture.execute({ sessionId: 'nope', text: 't', language: 'uk', requester: ORGANIZER }), code(ErrorCode.NOT_FOUND));
  await assert.rejects(() => createLecture.execute({ text: 't', language: 'uk', requester: null }), code(ErrorCode.UNAUTHENTICATED));
  await assert.rejects(() => createLecture.execute({ sessionId: 'session-1', text: '  ', language: 'uk', requester: ORGANIZER }), code(ErrorCode.INVALID_INPUT));
  await assert.rejects(() => createLecture.execute({ sessionId: 'session-1', text: 't', language: 'Ukrainian!', requester: ORGANIZER }), code(ErrorCode.INVALID_INPUT));
});

test('create without a meeting: only the owner controls it', async () => {
  const setup = lectureSetup();
  const lecture = await setup.useCases.createLecture.execute({ text: 'text', language: 'en', requester: GUEST });
  assert.strictEqual(lecture.meetingCode, null);
  const own = await setup.useCases.getLecture.execute({ lectureId: lecture.id, requester: GUEST });
  assert.strictEqual(own.canControl, true);
  const other = await setup.useCases.getLecture.execute({ lectureId: lecture.id, requester: ORGANIZER });
  assert.strictEqual(other.canControl, false);
});

test('upload: checks the file and the requester', async () => {
  const setup = lectureSetup();
  const { createLecture, uploadLectureSlides } = setup.useCases;
  const lecture = await createLecture.execute({ sessionId: 'session-1', text: 'text', language: 'uk', requester: ORGANIZER });
  const upload = (bytes, extra = {}) => uploadLectureSlides.execute({ lectureId: lecture.id, bytes, requester: ORGANIZER, ...extra });
  await assert.rejects(() => upload(Buffer.alloc(0)), code(ErrorCode.INVALID_INPUT));
  await assert.rejects(() => upload(Buffer.from('MZ executable file')), code(ErrorCode.UNSUPPORTED));
  await assert.rejects(() => upload(readFixture('slides-uk.pdf'), { type: 'pptx' }), code(ErrorCode.UNSUPPORTED));
  await assert.rejects(() => upload(Buffer.alloc(2 * 1024 * 1024, 1)), code(ErrorCode.TOO_LARGE));
  await assert.rejects(() => upload(readFixture('slides-uk.pdf'), { requester: GUEST }), code(ErrorCode.FORBIDDEN));
  await assert.rejects(() => uploadLectureSlides.execute({ lectureId: 'lecture-none', bytes: readFixture('slides-uk.pdf'), requester: ORGANIZER }), code(ErrorCode.NOT_FOUND));
  await upload(readFixture('slides-uk.pptx'));
  assert.strictEqual((await setup.repository.readUpload(lecture.id)).type, 'pptx');
  await upload(readFixture('slides-uk.pdf'), { type: 'pdf' });
  assert.strictEqual(lecture.sourceType, 'pdf');
});

test('prepare: converts, renders, writes the script and voices the first sentences', async () => {
  const setup = lectureSetup({ presynthSentences: 2 });
  const lecture = await readyLecture(setup);
  assert.strictEqual(lecture.status, 'ready');
  assert.strictEqual(lecture.slideCount, 6);
  assert.strictEqual(lecture.script.segments.length, 6);
  assert.deepStrictEqual(lecture.position, { segment: 0, sentence: 0 });
  assert.strictEqual(setup.synthesizer.calls.length, 2);
  assert.strictEqual(setup.synthesizer.calls[0].language, 'uk');
  assert.strictEqual(lecture.durations[0].length, 2);
  assert.strictEqual(setup.scriptWriter.calls[0].slideCount, 6);
  assert.strictEqual(setup.scriptWriter.calls[0].text, readText('lecture-uk.txt').trim());
  assert.ok((await setup.repository.readSlide(lecture.id, 6)).equals(Buffer.from('png-6')));
  assert.ok(await setup.repository.readSource(lecture.id));
  const steps = setup.published.filter((e) => e.type === 'prepare-step').map((e) => `${e.data.step}:${e.data.state}`);
  assert.deepStrictEqual(steps, ['convert:started', 'convert:done', 'render:started', 'render:done', 'script:started', 'script:done', 'voice:started', 'voice:done']);
  const stored = await setup.repository.get(lecture.id);
  assert.strictEqual(stored.status, 'ready');
  assert.strictEqual(setup.speech.has(lecture.script.sentenceAt({ segment: 0, sentence: 0 }), 'uk'), true);
});

test('prepare: a failing step returns the lecture to draft with the error', async () => {
  const setup = lectureSetup();
  setup.renderer.fail = true;
  const lecture = await setup.useCases.createLecture.execute({ sessionId: 'session-1', text: 'text', language: 'uk', requester: ORGANIZER });
  await setup.useCases.uploadLectureSlides.execute({ lectureId: lecture.id, bytes: readFixture('slides-uk.pdf'), requester: ORGANIZER });
  const { done } = await setup.useCases.prepareLecture.execute({ lectureId: lecture.id, requester: ORGANIZER });
  await done;
  assert.strictEqual(lecture.status, 'draft');
  assert.match(lecture.playback.error, /render failed/);
  assert.ok(setup.published.some((e) => e.type === 'prepare-step' && e.data.state === 'failed'));
  assert.strictEqual((await setup.repository.get(lecture.id)).playback.error, 'render failed');
});

test('prepare: a script that does not fit the slides fails, TTS failure only warns', async () => {
  const tooFew = lectureSetup({ slideCount: 3 });
  const lecture = await readyLecture(tooFew);
  assert.strictEqual(lecture.status, 'draft');
  assert.match(lecture.playback.error, /outside 1\.\.3/);

  const noVoice = lectureSetup();
  noVoice.synthesizer.fail = () => true;
  const voiced = await readyLecture(noVoice);
  assert.strictEqual(voiced.status, 'ready');
  assert.match(voiced.warning, /voice could not be prepared/);
});

test('prepare: refused without slides, twice at once, or by a guest', async () => {
  const setup = lectureSetup();
  const { createLecture, uploadLectureSlides, prepareLecture } = setup.useCases;
  const lecture = await createLecture.execute({ sessionId: 'session-1', text: 'text', language: 'uk', requester: ORGANIZER });
  await assert.rejects(() => prepareLecture.execute({ lectureId: lecture.id, requester: ORGANIZER }), code(ErrorCode.CONFLICT));
  await uploadLectureSlides.execute({ lectureId: lecture.id, bytes: readFixture('slides-uk.pdf'), requester: ORGANIZER });
  await assert.rejects(() => prepareLecture.execute({ lectureId: lecture.id, requester: GUEST }), code(ErrorCode.FORBIDDEN));
  let release;
  const gate = new Promise((r) => (release = r));
  const render = setup.renderer.render.bind(setup.renderer);
  setup.renderer.render = async (pdf) => {
    await gate;
    return render(pdf);
  };
  const first = await prepareLecture.execute({ lectureId: lecture.id, requester: ORGANIZER });
  assert.strictEqual(lecture.status, 'preparing');
  await assert.rejects(() => prepareLecture.execute({ lectureId: lecture.id, requester: ORGANIZER }), code(ErrorCode.CONFLICT));
  await assert.rejects(() => uploadLectureSlides.execute({ lectureId: lecture.id, bytes: readFixture('slides-uk.pdf'), requester: ORGANIZER }), code(ErrorCode.CONFLICT));
  release();
  await first.done;
  assert.strictEqual(lecture.status, 'ready');
});

function gateRenderer(setup) {
  let release;
  const gate = new Promise((r) => (release = r));
  const render = setup.renderer.render.bind(setup.renderer);
  setup.renderer.render = async (pdf) => {
    await gate;
    return render(pdf);
  };
  return () => release();
}

async function uploaded(setup) {
  const lecture = await setup.useCases.createLecture.execute({ sessionId: 'session-1', text: 'text', language: 'uk', requester: ORGANIZER });
  await setup.useCases.uploadLectureSlides.execute({ lectureId: lecture.id, bytes: readFixture('slides-uk.pdf'), requester: ORGANIZER });
  return lecture;
}

test('prepare: the lecture stays preparing until the first sentences are voiced', async () => {
  const setup = lectureSetup();
  let releaseVoice;
  const voiceGate = new Promise((r) => (releaseVoice = r));
  const synthesize = setup.synthesizer.synthesize.bind(setup.synthesizer);
  setup.synthesizer.synthesize = async (args) => {
    await voiceGate;
    return synthesize(args);
  };
  const lecture = await uploaded(setup);
  const { done } = await setup.useCases.prepareLecture.execute({ lectureId: lecture.id, requester: ORGANIZER });
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(lecture.status, 'preparing');
  await assert.rejects(() => setup.useCases.uploadLectureSlides.execute({ lectureId: lecture.id, bytes: readFixture('slides-uk.pdf'), requester: ORGANIZER }), code(ErrorCode.CONFLICT));
  releaseVoice();
  await done;
  assert.strictEqual(lecture.status, 'ready');
  assert.strictEqual(lecture.durations[0].length, 2);
});

test('prepare: stop cancels a running preparation and its late result is ignored', async () => {
  const setup = lectureSetup();
  const release = gateRenderer(setup);
  const lecture = await uploaded(setup);
  const { done } = await setup.useCases.prepareLecture.execute({ lectureId: lecture.id, requester: ORGANIZER });
  await setup.useCases.stopLecture.execute({ lectureId: lecture.id, requester: ORGANIZER });
  assert.strictEqual(lecture.status, 'draft');
  assert.match(lecture.playback.error, /cancelled/);
  const second = await setup.useCases.prepareLecture.execute({ lectureId: lecture.id, requester: ORGANIZER });
  release();
  await done;
  await second.done;
  assert.strictEqual(lecture.status, 'ready');
  assert.strictEqual(setup.scriptWriter.calls.length, 1);
});

test('prepare: a step that never finishes hits the deadline', async () => {
  const setup = lectureSetup();
  gateRenderer(setup);
  setup.useCases.prepareLecture.timeoutMs = 30;
  const lecture = await uploaded(setup);
  const { done } = await setup.useCases.prepareLecture.execute({ lectureId: lecture.id, requester: ORGANIZER });
  await done;
  assert.strictEqual(lecture.status, 'draft');
  assert.match(lecture.playback.error, /timed out during the render step/);
});

test('prepare: a throwing event listener does not break preparation', async () => {
  const setup = lectureSetup();
  const lecture = await uploaded(setup);
  setup.events.subscribe(lecture.id, () => {
    throw new Error('listener broke');
  });
  const { done } = await setup.useCases.prepareLecture.execute({ lectureId: lecture.id, requester: ORGANIZER });
  await done;
  assert.strictEqual(lecture.status, 'ready');
});

test('upload: a ZIP that is not a PowerPoint deck is refused', async () => {
  const setup = lectureSetup();
  const lecture = await setup.useCases.createLecture.execute({ sessionId: 'session-1', text: 'text', language: 'uk', requester: ORGANIZER });
  const docx = Buffer.concat([Buffer.from('PK\u0003\u0004'), Buffer.alloc(30), Buffer.from('[Content_Types].xml word/document.xml')]);
  await assert.rejects(() => setup.useCases.uploadLectureSlides.execute({ lectureId: lecture.id, bytes: docx, requester: ORGANIZER }), code(ErrorCode.UNSUPPORTED));
  assert.strictEqual(await setup.repository.readUpload(lecture.id), null);
});

test('get: anonymous requests are refused', async () => {
  const setup = lectureSetup();
  await assert.rejects(() => setup.useCases.getLecture.execute({ sessionId: 'session-1', requester: null }), code(ErrorCode.UNAUTHENTICATED));
});

test('get: anyone sees the lecture of a session, canControl only for the organizer', async () => {
  const setup = lectureSetup();
  const lecture = await readyLecture(setup);
  const guest = await setup.useCases.getLecture.execute({ sessionId: 'session-1', requester: GUEST });
  assert.strictEqual(guest.lecture.id, lecture.id);
  assert.strictEqual(guest.canControl, false);
  const organizer = await setup.useCases.getLecture.execute({ lectureId: lecture.id, requester: ORGANIZER });
  assert.strictEqual(organizer.canControl, true);
  await assert.rejects(() => setup.useCases.getLecture.execute({ sessionId: 'session-2', requester: GUEST }), code(ErrorCode.NOT_FOUND));
  await assert.rejects(() => setup.useCases.getLecture.execute({ lectureId: 'lecture-none', requester: GUEST }), code(ErrorCode.NOT_FOUND));
});
