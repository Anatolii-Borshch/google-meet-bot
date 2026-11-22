const dotenv = require('dotenv');

const list = (value) => (value || '').split(',').map((s) => s.trim()).filter(Boolean);

function loadConfig(env = process.env) {
  if (env === process.env) dotenv.config({ quiet: true });
  return {
    http: {
      port: Number(env.PORT) || 3000,
    },
    auth: {
      googleClientId: env.GOOGLE_OAUTH_CLIENT_ID || null,
      googleClientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET || null,
      sessionSecret: env.SESSION_SECRET || null,
      sessionTtlHours: Number(env.SESSION_TTL_HOURS) || 12,
      allowedEmails: list(env.ALLOWED_EMAILS),
      allowedDomains: list(env.ALLOWED_EMAIL_DOMAINS),
      organizerCheck: env.ORGANIZER_CHECK || 'meet-api',
      usersFile: env.USERS_FILE || 'data/users.json',
    },
    meetAddon: {
      cloudProjectNumber: env.CLOUD_PROJECT_NUMBER || null,
    },
    bot: {
      runner: env.BOT_RUNNER || 'local',
      headless: env.HEADLESS === '1',
      audioLimiter: env.BOT_AUDIO_LIMITER !== '0',
      profileDir: './chrome-profile',
      authFile: 'auth.json',
    },
    stt: {
      provider: env.STT_PROVIDER || 'gemini',
      model: env.STT_MODEL || 'gemini-3.5-transcribe-live',
      apiKey: env.GEMINI_API_KEY,
      languages: list(env.STT_LANGUAGES),
      silenceMs: env.STT_SILENCE_MS === undefined || env.STT_SILENCE_MS === '' ? 200 : Number(env.STT_SILENCE_MS),
    },
    llm: {
      provider: env.LLM_PROVIDER || 'gemini',
      model: env.LLM_MODEL || 'gemini-3.6-flash',
      apiKey: env.GEMINI_API_KEY,
      webSearch: env.LLM_WEB_SEARCH !== '0',
      answerLanguages: list(env.LLM_ANSWER_LANGUAGES),
      fallbackLanguage: env.LLM_FALLBACK_LANGUAGE || 'en',
      contextBuilder: env.LLM_CONTEXT || 'full-transcript',
      contextChars: Number(env.LLM_CONTEXT_CHARS) || 200_000,
      historyTurns: env.LLM_HISTORY_TURNS === undefined || env.LLM_HISTORY_TURNS === '' ? 10 : Number(env.LLM_HISTORY_TURNS),
    },
    logging: {
      level: env.LOG_LEVEL || 'info',
      file: env.LOG_FILE || null,
    },
    storage: {
      provider: env.STORAGE || 'fs',
      dir: env.MEETINGS_DIR || 'meetings',
      conversationsDir: env.CONVERSATIONS_DIR || 'conversations',
    },
  };
}

module.exports = { loadConfig };
