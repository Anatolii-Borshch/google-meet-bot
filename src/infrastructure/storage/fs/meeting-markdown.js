const clock = (s) => new Date(s * 1000).toISOString().slice(11, 19);

function renderMeetingMarkdown(meeting) {
  const startedAt = meeting.startedAt.toISOString();
  const lines = [
    `# Meeting ${startedAt}`,
    meeting.url ? `URL: ${meeting.url}` : '',
    `Participants: ${meeting.participantNames().join(', ') || '-'}`,
    '',
    '## Transcript',
    ...meeting.utterances.map((u) => `**[${clock(u.start)}] ${u.speaker}:** ${u.text}`),
    '',
    '## By person',
    ...Object.entries(meeting.byPerson()).flatMap(([name, list]) => ['', `### ${name}`, ...list.map((u) => `- [${clock(u.start)}] ${u.text}`)]),
  ];
  return lines.join('\n') + '\n';
}

module.exports = { renderMeetingMarkdown };
