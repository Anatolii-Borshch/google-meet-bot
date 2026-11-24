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
const { TranscriptAndLectureContext } = require('../application/context/transcript-and-lecture-context');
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
const { GeminiSpeechSynthesizer } = require('../infrastructure/tts/gemini-speech-synthesizer');
const { LibreOfficeDocumentConverter } = require('../infrastructure/documents/libreoffice-document-converter');
const { PdfJsSlideRenderer } = require('../infrastructure/slides/pdfjs-slide-renderer');
const { GeminiLectureScriptWriter } = require('../infrastructure/llm/gemini-lecture-script-writer');
const { FsLectureRepository } = require('../infrastructure/storage/fs/fs-lecture-repository');
const { LectureCatalog } = require('../application/services/lecture-catalog');
const { LectureEvents } = require('../application/services/lecture-events');
const { SpeechCache } = require('../application/services/speech-cache');
const { CreateLecture } = require('../application/use-cases/lecture/create-lecture');
const { UploadLectureSlides } = require('../application/use-cases/lecture/upload-lecture-slides');
const { PrepareLecture } = require('../application/use-cases/lecture/prepare-lecture');
const { GetLecture } = require('../application/use-cases/lecture/get-lecture');
const { StartLecture } = require('../application/use-cases/lecture/start-lecture');
const { PauseLecture } = require('../application/use-cases/lecture/pause-lecture');
const { ResumeLecture } = require('../application/use-cases/lecture/resume-lecture');
const { StopLecture } = require('../application/use-cases/lecture/stop-lecture');
const { GoToSlide } = require('../application/use-cases/lecture/go-to-slide');
const { EditLectureScript } = require('../application/use-cases/lecture/edit-lecture-script');
const { LectureConductors } = require('../application/services/lecture-conductors');

const ROOT = path.resolve(__dirname, '../..');

const transcribers = {
  gemini: (stt, logger) => new GeminiLiveTranscriber({ ...stt, logger }),
};

const languageModels = {
  gemini: (llm, logger) => new GeminiLanguageModel({ apiKey: llm.apiKey, model: llm.model, logger }),
};

const contextBuilders = {
  'full-transcript': (llm) => new FullTranscriptContext({ maxChars: llm.contextChars }),
  'transcript-and-lecture': (llm) => new TranscriptAndLectureContext({ maxChars: llm.contextChars }),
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
    new LocalBotRunnerFactory({ createTranscriber, profileDir: bot.profileDir, authFile: bot.authFile, headless: bot.headless, audioLimiter: bot.audioLimiter, botName: bot.name }),
};

const speechSynthesizers = {
  gemini: (tts, logger) => new GeminiSpeechSynthesizer({ apiKey: tts.apiKey, model: tts.model, voice: tts.voice, logger }),
};

const documentConverters = {
  libreoffice: (lecture, logger) => new LibreOfficeDocumentConverter({ sofficePath: lecture.sofficePath, logger }),
};

const slideRenderers = {
  pdfjs: (lecture, logger) => new PdfJsSlideRenderer({ logger }),
};

const lectureScriptWriters = {
  gemini: (llm, logger) => new GeminiLectureScriptWriter({ apiKey: llm.apiKey, model: llm.model, logger }),
};

const lectureRepositories = {
  fs: (lecture) => new FsLectureRepository({ rootDir: lecture.dir }),
};

function pick(registry, name, kind) {
  const create = registry[name];
  if (!create) throw new Error(`unknown ${kind} "${name}" (available: ${Object.keys(registry).join(', ')})`);
  return create;
}

function buildLecture(config, { registry, clock, logger }) {
  const repository = pick(lectureRepositories, config.storage.provider, 'storage')(config.lecture);
  const synthesizer = pick(speechSynthesizers, config.tts.provider, 'text-to-speech provider')(config.tts, logger.child('tts'));
  const converter = pick(documentConverters, config.lecture.converter, 'document converter')(config.lecture, logger.child('convert'));
  const renderer = pick(slideRenderers, config.lecture.renderer, 'slide renderer')(config.lecture, logger.child('slides'));
  const scriptWriter = pick(lectureScriptWriters, config.llm.provider, 'script writer')(config.llm, logger.child('script'));
  const catalog = new LectureCatalog({ repository, logger });
  const events = new LectureEvents({ logger });
  const speech = new SpeechCache({ synthesizer, voice: config.tts.voice || null });
  const conductors = new LectureConductors();
  const conductorOptions = { repository, speech, catalog, events, clock, logger, interruptSec: config.lecture.interruptSec };
  return {
    events,
    catalog,
    useCases: {
      createLecture: new CreateLecture({ registry, catalog, events, clock, logger }),
      uploadLectureSlides: new UploadLectureSlides({ catalog, repository, events, logger, maxBytes: config.lecture.maxUploadMb * 1048576 }),
      prepareLecture: new PrepareLecture({ catalog, repository, converter, renderer, scriptWriter, speech, events, logger, presynthSentences: config.lecture.presynthSentences }),
      getLecture: new GetLecture({ catalog }),
      editLectureScript: new EditLectureScript({ catalog, events, logger }),
      startLecture: new StartLecture({ catalog, registry, conductors, conductorOptions }),
      pauseLecture: new PauseLecture({ catalog, conductors }),
      resumeLecture: new ResumeLecture({ catalog, conductors }),
      stopLecture: new StopLecture({ catalog, conductors, events }),
      goToSlide: new GoToSlide({ catalog, conductors, events }),
    },
  };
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
  const lecture = buildLecture(config, { registry, clock, logger: logger.child('lecture') });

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
        lectures: lecture.catalog,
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
      ...lecture.useCases,
    },
    lectureEvents: lecture.events,
    paths: {
      publicDir: path.join(ROOT, 'public'),
      meetAddonsSdk: path.join(ROOT, 'node_modules/@googleworkspace/meet-addons/meet.addons.mjs'),
    },
    server: {
      events: { lecture: lecture.events },
      settings: {
        port: config.http.port,
        maxUploadBytes: config.lecture.maxUploadMb * 1048576,
        publicConfig: {
          cloudProjectNumber: config.meetAddon.cloudProjectNumber,
          googleClientId: config.auth.googleClientId,
          organizerScopes: organizerVerifier.scopes(),
        },
      },
      warnings: configWarnings(config),
      summary: `bot runner: ${config.bot.runner}, stt: ${config.stt.provider}, llm: ${config.llm.provider} (${config.llm.model}), tts: ${config.tts.provider} (${config.tts.model || 'no model'}), storage: ${config.storage.provider}, organizer check: ${config.auth.organizerCheck}`,
    },
  };
}

module.exports = { buildContainer };
