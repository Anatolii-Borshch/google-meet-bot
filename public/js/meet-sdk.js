export async function detectMeetingUrl({ cloudProjectNumber, onError }) {
  if (window.top === window.self || !cloudProjectNumber) return null;
  try {
    const { meet } = await import('/sdk/meet.addons.mjs');
    const addon = await meet.addon.createAddonSession({ cloudProjectNumber });
    const client = await addon.createSidePanelClient();
    const info = await client.getMeetingInfo();
    return `https://meet.google.com/${info.meetingCode}`;
  } catch (err) {
    console.error('Meet SDK failed', err);
    onError(`Meet SDK: ${err.message || err.errorType || err}`);
    return null;
  }
}
