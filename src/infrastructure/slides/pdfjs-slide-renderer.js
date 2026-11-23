const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { SlideRenderer } = require('../../application/ports/slide-renderer');

const ORIGIN = 'https://slides.invalid';
const PAGE = '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>';
const TYPES = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream', '.ttf': 'font/ttf', '.icc': 'application/octet-stream' };

function defaultPdfjsDir() {
  return path.dirname(require.resolve('pdfjs-dist/package.json'));
}

function withTimeout(promise, ms, what) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} took longer than ${Math.round(ms / 1000)} s`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function launchHeadless() {
  try {
    return await chromium.launch({ headless: true, chromiumSandbox: true });
  } catch (bundledError) {
    try {
      return await chromium.launch({ headless: true, chromiumSandbox: true, channel: 'chrome' });
    } catch {
      throw new Error(`no headless browser for slide rendering: ${bundledError.message.split('\n')[0]}`);
    }
  }
}

function openDocument() {
  return async () => {
    const pdfjs = await import('/pdfjs/build/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/build/pdf.worker.min.mjs';
    window.__doc = await pdfjs.getDocument({
      url: '/source.pdf',
      cMapUrl: '/pdfjs/cmaps/',
      cMapPacked: true,
      standardFontDataUrl: '/pdfjs/standard_fonts/',
      wasmUrl: '/pdfjs/wasm/',
      iccUrl: '/pdfjs/iccs/',
      isEvalSupported: false,
      enableXfa: false,
    }).promise;
    return window.__doc.numPages;
  };
}

function renderPage() {
  return async ({ n, width, height }) => {
    const page = await window.__doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(width / base.width, height / base.height) });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    const transform = [1, 0, 0, 1, Math.round((width - viewport.width) / 2), Math.round((height - viewport.height) / 2)];
    await page.render({ canvas, canvasContext: ctx, viewport, transform }).promise;
    page.cleanup();
    return canvas.toDataURL('image/png').split(',')[1];
  };
}

class PdfJsSlideRenderer extends SlideRenderer {
  constructor({ width = 1280, height = 720, maxPages = 500, pageTimeoutMs = 60_000, pdfjsDir = defaultPdfjsDir(), launch = launchHeadless, logger }) {
    super();
    this.width = width;
    this.height = height;
    this.maxPages = maxPages;
    this.pageTimeoutMs = pageTimeoutMs;
    this.pdfjsDir = path.resolve(pdfjsDir);
    this.launch = launch;
    this.logger = logger;
  }

  serve(route, pdf) {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/index.html') return route.fulfill({ contentType: 'text/html', body: PAGE });
    if (pathname === '/source.pdf') return route.fulfill({ contentType: 'application/pdf', body: pdf });
    if (pathname.startsWith('/pdfjs/')) {
      const file = path.resolve(this.pdfjsDir, decodeURIComponent(pathname.slice('/pdfjs/'.length)));
      if (file.startsWith(this.pdfjsDir + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) {
        return route.fulfill({ contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file) });
      }
    }
    return route.fulfill({ status: 404, body: 'not found' });
  }

  async render(pdf) {
    if (!Buffer.isBuffer(pdf) || pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('not a PDF file');
    const browser = await this.launch();
    try {
      const context = await browser.newContext({ javaScriptEnabled: true, acceptDownloads: false });
      await context.route('**/*', (route) => (route.request().url().startsWith(ORIGIN + '/') ? this.serve(route, pdf) : route.abort()));
      const page = await context.newPage();
      page.setDefaultTimeout(this.pageTimeoutMs);
      await page.goto(`${ORIGIN}/index.html`);
      const pages = await withTimeout(page.evaluate(openDocument()), this.pageTimeoutMs, 'opening the PDF');
      if (pages > this.maxPages) throw new Error(`the PDF has ${pages} pages, more than ${this.maxPages}`);
      const pngs = [];
      for (let n = 1; n <= pages; n++) {
        const b64 = await withTimeout(page.evaluate(renderPage(), { n, width: this.width, height: this.height }), this.pageTimeoutMs, `rendering slide ${n}`);
        pngs.push(Buffer.from(b64, 'base64'));
      }
      this.logger?.info(`rendered ${pngs.length} slides at ${this.width}x${this.height}`);
      return pngs;
    } finally {
      await browser.close().catch(() => {});
    }
  }
}

module.exports = { PdfJsSlideRenderer, launchHeadless, withTimeout };
