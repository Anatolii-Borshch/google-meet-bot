const { test } = require('node:test');
const assert = require('node:assert');
const { GeminiSpeechSynthesizer, findAudio, retryAfterSec } = require('../../../src/infrastructure/tts/gemini-speech-synthesizer');
const { wavFile } = require('../../../src/infrastructure/audio/pcm');
const { FakeLogger, FakeSpeechSynthesizer } = require('../../support/fakes');
const { tonePcm } = require('../../support/fixtures');

function fakeClient(responses) {
  const calls = [];
  const client = {
    interactions: {
      create: async (params) => {
        calls.push(params);
        const next = responses.shift();
        if (next instanceof Error) throw next;
        return next;
      },
    },
  };
  return { client, calls };
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function make(responses, options = {}) {
  const { client, calls } = fakeClient(responses);
  const tts = new GeminiSpeechSynthesizer({ apiKey: 'key', model: 'tts-model', voice: 'Kore', retryDelayMs: 0, logger: new FakeLogger(), createClient: () => client, ...options });
  return { tts, calls };
}

async function speechContract(name, synthesizer) {
  test(`${name}: returns 16-bit mono PCM with its rate and duration`, async () => {
    const audio = await synthesizer().synthesize({ text: 'Hello there.', language: 'en' });
    assert.ok(Buffer.isBuffer(audio.pcm) && audio.pcm.length > 0 && audio.pcm.length % 2 === 0);
    assert.ok(Number.isInteger(audio.sampleRate) && audio.sampleRate > 0);
    assert.ok(Math.abs(audio.durationSec - audio.pcm.length / 2 / audio.sampleRate) < 1e-9);
  });
}

speechContract('FakeSpeechSynthesizer', () => new FakeSpeechSynthesizer());
speechContract('GeminiSpeechSynthesizer', () => make([{ output_audio: { data: tonePcm().toString('base64'), sample_rate: 24000 } }]).tts);

test('sends model, voice and raw PCM format', async () => {
  const { tts, calls } = make([{ output_audio: { data: tonePcm().toString('base64') } }]);
  const audio = await tts.synthesize({ text: '  Добрий день.  ', language: 'uk' });
  assert.strictEqual(calls[0].model, 'tts-model');
  assert.strictEqual(calls[0].input, 'Добрий день.');
  assert.deepStrictEqual(calls[0].response_format, { type: 'audio', mime_type: 'audio/l16', sample_rate: 24000 });
  assert.deepStrictEqual(calls[0].generation_config, { speech_config: [{ voice: 'Kore' }] });
  assert.strictEqual(audio.sampleRate, 24000);
  assert.ok(Math.abs(audio.durationSec - 1) < 0.01);
});

test('a per-call voice wins and no voice sends no speech config', async () => {
  const withVoice = make([{ output_audio: { data: tonePcm().toString('base64') } }]);
  await withVoice.tts.synthesize({ text: 'a', voice: 'Puck' });
  assert.strictEqual(withVoice.calls[0].generation_config.speech_config[0].voice, 'Puck');
  const noVoice = make([{ output_audio: { data: tonePcm().toString('base64') } }], { voice: '' });
  await noVoice.tts.synthesize({ text: 'a' });
  assert.strictEqual(noVoice.calls[0].generation_config, undefined);
});

test('WAV answers are unwrapped and odd bytes trimmed', async () => {
  const wav = wavFile(tonePcm(), 16000);
  const { tts } = make([{ outputs: [{ type: 'text', text: 'x' }, { type: 'audio', data: wav.toString('base64') }] }]);
  const audio = await tts.synthesize({ text: 'a' });
  assert.strictEqual(audio.sampleRate, 16000);
  assert.strictEqual(audio.pcm.length, tonePcm().length);
  const odd = make([{ output_audio: { data: Buffer.alloc(7).toString('base64') } }]);
  assert.strictEqual((await odd.tts.synthesize({ text: 'a' })).pcm.length, 6);
});

test('retries once on 503 but not on 400', async () => {
  const retry = make([httpError(503, 'overloaded'), { output_audio: { data: tonePcm().toString('base64') } }]);
  await retry.tts.synthesize({ text: 'a' });
  assert.strictEqual(retry.calls.length, 2);
  const bad = make([httpError(400, 'bad voice'), { output_audio: { data: 'AAAA' } }]);
  await assert.rejects(() => bad.tts.synthesize({ text: 'a' }), /Gemini 400: bad voice/);
  assert.strictEqual(bad.calls.length, 1);
  const twice = make([httpError(503, 'a'), httpError(503, 'b')]);
  await assert.rejects(() => twice.tts.synthesize({ text: 'a' }), /Gemini 503: b/);
});

test('clear errors for missing key, model, text and audio', async () => {
  await assert.rejects(() => make([], { apiKey: '' }).tts.synthesize({ text: 'a' }), /GEMINI_API_KEY/);
  await assert.rejects(() => make([], { model: '' }).tts.synthesize({ text: 'a' }), /TTS_MODEL/);
  await assert.rejects(() => make([]).tts.synthesize({ text: '   ' }), /nothing to synthesize/);
  await assert.rejects(() => make([{ outputs: [] }]).tts.synthesize({ text: 'a' }), /no audio/);
  await assert.rejects(() => make([{ output_audio: { data: 'AA==' } }]).tts.synthesize({ text: 'a' }), /empty audio/);
  assert.strictEqual(findAudio(null), null);
});

test('a used-up daily quota fails at once, a short rate limit is retried', async () => {
  const daily = make([httpError(429, '429 Rate limit exceeded (limit: 10 requests per day on Free Tier). Please retry in 10h16m31s')]);
  await assert.rejects(() => daily.tts.synthesize({ text: 'a' }), /Gemini 429: .*per day/);
  assert.strictEqual(daily.calls.length, 1);
  const long = make([httpError(429, 'Resource exhausted. Please retry in 2m5s')]);
  await assert.rejects(() => long.tts.synthesize({ text: 'a' }), /Gemini 429/);
  assert.strictEqual(long.calls.length, 1);
  const short = make([httpError(429, 'Resource exhausted. Please retry in 3.5s'), { output_audio: { data: tonePcm().toString('base64') } }]);
  await short.tts.synthesize({ text: 'a' });
  assert.strictEqual(short.calls.length, 2);
});

test('reads the retry delay from a Gemini error message', () => {
  assert.strictEqual(retryAfterSec('Please retry in 10h16m31s or upgrade'), 10 * 3600 + 16 * 60 + 31);
  assert.strictEqual(retryAfterSec('Please retry in 37.5s.'), 37.5);
  assert.strictEqual(retryAfterSec('Please retry in 2m'), 120);
  assert.strictEqual(retryAfterSec('try later'), null);
});
