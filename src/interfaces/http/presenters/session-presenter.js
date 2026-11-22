function presentSession(session, requester) {
  return {
    id: session.id,
    url: session.url,
    status: session.status,
    endReason: session.endReason,
    participants: session.meeting.participantNames(),
    utterances: session.meeting.utterances,
    canStop: session.canBeStoppedBy(requester),
  };
}

module.exports = { presentSession };
