function configWarnings(config) {
  const warnings = [];
  const { auth } = config;
  if (!auth.googleClientId) warnings.push('GOOGLE_OAUTH_CLIENT_ID is empty: nobody can sign in to the panel');
  if (!auth.googleClientSecret) warnings.push('GOOGLE_OAUTH_CLIENT_SECRET is empty: organizers cannot be verified');
  if (!auth.sessionSecret) warnings.push('SESSION_SECRET is empty: a random one is used, so everyone is signed out on every restart');
  if (!auth.allowedEmails.length && !auth.allowedDomains.length) warnings.push('ALLOWED_EMAILS and ALLOWED_EMAIL_DOMAINS are empty: any Google account can use the assistant');
  const projectNumber = config.meetAddon.cloudProjectNumber;
  if (!projectNumber) warnings.push('CLOUD_PROJECT_NUMBER is empty: the panel cannot detect the meeting inside Meet');
  else if (!/^\d+$/.test(projectNumber)) {
    warnings.push(`CLOUD_PROJECT_NUMBER "${projectNumber}" is not a project number (digits only, not the project ID): the add-on will fail to start in Meet`);
  }
  if (!config.stt.apiKey) warnings.push('GEMINI_API_KEY is empty: transcription and answers will fail');
  return warnings;
}

module.exports = { configWarnings };
