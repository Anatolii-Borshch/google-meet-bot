const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const { LibreOfficeDocumentConverter } = require('../../../src/infrastructure/documents/libreoffice-document-converter');
const { FakeDocumentConverter, FakeLogger } = require('../../support/fakes');
const { readFixture } = require('../../support/fixtures');
const { makeTempDir, removeDir } = require('../../support/temp-dir');

const EXISTING_FILE = process.execPath;

function fakeSpawn(behaviour) {
  const calls = [];
  const spawnProcess = (command, args, options) => {
    const child = new EventEmitter();
    child.stderr = new EventEmitter();
    child.killed = false;
    child.kill = () => {
      child.killed = true;
      setImmediate(() => child.emit('close', null));
    };
    calls.push({ command, args, options, child });
    setImmediate(() => behaviour(child, args));
    return child;
  };
  return { spawnProcess, calls };
}

const outDir = (args) => args[args.indexOf('--outdir') + 1];

async function converterContract(name, create) {
  test(`${name}: a PDF passes through unchanged`, async () => {
    const pdf = readFixture('slides-en.pdf');
    const out = await create().toPdf({ file: pdf, type: 'pdf' });
    assert.ok(out.equals(pdf));
  });
}

converterContract('FakeDocumentConverter', () => new FakeDocumentConverter());
converterContract('LibreOfficeDocumentConverter', () => new LibreOfficeDocumentConverter({ logger: new FakeLogger() }));

test('rejects bytes that are not a PDF and unknown types', async () => {
  const converter = new LibreOfficeDocumentConverter({ logger: new FakeLogger() });
  await assert.rejects(() => converter.toPdf({ file: Buffer.from('hello'), type: 'pdf' }), /not a PDF/);
  await assert.rejects(() => converter.toPdf({ file: Buffer.from('hello'), type: 'docx' }), /cannot convert "docx"/);
});

test('PowerPoint needs SOFFICE_PATH pointing to an existing file', async () => {
  const pptx = readFixture('slides-uk.pptx');
  await assert.rejects(() => new LibreOfficeDocumentConverter({}).toPdf({ file: pptx, type: 'pptx' }), /set SOFFICE_PATH/);
  const missing = new LibreOfficeDocumentConverter({ sofficePath: path.join(__dirname, 'no-such-soffice.exe') });
  await assert.rejects(() => missing.toPdf({ file: pptx, type: 'pptx' }), /not found at SOFFICE_PATH/);
});

test('converts through soffice in a private temp folder and cleans up', async () => {
  const tmpRoot = makeTempDir('convert-');
  try {
    const { spawnProcess, calls } = fakeSpawn((child, args) => {
      fs.writeFileSync(path.join(outDir(args), 'slides.pdf'), '%PDF-1.7 converted');
      child.emit('close', 0);
    });
    const converter = new LibreOfficeDocumentConverter({ sofficePath: EXISTING_FILE, tmpRoot, spawnProcess, logger: new FakeLogger() });
    const pdf = await converter.toPdf({ file: readFixture('slides-uk.pptx'), type: 'pptx' });
    assert.strictEqual(pdf.toString(), '%PDF-1.7 converted');
    const { command, args, options } = calls[0];
    assert.strictEqual(command, EXISTING_FILE);
    assert.ok(args.includes('--headless') && args.includes('--convert-to'));
    assert.ok(args.some((a) => a.startsWith('-env:UserInstallation=file:')));
    assert.strictEqual(options.windowsHide, true);
    assert.deepStrictEqual(fs.readdirSync(tmpRoot), []);
  } finally {
    removeDir(tmpRoot);
  }
});

test('reports a failed, silent or hanging soffice and still cleans up', async () => {
  const tmpRoot = makeTempDir('convert-');
  try {
    const failing = fakeSpawn((child) => {
      child.stderr.emit('data', 'source file could not be loaded');
      child.emit('close', 1);
    });
    const options = { sofficePath: EXISTING_FILE, tmpRoot, logger: new FakeLogger() };
    const pptx = readFixture('slides-uk.pptx');
    await assert.rejects(() => new LibreOfficeDocumentConverter({ ...options, spawnProcess: failing.spawnProcess }).toPdf({ file: pptx, type: 'pptx' }), /exited with code 1: source file could not be loaded/);

    const silent = fakeSpawn((child) => child.emit('close', 0));
    await assert.rejects(() => new LibreOfficeDocumentConverter({ ...options, spawnProcess: silent.spawnProcess }).toPdf({ file: pptx, type: 'pptx' }), /did not produce a PDF/);

    const broken = fakeSpawn((child) => child.emit('error', new Error('EACCES')));
    await assert.rejects(() => new LibreOfficeDocumentConverter({ ...options, spawnProcess: broken.spawnProcess }).toPdf({ file: pptx, type: 'pptx' }), /could not start: EACCES/);

    const hanging = fakeSpawn(() => {});
    const killTree = (child) => child.kill();
    await assert.rejects(() => new LibreOfficeDocumentConverter({ ...options, timeoutMs: 20, spawnProcess: hanging.spawnProcess, killTree }).toPdf({ file: pptx, type: 'pptx' }), /did not finish/);
    assert.ok(hanging.calls[0].child.killed);
    assert.deepStrictEqual(fs.readdirSync(tmpRoot), []);
  } finally {
    removeDir(tmpRoot);
  }
});

test('real LibreOffice converts the PowerPoint fixture', { skip: !process.env.SOFFICE_PATH && 'SOFFICE_PATH is not set' }, async () => {
  const tmpRoot = makeTempDir('convert-');
  try {
    const converter = new LibreOfficeDocumentConverter({ sofficePath: process.env.SOFFICE_PATH, tmpRoot, logger: new FakeLogger() });
    const pdf = await converter.toPdf({ file: readFixture('slides-uk.pptx'), type: 'pptx' });
    assert.strictEqual(pdf.subarray(0, 5).toString('latin1'), '%PDF-');
  } finally {
    removeDir(tmpRoot);
  }
});
