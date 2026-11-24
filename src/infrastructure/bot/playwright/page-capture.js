function pageCapture({ limiter = true } = {}) {
  const BLOCK = 4096;
  const taps = [];
  const sources = new Map();
  const pcs = new Set();
  const pageContexts = [];
  let ctx, mix;
  let peak = 0;
  let netPeak = 0;
  const SPEECH_LEVEL = 0.1;
  const SPEECH_BLOCKS = 2;
  const OWN_VOICE_POLLS = 4;
  const VOICE_HANGOVER_POLLS = 4;
  const VOICE_START_POLLS = 6;
  let blocks = 0;
  let blocksAtPoll = 0;
  let loudSincePoll = 0;
  let peakSincePoll = 0;
  let polls = 0;
  let wasPlaying = false;
  let voiceStartPoll = -Infinity;
  let voicePolls = 0;
  let selfByVoice = false;
  const runs = new Map();
  const selfIds = new Set();
  let selfNames = new Set();
  const isOwn = (track) => window.__meetAssistantOwnsTrack?.(track) === true;
  const showsOwnVideo = (el) =>
    [...el.querySelectorAll('video')].some((v) => v.srcObject instanceof MediaStream && v.srcObject.getVideoTracks().some(isOwn));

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
      origConnect.call(tee, c.destination);
      origConnect.call(tee, tap);
      c.__meetRecorderTee = tee;
      taps.push(tap.stream);
      if (mix) attach(tap.stream, 'page AudioContext');
    }
    return origConnect.call(this, c.__meetRecorderTee, ...rest);
  };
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
      if (stream.getAudioTracks().some(isOwn)) return;
      attach(stream, `<${el.tagName.toLowerCase()}>`);
    });
  }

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
    let blockPeak = 0;
    for (let i = 0; i < f.length; i++) {
      const s = Math.max(-1, Math.min(1, f[i]));
      i16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      if (Math.abs(s) > blockPeak) blockPeak = Math.abs(s);
    }
    if (blockPeak > peak) peak = blockPeak;
    blocks++;
    if (blockPeak >= SPEECH_LEVEL) loudSincePoll++;
    if (blockPeak > peakSincePoll) peakSincePoll = blockPeak;
    const u8 = new Uint8Array(i16.buffer);
    let bin = '';
    for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    window.__meetRecorderPush(btoa(bin));
  }

  async function sampleNetwork() {
    for (const pc of pcs) {
      if (pc.connectionState === 'closed') { pcs.delete(pc); continue; }
      const stats = await pc.getStats().catch(() => null);
      stats?.forEach((s) => {
        if (s.type === 'inbound-rtp' && s.kind === 'audio' && s.audioLevel > netPeak) netPeak = s.audioLevel;
      });
    }
  }

  window.__meetRecorderConnected = () => [...pcs].some((pc) => pc.connectionState === 'connected');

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

  const SPEAKING_CLASSES = ['Oaajhc', 'HX2H7', 'wEsLMd', 'OgVli'];
  const JUNK_NAME = /^Google Participant \(|spaces\/|devices\/|\(presentation\)$/i;
  function detectOwnVoice(tiles) {
    polls++;
    const playing = (window.__meetAssistantMedia?.queued?.() || 0) > 0;
    if (playing && !wasPlaying) voiceStartPoll = polls;
    wasPlaying = playing;
    voicePolls = playing ? VOICE_HANGOVER_POLLS : Math.max(0, voicePolls - 1);
    const flowing = blocks !== blocksAtPoll && sources.size > 0;
    blocksAtPoll = blocks;
    const loud = loudSincePoll;
    const level = peakSincePoll;
    loudSincePoll = 0;
    peakSincePoll = 0;
    for (const id of [...runs.keys()]) if (!tiles.get(id)?.speaking) runs.delete(id);
    for (const [id, t] of tiles) {
      if (!t.speaking || t.self) continue;
      let run = runs.get(id);
      if (!run) {
        run = { afterVoice: voicePolls > 0 && polls - voiceStartPoll <= VOICE_START_POLLS, loud: 0, peak: 0, silentPolls: 0, logged: false };
        runs.set(id, run);
      }
      run.loud += loud;
      run.peak = Math.max(run.peak, level);
      if (selfByVoice || !voicePolls || !flowing) continue;
      if (!run.afterVoice || run.loud >= SPEECH_BLOCKS) {
        if (!run.logged && t.name) {
          run.logged = true;
          window.__meetRecorderLog(`"${t.name}" speaks while the bot talks (${run.afterVoice ? 'audio' : 'started before the bot'}, peak ${dB(run.peak)} dB)`);
        }
        continue;
      }
      t.speaking = false;
      if (++run.silentPolls < OWN_VOICE_POLLS || !t.name) continue;
      t.self = true;
      selfIds.add(id);
      selfNames.add(t.name);
      selfByVoice = true;
      window.__meetRecorderLog(`own tile detected (own voice: "${t.name}")`);
    }
  }

  function readTiles() {
    const tiles = new Map();
    document.querySelectorAll('[data-participant-id]').forEach((el) => {
      const id = el.getAttribute('data-participant-id');
      const name = (el.querySelector('span.notranslate')?.textContent || '').trim();
      const t = tiles.get(id) || { name: '', speaking: false, self: selfIds.has(id) };
      if (!t.name && name.length >= 2 && name.length <= 50 && !JUNK_NAME.test(name)) t.name = name;
      if (!t.self) {
        const how = el.hasAttribute('data-self-name') || el.querySelector('[data-self-name]') ? 'data-self-name' : showsOwnVideo(el) ? 'own camera' : null;
        if (how) {
          t.self = true;
          selfIds.add(id);
          window.__meetRecorderLog(`own tile detected (${how})`);
        }
      }
      t.speaking ||= SPEAKING_CLASSES.some((c) => el.classList.contains(c) || el.querySelector('.' + c));
      tiles.set(id, t);
    });
    detectOwnVoice(tiles);
    const others = [...tiles.values()].filter((t) => t.name && !t.self && !selfNames.has(t.name));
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

  window.__meetRecorderStart = async ({ selfNames: names = [] } = {}) => {
    if (ctx) return;
    selfNames = new Set(names.filter(Boolean));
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
    sink.gain.value = 0;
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
      const proc = ctx.createScriptProcessor(BLOCK, 1, 1);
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
