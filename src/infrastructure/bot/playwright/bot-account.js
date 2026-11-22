const { BotAccount } = require('../../../application/ports/bot-account');
const { launchBrowser } = require('./browser');

class PlaywrightBotAccount extends BotAccount {
  constructor({ profileDir, authFile }) {
    super();
    this.profileDir = profileDir;
    this.authFile = authFile;
  }

  async signIn({ profileDir = this.profileDir, waitForUser }) {
    const context = await launchBrowser({ profileDir });
    const page = context.pages()[0] || (await context.newPage());
    await page.goto('https://accounts.google.com/');
    await waitForUser();
    await context.storageState({ path: this.authFile });
    await context.close();
    return { profileDir, authFile: this.authFile };
  }
}

module.exports = { PlaywrightBotAccount };
