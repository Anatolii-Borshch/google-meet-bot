const { AppError, ErrorCode } = require('../../errors');
const { LectureEvent } = require('../../services/lecture-events');
const { loadControllable, domain, domainAsync } = require('./lecture-access');

const DIRECTIONS = ['next', 'previous'];

function movement({ slide, direction }, slideCount) {
  if (direction !== undefined && direction !== null) {
    if (!DIRECTIONS.includes(direction)) throw new AppError(ErrorCode.INVALID_INPUT, 'direction must be "next" or "previous"');
    return (playback) => (direction === 'next' ? playback.next() : playback.previous());
  }
  const n = typeof slide === 'string' && /^\d+$/.test(slide) ? Number(slide) : slide;
  if (!Number.isInteger(n)) throw new AppError(ErrorCode.INVALID_INPUT, 'slide must be a number');
  return (playback) => playback.goToSlide(n, slideCount);
}

class GoToSlide {
  constructor({ catalog, conductors, events }) {
    this.catalog = catalog;
    this.conductors = conductors;
    this.events = events;
  }

  async execute({ lectureId, slide = null, direction = null, requester }) {
    const lecture = await loadControllable(this.catalog, lectureId, requester);
    const move = movement({ slide, direction }, lecture.slideCount);
    const conductor = this.conductors.get(lecture.id);
    if (conductor) {
      await domainAsync(() => conductor.move(move));
      return lecture;
    }
    const moved = domain(() => move(lecture.playback));
    if (moved) {
      await this.catalog.save(lecture);
      this.events.publish(lecture.id, LectureEvent.PROGRESS, { slide: lecture.currentSlide(), slideCount: lecture.slideCount, ...lecture.position });
    }
    return lecture;
  }
}

module.exports = { GoToSlide };
