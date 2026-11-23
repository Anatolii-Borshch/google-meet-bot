const { test } = require('node:test');
const assert = require('node:assert');
const { PdfJsSlideRenderer, launchHeadless } = require('../../../src/infrastructure/slides/pdfjs-slide-renderer');
const { FakeSlideRenderer, FakeLogger } = require('../../support/fakes');
const { readFixture } = require('../../support/fixtures');

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngSize(png) {
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

async function browserAvailable() {
  try {
    const browser = await launchHeadless();
    await browser.close();
    return true;
  } catch {
    return false;
  }
}

test('contract: FakeSlideRenderer returns one image per page', async () => {
  const pngs = await new FakeSlideRenderer({ count: 6 }).render(readFixture('slides-uk.pdf'));
  assert.strictEqual(pngs.length, 6);
  pngs.forEach((p) => assert.ok(Buffer.isBuffer(p)));
});

test('rejects bytes that are not a PDF before launching a browser', async () => {
  let launched = false;
  const renderer = new PdfJsSlideRenderer({ launch: async () => (launched = true), logger: new FakeLogger() });
  await assert.rejects(() => renderer.render(Buffer.from('PK\u0003\u0004')), /not a PDF/);
  assert.strictEqual(launched, false);
});

test('a hanging page times out and the browser is closed', async () => {
  let closed = false;
  const page = { setDefaultTimeout() {}, goto: async () => {}, evaluate: () => new Promise(() => {}) };
  const browser = { newContext: async () => ({ route: async () => {}, newPage: async () => page }), close: async () => (closed = true) };
  const renderer = new PdfJsSlideRenderer({ launch: async () => browser, pageTimeoutMs: 20, logger: new FakeLogger() });
  await assert.rejects(() => renderer.render(readFixture('slides-en.pdf')), /opening the PDF took longer/);
  assert.strictEqual(closed, true);
});

test('serves only files inside pdfjs-dist', async () => {
  const renderer = new PdfJsSlideRenderer({ logger: new FakeLogger() });
  const served = [];
  const route = (url) => ({ request: () => ({ url: () => url }), fulfill: async (r) => served.push(r) });
  await renderer.serve(route('https://slides.invalid/pdfjs/..%2F..%2Fpackage.json'), Buffer.from('%PDF-'));
  await renderer.serve(route('https://slides.invalid/pdfjs/build/pdf.min.mjs'), Buffer.from('%PDF-'));
  await renderer.serve(route('https://slides.invalid/source.pdf'), Buffer.from('%PDF-x'));
  assert.strictEqual(served[0].status, 404);
  assert.strictEqual(served[1].contentType, 'text/javascript');
  assert.strictEqual(served[2].body.toString(), '%PDF-x');
});

test('contract: PdfJsSlideRenderer renders every slide of the PDF fixture at 1280x720', { timeout: 120_000 }, async (t) => {
  if (!(await browserAvailable())) return t.skip('no headless browser available');
  const renderer = new PdfJsSlideRenderer({ logger: new FakeLogger() });
  for (const name of ['slides-uk.pdf', 'slides-en.pdf']) {
    const pngs = await renderer.render(readFixture(name));
    assert.strictEqual(pngs.length, 6, name);
    for (const png of pngs) {
      assert.ok(png.subarray(0, 8).equals(PNG_MAGIC));
      assert.deepStrictEqual(pngSize(png), { width: 1280, height: 720 });
      assert.ok(png.length > 2000);
    }
  }
});
