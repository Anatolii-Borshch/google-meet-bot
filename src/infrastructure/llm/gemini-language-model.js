const { GoogleGenAI } = require('@google/genai');
const { LanguageModel } = require('../../application/ports/language-model');

const ROLES = { user: 'user', assistant: 'model' };
const SEARCH_RETRY_MS = 10 * 60_000;

function collectSources(chunk, sources) {
  for (const g of chunk.candidates?.[0]?.groundingMetadata?.groundingChunks || []) {
    const uri = g.web?.uri;
    if (uri && /^https?:\/\//.test(uri) && !sources.has(uri)) sources.set(uri, { url: uri, title: g.web.title || uri });
  }
}

function describeError(err) {
  let message = String(err?.message || err);
  let status = Number(err?.status) || null;
  for (let depth = 0; depth < 3; depth++) {
    try {
      const parsed = JSON.parse(message);
      const inner = parsed.error || parsed;
      status = Number(inner.code) || status;
      if (typeof inner.message !== 'string') break;
      message = inner.message;
    } catch {
      break;
    }
  }
  const error = new Error(status ? `Gemini ${status}: ${message.trim()}` : message.trim());
  error.status = status;
  return error;
}

class GeminiLanguageModel extends LanguageModel {
  constructor({ apiKey, model, logger }) {
    super();
    this.apiKey = apiKey;
    this.model = model;
    this.logger = logger;
    this.ai = null;
    this.searchPausedUntil = 0;
  }

  client() {
    if (!this.apiKey) throw new Error('Gemini API key missing (GEMINI_API_KEY)');
    this.ai ??= new GoogleGenAI({ apiKey: this.apiKey });
    return this.ai;
  }

  request({ system, messages, search }) {
    return this.client().models.generateContentStream({
      model: this.model,
      contents: messages.map((m) => ({ role: ROLES[m.role] || 'user', parts: [{ text: m.text }] })),
      config: {
        systemInstruction: system,
        ...(search ? { tools: [{ googleSearch: {} }] } : {}),
      },
    });
  }

  async *stream({ system, messages, webSearch = false }) {
    const search = webSearch && Date.now() >= this.searchPausedUntil;
    let yielded = false;
    try {
      for await (const part of this.run({ system, messages, search })) {
        yielded = true;
        yield part;
      }
    } catch (error) {
      if (!search || yielded || error.status !== 429) throw error;
      this.searchPausedUntil = Date.now() + SEARCH_RETRY_MS;
      this.logger.warn(`web search unavailable (${error.message}); answering without it for ${SEARCH_RETRY_MS / 60_000} min`);
      yield* this.run({ system, messages, search: false });
    }
  }

  async *run({ system, messages, search }) {
    const sources = new Map();
    try {
      const response = await this.request({ system, messages, search });
      for await (const chunk of response) {
        const text = chunk.text;
        if (text) yield { text };
        collectSources(chunk, sources);
      }
    } catch (err) {
      throw describeError(err);
    }
    if (sources.size) yield { sources: [...sources.values()] };
  }
}

module.exports = { GeminiLanguageModel, describeError };
