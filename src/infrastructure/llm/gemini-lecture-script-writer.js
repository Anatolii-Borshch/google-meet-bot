const { GoogleGenAI } = require('@google/genai');
const { LectureScriptWriter } = require('../../application/ports/lecture-script-writer');
const { LectureScript } = require('../../domain/lecture/lecture-script');
const { LectureError } = require('../../domain/lecture/lecture-error');
const { LECTURE_SCRIPT_SCHEMA, buildLectureScriptSystem, buildLectureScriptRequest } = require('../../application/prompts/lecture-script-prompt');
const { describeError } = require('./gemini-language-model');

const INLINE_LIMIT_BYTES = 10 * 1024 * 1024;
const FILE_POLL_MS = 2000;
const FILE_POLLS = 30;

function parseJson(text) {
  const body = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '');
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

class GeminiLectureScriptWriter extends LectureScriptWriter {
  constructor({ apiKey, model, attempts = 2, inlineLimitBytes = INLINE_LIMIT_BYTES, timeoutMs = 300_000, logger, createClient = (key) => new GoogleGenAI({ apiKey: key, httpOptions: { timeout: timeoutMs } }) }) {
    super();
    this.apiKey = apiKey;
    this.model = model;
    this.attempts = attempts;
    this.inlineLimitBytes = inlineLimitBytes;
    this.logger = logger;
    this.createClient = createClient;
    this.client = null;
  }

  ensureClient() {
    if (!this.apiKey) throw new Error('Gemini API key missing (GEMINI_API_KEY)');
    this.client ??= this.createClient(this.apiKey);
    return this.client;
  }

  async pdfPart(client, pdf) {
    if (pdf.length <= this.inlineLimitBytes) return { part: { inlineData: { mimeType: 'application/pdf', data: pdf.toString('base64') } }, cleanup: async () => {} };
    let file = await client.files.upload({ file: new Blob([pdf], { type: 'application/pdf' }), config: { mimeType: 'application/pdf' } });
    for (let i = 0; i < FILE_POLLS && file.state === 'PROCESSING'; i++) {
      await new Promise((r) => setTimeout(r, FILE_POLL_MS));
      file = await client.files.get({ name: file.name });
    }
    if (file.state === 'FAILED' || file.state === 'PROCESSING') {
      await client.files.delete({ name: file.name }).catch(() => {});
      throw new Error(`Gemini could not process the slides (${file.state})`);
    }
    return {
      part: { fileData: { fileUri: file.uri, mimeType: 'application/pdf' } },
      cleanup: () => client.files.delete({ name: file.name }).catch((err) => this.logger?.warn(`could not delete uploaded slides: ${err.message}`)),
    };
  }

  async write({ plan, text, pdf, language, slideCount }) {
    const client = this.ensureClient();
    const system = buildLectureScriptSystem({ language, slideCount });
    const { part, cleanup } = await this.pdfPart(client, pdf).catch((err) => {
      throw describeError(err);
    });
    let errors = [];
    try {
      for (let attempt = 1; attempt <= this.attempts; attempt++) {
        let response;
        try {
          response = await client.models.generateContent({
            model: this.model,
            contents: [{ role: 'user', parts: [part, { text: buildLectureScriptRequest({ plan, text, errors }) }] }],
            config: { systemInstruction: system, responseMimeType: 'application/json', responseJsonSchema: LECTURE_SCRIPT_SCHEMA, temperature: 0.4 },
          });
        } catch (err) {
          throw describeError(err);
        }
        const raw = parseJson(response.text);
        try {
          if (!raw) throw new LectureError('invalid', 'the answer is not JSON', ['the answer is not valid JSON']);
          return LectureScript.parse(raw, slideCount);
        } catch (err) {
          if (!(err instanceof LectureError)) throw err;
          errors = err.details.length ? err.details : [err.message];
          this.logger?.warn(`script attempt ${attempt} rejected: ${errors[0]}`);
        }
      }
      throw new Error(`the generated script was invalid: ${errors[0]}`);
    } finally {
      await cleanup();
    }
  }
}

module.exports = { GeminiLectureScriptWriter };
