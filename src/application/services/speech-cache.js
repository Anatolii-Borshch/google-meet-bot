class SpeechCache {
  constructor({ synthesizer, voice = null, maxEntries = 64 }) {
    this.synthesizer = synthesizer;
    this.voice = voice;
    this.maxEntries = maxEntries;
    this.entries = new Map();
  }

  key(text, language) {
    return `${language}|${this.voice || ''}|${text}`;
  }

  get(text, language) {
    const key = this.key(text, language);
    let pending = this.entries.get(key);
    if (pending) {
      this.entries.delete(key);
    } else {
      pending = Promise.resolve().then(() => this.synthesizer.synthesize({ text, language, voice: this.voice }));
      pending.catch(() => {
        if (this.entries.get(key) === pending) this.entries.delete(key);
      });
    }
    this.entries.set(key, pending);
    while (this.entries.size > this.maxEntries) this.entries.delete(this.entries.keys().next().value);
    return pending;
  }

  has(text, language) {
    return this.entries.has(this.key(text, language));
  }
}

module.exports = { SpeechCache };
