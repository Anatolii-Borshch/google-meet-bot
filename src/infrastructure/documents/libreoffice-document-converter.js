const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const { DocumentConverter } = require('../../application/ports/document-converter');

const isPdf = (buf) => Buffer.isBuffer(buf) && buf.subarray(0, 5).toString('latin1') === '%PDF-';

const KILL_GRACE_MS = 5000;

function defaultKillTree(spawnProcess) {
  return (child) => {
    if (process.platform === 'win32' && child.pid) {
      const killer = spawnProcess('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      killer.on('error', () => child.kill());
    } else {
      child.kill('SIGKILL');
    }
  };
}

function run(command, args, { timeoutMs, spawnProcess, killTree }) {
  return new Promise((resolve, reject) => {
    const child = spawnProcess(command, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    const timeoutError = new Error(`LibreOffice did not finish within ${Math.round(timeoutMs / 1000)} s`);
    let stderr = '';
    let timedOut = false;
    let settled = false;
    let grace = null;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(grace);
      if (err) reject(err);
      else resolve();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
      grace = setTimeout(() => finish(timeoutError), KILL_GRACE_MS);
    }, timeoutMs);
    child.stderr?.on('data', (d) => (stderr = (stderr + d).slice(-2000)));
    child.on('error', (err) => finish(new Error(`LibreOffice could not start: ${err.message}`)));
    child.on('close', (code) => {
      if (timedOut) finish(timeoutError);
      else if (code === 0) finish();
      else finish(new Error(`LibreOffice exited with code ${code}${stderr.trim() ? `: ${stderr.trim()}` : ''}`));
    });
  });
}

class LibreOfficeDocumentConverter extends DocumentConverter {
  constructor({ sofficePath = null, timeoutMs = 180_000, tmpRoot = os.tmpdir(), spawnProcess = spawn, killTree = defaultKillTree(spawnProcess), logger }) {
    super();
    this.sofficePath = sofficePath;
    this.timeoutMs = timeoutMs;
    this.tmpRoot = tmpRoot;
    this.spawnProcess = spawnProcess;
    this.killTree = killTree;
    this.logger = logger;
  }

  removeDir(dir) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch (err) {
      this.logger?.warn(`could not remove the conversion folder: ${err.message}`);
    }
  }

  async toPdf({ file, type }) {
    if (type === 'pdf') {
      if (!isPdf(file)) throw new Error('the file is not a PDF');
      return file;
    }
    if (type !== 'pptx') throw new Error(`cannot convert "${type}" slides`);
    if (!this.sofficePath) throw new Error('PowerPoint slides need LibreOffice: set SOFFICE_PATH to the soffice executable, or upload a PDF');
    if (!fs.existsSync(this.sofficePath)) throw new Error(`LibreOffice not found at SOFFICE_PATH (${this.sofficePath})`);
    const dir = fs.mkdtempSync(path.join(this.tmpRoot, 'lecture-convert-'));
    try {
      const input = path.join(dir, 'slides.pptx');
      fs.writeFileSync(input, file);
      const profile = pathToFileURL(path.join(dir, 'profile')).href;
      const started = Date.now();
      await run(this.sofficePath, ['--headless', '--norestore', '--nolockcheck', `-env:UserInstallation=${profile}`, '--convert-to', 'pdf', '--outdir', dir, input], {
        timeoutMs: this.timeoutMs,
        spawnProcess: this.spawnProcess,
        killTree: this.killTree,
      });
      const output = path.join(dir, 'slides.pdf');
      if (!fs.existsSync(output)) throw new Error('LibreOffice did not produce a PDF');
      const pdf = fs.readFileSync(output);
      if (!isPdf(pdf)) throw new Error('LibreOffice produced an invalid PDF');
      this.logger?.info(`converted PowerPoint to PDF in ${Date.now() - started} ms`);
      return pdf;
    } finally {
      this.removeDir(dir);
    }
  }
}

module.exports = { LibreOfficeDocumentConverter };
