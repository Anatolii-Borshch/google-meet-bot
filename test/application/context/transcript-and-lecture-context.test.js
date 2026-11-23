const { test } = require('node:test');
const assert = require('node:assert');
const { TranscriptAndLectureContext } = require('../../../src/application/context/transcript-and-lecture-context');
const { AskQuestion } = require('../../../src/application/use-cases/ask-question');
const { Meeting } = require('../../../src/domain/meeting');
const { Lecture } = require('../../../src/domain/lecture/lecture');
const { SessionRegistry } = require('../../../src/application/services/session-registry');
const { FakeLogger, FakeClock } = require('../../support/fakes');
const { readJson, readText } = require('../../support/fixtures');

const sample = readJson('meeting-sample.json');

function sampleMeeting() {
  const meeting = new Meeting({ id: sample.id, url: sample.url, startedAt: new Date(sample.startedAt) });
  for (const [name, p] of Object.entries(sample.participants)) meeting.participants.set(name, p);
  meeting.utterances.push(...sample.utterances.map((u) => ({ ...u })));
  return meeting;
}

function sampleLecture({ playing = true } = {}) {
  const lecture = Lecture.create({ id: 'lecture-ctx1', sessionId: 'session-1', ownerId: 'owner-123', language: 'uk', plan: readText('plan-uk.txt'), sourceText: readText('lecture-uk.txt'), now: new Date(sample.startedAt) });
  lecture.attachSlides({ sourceType: 'pdf' });
  lecture.startPreparing();
  lecture.setSlideCount(6);
  lecture.prepared(readJson('script-valid.json').script);
  if (playing) {
    lecture.playback.start();
    lecture.playback.goToSlide(3, 6);
  }
  return lecture;
}

test('context has the transcript, then the lecture plan and the script by slide', () => {
  const context = new TranscriptAndLectureContext().build(sampleMeeting(), { live: true, lecture: sampleLecture() });
  assert.match(context, /Participants: Anna, Boris/);
  assert.match(context, /\[00:56\] Anna: Вибачте, а що означає, що сервер не зберігає стан\?/);
  assert.match(context, /Lecture \(uk, 6 slides, being delivered now, at slide 3 of 6\)/);
  assert.match(context, /lines by "Meet Assistant" in the transcript are this lecture/);
  assert.ok(context.includes(readText('plan-uk.txt').trim().split('\n')[0]));
  assert.match(context, /\[slide 3\] Метод GET читає ресурс/);
  assert.match(context, /\[slide 6\] Підсумуємо\./);
  assert.ok(context.indexOf('Transcript:') < context.indexOf('Lecture script by slide:'));
});

test('without a started lecture the context is the plain transcript with the full budget', () => {
  const builder = new TranscriptAndLectureContext({ maxChars: 400 });
  const plain = builder.build(sampleMeeting(), { live: false });
  assert.doesNotMatch(plain, /Lecture/);
  const draft = Lecture.create({ id: 'lecture-ctx2', ownerId: 'owner-123', language: 'uk', sourceText: 'x', now: new Date() });
  assert.strictEqual(builder.build(sampleMeeting(), { lecture: draft }), plain);
  assert.strictEqual(builder.build(sampleMeeting(), { lecture: sampleLecture({ playing: false }) }), plain);
  const transcriptLines = (text) => text.split('\n').filter((l) => /^\[\d\d:\d\d\]/.test(l)).length;
  const withLecture = builder.build(sampleMeeting(), { lecture: sampleLecture() });
  assert.ok(transcriptLines(plain) > transcriptLines(withLecture));
});

test('the lecture section is capped by its share of the budget', () => {
  const context = new TranscriptAndLectureContext({ maxChars: 1000, lectureShare: 0.3 }).build(sampleMeeting(), { lecture: sampleLecture() });
  const section = context.slice(context.indexOf('Lecture ('));
  assert.ok(section.length <= 300 + 40, `section is ${section.length} chars`);
  assert.match(section, /cut to 300 characters/);
});

test('AskQuestion puts the lecture of the session into the system prompt', async () => {
  const registry = new SessionRegistry();
  registry.add({ id: 'session-1', url: sample.url, active: true, meeting: sampleMeeting() });
  const seen = [];
  const languageModel = {
    async *stream({ system }) {
      seen.push(system);
      yield { text: 'Метод GET читає ресурс (slide 3).' };
    },
  };
  const conversations = { history: async () => [], append: async () => {} };
  const lectures = { findForSession: async (id) => (id === 'session-1' ? sampleLecture() : null) };
  const ask = new AskQuestion({ registry, conversations, languageModel, contextBuilder: new TranscriptAndLectureContext(), clock: new FakeClock(), logger: new FakeLogger(), lectures });
  const events = await ask.execute({ userId: 'guest-0001', sessionId: 'session-1', question: 'Що робить метод GET?' });
  const parts = [];
  for await (const e of events) parts.push(e.type);
  assert.deepStrictEqual(parts, ['token', 'done']);
  assert.match(seen[0], /Lecture script by slide:/);
  assert.match(seen[0], /\[slide 3\] Метод GET читає ресурс/);
  assert.match(seen[0], /being delivered now, at slide 3 of 6/);
  assert.match(seen[0], /name the slide numbers/);
});

test('AskQuestion still answers when the lecture lookup fails', async () => {
  const registry = new SessionRegistry();
  registry.add({ id: 'session-1', url: sample.url, active: true, meeting: sampleMeeting() });
  const seen = [];
  const languageModel = {
    async *stream({ system }) {
      seen.push(system);
      yield { text: 'ok' };
    },
  };
  const lectures = { findForSession: async () => Promise.reject(new Error('disk')) };
  const logger = new FakeLogger();
  const ask = new AskQuestion({ registry, conversations: { history: async () => [], append: async () => {} }, languageModel, contextBuilder: new TranscriptAndLectureContext(), clock: new FakeClock(), logger, lectures });
  for await (const _ of await ask.execute({ userId: 'guest-0001', sessionId: 'session-1', question: 'hi' }));
  assert.doesNotMatch(seen[0], /Lecture script/);
  assert.ok(logger.lines.some(([level, line]) => level === 'warn' && /lecture lookup failed/.test(line)));
});
