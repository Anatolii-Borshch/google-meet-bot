const { invalid } = require('./lecture-error');

const MAX_SEGMENTS = 1000;
const MAX_SENTENCES = 3000;
const MAX_SENTENCE_CHARS = 1500;

function validateSentences(sentences, where, errors) {
  if (!Array.isArray(sentences) || !sentences.length) {
    errors.push(`${where}: has no sentences`);
    return 0;
  }
  sentences.forEach((s, j) => {
    if (typeof s !== 'string') errors.push(`${where}, sentence ${j + 1}: must be text`);
    else if (!s.trim()) errors.push(`${where}, sentence ${j + 1}: is empty`);
    else if (s.length > MAX_SENTENCE_CHARS) errors.push(`${where}, sentence ${j + 1}: longer than ${MAX_SENTENCE_CHARS} characters`);
  });
  return sentences.length;
}

function validateScript(raw, slideCount) {
  if (!Number.isInteger(slideCount) || slideCount < 1) return ['slide count must be a positive integer'];
  const segments = raw && raw.segments;
  if (!Array.isArray(segments)) return ['segments must be an array'];
  if (!segments.length) return ['the script has no segments'];
  if (segments.length > MAX_SEGMENTS) return [`the script has more than ${MAX_SEGMENTS} segments`];
  const errors = [];
  let previous = 0;
  let total = 0;
  segments.forEach((segment, i) => {
    const where = `segment ${i + 1}`;
    const slide = segment && segment.slide;
    if (!Number.isInteger(slide)) errors.push(`${where}: slide must be an integer`);
    else if (slide < 1 || slide > slideCount) errors.push(`${where}: slide ${slide} is outside 1..${slideCount}`);
    else if (slide < previous) errors.push(`${where}: slide ${slide} goes back from slide ${previous}`);
    else previous = slide;
    total += validateSentences(segment && segment.sentences, where, errors);
  });
  if (total > MAX_SENTENCES) errors.push(`the script has more than ${MAX_SENTENCES} sentences`);
  return errors;
}

class LectureScript {
  constructor(segments) {
    this.segments = segments;
  }

  static parse(raw, slideCount) {
    const errors = validateScript(raw, slideCount);
    if (errors.length) throw invalid(`invalid lecture script: ${errors[0]}`, errors);
    return new LectureScript(raw.segments.map((s) => ({ slide: s.slide, sentences: s.sentences.map((t) => t.trim()) })));
  }

  sentenceCount() {
    return this.segments.reduce((n, s) => n + s.sentences.length, 0);
  }

  has(position) {
    const segment = position && this.segments[position.segment];
    return Boolean(segment && Number.isInteger(position.sentence) && position.sentence >= 0 && position.sentence < segment.sentences.length);
  }

  slideAt({ segment }) {
    return this.segments[segment].slide;
  }

  sentenceAt({ segment, sentence }) {
    return this.segments[segment].sentences[sentence];
  }

  after({ segment, sentence }) {
    if (sentence + 1 < this.segments[segment].sentences.length) return { segment, sentence: sentence + 1 };
    if (segment + 1 < this.segments.length) return { segment: segment + 1, sentence: 0 };
    return null;
  }

  firstSegmentFrom(slide) {
    return this.segments.findIndex((s) => s.slide >= slide);
  }

  toJSON() {
    return { segments: this.segments.map((s) => ({ slide: s.slide, sentences: [...s.sentences] })) };
  }
}

module.exports = { LectureScript, validateScript, MAX_SENTENCE_CHARS };
