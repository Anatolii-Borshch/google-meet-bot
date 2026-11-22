const LOAD_TIMEOUT_MS = 10_000;

function waitForGis() {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const check = () => {
      if (window.google?.accounts?.id && window.google.accounts.oauth2) return resolve(window.google.accounts);
      if (Date.now() - started > LOAD_TIMEOUT_MS) return reject(new Error('Google sign-in could not be loaded'));
      setTimeout(check, 100);
    };
    check();
  });
}

export function createGoogleAuth({ clientId, onCredential }) {
  let accounts = null;

  async function renderSignIn(container) {
    accounts ??= await waitForGis();
    accounts.id.initialize({
      client_id: clientId,
      callback: (response) => onCredential(response.credential),
      auto_select: true,
      cancel_on_tap_outside: false,
      use_fedcm_for_prompt: false,
    });
    container.textContent = '';
    accounts.id.renderButton(container, { theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill' });
    accounts.id.prompt();
  }

  function requestCode(scopes, loginHint) {
    return new Promise((resolve, reject) => {
      if (!accounts) return reject(new Error('Google sign-in is not loaded yet'));
      const client = accounts.oauth2.initCodeClient({
        client_id: clientId,
        scope: scopes.join(' '),
        ux_mode: 'popup',
        login_hint: loginHint,
        callback: (response) => (response.error ? reject(new Error(response.error_description || response.error)) : resolve(response.code)),
        error_callback: (error) => reject(new Error(error.message || error.type || 'authorization was cancelled')),
      });
      client.requestCode();
    });
  }

  function disableAutoSelect() {
    accounts?.id.disableAutoSelect();
  }

  return { renderSignIn, requestCode, disableAutoSelect, preload: async () => (accounts ??= await waitForGis()) };
}
