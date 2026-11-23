const { LectureCatalog } = require('../../src/application/services/lecture-catalog');
const { LectureEvents } = require('../../src/application/services/lecture-events');
const { SpeechCache } = require('../../src/application/services/speech-cache');
const { CreateLecture } = require('../../src/application/use-cases/lecture/create-lecture');
const { UploadLectureSlides } = require('../../src/application/use-cases/lecture/upload-lecture-slides');
const { PrepareLecture } = require('../../src/application/use-cases/lecture/prepare-lecture');
const { GetLecture } = require('../../src/application/use-cases/lecture/get-lecture');
const { SessionRegistry } = require('../../src/application/services/session-registry');
const { LectureConductors } = require('../../src/application/services/lecture-conductors');
const { StartLecture } = require('../../src/application/use-cases/lecture/start-lecture');
const { PauseLecture } = require('../../src/application/use-cases/lecture/pause-lecture');
const { ResumeLecture } = require('../../src/application/use-cases/lecture/resume-lecture');
const { StopLecture } = require('../../src/application/use-cases/lecture/stop-lecture');
const { GoToSlide } = require('../../src/application/use-cases/lecture/go-to-slide');
const { EditLectureScript } = require('../../src/application/use-cases/lecture/edit-lecture-script');
const { FakeTimers } = require('./fake-session');
const {
  FakeLogger,
  FakeClock,
  FakeSpeechSynthesizer,
  FakeDocumentConverter,
  FakeSlideRenderer,
  FakeLectureScriptWriter,
  InMemoryLectureRepository,
} = require('./fakes');
const { readJson, readText, readFixture } = require('./fixtures');

const ORGANIZER = Object.freeze({ userId: 'organizer-1', email: 'org@example.com', organizerOf: ['abc-defg-hij'] });
const GUEST = Object.freeze({ userId: 'guest-0001', email: 'guest@example.com', organizerOf: [] });
const MEET_URL = 'https://meet.google.com/abc-defg-hij';

function fakeSession(id = 'session-1', url = MEET_URL) {
  return { id, url, active: true };
}

function lectureSetup({ script = readJson('script-valid.json').script, slideCount = 6, presynthSentences = 2, sessions = [fakeSession()], ids = null, interruptSec = 1.5 } = {}) {
  const logger = new FakeLogger();
  const clock = new FakeClock();
  const registry = new SessionRegistry();
  sessions.forEach((s) => registry.add(s));
  const repository = new InMemoryLectureRepository();
  const catalog = new LectureCatalog({ repository, logger });
  const events = new LectureEvents();
  const published = [];
  const publish = events.publish.bind(events);
  events.publish = (id, type, data) => {
    published.push({ id, type, data });
    publish(id, type, data);
  };
  const synthesizer = new FakeSpeechSynthesizer();
  const speech = new SpeechCache({ synthesizer });
  const converter = new FakeDocumentConverter();
  const renderer = new FakeSlideRenderer({ count: slideCount });
  const scriptWriter = new FakeLectureScriptWriter({ script });
  let n = 0;
  const newId = ids ? () => ids[n++] : () => `lecture-${String(++n).padStart(4, '0')}`;
  const conductors = new LectureConductors();
  const timers = new FakeTimers();
  const conductorOptions = { repository, speech, catalog, events, clock, logger, interruptSec, timers };
  const useCases = {
    createLecture: new CreateLecture({ registry, catalog, events, clock, logger, newId }),
    uploadLectureSlides: new UploadLectureSlides({ catalog, repository, events, logger, maxBytes: 1024 * 1024 }),
    prepareLecture: new PrepareLecture({ catalog, repository, converter, renderer, scriptWriter, speech, events, logger, presynthSentences }),
    getLecture: new GetLecture({ catalog }),
    editLectureScript: new EditLectureScript({ catalog, events, logger }),
    startLecture: new StartLecture({ catalog, registry, conductors, conductorOptions }),
    pauseLecture: new PauseLecture({ catalog, conductors }),
    resumeLecture: new ResumeLecture({ catalog, conductors }),
    stopLecture: new StopLecture({ catalog, conductors, events }),
    goToSlide: new GoToSlide({ catalog, conductors, events }),
  };
  return { logger, clock, registry, repository, catalog, events, published, synthesizer, speech, converter, renderer, scriptWriter, conductors, timers, useCases };
}

async function readyLecture(setup, { requester = ORGANIZER, sessionId = 'session-1' } = {}) {
  const { useCases } = setup;
  const lecture = await useCases.createLecture.execute({ sessionId, plan: readText('plan-uk.txt'), text: readText('lecture-uk.txt'), language: 'uk', requester });
  await useCases.uploadLectureSlides.execute({ lectureId: lecture.id, bytes: readFixture('slides-uk.pdf'), requester });
  const { done } = await useCases.prepareLecture.execute({ lectureId: lecture.id, requester });
  await done;
  return lecture;
}

module.exports = { lectureSetup, readyLecture, fakeSession, ORGANIZER, GUEST, MEET_URL };
