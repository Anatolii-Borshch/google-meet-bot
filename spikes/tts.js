const fs = require('fs');
const path = require('path');
const { GoogleGenAI } = require('@google/genai');
const { loadConfig } = require('../src/infrastructure/config/env');

const RATE = 24000;
const SENTENCES = [
  { language: 'uk', text: 'Доброго дня, колеги! Сьогодні ми поговоримо про REST API.' },
  { language: 'en', text: 'Good afternoon, everyone! Today we will talk about REST APIs.' },
];

function wav(pcm, rate) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

async function main() {
  const config = loadConfig();
  const apiKey = config.stt.apiKey;
  const model = process.argv[2] || config.tts.model || 'gemini-3.8-flash-tts';
  const voice = process.argv[3] || config.tts.voice || 'Kore';
  if (!apiKey) throw new Error('GEMINI_API_KEY is not set');
  const client = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } });
  const outDir = path.join(__dirname, 'out');
  fs.mkdirSync(outDir, { recursive: true });
  for (const { language, text } of SENTENCES) {
    const t0 = Date.now();
    let first = null;
    const chunks = [];
    const stream = await client.interactions.create({
      model,
      input: text,
      stream: true,
      response_format: { type: 'audio', mime_type: 'audio/l16', sample_rate: RATE },
      generation_config: { speech_config: [{ voice, language }] },
    });
    for await (const event of stream) {
      if (event.event_type === 'step.delta' && event.delta?.type === 'audio' && event.delta.data) {
        first ??= Date.now() - t0;
        chunks.push(Buffer.from(event.delta.data, 'base64'));
      }
    }
    const pcm = Buffer.concat(chunks);
    const file = path.join(outDir, `tts-${language}.wav`);
    fs.writeFileSync(file, wav(pcm, RATE));
    console.log(`${language}: model=${model} voice=${voice} rate=${RATE} audio=${(pcm.length / 2 / RATE).toFixed(2)}s first=${first}ms total=${Date.now() - t0}ms -> ${file}`);
  }
}

main().catch((err) => {
  console.error('failed:', err.message);
  process.exit(1);
});
