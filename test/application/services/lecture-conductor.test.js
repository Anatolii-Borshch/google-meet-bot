const { test } = require('node:test');
const assert = require('node:assert');
const { lectureSetup, readyLecture, ORGANIZER, GUEST } = require('../../support/lecture-setup');
const { FakeLiveSession, settle } = require('../../support/fake-session');
const { readJson } = require('../../support/fixtures');
const { ErrorCode } = require('../../../src/application/errors');

const script = readJson('script-valid.json').script;
const sentence = (segment, index) => script.segments[segment].sentences[index];
const code = (c) => (err) => err.code === c;

async function waitFor(condition, what = 'condition') {
  for (let i = 0; i < 200; i++) {
    if (condition()) return;
    await settle(1);
  }
  throw new Error(`timed out waiting for ${what}`);
}

async function playing({ interruptSec = 1.5 } = {}) {
  const session = new FakeLiveSession();
  const setup = lectureSetup({ sessions: [session], interruptSec });
  const lecture = await readyLecture(setup);
  await setup.useCases.startLecture.execute({ lectureId: lecture.id, sessionId: session.id, requester: ORGANIZER });
  await waitFor(() => session.speakingNow, 'first sentence');
  const control = (name, extra = {}) => setup.useCases[name].execute({ lectureId: lecture.id, requester: ORGANIZER, ...extra });
  const say = async (count = 1) => {
    for (let i = 0; i < count; i++) {
      await waitFor(() => session.speakingNow, 'speech');
      session.finishSpeaking();
      await settle();
    }
  };
  return { setup, session, lecture, control, say };
}

const lastEvent = (setup, type) => [...setup.published].reverse().find((e) => e.type === type)?.data;

test('plays the whole lecture: slides change at the marks, narration is recorded, media is cleaned up', async () => {
  const { setup, session, lecture, say } = await playing();
  assert.deepStrictEqual(session.calls.slice(0, 3), [['showImage', 'png-1'], ['camera', true], ['microphone', true]]);
  await say(21);
  await waitFor(() => lecture.status === 'finished', 'finish');
  assert.deepStrictEqual(session.callsOf('showImage').map((c) => c[1]), ['png-1', 'png-2', 'png-3', 'png-4', 'png-5', 'png-6']);
  assert.strictEqual(session.narration.length, 21);
  assert.strictEqual(session.narration[0].text, sentence(0, 0));
  assert.ok(session.narration.every((n, i) => i === 0 || n.start >= session.narration[i - 1].end));
  assert.deepStrictEqual(session.calls.slice(-4), [['stopSpeaking'], ['clearImage'], ['microphone', false], ['camera', false]]);
  assert.strictEqual(lecture.playback.endReason, 'finished');
  assert.strictEqual(lecture.durations.flat().filter((d) => d > 0).length, 21);
  assert.strictEqual(setup.timers.active, 0);
  assert.strictEqual(session.listenerCount('speaking'), 0);
  assert.strictEqual(setup.conductors.get(lecture.id), null);
  assert.strictEqual((await setup.repository.get(lecture.id)).status, 'finished');
  assert.strictEqual(lastEvent(setup, 'status').status, 'finished');
});

test('interruption at the threshold pauses at once; resume replays the sentence from its start', async () => {
  const { setup, session, lecture, control, say } = await playing();
  await say(2);
  const interrupted = { ...lecture.position };
  session.speak(['Anna']);
  setup.clock.advance(1400);
  setup.timers.tick();
  await settle();
  assert.strictEqual(lecture.status, 'playing');
  setup.clock.advance(100);
  setup.timers.tick();
  await settle();
  assert.strictEqual(lecture.status, 'paused');
  assert.deepStrictEqual(lecture.playback.pause, { reason: 'interrupted', by: 'Anna' });
  assert.deepStrictEqual(lastEvent(setup, 'interrupted'), { by: 'Anna' });
  assert.ok(session.callsOf('stopSpeaking').length >= 1);
  assert.strictEqual(session.speakingNow, false);
  assert.deepStrictEqual(session.calls[session.calls.length - 1], ['microphone', false]);
  assert.strictEqual(session.narration.length, 2);
  assert.deepStrictEqual(lecture.position, interrupted);

  session.speak([]);
  await control('resumeLecture');
  await say(1);
  assert.strictEqual(lecture.status, 'playing');
  assert.strictEqual(session.narration[2].text, sentence(0, 2));
});

test('speech just below the threshold, or by the assistant itself, does not pause', async () => {
  const { setup, session, lecture } = await playing();
  session.speak(['Anna']);
  setup.clock.advance(1400);
  setup.timers.tick();
  session.speak([]);
  setup.clock.advance(1000);
  setup.timers.tick();
  session.speak(['Meet Assistant']);
  setup.clock.advance(5000);
  setup.timers.tick();
  await settle();
  assert.strictEqual(lecture.status, 'playing');
});

test('organizer pause and resume mid-sentence', async () => {
  const { session, lecture, control, say } = await playing();
  await say(1);
  await control('pauseLecture');
  assert.deepStrictEqual(lecture.playback.pause, { reason: 'organizer', by: null });
  assert.strictEqual(session.speakingNow, false);
  await control('pauseLecture');
  await assert.rejects(() => control('resumeLecture').then(() => control('resumeLecture')), code(ErrorCode.CONFLICT));
  await say(1);
  assert.deepStrictEqual(session.narration.map((n) => n.text), [sentence(0, 0), sentence(0, 1)]);
});

test('goToSlide while speaking cuts the sentence and continues on the new slide', async () => {
  const { session, lecture, control, say } = await playing();
  await control('goToSlide', { slide: 4 });
  await waitFor(() => session.speakingNow && lecture.position.segment === 3, 'slide 4');
  assert.deepStrictEqual(session.callsOf('showImage').map((c) => c[1]), ['png-1', 'png-4']);
  await say(1);
  assert.deepStrictEqual(session.narration.map((n) => n.text), [sentence(3, 0)]);
  await control('goToSlide', { direction: 'previous' });
  await waitFor(() => lecture.position.segment === 2 && session.speakingNow, 'previous');
  await control('goToSlide', { direction: 'next' });
  await waitFor(() => lecture.position.segment === 3 && session.speakingNow, 'next');
  await assert.rejects(() => control('goToSlide', { slide: 9 }), code(ErrorCode.INVALID_INPUT));
  await assert.rejects(() => control('goToSlide', { direction: 'up' }), code(ErrorCode.INVALID_INPUT));
});

test('stop during speech silences the bot and turns everything off', async () => {
  const { setup, session, lecture, control } = await playing();
  await control('stopLecture');
  assert.strictEqual(lecture.status, 'stopped');
  assert.strictEqual(session.speakingNow, false);
  assert.deepStrictEqual(session.calls.slice(-4), [['stopSpeaking'], ['clearImage'], ['microphone', false], ['camera', false]]);
  await settle();
  assert.strictEqual(session.callsOf('say').length, 1);
  assert.strictEqual(setup.timers.active, 0);
  assert.strictEqual(setup.conductors.get(lecture.id), null);
  await assert.rejects(() => control('stopLecture'), code(ErrorCode.CONFLICT));
});

test('the meeting ending mid-lecture detaches it at its position without touching the bot', async () => {
  const { setup, session, lecture, say } = await playing();
  await say(5);
  const before = session.calls.length;
  session.end('meeting ended or bot removed');
  await waitFor(() => lecture.status === 'ready', 'detach');
  assert.deepStrictEqual(lecture.position, { segment: 1, sentence: 1 });
  assert.match(lecture.warning, /the meeting ended \(meeting ended or bot removed\); press Start to continue from slide 2/);
  await settle();
  assert.strictEqual(session.calls.length, before);
  assert.strictEqual(setup.timers.active, 0);
  assert.strictEqual(setup.conductors.get(lecture.id), null);
});

test('the real bot stop order (cut, then say fails, then ended) ends ready without a stale warning', async () => {
  const { session, lecture } = await playing();
  session.failSay = new Error('the bot is not in the meeting');
  await session.stopSpeaking();
  await settle();
  session.end('stop command');
  await waitFor(() => lecture.status === 'ready', 'detach');
  assert.match(lecture.warning, /^the meeting ended \(stop command\)/);
  assert.deepStrictEqual(lecture.position, { segment: 0, sentence: 0 });
});

test('pause then resume at once keeps one loop and the microphone ends on', async () => {
  const { session, lecture, control, say } = await playing();
  const pausing = control('pauseLecture');
  const resuming = pausing.then(() => control('resumeLecture'));
  await resuming;
  await waitFor(() => session.speakingNow, 'replay');
  await settle();
  assert.strictEqual(session.mic, true);
  assert.strictEqual(lecture.status, 'playing');
  const saysBefore = session.callsOf('say').length;
  await say(1);
  await waitFor(() => session.speakingNow, 'next sentence');
  assert.strictEqual(session.callsOf('say').length, saysBefore + 1);
  assert.strictEqual(session.narration.length, 1);
});

test('a microphone that cannot be turned on pauses the lecture with a warning', async () => {
  const session = new FakeLiveSession();
  session.micResult = false;
  const setup = lectureSetup({ sessions: [session] });
  const lecture = await readyLecture(setup);
  await setup.useCases.startLecture.execute({ lectureId: lecture.id, sessionId: session.id, requester: ORGANIZER });
  await waitFor(() => lecture.status === 'paused', 'pause');
  assert.match(lecture.warning, /microphone could not be turned on/);
  assert.strictEqual(session.callsOf('say').length, 0);
  session.micResult = true;
  await setup.useCases.resumeLecture.execute({ lectureId: lecture.id, requester: ORGANIZER });
  await waitFor(() => session.speakingNow, 'speech after resume');
  assert.strictEqual(session.mic, true);
});

test('stop during start leaves the microphone and camera off', async () => {
  const session = new FakeLiveSession();
  const setup = lectureSetup({ sessions: [session] });
  const lecture = await readyLecture(setup);
  let release;
  session.deviceGate = new Promise((r) => (release = r));
  const starting = setup.useCases.startLecture.execute({ lectureId: lecture.id, sessionId: session.id, requester: ORGANIZER });
  await waitFor(() => session.callsOf('camera').length === 1, 'camera click');
  const stopping = setup.useCases.stopLecture.execute({ lectureId: lecture.id, requester: ORGANIZER });
  release();
  session.deviceGate = null;
  await starting;
  await stopping;
  await settle();
  assert.strictEqual(lecture.status, 'stopped');
  assert.strictEqual(session.mic, false);
  assert.strictEqual(session.camera, false);
  assert.strictEqual(session.callsOf('say').length, 0);
  assert.strictEqual(setup.timers.active, 0);
});

test('only the organizer controls the lecture (403), others still read it', async () => {
  const { setup, lecture } = await playing();
  for (const name of ['pauseLecture', 'resumeLecture', 'stopLecture', 'goToSlide', 'startLecture']) {
    await assert.rejects(() => setup.useCases[name].execute({ lectureId: lecture.id, sessionId: 'session-1', slide: 2, requester: GUEST }), code(ErrorCode.FORBIDDEN), name);
  }
  const view = await setup.useCases.getLecture.execute({ sessionId: 'session-1', requester: GUEST });
  assert.strictEqual(view.lecture.status, 'playing');
  assert.strictEqual(view.canControl, false);
});

test('start is refused before the bot joins, twice, or before preparing', async () => {
  const session = new FakeLiveSession({ status: 'waiting' });
  const setup = lectureSetup({ sessions: [session] });
  const draft = await setup.useCases.createLecture.execute({ sessionId: session.id, text: 'text', language: 'uk', requester: ORGANIZER });
  const lecture = await readyLecture(setup);
  const start = () => setup.useCases.startLecture.execute({ lectureId: lecture.id, sessionId: session.id, requester: ORGANIZER });
  await assert.rejects(start, code(ErrorCode.CONFLICT));
  await assert.rejects(() => setup.useCases.startLecture.execute({ lectureId: lecture.id, sessionId: 'nope', requester: ORGANIZER }), code(ErrorCode.NOT_FOUND));
  session.status = 'recording';
  await assert.rejects(() => setup.useCases.startLecture.execute({ lectureId: draft.id, sessionId: session.id, requester: ORGANIZER }), code(ErrorCode.CONFLICT));
  await start();
  await assert.rejects(start, code(ErrorCode.CONFLICT));
  await assert.rejects(() => setup.useCases.pauseLecture.execute({ lectureId: draft.id, requester: ORGANIZER }), code(ErrorCode.CONFLICT));
  await assert.rejects(() => setup.useCases.createLecture.execute({ sessionId: session.id, text: 'text', language: 'uk', requester: ORGANIZER }), code(ErrorCode.CONFLICT));
});

test('a voice failure pauses with a warning; resume retries', async () => {
  const { setup, session, lecture, control, say } = await playing();
  let failing = true;
  setup.synthesizer.fail = (text) => failing && text === sentence(0, 2);
  await say(2);
  await waitFor(() => lecture.status === 'paused', 'pause on failure');
  assert.match(lecture.warning, /voice could not be generated: tts failed/);
  assert.strictEqual(lecture.playback.pause.reason, 'organizer');
  failing = false;
  await control('resumeLecture');
  assert.strictEqual(lecture.warning, null);
  await say(1);
  assert.strictEqual(session.narration[2].text, sentence(0, 2));
});

test('a bot that cannot speak pauses the lecture instead of looping', async () => {
  const { session, lecture, say } = await playing();
  session.failSay = new Error('the bot is not in the meeting');
  await say(1);
  await waitFor(() => lecture.status === 'paused', 'pause on bot failure');
  assert.match(lecture.warning, /could not speak/);
  assert.strictEqual(session.callsOf('say').length, 2);
});

test('without a running conductor: goto moves a ready lecture, the script can be edited, stop works', async () => {
  const session = new FakeLiveSession();
  const setup = lectureSetup({ sessions: [session] });
  const lecture = await readyLecture(setup);
  const control = (name, extra = {}) => setup.useCases[name].execute({ lectureId: lecture.id, requester: ORGANIZER, ...extra });
  await control('goToSlide', { slide: '3' });
  assert.deepStrictEqual(lecture.position, { segment: 2, sentence: 0 });
  assert.strictEqual(lastEvent(setup, 'progress').slide, 3);
  const edited = { segments: [{ slide: 1, sentences: ['Hello.'] }, { slide: 6, sentences: ['Bye.'] }] };
  await control('editLectureScript', { script: edited });
  assert.strictEqual(lecture.script.sentenceCount(), 2);
  assert.deepStrictEqual(lecture.position, { segment: 0, sentence: 0 });
  await assert.rejects(() => control('editLectureScript', { script: { segments: [{ slide: 7, sentences: ['x'] }] } }), code(ErrorCode.INVALID_INPUT));
  await assert.rejects(() => setup.useCases.editLectureScript.execute({ lectureId: lecture.id, script: edited, requester: GUEST }), code(ErrorCode.FORBIDDEN));
  await control('stopLecture');
  assert.strictEqual(lecture.status, 'stopped');
  await assert.rejects(() => control('editLectureScript', { script: edited }), code(ErrorCode.CONFLICT));
});
