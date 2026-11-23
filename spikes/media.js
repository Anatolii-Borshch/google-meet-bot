const readline = require('readline');
const fs = require('fs');
const { launchBrowser } = require('../src/infrastructure/bot/playwright/browser');

const RATE = 48000;
const url = process.argv[2];
if (!url) {
  console.log('usage: node spikes/media.js <meet url>');
  process.exit(1);
}

function pageMedia() {
  const OrigAC = window.AudioContext;
  const WORKLET = `registerProcessor('spike-voice', class extends AudioWorkletProcessor {
    constructor() { super(); this.q = []; this.off = 0; this.queued = 0;
      this.port.onmessage = (e) => { if (e.data === 'flush') { this.q = []; this.off = 0; this.queued = 0; } else { this.q.push(e.data); this.queued += e.data.length; } }; }
    process(_, outputs) {
      const out = outputs[0][0];
      for (let i = 0; i < out.length; i++) {
        const head = this.q[0];
        if (!head) { out[i] = 0; continue; }
        out[i] = head[this.off++]; this.queued--;
        if (this.off >= head.length) { this.q.shift(); this.off = 0; }
      }
      this.port.postMessage(this.queued);
      return true;
    }
  });`;
  let ctx, node, dest, canvas, g2d, queued = 0, text = 'Meet Assistant';
  function draw() {
    g2d.fillStyle = '#1f2937';
    g2d.fillRect(0, 0, 1280, 720);
    g2d.fillStyle = '#f9fafb';
    g2d.font = 'bold 64px sans-serif';
    g2d.textAlign = 'center';
    g2d.fillText(text, 640, 380);
  }
  async function ensure() {
    if (ctx) return;
    ctx = new OrigAC({ sampleRate: 48000 });
    dest = ctx.createMediaStreamDestination();
    const blob = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    await ctx.audioWorklet.addModule(blob);
    node = new AudioWorkletNode(ctx, 'spike-voice', { numberOfOutputs: 1, outputChannelCount: [1] });
    node.port.onmessage = (e) => (queued = e.data);
    node.connect(dest);
    await ctx.resume();
    canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    g2d = canvas.getContext('2d');
    draw();
    let tick = 0;
    setInterval(() => {
      g2d.fillStyle = `rgba(0,0,0,${(tick++ % 2) / 255})`;
      g2d.fillRect(0, 0, 1, 1);
    }, 1000);
  }
  const video = () => canvas.captureStream(5).getVideoTracks()[0];
  const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (c = {}) => {
    await ensure();
    const tracks = [];
    if (c.audio) tracks.push(dest.stream.getAudioTracks()[0].clone());
    if (c.video) tracks.push(video());
    window.__spikeLog?.(`getUserMedia(${JSON.stringify(c).slice(0, 120)}) -> ${tracks.map((t) => t.kind).join(',')}`);
    return tracks.length ? new MediaStream(tracks) : orig(c);
  };
  window.__spikePush = async (b64) => {
    await ensure();
    const bin = atob(b64);
    const f = new Float32Array(bin.length / 2);
    for (let i = 0; i < f.length; i++) {
      const v = (bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8)) << 16 >> 16;
      f[i] = v / 32768;
    }
    node.port.postMessage(f);
    queued += f.length;
    return queued;
  };
  window.__spikeFlush = () => node?.port.postMessage('flush');
  window.__spikeQueued = () => queued;
  window.__spikeCard = (t) => {
    text = t;
    if (g2d) draw();
  };
}

function tone(seconds, freq = 440) {
  const n = Math.round(seconds * RATE);
  const b = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / RATE) * 0.3 * 32767), i * 2);
  return b;
}

async function clickIfVisible(page, name) {
  const b = page.getByRole('button', { name }).first();
  if (await b.isVisible().catch(() => false)) {
    await b.click().catch(() => {});
    console.log('clicked', name);
    return true;
  }
  console.log('not visible', name);
  return false;
}

async function main() {
  const context = await launchBrowser({ profileDir: './chrome-profile' });
  if (fs.existsSync('auth.json')) await context.addCookies(JSON.parse(fs.readFileSync('auth.json', 'utf8')).cookies);
  const page = context.pages()[0] || (await context.newPage());
  await page.exposeFunction('__spikeLog', (m) => console.log('[page]', m));
  await page.addInitScript(pageMedia);
  const u = new URL(url);
  u.searchParams.set('hl', 'en');
  await page.goto(u.href);
  const join = page.getByRole('button', { name: /^(join now|ask to join)$/i });
  await join.first().waitFor({ timeout: 60_000 });
  await clickIfVisible(page, /^(got it|dismiss)$/i);
  await join.first().click();
  console.log('join clicked, waiting to be admitted');
  await page.getByRole('button', { name: /leave call/i }).first().waitFor({ timeout: 10 * 60_000 });
  console.log('joined');
  await clickIfVisible(page, /turn on microphone/i);
  await clickIfVisible(page, /turn on camera/i);
  const labels = await page.getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')).filter((l) => /microphone|camera/i.test(l || '')));
  console.log('mic/camera labels:', labels);

  let n = 0;
  const cards = setInterval(() => page.evaluate((t) => window.__spikeCard(t), `Slide ${++n % 6 + 1} / 6`).catch(() => {}), 4000);
  let cut = false;
  readline.emitKeypressEvents(process.stdin);
  if (process.stdin.isTTY) process.stdin.setRawMode(true);
  process.stdin.on('keypress', async (_, key) => {
    if (key?.ctrl && key.name === 'c') {
      clearInterval(cards);
      await context.close();
      process.exit(0);
    }
    cut = true;
    await page.evaluate(() => window.__spikeFlush());
    console.log('flushed at', new Date().toISOString());
  });

  for (let round = 1; ; round++) {
    cut = false;
    const pcm = tone(6, round % 2 ? 440 : 660);
    const t0 = Date.now();
    for (let off = 0; off < pcm.length && !cut; off += RATE / 10 * 2) {
      const queued = await page.evaluate((b) => window.__spikePush(b), pcm.subarray(off, off + RATE / 10 * 2).toString('base64'));
      if (queued > RATE / 2) await new Promise((r) => setTimeout(r, ((queued - RATE / 4) / RATE) * 1000));
    }
    while (!cut && (await page.evaluate(() => window.__spikeQueued())) > 0) await new Promise((r) => setTimeout(r, 50));
    console.log(`round ${round}: ${cut ? 'cut' : 'played'} after ${Date.now() - t0} ms (expected 6000)`);
    await new Promise((r) => setTimeout(r, 3000));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
