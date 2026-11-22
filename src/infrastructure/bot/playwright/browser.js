const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CAPTURE_RATE = 48000;
const DEFAULT_PROFILE_DIR = './chrome-profile';
const DEFAULT_CHANNEL = 'chrome';

function silentWav() {
  const file = path.join(os.tmpdir(), 'meet-bot-silence.wav');
  if (fs.existsSync(file)) return file;
  const data = Buffer.alloc(CAPTURE_RATE * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(CAPTURE_RATE, 24); h.writeUInt32LE(CAPTURE_RATE * 2, 28);
  h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(file, Buffer.concat([h, data]));
  return file;
}

function launchBrowser({ profileDir = DEFAULT_PROFILE_DIR, headless = false, channel = DEFAULT_CHANNEL } = {}) {
  return chromium.launchPersistentContext(profileDir, {
    headless,
    channel,
    viewport: null,
    handleSIGINT: false,
    ignoreDefaultArgs: ['--enable-automation', '--mute-audio'],
    args: [
      '--disable-blink-features=AutomationControlled',
      '--autoplay-policy=no-user-gesture-required',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${silentWav()}`,
      '--lang=en-US',
      '--start-maximized',
    ],
  });
}

module.exports = { launchBrowser, CAPTURE_RATE, DEFAULT_PROFILE_DIR, DEFAULT_CHANNEL };
