const { launchBrowser, DEFAULT_PROFILE_DIR } = require('./browser');

async function signInBotAccount({ profileDir = DEFAULT_PROFILE_DIR, authFile = 'auth.json', waitForUser }) {
  const context = await launchBrowser({ profileDir });
  const page = context.pages()[0] || (await context.newPage());
  await page.goto('https://accounts.google.com/');
  await waitForUser();
  await context.storageState({ path: authFile });
  await context.close();
  return { profileDir, authFile };
}

module.exports = { signInBotAccount };
