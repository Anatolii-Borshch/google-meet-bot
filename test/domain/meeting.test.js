const { test } = require('node:test');
const assert = require('node:assert');
const { Meeting, ASSISTANT_SPEAKER } = require('../../src/domain/meeting');
const { readJson } = require('../support/fixtures');

const sample = readJson('meeting-sample.json');
const newMeeting = () => new Meeting({ id: sample.id, url: sample.url, startedAt: new Date(sample.startedAt) });

test('assistant narration becomes one "Meet Assistant" utterance per sentence, as in the sample', () => {
  const meeting = newMeeting();
  const narration = sample.utterances.filter((u) => u.speaker === ASSISTANT_SPEAKER).slice(0, 7);
  narration.forEach((u, i) => {
    const { piece, utterance, index } = meeting.addAssistantSpeech({ text: u.text, start: u.start, end: u.end });
    assert.strictEqual(index, i);
    assert.deepStrictEqual(piece, u);
    assert.strictEqual(utterance, meeting.utterances[i]);
  });
  assert.deepStrictEqual(meeting.utterances, narration);
  assert.deepStrictEqual(meeting.toJSON().byPerson[ASSISTANT_SPEAKER], narration);
});

test('participant speech after narration is not merged into it', () => {
  const meeting = newMeeting();
  meeting.addAssistantSpeech({ text: 'Сервер не зберігає стан.', start: 48.06, end: 55.93 });
  meeting.updateSpeakers({ speaking: ['Anna'], present: ['Anna'], at: 56.72 });
  meeting.updateSpeakers({ speaking: [], present: ['Anna'], at: 61.35 });
  meeting.addText({ text: 'Вибачте, а що означає, що сервер не зберігає стан?', start: 56.72, end: 61.35 });
  meeting.addAssistantSpeech({ text: 'Метод GET читає ресурс.', start: 69.72, end: 74.41 });
  assert.deepStrictEqual(meeting.utterances.map((u) => u.speaker), [ASSISTANT_SPEAKER, 'Anna', ASSISTANT_SPEAKER]);
});

test('assistant speech is validated and rounded', () => {
  const meeting = newMeeting();
  assert.throws(() => meeting.addAssistantSpeech({ text: '  ', start: 1, end: 2 }), /empty/);
  assert.throws(() => meeting.addAssistantSpeech({ text: 'a', start: 3, end: 2 }), /start <= end/);
  assert.throws(() => meeting.addAssistantSpeech({ text: 'a', start: NaN, end: 2 }), /start <= end/);
  const { utterance } = meeting.addAssistantSpeech({ text: ' Hi ', start: 1.23456, end: 2.98765 });
  assert.deepStrictEqual(utterance, { speaker: ASSISTANT_SPEAKER, text: 'Hi', start: 1.23, end: 2.99 });
});
