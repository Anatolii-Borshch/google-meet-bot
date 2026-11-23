const { test } = require('node:test');
const assert = require('node:assert');
const ports = require('../../../src/application/ports');

const CONTRACTS = {
  SpeechSynthesizer: ['synthesize'],
  DocumentConverter: ['toPdf'],
  SlideRenderer: ['render'],
  LectureScriptWriter: ['write'],
  LectureRepository: ['save', 'get', 'findLatestBySession', 'saveUpload', 'readUpload', 'saveSource', 'readSource', 'saveSlides', 'readSlide'],
  BotRunner: ['start', 'stop', 'say', 'stopSpeaking', 'showImage', 'clearImage', 'setMicrophone', 'setCamera'],
};

for (const [name, methods] of Object.entries(CONTRACTS)) {
  test(`${name} port methods reject with "not implemented"`, async () => {
    const Port = ports[name];
    assert.strictEqual(typeof Port, 'function');
    const instance = new Port();
    for (const method of methods) {
      await assert.rejects(() => instance[method](), new RegExp(`${name}\\.${method}\\(\\) not implemented`));
    }
  });
}
