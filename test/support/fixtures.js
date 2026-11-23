const fs = require('fs');
const path = require('path');

const LECTURE_DIR = path.join(__dirname, '..', 'fixtures', 'lecture');

const fixturePath = (name) => path.join(LECTURE_DIR, name);
const readFixture = (name) => fs.readFileSync(fixturePath(name));
const readText = (name) => fs.readFileSync(fixturePath(name), 'utf8');
const readJson = (name) => JSON.parse(readText(name));

function tonePcm() {
  return readFixture('tone-24k.wav').subarray(44);
}

module.exports = { fixturePath, readFixture, readText, readJson, tonePcm };
