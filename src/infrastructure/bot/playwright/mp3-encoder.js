const { spawn } = require('child_process');
const ffmpegPath = require('ffmpeg-static');

class Mp3Encoder {
  constructor({ inputRate, path, bitrate, logger }) {
    this.inputRate = inputRate;
    this.path = path;
    this.bitrate = bitrate;
    this.logger = logger;
    this.proc = null;
  }

  start() {
    if (!this.path) return;
    const args = ['-hide_banner', '-loglevel', 'error',
      '-f', 's16le', '-ar', String(this.inputRate), '-ac', '1', '-i', 'pipe:0',
      '-c:a', 'libmp3lame', '-b:a', this.bitrate, '-y', this.path];
    this.proc = spawn(ffmpegPath, args, { stdio: ['pipe', 'ignore', 'pipe'] });
    this.proc.stderr.on('data', (d) => this.logger.warn(`ffmpeg: ${d.toString().trim()}`));
    this.proc.stdin.on('error', () => {});
  }

  get started() {
    return !!this.proc;
  }

  write(pcm) {
    this.proc?.stdin.write(pcm);
  }

  async end() {
    if (!this.proc || this.proc.exitCode !== null) return;
    await new Promise((resolve) => {
      this.proc.on('close', resolve);
      this.proc.stdin.end();
    });
  }
}

module.exports = { Mp3Encoder };
