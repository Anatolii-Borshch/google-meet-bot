class SignInBotAccount {
  constructor({ botAccount }) {
    this.botAccount = botAccount;
  }

  execute({ profileDir, waitForUser }) {
    return this.botAccount.signIn({ profileDir: profileDir || undefined, waitForUser });
  }
}

module.exports = { SignInBotAccount };
