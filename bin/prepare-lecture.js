const { buildContainer } = require('../src/composition/container');
const { prepareLectureCli } = require('../src/interfaces/cli/prepare-lecture');

const { useCases, lectureEvents } = buildContainer();
prepareLectureCli({ useCases, events: lectureEvents, args: process.argv.slice(2) }).then((code) => {
  process.exitCode = code;
});
