const path = require('path');
const { loadConfig } = require('../infrastructure/config/env');
const { configWarnings } = require('../infrastructure/config/config-warnings');
const { SystemClock } = require('../infrastructure/clock/system-clock');
const { ConsoleLogger } = require('../infrastructure/logging/console-logger');
const { FsMeetingRepository } = require('../infrastructure/storage/fs/fs-meeting-repository');
const { FsConversationRepository } = require('../infrastructure/storage/fs/fs-conversation-repository');
const { FsUserRepository } = require('../infrastructure/storage/fs/fs-user-repository');
const { GeminiLiveTranscriber } = require('../infrastructure/stt/gemini-live-transcriber');
const { GeminiLanguageModel } = require('../infrastructure/llm/gemini-language-model');
const { LocalBotRunnerFactory } = require('../infrastructure/bot/runners/local-bot-runner-factory');
const { PlaywrightBotAccount } = require('../infrastructure/bot/playwright/bot-account');
const { GoogleIdTokenVerifier } = require('../infrastructure/auth/google-id-token-verifier');
const { HmacTokenService } = require('../infrastructure/auth/hmac-token-service');
const { GoogleMeetOrganizerVerifier } = require('../infrastructure/auth/google-meet-organizer-verifier');
const { FullTranscriptContext } = require('../application/context/full-transcript-context');
const { SessionRegistry } = require('../application/services/session-registry');
const { StartAssistant } = require('../application/use-cases/start-assistant');
const { StopAssistant } = require('../application/use-cases/stop-assistant');
const { GetSession } = require('../application/use-cases/get-session');
const { ListSessions } = require('../application/use-cases/list-sessions');
const { StopAllAssistants } = require('../application/use-cases/stop-all-assistants');
const { AskQuestion } = require('../application/use-cases/ask-question');
const { GetConversation } = require('../application/use-cases/get-conversation');
const { SignInBotAccount } = require('../application/use-cases/sign-in-bot-account');
const { SignIn } = require('../application/use-cases/auth/sign-in');
const { VerifyOrganizer } = require('../application/use-cases/auth/verify-organizer');
const { Authenticate } = require('../application/use-cases/auth/authenticate');
const { IssueStreamToken } = require('../application/use-cases/auth/issue-stream-token');

const ROOT = path.resolve(__dirname, '../..');

const transcribers = {
  gemini: (stt, logger) => new GeminiLiveTranscriber({ ...stt, logger }),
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

const userRepositories = {
  fs: (auth, clock) => new FsUserRepository({ file: auth.usersFile, clock }),
};

const organizerVerifiers = {
  'meet-api': (auth, logger) =>
    new GoogleMeetOrganizerVerifier({ clientId: auth.googleClientId, clientSecret: auth.googleClientSecret, logger }),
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
  const users = pick(userRepositories, config.storage.provider, 'storage')(config.auth, clock);
  const languageModel = pick(languageModels, config.llm.provider, 'language model')(config.llm, logger.child('llm'));
  const contextBuilder = pick(contextBuilders, config.llm.contextBuilder, 'context builder')(config.llm);
  const createTranscriber = ({ logger: sttLogger }) => pick(transcribers, config.stt.provider, 'transcription provider')(config.stt, sttLogger);
  const runnerFactory = pick(runnerFactories, config.bot.runner, 'bot runner')(config, createTranscriber);
  const organizerVerifier = pick(organizerVerifiers, config.auth.organizerCheck, 'organizer check')(config.auth, logger.child('auth'));
  const identityVerifier = new GoogleIdTokenVerifier({ clientId: config.auth.googleClientId });
  const tokens = new HmacTokenService({ secret: config.auth.sessionSecret, clock });
  const sessionTtlSec = config.auth.sessionTtlHours * 3600;
  const registry = new SessionRegistry();
  const botAccount = new PlaywrightBotAccount({ profileDir: config.bot.profileDir, authFile: config.bot.authFile });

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
      signInBotAccount: new SignInBotAccount({ botAccount }),
      signIn: new SignIn({
        identityVerifier,
        users,
        tokens,
        allowlist: { emails: config.auth.allowedEmails, domains: config.auth.allowedDomains },
        sessionTtlSec,
        logger: logger.child('auth'),
      }),
      verifyOrganizer: new VerifyOrganizer({ organizerVerifier, tokens, sessionTtlSec, logger: logger.child('auth') }),
      authenticate: new Authenticate({ tokens }),
      issueStreamToken: new IssueStreamToken({ tokens }),
    },
    paths: {
      publicDir: path.join(ROOT, 'public'),
      meetAddonsSdk: path.join(ROOT, 'node_modules/@googleworkspace/meet-addons/meet.addons.mjs'),
    },
    server: {
      settings: {
        port: config.http.port,
        publicConfig: {
          cloudProjectNumber: config.meetAddon.cloudProjectNumber,
          googleClientId: config.auth.googleClientId,
          organizerScopes: organizerVerifier.scopes(),
        },
      },
      warnings: configWarnings(config),
      summary: `bot runner: ${config.bot.runner}, stt: ${config.stt.provider}, llm: ${config.llm.provider} (${config.llm.model}), storage: ${config.storage.provider}, organizer check: ${config.auth.organizerCheck}`,
    },
  };
}

module.exports = { buildContainer };
