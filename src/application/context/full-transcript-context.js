const { ContextBuilder } = require('../ports/context-builder');
const { formatClock } = require('../../domain/clock-format');

class FullTranscriptContext extends ContextBuilder {
  constructor({ maxChars = 200_000 } = {}) {
    super();
    this.maxChars = maxChars;
  }

  build(meeting, { live = false } = {}) {
    const header = [
      `Meeting: ${meeting.url || meeting.id}`,
      `Started at: ${meeting.startedAt.toISOString()}`,
      `Status: ${live ? 'in progress (the transcript is live and may be incomplete)' : 'ended'}`,
      `Participants: ${meeting.participantNames().join(', ') || 'unknown'}`,
    ];
    const lines = meeting.utterances.map((u) => `[${formatClock(u.start)}] ${u.speaker}: ${u.text}`);
    const kept = [];
    let used = 0;
    for (let i = lines.length - 1; i >= 0; i--) {
      if (used + lines[i].length + 1 > this.maxChars) break;
      kept.unshift(lines[i]);
      used += lines[i].length + 1;
    }
    const omitted = lines.length - kept.length;
    return [
      ...header,
      '',
      'Transcript:',
      ...(omitted ? [`(${omitted} earlier lines omitted)`] : []),
      ...(kept.length ? kept : ['(nothing has been said yet)']),
    ].join('\n');
  }
}

module.exports = { FullTranscriptContext };
