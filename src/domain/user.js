const USER_ID = /^[A-Za-z0-9_-]{6,128}$/;

function isValidUserId(id) {
  return typeof id === 'string' && USER_ID.test(id);
}

function isEmailAllowed(email, { emails = [], domains = [] } = {}) {
  if (!emails.length && !domains.length) return true;
  const address = String(email || '').toLowerCase();
  if (emails.some((e) => e.toLowerCase() === address)) return true;
  return domains.some((d) => address.endsWith(`@${d.toLowerCase().replace(/^@/, '')}`));
}

module.exports = { isValidUserId, isEmailAllowed };
