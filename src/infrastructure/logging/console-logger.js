const fs = require('fs');
const path = require('path');
const { Logger } = require('../../application/ports/logger');

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };

function formatArg(arg) {
  if (arg instanceof Error) return arg.stack || arg.message;
  if (typeof arg === 'string') return arg;
  return JSON.stringify(arg);
}

function createSink(file) {
  let stream = null;
  if (file) {
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
    stream = fs.createWriteStream(file, { flags: 'a' });
  }
  return (level, line) => {
    (LEVELS[level] >= LEVELS.warn ? console.error : console.log)(line);
    stream?.write(line + '\n');
  };
}

class ConsoleLogger extends Logger {
  constructor({ level = 'info', file = null, scope = null, sink = null } = {}) {
    super();
    this.level = LEVELS[level] ? level : 'info';
    this.scope = scope;
    this.sink = sink || createSink(file);
  }

  child(scope) {
    return new ConsoleLogger({ level: this.level, scope: this.scope ? `${this.scope}/${scope}` : scope, sink: this.sink });
  }

  write(level, args) {
    if (LEVELS[level] < LEVELS[this.level]) return;
    const scope = this.scope ? `[${this.scope}] ` : '';
    this.sink(level, `${new Date().toISOString()} ${level.toUpperCase().padEnd(5)} ${scope}${args.map(formatArg).join(' ')}`);
  }

  debug(...args) {
    this.write('debug', args);
  }

  info(...args) {
    this.write('info', args);
  }

  warn(...args) {
    this.write('warn', args);
  }

  error(...args) {
    this.write('error', args);
  }
}

module.exports = { ConsoleLogger, LEVELS };
