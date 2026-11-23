const { AppError, ErrorCode } = require('../../../application/errors');
const { sendJson } = require('../respond');
const { openEventStream } = require('../sse');
const { readRawBody, readJsonBody, slideTypeOf } = require('../raw-body');
const { presentLecture, presentStatus, presentPrepareStep } = require('../presenters/lecture-presenter');

const FULL_STATUSES = ['draft', 'preparing', 'ready'];
const noBody = async () => ({});

function createLectureController({ useCases, events, maxUploadBytes, logger }) {
  const { createLecture, getLecture, uploadLectureSlides, prepareLecture } = useCases;

  async function present(res, status, lectureId, requester) {
    const { lecture, canControl } = await getLecture.execute({ lectureId, requester });
    sendJson(res, status, presentLecture(lecture, canControl));
  }

  async function requireControl(lectureId, requester) {
    const { canControl } = await getLecture.execute({ lectureId, requester });
    if (!canControl) throw new AppError(ErrorCode.FORBIDDEN, 'only the meeting organizer can control the lecture');
  }

  function control(name, readInput = noBody) {
    return async (req, res, { params, requester }) => {
      await requireControl(params.id, requester);
      const input = await readInput(req, res);
      await useCases[name].execute({ ...input, lectureId: params.id, requester });
      await present(res, 200, params.id, requester);
    };
  }

  function streamLecture(req, res, lecture, canControl, requester) {
    const stream = openEventStream(req, res);
    stream.push('snapshot', presentLecture(lecture, canControl));
    const unsubscribe = events.subscribe(lecture.id, (type, data) => {
      if (type === 'status') {
        const full = data.scriptChanged || FULL_STATUSES.includes(lecture.status);
        stream.push('status', full ? presentLecture(lecture, canControl) : presentStatus(lecture, canControl));
      } else if (type === 'progress') stream.push('progress', data);
      else if (type === 'interrupted') stream.push('interrupted', { by: data.by });
      else if (type === 'prepare-step') stream.push('prepare-step', presentPrepareStep(data, canControl));
    });
    logger.debug(`${requester.email} watching lecture ${lecture.id}`);
    stream.onClose(unsubscribe);
  }

  return {
    create: async (req, res, { params, requester }) => {
      const { plan = '', text = '', language = '' } = await readJsonBody(req, { res });
      const lecture = await createLecture.execute({ sessionId: params.id, plan, text, language, requester });
      sendJson(res, 201, presentLecture(lecture, true));
    },
    forSession: async (req, res, { params, requester }) => {
      const { lecture, canControl } = await getLecture.execute({ sessionId: params.id, requester });
      sendJson(res, 200, presentLecture(lecture, canControl));
    },
    get: (req, res, { params, requester }) => present(res, 200, params.id, requester),
    upload: async (req, res, { params, requester }) => {
      await requireControl(params.id, requester);
      const type = slideTypeOf(req);
      const bytes = await readRawBody(req, { maxBytes: maxUploadBytes, res });
      await uploadLectureSlides.execute({ lectureId: params.id, type, bytes, requester });
      await present(res, 200, params.id, requester);
    },
    editScript: control('editLectureScript', async (req, res) => ({ script: (await readJsonBody(req, { res })).script })),
    prepare: async (req, res, { params, requester }) => {
      const { done } = await prepareLecture.execute({ lectureId: params.id, requester });
      done.catch(() => {});
      await present(res, 202, params.id, requester);
    },
    start: control('startLecture', async (req, res) => ({ sessionId: (await readJsonBody(req, { res })).sessionId || null })),
    pause: control('pauseLecture'),
    resume: control('resumeLecture'),
    stop: control('stopLecture'),
    goto: control('goToSlide', async (req, res) => {
      const { slide = null, direction = null } = await readJsonBody(req, { res });
      return { slide, direction };
    }),
    events: async (req, res, { params, requester }) => {
      const { lecture, canControl } = await getLecture.execute({ lectureId: params.id, requester });
      if (req.destroyed || res.destroyed || res.writableEnded) return;
      streamLecture(req, res, lecture, canControl, requester);
    },
  };
}

module.exports = { createLectureController };
