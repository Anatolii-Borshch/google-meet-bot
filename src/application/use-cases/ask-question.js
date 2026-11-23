const { Role, lastTurns } = require('../../domain/conversation');
const { isValidUserId } = require('../../domain/user');
const { AppError, ErrorCode } = require('../errors');
const { buildSystemPrompt } = require('../prompts/assistant-prompt');

class AskQuestion {
  constructor({ registry, conversations, languageModel, contextBuilder, clock, logger, lectures = null, webSearch = true, languages = {}, historyTurns = 10, maxQuestionChars = 4000 }) {
    this.registry = registry;
    this.lectures = lectures;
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

  async execute({ userId, sessionId = null, question }) {
    const text = String(question || '').trim();
    if (!isValidUserId(userId)) throw new AppError(ErrorCode.UNAUTHENTICATED, 'sign in required');
    if (!text) throw new AppError(ErrorCode.INVALID_INPUT, 'question is empty');
    if (text.length > this.maxQuestionChars) throw new AppError(ErrorCode.INVALID_INPUT, `question is longer than ${this.maxQuestionChars} characters`);
    const session = sessionId ? this.registry.get(sessionId) : null;
    if (sessionId && !session) throw new AppError(ErrorCode.NOT_FOUND, 'no such meeting');

    const key = { scope: session ? session.id : null, userId };
    const history = lastTurns(await this.conversations.history(key), this.historyTurns);
    const lecture = session ? await this.lectureFor(session) : null;
    const context = session ? this.contextBuilder.build(session.meeting, { live: session.active, lecture }) : null;
    const system = buildSystemPrompt({ context, now: this.clock.now(), languages: this.languages });
    const messages = [...history.map(({ role, text: t }) => ({ role, text: t })), { role: Role.USER, text }];
    return this.answer({ key, system, messages, text });
  }

  async lectureFor(session) {
    if (!this.lectures) return null;
    try {
      return await this.lectures.findForSession(session.id);
    } catch (err) {
      this.logger.warn(`lecture lookup failed for ${session.id}: ${err.message}`);
      return null;
    }
  }

  async *answer({ key, system, messages, text }) {
    const askedAt = this.clock.now();
    const where = key.scope ? `meeting ${key.scope}` : 'general';
    this.logger.info(`question from ${key.userId.slice(-6)} (${where}, ${text.length} chars, ${messages.length - 1} history messages)`);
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
      this.logger.error(`answer failed for ${key.userId.slice(-6)} (${where}): ${err.message}`);
      throw err;
    }
    this.logger.info(`answered ${key.userId.slice(-6)} (${where}) in ${answeredAt - askedAt}ms: ${answer.length} chars, ${sources.length} web sources`);
    yield { type: 'done' };
  }
}

module.exports = { AskQuestion };
