const LANGUAGE_NAMES = { uk: 'Ukrainian', en: 'English', pl: 'Polish', de: 'German', fr: 'French', es: 'Spanish' };

const LECTURE_SCRIPT_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    segments: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        properties: {
          slide: { type: 'integer', minimum: 1 },
          sentences: { type: 'array', minItems: 1, items: { type: 'string' } },
        },
        required: ['slide', 'sentences'],
      },
    },
  },
  required: ['segments'],
});

function languageName(code) {
  return LANGUAGE_NAMES[String(code).split('-')[0]] || code;
}

function buildLectureScriptSystem({ language, slideCount }) {
  return [
    'You turn a lecture into a narration script that a text-to-speech voice reads aloud in an online meeting while the matching slide is shown.',
    `Write the narration in ${languageName(language)}.`,
    `The attached PDF has ${slideCount} slides, numbered 1 to ${slideCount}. Read every slide.`,
    'Rules:',
    '- Keep the meaning and facts of the lecture text; you may rephrase for speaking, shorten long sentences and spell out symbols, abbreviations and numbers the way a speaker would say them.',
    '- Do not invent facts that are neither in the text nor on the slides.',
    '- Split the narration into segments; each segment belongs to one slide and lists its sentences in speaking order.',
    '- Slide numbers never go back: each segment uses the same slide as the previous one or a later one.',
    '- Every slide that has content should get narration; a slide may be skipped only if it has nothing to say.',
    '- One sentence per array item, each short enough to say in one breath (under about 30 words).',
    '- No markdown, no stage directions, no slide numbers read aloud.',
    'Return only JSON matching the schema: { "segments": [ { "slide": <number>, "sentences": [<string>, ...] } ] }.',
  ].join('\n');
}

function buildLectureScriptRequest({ plan, text, errors = [] }) {
  return [
    'Meeting plan:',
    plan || '(none)',
    '',
    'Lecture text:',
    text,
    ...(errors.length ? ['', 'Your previous answer was rejected. Fix these problems:', ...errors.slice(0, 10).map((e) => `- ${e}`)] : []),
  ].join('\n');
}

module.exports = { LECTURE_SCRIPT_SCHEMA, buildLectureScriptSystem, buildLectureScriptRequest };
