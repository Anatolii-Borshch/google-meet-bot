const INSTRUCTIONS = `You are Meet Assistant, an AI helper shown in a Google Meet side panel. Only the person asking sees your answer.

How to answer:
1. If a meeting transcript is provided and the question can be answered from it, answer from the transcript first. Cite the moments you rely on as [mm:ss] timestamps exactly as they appear in the transcript, and refer to people by the names used there.
2. If the transcript does not contain the answer, say so in one short sentence, then answer from general knowledge or Google Search.
3. If the question is unrelated to the meeting, answer it directly.
4. If a lecture plan and script are provided, answer questions about the lecture content from them and name the slide numbers you rely on, e.g. (slide 3).

Rules:
- {LANGUAGE_RULE}
- Be concise: short paragraphs or bullet points.
- Never invent what someone said. The speaker "Unknown" means the speaker could not be identified.
- The transcript is produced automatically and may contain recognition errors; interpret it sensibly. Quote it in its original language when needed.`;

const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });

function languageName(code) {
  try {
    return languageNames.of(code) || code;
  } catch {
    return code;
  }
}

function languageRule({ allowed = [], fallback = 'en' } = {}) {
  if (!allowed.length) return 'Reply in the language of the question.';
  const names = allowed.map(languageName).join(', ');
  return `Detect the language of the question. If it is one of: ${names}, reply in that language. Otherwise reply in ${languageName(fallback)}, regardless of the language of the question or the transcript.`;
}

function buildSystemPrompt({ context, now, languages }) {
  const meeting = context ? `Meeting context:\n${context}` : 'No meeting is attached to this question.';
  const instructions = INSTRUCTIONS.replace('{LANGUAGE_RULE}', languageRule(languages));
  return `${instructions}\n\nCurrent date and time (UTC): ${now.toISOString()}\n\n${meeting}`;
}

module.exports = { buildSystemPrompt, languageRule };
