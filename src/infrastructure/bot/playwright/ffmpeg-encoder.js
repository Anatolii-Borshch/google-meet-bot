const { spawn } = require('child_process');
const ffmpegPath = require('ffmpeg-static');

class FfmpegEncoder {
  constructor({ inputRate, mp3Path, mp3Bitrate, stream, output, log }) {
    this.inputRate = inputRate;
    this.mp3Path = mp3Path;
    this.mp3Bitrate = mp3Bitrate;
    this.stream = stream;
    this.output = output;
    this.log = log;
    this.proc = null;
  }

  start() {
    const { mp3Path, mp3Bitrate, stream, log } = this;
    if (!mp3Path && !stream) return;
    const args = ['-hide_banner', '-loglevel', 'error',
      '-f', 's16le', '-ar', String(this.inputRate), '-ac', '1', '-i', 'pipe:0'];
    if (mp3Path) args.push('-c:a', 'libmp3lame', '-b:a', mp3Bitrate, '-y', mp3Path);
    if (stream) {
      args.push('-ar', String(stream.sampleRate), '-ac', String(stream.channels));
      if (stream.codec) args.push('-c:a', stream.codec);
      args.push(...(stream.ffmpegArgs || []), '-flush_packets', '1', '-f', stream.format, 'pipe:1');
    }
    this.proc = spawn(ffmpegPath, args, { stdio: ['pipe', stream ? 'pipe' : 'ignore', 'pipe'] });
    if (stream) this.proc.stdout.pipe(this.output);
    this.proc.stderr.on('data', (d) => log('[ffmpeg]', d.toString().trim()));
    this.proc.stdin.on('error', () => {});
  }

  get started() {
    return !!this.proc;
  }

  write(pcm) {
    this.proc?.stdin.write(pcm);
  }

  async end() {
    if (this.proc && this.proc.exitCode === null) {
      await new Promise((resolve) => {
        this.proc.on('close', resolve);
        this.proc.stdin.end();
      });
    } else {
      this.output?.end();
    }
  }
}

module.exports = { FfmpegEncoder };
