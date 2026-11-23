const { test } = require('node:test');
const assert = require('node:assert');
const { EventEmitter } = require('events');
const { readRawBody, readJsonBody, slideTypeOf } = require('../../../src/interfaces/http/raw-body');
const { ErrorCode } = require('../../../src/application/errors');

function fakeRequest(headers, chunks, { fail = null } = {}) {
  const req = new EventEmitter();
  req.headers = headers;
  req.resumed = false;
  req.resume = () => (req.resumed = true);
  setImmediate(() => {
    for (const c of chunks) req.emit('data', Buffer.from(c));
    if (fail) req.emit('error', fail);
    else req.emit('end');
  });
  return req;
}

const code = (c) => (err) => err.code === c;

test('reads the whole body within the limit', async () => {
  const body = await readRawBody(fakeRequest({ 'content-length': '6' }, ['%PDF', '-1']), { maxBytes: 10 });
  assert.strictEqual(body.toString(), '%PDF-1');
});

test('rejects a declared or streamed body over the limit', async () => {
  const declared = fakeRequest({ 'content-length': '11' }, []);
  const headers = {};
  const res = { headersSent: false, setHeader: (k, v) => (headers[k] = v) };
  await assert.rejects(() => readRawBody(declared, { maxBytes: 10, res }), code(ErrorCode.TOO_LARGE));
  assert.strictEqual(headers.Connection, 'close');
  await assert.rejects(() => readRawBody(fakeRequest({}, ['123456', '789012']), { maxBytes: 10 }), code(ErrorCode.TOO_LARGE));
  await assert.rejects(() => readRawBody(fakeRequest({}, ['12'], { fail: new Error('aborted') }), { maxBytes: 10 }), code(ErrorCode.INVALID_INPUT));
});

test('JSON bodies are bounded and must be objects', async () => {
  assert.deepStrictEqual(await readJsonBody(fakeRequest({}, ['{"slide":', '3}'])), { slide: 3 });
  assert.deepStrictEqual(await readJsonBody(fakeRequest({}, [])), {});
  await assert.rejects(() => readJsonBody(fakeRequest({}, ['null'])), code(ErrorCode.INVALID_INPUT));
  await assert.rejects(() => readJsonBody(fakeRequest({}, ['[1]'])), code(ErrorCode.INVALID_INPUT));
  await assert.rejects(() => readJsonBody(fakeRequest({}, ['{oops'])), code(ErrorCode.INVALID_INPUT));
  await assert.rejects(() => readJsonBody(fakeRequest({}, ['{"a":"', 'x'.repeat(50), '"}']), { maxBytes: 20 }), code(ErrorCode.TOO_LARGE));
});

test('maps the content type to a slide type', () => {
  assert.strictEqual(slideTypeOf({ headers: { 'content-type': 'application/pdf' } }), 'pdf');
  assert.strictEqual(slideTypeOf({ headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.presentationml.presentation; charset=binary' } }), 'pptx');
  assert.strictEqual(slideTypeOf({ headers: { 'content-type': 'application/octet-stream' } }), null);
  assert.throws(() => slideTypeOf({ headers: { 'content-type': 'multipart/form-data' } }), code(ErrorCode.UNSUPPORTED));
  assert.throws(() => slideTypeOf({ headers: {} }), code(ErrorCode.UNSUPPORTED));
});
