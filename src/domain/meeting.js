const { SpeakerTimeline } = require('./speaker-timeline');
const { splitSegment } = require('./segment-splitter');

const DEFAULT_MERGE_GAP_SEC = 2;
const DEFAULT_MIN_TURN_SEC = 0.8;
const DEFAULT_STT_LAG_SEC = 0.5;
const ASSISTANT_SPEAKER = 'Meet Assistant';

function createMeetingId(date) {
  return date.toISOString().replace(/[:.]/g, '-');
}

class Meeting {
  constructor({ id, url = null, startedAt, mergeGapSec = DEFAULT_MERGE_GAP_SEC, minTurnSec = DEFAULT_MIN_TURN_SEC, sttLagSec = DEFAULT_STT_LAG_SEC }) {
    this.id = id;
    this.url = url;
    this.startedAt = startedAt;
    this.mergeGapSec = mergeGapSec;
    this.minTurnSec = minTurnSec;
    this.sttLagSec = sttLagSec;
    this.participants = new Map();
    this.timeline = new SpeakerTimeline();
    this.utterances = [];
  }

  updateSpeakers({ speaking, present, at }) {
    const joined = [];
    for (const name of present) {
      const p = this.participants.get(name);
      if (p) p.lastSeen = at;
      else {
        this.participants.set(name, { firstSeen: at, lastSeen: at });
        joined.push(name);
      }
    }
    this.timeline.record(at, speaking);
    return joined;
  }

  addText(segment) {
    const turns = this.timeline.turns(segment.start, segment.end, this.minTurnSec);
    return splitSegment(segment, turns, { lagSec: this.sttLagSec }).map((piece) => this.addPiece(piece));
  }

  addPiece({ text, start, end }) {
    const speaker = this.timeline.speakerFor(start, end);
    const piece = { speaker, text, start: +start.toFixed(2), end: +end.toFixed(2) };
    const last = this.utterances[this.utterances.length - 1];
    let utterance;
    if (last && last.speaker === speaker && start - last.end <= this.mergeGapSec) {
      last.text += ' ' + text;
      last.end = end;
      utterance = last;
    } else {
      utterance = { speaker, text, start, end };
      this.utterances.push(utterance);
    }
    return { piece, utterance, index: this.utterances.indexOf(utterance) };
  }

  addAssistantSpeech({ text, start, end }) {
    const clean = String(text || '').trim();
    if (!clean) throw new Error('assistant speech is empty');
    if (!(Number.isFinite(start) && Number.isFinite(end) && end >= start && start >= 0)) throw new Error('assistant speech needs start <= end');
    const utterance = { speaker: ASSISTANT_SPEAKER, text: clean, start: +start.toFixed(2), end: +end.toFixed(2) };
    this.utterances.push(utterance);
    return { piece: { ...utterance }, utterance, index: this.utterances.length - 1 };
  }

  participantNames() {
    return [...this.participants.keys()];
  }

  byPerson() {
    const out = {};
    for (const u of this.utterances) (out[u.speaker] ||= []).push(u);
    return out;
  }

  toJSON() {
    return {
      id: this.id,
      url: this.url,
      startedAt: this.startedAt.toISOString(),
      participants: Object.fromEntries(this.participants),
      utterances: this.utterances,
      byPerson: this.byPerson(),
      speakerTimeline: this.timeline.entries,
    };
  }
}

module.exports = { Meeting, createMeetingId, DEFAULT_MERGE_GAP_SEC, ASSISTANT_SPEAKER };
