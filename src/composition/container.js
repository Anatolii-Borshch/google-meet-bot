const path = require('path');
const { loadConfig } = require('../infrastructure/config/env');
const { SystemClock } = require('../infrastructure/clock/system-clock');
const { ConsoleLogger } = require('../infrastructure/logging/console-logger');
const { FsMeetingRepository } = require('../infrastructure/storage/fs/fs-meeting-repository');
const { FsConversationRepository } = require('../infrastructure/storage/fs/fs-conversation-repository');
const { GeminiLiveTranscriber } = require('../infrastructure/stt/gemini-live-transcriber');
const { GeminiLanguageModel } = require('../infrastructure/llm/gemini-language-model');
const { LocalBotRunnerFactory } = require('../infrastructure/bot/runners/local-bot-runner-factory');
const { signInBotAccount } = require('../infrastructure/bot/playwright/bot-account');
const { FullTranscriptContext } = require('../application/context/full-transcript-context');
const { SessionRegistry } = require('../application/services/session-registry');
const { StartAssistant } = require('../application/use-cases/start-assistant');
const { StopAssistant } = require('../application/use-cases/stop-assistant');
const { GetSession } = require('../application/use-cases/get-session');
const { ListSessions } = require('../application/use-cases/list-sessions');
const { StopAllAssistants } = require('../application/use-cases/stop-all-assistants');
const { AskQuestion } = require('../application/use-cases/ask-question');
const { GetConversation } = require('../application/use-cases/get-conversation');

const ROOT = path.resolve(__dirname, '../..');

const transcribers = {
  gemini: (stt) => new GeminiLiveTranscriber(stt),
};

const languageModels = {
  gemini: (llm, logger) => new GeminiLanguageModel({ apiKey: llm.apiKey, model: llm.model, logger }),
};

const contextBuilders = {
  'full-transcript': (llm) => new FullTranscriptContext({ maxChars: llm.contextChars }),
};

const meetingRepositories = {
  fs: (storage) => new FsMeetingRepository({ rootDir: storage.dir }),
};

const conversationRepositories = {
  fs: (storage) => new FsConversationRepository({ rootDir: storage.conversationsDir }),
};

const runnerFactories = {
  local: ({ bot }, createTranscriber) =>
    new LocalBotRunnerFactory({ createTranscriber, profileDir: bot.profileDir, authFile: bot.authFile, headless: bot.headless, audioLimiter: bot.audioLimiter }),
};

function pick(registry, name, kind) {
  const create = registry[name];
  if (!create) throw new Error(`unknown ${kind} "${name}" (available: ${Object.keys(registry).join(', ')})`);
  return create;
}

function buildContainer(config = loadConfig()) {
  const logger = new ConsoleLogger({ level: config.logging.level, file: config.logging.file });
  const clock = new SystemClock();
  const meetings = pick(meetingRepositories, config.storage.provider, 'storage')(config.storage);
  const conversations = pick(conversationRepositories, config.storage.provider, 'storage')(config.storage);
  const languageModel = pick(languageModels, config.llm.provider, 'language model')(config.llm, logger.child('llm'));
  const contextBuilder = pick(contextBuilders, config.llm.contextBuilder, 'context builder')(config.llm);
  const createTranscriber = () => pick(transcribers, config.stt.provider, 'transcription provider')(config.stt);
  const runnerFactory = pick(runnerFactories, config.bot.runner, 'bot runner')(config, createTranscriber);
  const registry = new SessionRegistry();

  return {
    config,
    logger,
    useCases: {
      startAssistant: new StartAssistant({ registry, runnerFactory, meetings, clock, logger: logger.child('meet') }),
      stopAssistant: new StopAssistant({ registry }),
      getSession: new GetSession({ registry }),
      listSessions: new ListSessions({ registry }),
      stopAllAssistants: new StopAllAssistants({ registry }),
      askQuestion: new AskQuestion({
        registry,
        conversations,
        languageModel,
        contextBuilder,
        clock,
        logger: logger.child('assistant'),
        webSearch: config.llm.webSearch,
        languages: { allowed: config.llm.answerLanguages, fallback: config.llm.fallbackLanguage },
        historyTurns: config.llm.historyTurns,
      }),
      getConversation: new GetConversation({ registry, conversations }),
    },
    paths: {
      publicDir: path.join(ROOT, 'public'),
      meetAddonsSdk: path.join(ROOT, 'node_modules/@googleworkspace/meet-addons/meet.addons.mjs'),
    },
    botAccount: {
      signIn: ({ profileDir, waitForUser }) =>
        signInBotAccount({ profileDir: profileDir || config.bot.profileDir, authFile: config.bot.authFile, waitForUser }),
    },
  };
}

module.exports = { buildContainer };
