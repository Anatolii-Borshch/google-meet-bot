const CODE = /[a-z]{3}-[a-z]{4}-[a-z]{3}/;

function meetingCode(url) {
  return (String(url || '').match(CODE) || [])[0] || null;
}

function meetingUrl(code) {
  return `https://meet.google.com/${code}`;
}

module.exports = { meetingCode, meetingUrl };
