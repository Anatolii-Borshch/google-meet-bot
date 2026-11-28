function pageMedia({ width = 1280, height = 720, fps = 5, sampleRate = 48000, label = 'Meet Assistant', reportEvery = 8, flushTimeoutMs = 500 } = {}) {
  const OrigAC = window.AudioContext;
  const log = (line) => window.__meetRecorderLog?.(`media: ${line}`);
  const WORKLET = `registerProcessor('meet-assistant-voice', class extends AudioWorkletProcessor {
    constructor() {
      super();
      this.q = [];
      this.off = 0;
      this.played = 0;
      this.blocks = 0;
      this.port.onmessage = (e) => {
        if (e.data === 'flush') {
          let dropped = -this.off;
          for (const chunk of this.q) dropped += chunk.length;
          this.q = [];
          this.off = 0;
          this.port.postMessage({ played: this.played, dropped: Math.max(0, dropped), flushed: true });
        } else this.q.push(e.data);
      };
    }
    process(_, outputs) {
      const out = outputs[0][0];
      let n = 0;
      for (let i = 0; i < out.length; i++) {
        const head = this.q[0];
        if (!head) { out[i] = 0; continue; }
        out[i] = head[this.off++];
        n++;
        if (this.off >= head.length) { this.q.shift(); this.off = 0; }
      }
      if (n) {
        this.played += n;
        if (++this.blocks % ${reportEvery} === 0 || !this.q.length) this.port.postMessage({ played: this.played });
      }
      return true;
    }
  });`;

  const own = new WeakSet();
  const Track = window.MediaStreamTrack;
  if (Track && Track.prototype && Track.prototype.clone) {
    const originalClone = Track.prototype.clone;
    Track.prototype.clone = function (...args) {
      const copy = originalClone.apply(this, args);
      if (own.has(this)) own.add(copy);
      return copy;
    };
  }
  const ownClone = (track) => {
    own.add(track);
    const copy = track.clone();
    own.add(copy);
    return copy;
  };
  window.__meetAssistantOwnsTrack = (track) => Boolean(track) && own.has(track);

  let audioReady = null;
  let videoReady = null;
  let ctx, node, dest, canvas, g, audioTrack, videoTrack;
  let image = null;
  let pushed = 0;
  let played = 0;
  let dropped = 0;
  let frame = 0;
  let showSeq = 0;
  const flushes = [];

  function drawIdle() {
    const gradient = g.createLinearGradient(0, 0, width, height);
    gradient.addColorStop(0, '#1e293b');
    gradient.addColorStop(1, '#0f172a');
    g.fillStyle = gradient;
    g.fillRect(0, 0, width, height);
    g.fillStyle = '#f8fafc';
    g.font = `600 ${Math.round(height / 12)}px sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(label, width / 2, height / 2);
  }

  function draw() {
    if (!image) drawIdle();
    else {
      g.fillStyle = '#000000';
      g.fillRect(0, 0, width, height);
      const scale = Math.min(width / image.width, height / image.height);
      const w = Math.round(image.width * scale);
      const h = Math.round(image.height * scale);
      g.drawImage(image, Math.round((width - w) / 2), Math.round((height - h) / 2), w, h);
    }
    frame ^= 1;
    g.fillStyle = frame ? 'rgba(0,0,0,0.01)' : 'rgba(255,255,255,0.01)';
    g.fillRect(width - 1, height - 1, 1, 1);
  }

  async function setupAudio() {
    ctx = new OrigAC({ sampleRate });
    dest = ctx.createMediaStreamDestination();
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    await ctx.audioWorklet.addModule(url);
    node = new AudioWorkletNode(ctx, 'meet-assistant-voice', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] });
    node.port.onmessage = (e) => {
      if (e.data.flushed) {
        dropped += e.data.dropped;
        flushes.shift()?.(e.data.dropped);
      }
      played = e.data.played;
    };
    node.connect(dest);
    await ctx.resume().catch((err) => log(`audio context did not resume: ${err.message}`));
    audioTrack = dest.stream.getAudioTracks()[0];
  }

  function setupVideo() {
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    g = canvas.getContext('2d');
    draw();
    videoTrack = canvas.captureStream(fps).getVideoTracks()[0];
    setInterval(draw, 1000);
  }

  function ensureAudio() {
    audioReady ??= setupAudio().catch((err) => {
      audioReady = null;
      log(`audio setup failed: ${err.message}`);
      throw err;
    });
    return audioReady;
  }

  function ensureVideo() {
    videoReady ??= Promise.resolve()
      .then(setupVideo)
      .catch((err) => {
        videoReady = null;
        log(`video setup failed: ${err.message}`);
        throw err;
      });
    return videoReady;
  }

  function decode(b64) {
    const bin = atob(b64);
    const out = new Float32Array(bin.length >> 1);
    for (let i = 0; i < out.length; i++) {
      const v = ((bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8)) << 16) >> 16;
      out[i] = v / 32768;
    }
    return out;
  }

  const queued = () => Math.max(0, pushed - played - dropped);

  const devices = navigator.mediaDevices;
  if (devices && devices.getUserMedia) {
    const original = devices.getUserMedia.bind(devices);
    devices.getUserMedia = async (constraints = {}) => {
      if (!constraints.audio && !constraints.video) return original(constraints);
      const tracks = [];
      if (constraints.audio) {
        await ensureAudio();
        tracks.push(ownClone(audioTrack));
      }
      if (constraints.video) {
        await ensureVideo();
        tracks.push(ownClone(videoTrack));
      }
      log(`getUserMedia -> ${tracks.map((t) => t.kind).join('+')}`);
      return new MediaStream(tracks);
    };
  }

  window.__meetAssistantMedia = {
    async push(b64) {
      await ensureAudio();
      const samples = decode(b64);
      const count = samples.length;
      node.port.postMessage(samples, [samples.buffer]);
      pushed += count;
      return queued();
    },
    async flush() {
      if (!audioReady) return 0;
      await audioReady;
      const estimate = queued();
      return new Promise((resolve) => {
        let done = false;
        const finish = (n) => {
          if (done) return;
          done = true;
          resolve(n);
        };
        flushes.push(finish);
        node.port.postMessage('flush');
        setTimeout(() => finish(estimate), flushTimeoutMs);
      });
    },
    queued() {
      return queued();
    },
    async show(b64) {
      const seq = ++showSeq;
      await ensureVideo();
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const next = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      if (seq !== showSeq) {
        next.close();
        return false;
      }
      if (image) image.close();
      image = next;
      draw();
      return true;
    },
    async clear() {
      showSeq++;
      if (!videoReady) return;
      await videoReady;
      if (image) image.close();
      image = null;
      draw();
    },
  };
}

module.exports = { pageMedia };
