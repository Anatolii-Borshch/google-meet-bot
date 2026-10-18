// Runs inside the Meet page and pushes 48 kHz mono s16le chunks (base64) to Node.
// Meet decodes remote audio itself and plays it through its own AudioContexts (no <audio>
// elements, WebRTC's decoder stays idle), so - like Attendee's Zoom bot - every connection to
// a speaker destination is rerouted through a tee that also feeds a capture stream.
// Playing <audio>/<video> elements are tapped too, in case Meet goes back to them.
function pageCapture({ limiter = true } = {}) {
  const BLOCK = 4096;
  const taps = []; // streams of everything Meet's AudioContexts play to the speakers
  const sources = new Map(); // stream id -> source node in our mixing context
  const pcs = new Set(); // only used for the network-level diagnostic
  const pageContexts = []; // only used for diagnostics
  let ctx, mix;
  let peak = 0;
  let netPeak = 0;

  const OrigPC = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends OrigPC {
    constructor(...args) {
      super(...args);
      pcs.add(this);
    }
  };

  const OrigAC = window.AudioContext;
  window.AudioContext = class extends OrigAC {
    constructor(...args) {
      super(...args);
      pageContexts.push(this);
    }
  };

  const origConnect = AudioNode.prototype.connect;
  const origDisconnect = AudioNode.prototype.disconnect;
  AudioNode.prototype.connect = function (target, ...rest) {
    if (!(target instanceof AudioDestinationNode) || this.context === ctx) return origConnect.call(this, target, ...rest);
    const c = this.context;
    if (!c.__meetRecorderTee) {
      const tee = c.createGain();
      const tap = c.createMediaStreamDestination();
      origConnect.call(tee, c.destination); // keep normal playback
      origConnect.call(tee, tap); // capture
      c.__meetRecorderTee = tee;
      taps.push(tap.stream);
      if (mix) attach(tap.stream, 'page AudioContext');
    }
    return origConnect.call(this, c.__meetRecorderTee, ...rest);
  };
  // keep Meet's own disconnect(destination) calls valid now that nodes are wired to the tee
  AudioNode.prototype.disconnect = function (...args) {
    if (args[0] instanceof AudioDestinationNode && this.context.__meetRecorderTee) args[0] = this.context.__meetRecorderTee;
    return origDisconnect.apply(this, args);
  };

  function attach(stream, from) {
    if (sources.has(stream.id)) return;
    const src = ctx.createMediaStreamSource(stream);
    origConnect.call(src, mix);
    sources.set(stream.id, src);
    window.__meetRecorderLog(`audio source connected (${from}, ${sources.size} total)`);
    stream.getAudioTracks()[0]?.addEventListener('ended', () => {
      src.disconnect();
      sources.delete(stream.id);
    });
  }

  function scanElements() {
    document.querySelectorAll('audio, video').forEach((el) => {
      const stream = el.srcObject;
      if (el.paused || !(stream instanceof MediaStream) || !stream.getAudioTracks().length) return;
      attach(stream, `<${el.tagName.toLowerCase()}>`);
    });
  }

  // AudioWorklet runs on the audio thread; ScriptProcessor drops/duplicates buffers when Meet's main thread is busy.
  // With no input connected it emits silence, so the recording timeline stays continuous.
  const WORKLET = `registerProcessor('meet-recorder', class extends AudioWorkletProcessor {
    constructor() { super(); this.buf = new Float32Array(${BLOCK}); this.n = 0; }
    process(inputs) {
      const ch = inputs[0] && inputs[0][0];
      for (let i = 0; i < 128; i++) {
        this.buf[this.n++] = ch ? ch[i] : 0;
        if (this.n === this.buf.length) { this.port.postMessage(this.buf); this.buf = new Float32Array(this.buf.length); this.n = 0; }
      }
      return true;
    }
  });`;

  function emit(f) {
    const i16 = new Int16Array(f.length);
    for (let i = 0; i < f.length; i++) {
      const s = Math.max(-1, Math.min(1, f[i]));
      i16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      if (Math.abs(s) > peak) peak = Math.abs(s);
    }
    const u8 = new Uint8Array(i16.buffer);
    let bin = '';
    for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    window.__meetRecorderPush(btoa(bin));
  }

  // Loudest inbound RTP audio as WebRTC reports it (stays 0 when Meet decodes audio itself)
  async function sampleNetwork() {
    for (const pc of pcs) {
      if (pc.connectionState === 'closed') { pcs.delete(pc); continue; }
      const stats = await pc.getStats().catch(() => null);
      stats?.forEach((s) => {
        if (s.type === 'inbound-rtp' && s.kind === 'audio' && s.audioLevel > netPeak) netPeak = s.audioLevel;
      });
    }
  }

  const dB = (v) => (v > 0 ? (20 * Math.log10(v)).toFixed(1) : '-inf');

  window.__meetRecorderDebug = async () => {
    const inbound = [];
    for (const pc of pcs) {
      const stats = await pc.getStats().catch(() => null);
      stats?.forEach((s) => {
        if (s.type === 'inbound-rtp' && s.kind === 'audio') {
          inbound.push({ packets: s.packetsReceived, bytes: s.bytesReceived, audioLevel: s.audioLevel, samples: s.totalSamplesReceived });
        }
      });
    }
    return {
      peerConnections: [...pcs].map((pc) => pc.connectionState),
      inboundAudio: inbound,
      mediaElements: document.querySelectorAll('audio, video').length,
      pageAudioContexts: pageContexts.filter((c) => c !== ctx).map((c) => `${c.state}@${c.sampleRate}${c.__meetRecorderTee ? ' (tapped)' : ''}`),
      captureSources: sources.size,
    };
  };

  // Active speaker + present names from participant tiles (selectors as used by Vexa; Meet's
  // speaking classes are obfuscated and may change). The bot's own tile is excluded.
  const SPEAKING_CLASSES = ['Oaajhc', 'HX2H7', 'wEsLMd', 'OgVli'];
  const JUNK_NAME = /^Google Participant \(|spaces\/|devices\//;
  function readTiles() {
    const tiles = new Map(); // participant id -> { name, speaking, self }
    document.querySelectorAll('[data-participant-id]').forEach((el) => {
      const id = el.getAttribute('data-participant-id');
      const name = (el.querySelector('span.notranslate')?.textContent || '').trim();
      const t = tiles.get(id) || { name: '', speaking: false, self: false };
      if (!t.name && name.length >= 2 && name.length <= 50 && !JUNK_NAME.test(name)) t.name = name;
      t.self ||= el.hasAttribute('data-self-name') || !!el.querySelector('[data-self-name]');
      t.speaking ||= SPEAKING_CLASSES.some((c) => el.classList.contains(c) || el.querySelector('.' + c));
      tiles.set(id, t);
    });
    const others = [...tiles.values()].filter((t) => t.name && !t.self);
    return {
      speaking: others.filter((t) => t.speaking).map((t) => t.name).sort(),
      present: [...new Set(others.map((t) => t.name))].sort(),
    };
  }
  let lastTiles = '';
  function pollSpeakers() {
    const tiles = readTiles();
    const key = JSON.stringify(tiles);
    if (key === lastTiles) return;
    lastTiles = key;
    window.__meetRecorderSpeakers(tiles.speaking, tiles.present);
  }

  window.__meetRecorderStart = async () => {
    if (ctx) return;
    ctx = new OrigAC({ sampleRate: 48000 });
    mix = ctx.createGain();
    let input = mix;
    if (limiter) {
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -6;
      compressor.knee.value = 6;
      compressor.ratio.value = 12;
      compressor.attack.value = 0.003;
      compressor.release.value = 0.25;
      origConnect.call(mix, compressor);
      input = compressor;
    }
    const sink = ctx.createGain();
    sink.gain.value = 0; // capture node must reach destination to be pulled, but stay silent
    origConnect.call(sink, ctx.destination);
    try {
      const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
      await ctx.audioWorklet.addModule(url);
      const node = new AudioWorkletNode(ctx, 'meet-recorder', { channelCount: 1, channelCountMode: 'explicit' });
      node.port.onmessage = (e) => emit(e.data);
      input.connect(node);
      node.connect(sink);
      window.__meetRecorderLog('capture: AudioWorklet');
    } catch (err) {
      const proc = ctx.createScriptProcessor(BLOCK, 1, 1); // 1 input channel => downmix to mono
      proc.onaudioprocess = (e) => emit(e.inputBuffer.getChannelData(0));
      input.connect(proc);
      proc.connect(sink);
      window.__meetRecorderLog(`capture: ScriptProcessor (AudioWorklet failed: ${err.message})`);
    }
    await ctx.resume();
    taps.forEach((s) => attach(s, 'page AudioContext'));
    scanElements();
    setInterval(pollSpeakers, 250);
    setInterval(() => {
      scanElements();
      sampleNetwork();
    }, 1000);
    setInterval(() => {
      window.__meetRecorderLog(`audio: context=${ctx.state}, sources=${sources.size}, captured peak=${dB(peak)} dB, network peak=${dB(netPeak)} dB`, 'debug');
      peak = 0;
      netPeak = 0;
    }, 10_000);
  };
}

module.exports = { pageCapture };
