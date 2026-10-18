const { Role, isValidClientId, lastTurns } = require('../../domain/conversation');
const { AppError, ErrorCode } = require('../errors');
const { buildSystemPrompt } = require('../prompts/assistant-prompt');

class AskQuestion {
  constructor({ registry, conversations, languageModel, contextBuilder, clock, logger, webSearch = true, languages = {}, historyTurns = 10, maxQuestionChars = 4000 }) {
    this.registry = registry;
    this.conversations = conversations;
    this.languageModel = languageModel;
    this.contextBuilder = contextBuilder;
    this.clock = clock;
    this.logger = logger;
    this.webSearch = webSearch;
    this.languages = languages;
    this.historyTurns = historyTurns;
    this.maxQuestionChars = maxQuestionChars;
  }

  async execute({ clientId, sessionId = null, question }) {
    const text = String(question || '').trim();
    if (!isValidClientId(clientId)) throw new AppError(ErrorCode.INVALID_INPUT, 'missing client id');
    if (!text) throw new AppError(ErrorCode.INVALID_INPUT, 'question is empty');
    if (text.length > this.maxQuestionChars) throw new AppError(ErrorCode.INVALID_INPUT, `question is longer than ${this.maxQuestionChars} characters`);
    const session = sessionId ? this.registry.get(sessionId) : null;
    if (sessionId && !session) throw new AppError(ErrorCode.NOT_FOUND, 'no such meeting');

    const key = { scope: session ? session.id : null, clientId };
    const history = lastTurns(await this.conversations.history(key), this.historyTurns);
    const context = session ? this.contextBuilder.build(session.meeting, { live: session.active }) : null;
    const system = buildSystemPrompt({ context, now: this.clock.now(), languages: this.languages });
    const messages = [...history.map(({ role, text: t }) => ({ role, text: t })), { role: Role.USER, text }];
    return this.answer({ key, system, messages, text });
  }

  async *answer({ key, system, messages, text }) {
    const askedAt = this.clock.now();
    const where = key.scope ? `meeting ${key.scope}` : 'general';
    this.logger.info(`question from ${key.clientId.slice(0, 8)} (${where}, ${text.length} chars, ${messages.length - 1} history messages)`);
    let answer = '';
    let sources = [];
    let answeredAt;
    try {
      for await (const part of this.languageModel.stream({ system, messages, webSearch: this.webSearch })) {
        if (part.text) {
          answer += part.text;
          yield { type: 'token', text: part.text };
        }
        if (part.sources) sources = part.sources;
      }
      if (sources.length) yield { type: 'sources', sources };
      answeredAt = this.clock.now();
      await this.conversations.append(key, [
        { role: Role.USER, text, at: askedAt.toISOString() },
        { role: Role.ASSISTANT, text: answer, at: answeredAt.toISOString(), sources },
      ]);
    } catch (err) {
      this.logger.error(`answer failed for ${key.clientId.slice(0, 8)} (${where}): ${err.message}`);
      throw err;
    }
    this.logger.info(`answered ${key.clientId.slice(0, 8)} (${where}) in ${answeredAt - askedAt}ms: ${answer.length} chars, ${sources.length} web sources`);
    yield { type: 'done' };
  }
}

module.exports = { AskQuestion };
