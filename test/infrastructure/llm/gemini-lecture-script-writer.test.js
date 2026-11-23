const { test } = require('node:test');
const assert = require('node:assert');
const { GeminiLectureScriptWriter } = require('../../../src/infrastructure/llm/gemini-lecture-script-writer');
const { LectureScript } = require('../../../src/domain/lecture/lecture-script');
const { FakeLogger, FakeLectureScriptWriter } = require('../../support/fakes');
const { readJson, readText, readFixture } = require('../../support/fixtures');

const valid = readJson('script-valid.json').script;
const backwards = { segments: [{ slide: 2, sentences: ['a'] }, { slide: 1, sentences: ['b'] }] };

function fakeClient(answers) {
  const calls = { generate: [], upload: [], remove: [] };
  const client = {
    models: {
      generateContent: async (params) => {
        calls.generate.push(params);
        const next = answers.shift();
        if (next instanceof Error) throw next;
        return { text: typeof next === 'string' ? next : JSON.stringify(next) };
      },
    },
    files: {
      upload: async (params) => {
        calls.upload.push(params);
        return { uri: 'https://files/abc', name: 'files/abc' };
      },
      delete: async (params) => {
        calls.remove.push(params);
      },
    },
  };
  return { client, calls };
}

function make(answers, options = {}) {
  const { client, calls } = fakeClient(answers);
  const writer = new GeminiLectureScriptWriter({ apiKey: 'key', model: 'm', logger: new FakeLogger(), createClient: () => client, ...options });
  return { writer, calls };
}

const input = () => ({ plan: readText('plan-uk.txt'), text: readText('lecture-uk.txt'), pdf: readFixture('slides-uk.pdf'), language: 'uk', slideCount: 6 });

async function checkContract(writer) {
  const script = await writer.write(input());
  const parsed = script instanceof LectureScript ? script : LectureScript.parse(script, 6);
  assert.ok(parsed.segments.length > 0);
  parsed.segments.forEach((s) => assert.ok(s.slide >= 1 && s.slide <= 6));
}

test('contract: FakeLectureScriptWriter returns a script that fits the slides', () => checkContract(new FakeLectureScriptWriter({ script: valid })));
test('contract: GeminiLectureScriptWriter returns a script that fits the slides', () => checkContract(make([valid]).writer));

test('sends the PDF inline with plan, text, schema and slide count', async () => {
  const { writer, calls } = make([valid]);
  const script = await writer.write(input());
  assert.ok(script instanceof LectureScript);
  assert.strictEqual(script.sentenceCount(), 21);
  const params = calls.generate[0];
  const [pdfPart, textPart] = params.contents[0].parts;
  assert.strictEqual(pdfPart.inlineData.mimeType, 'application/pdf');
  assert.ok(Buffer.from(pdfPart.inlineData.data, 'base64').equals(readFixture('slides-uk.pdf')));
  assert.match(textPart.text, /Lecture text:/);
  assert.match(params.config.systemInstruction, /6 slides/);
  assert.match(params.config.systemInstruction, /Ukrainian/);
  assert.strictEqual(params.config.responseMimeType, 'application/json');
  assert.ok(params.config.responseJsonSchema.properties.segments);
});

test('an invalid answer is retried with the validation errors', async () => {
  const { writer, calls } = make([backwards, '```json\n' + JSON.stringify(valid) + '\n```']);
  const script = await writer.write(input());
  assert.strictEqual(script.segments.length, 6);
  assert.strictEqual(calls.generate.length, 2);
  assert.match(calls.generate[1].contents[0].parts[1].text, /previous answer was rejected[\s\S]*goes back/);
});

test('gives up after the last attempt', async () => {
  const { writer } = make(['not json', backwards]);
  await assert.rejects(() => writer.write(input()), /generated script was invalid: .*goes back/);
});

test('API errors are described', async () => {
  const err = new Error(JSON.stringify({ error: { code: 429, message: 'quota' } }));
  const { writer } = make([err]);
  await assert.rejects(() => writer.write(input()), /Gemini 429: quota/);
  await assert.rejects(() => make([], { apiKey: '' }).writer.write(input()), /GEMINI_API_KEY/);
});

test('large PDFs are uploaded and the upload is deleted afterwards', async () => {
  const { writer, calls } = make([backwards, backwards], { inlineLimitBytes: 10 });
  await assert.rejects(() => writer.write(input()));
  assert.strictEqual(calls.upload.length, 1);
  assert.deepStrictEqual(calls.remove, [{ name: 'files/abc' }]);
  assert.deepStrictEqual(calls.generate[0].contents[0].parts[0], { fileData: { fileUri: 'https://files/abc', mimeType: 'application/pdf' } });
});
