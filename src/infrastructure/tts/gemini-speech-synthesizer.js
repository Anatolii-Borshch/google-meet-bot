const { GoogleGenAI } = require('@google/genai');
const { SpeechSynthesizer } = require('../../application/ports/speech-synthesizer');
const { describeError } = require('../llm/gemini-language-model');
const { isWav, parseWav, evenBytes, durationSec } = require('../audio/pcm');

const RETRYABLE = new Set([429, 500, 502, 503, 504]);

function findAudio(interaction) {
  if (interaction?.output_audio?.data) return interaction.output_audio;
  for (const output of interaction?.outputs || []) if (output?.type === 'audio' && output.data) return output;
  return null;
}

class GeminiSpeechSynthesizer extends SpeechSynthesizer {
  constructor({ apiKey, model, voice, sampleRate = 24000, retries = 1, retryDelayMs = 1000, timeoutMs = 60_000, logger, createClient = (key) => new GoogleGenAI({ apiKey: key, httpOptions: { apiVersion: 'v1beta', timeout: timeoutMs } }) }) {
    super();
    this.apiKey = apiKey;
    this.model = model;
    this.voice = voice;
    this.sampleRate = sampleRate;
    this.retries = retries;
    this.retryDelayMs = retryDelayMs;
    this.logger = logger;
    this.createClient = createClient;
    this.client = null;
  }

  ensureClient() {
    if (!this.apiKey) throw new Error('Gemini API key missing (GEMINI_API_KEY)');
    if (!this.model) throw new Error('text-to-speech model is not set (TTS_MODEL)');
    this.client ??= this.createClient(this.apiKey);
    return this.client;
  }

  async request(text, voice) {
    const params = {
      model: this.model,
      input: text,
      response_format: { type: 'audio', mime_type: 'audio/l16', sample_rate: this.sampleRate },
      ...(voice ? { generation_config: { speech_config: [{ voice }] } } : {}),
    };
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.ensureClient().interactions.create(params);
      } catch (err) {
        const error = describeError(err);
        if (attempt >= this.retries || !RETRYABLE.has(error.status)) throw error;
        this.logger?.warn(`tts retry after ${error.message}`);
        await new Promise((r) => setTimeout(r, this.retryDelayMs));
      }
    }
  }

  async synthesize({ text, voice } = {}) {
    const input = String(text || '').trim();
    if (!input) throw new Error('nothing to synthesize');
    const audio = findAudio(await this.request(input, voice || this.voice));
    if (!audio) throw new Error('Gemini TTS returned no audio');
    let pcm = Buffer.from(audio.data, 'base64');
    let sampleRate = audio.sample_rate || this.sampleRate;
    if (isWav(pcm)) ({ pcm, sampleRate } = parseWav(pcm));
    pcm = evenBytes(pcm);
    if (!pcm.length) throw new Error('Gemini TTS returned empty audio');
    return { pcm, sampleRate, durationSec: durationSec(pcm, sampleRate) };
  }
}

module.exports = { GeminiSpeechSynthesizer, findAudio };
