const KEY = 'sessionToken';
const EXPIRY_MARGIN_MS = 30_000;
let memory = null;

export function getToken() {
  try {
    return localStorage.getItem(KEY) || memory;
  } catch {
    return memory;
  }
}

export function setToken(token) {
  memory = token || null;
  try {
    if (token) localStorage.setItem(KEY, token);
    else localStorage.removeItem(KEY);
  } catch {}
}

export function tokenClaims() {
  const token = getToken();
  if (!token) return null;
  try {
    const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)));
    const claims = JSON.parse(json);
    return claims.exp * 1000 > Date.now() + EXPIRY_MARGIN_MS ? claims : null;
  } catch {
    return null;
  }
}
