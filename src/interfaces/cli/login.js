async function runLogin({ signInBotAccount, profileDir }) {
  const waitForUser = () => {
    console.log('Sign in to the bot Google account in the browser, then press Enter here.');
    return new Promise((resolve) => process.stdin.once('data', resolve));
  };
  const result = await signInBotAccount.execute({ profileDir, waitForUser });
  console.log(`Profile saved to ${result.profileDir}, cookies exported to ${result.authFile}`);
  process.exit(0);
}

module.exports = { runLogin };
