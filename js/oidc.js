// Signing in for a Tabula table: the user's account at the group's identity provider (AOTM's,
// Zitadel at auth.fantasymaps.org), by OpenID Connect's authorization code flow with PKCE, in a
// popup, for a public client (no secret). The Lilienstern server verifies the access token it
// gives (lilienstern/docs/TABULA.md: the issuer's keys, the audience, the expiry).
//
//   1. On the user's click, a popup opens the provider's sign-in page with a SHA-256 challenge
//      of a fresh random verifier and a random `state`.
//   2. The provider sends the popup back to oidc-callback.html (on the game's own origin), which
//      hands the code to the game (postMessage to its opener, checked by origin, and a
//      BroadcastChannel) and closes.
//   3. The game exchanges the code and its verifier for tokens at the provider's token endpoint.
//
// The token is kept in memory only (and in sessionStorage for this tab, so a reload does not ask
// again while it is valid); never in localStorage, a save or an export. The client id is the
// application registered at the provider for this page (`?oidc_client=`, or CLIENT_ID below):
// until there is one, the game offers to paste a token instead.

export const ISSUER = 'https://auth.fantasymaps.org';
/** The OIDC client id of OpenBastion at the issuer (none registered yet: see the README, "Tabula"). */
export const CLIENT_ID = '';
export const MESSAGE = 'openbastion:oidc';
const SESSION = 'openbastion.tabula.token';

const B64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomText = (n) => B64(globalThis.crypto.getRandomValues(new Uint8Array(n)));
const fail = (code, message) => Object.assign(new Error(message), { code });

export async function challengeOf(verifier) {
  const d = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return B64(new Uint8Array(d));
}

/** The claims of a JWT, unverified (to show who is signed in and when the token ends). */
export function claimsOf(token) {
  try {
    const p = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(decodeURIComponent(escape(atob(p + '='.repeat((4 - (p.length % 4)) % 4)))));
  } catch { return null; }
}

/** A token's user as the server reads it, and whether it is still valid. */
export function describe(token) {
  const c = claimsOf(token);
  if (!c) return null;
  return { user: c.preferred_username || c.email || c.sub || '', exp: c.exp || null, valid: !c.exp || c.exp * 1000 > Date.now(), unsigned: token.endsWith('.') };
}

export function createSignIn({ issuer = ISSUER, clientId = CLIENT_ID, callbackUrl, win = globalThis.window, scope = 'openid profile email' } = {}) {
  let token = null;
  try { token = win.sessionStorage.getItem(SESSION); } catch { /* storage off */ }
  const keep = (t) => { token = t; try { if (t) win.sessionStorage.setItem(SESSION, t); else win.sessionStorage.removeItem(SESSION); } catch { /* storage off */ } };
  let config = null;
  const discover = async () => {
    if (config) return config;
    const r = await fetch(`${issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`);
    if (!r.ok) throw fail('net', `the identity provider did not answer (${r.status})`);
    config = await r.json();
    return config;
  };
  return {
    get configured() { return !!clientId; },
    get token() { return token && describe(token)?.valid ? token : null; },
    set token(t) { keep(t || null); },
    signOut() { keep(null); },
    /** Opens the sign-in popup (call it from a click); resolves to the access token. */
    async signIn() {
      if (!clientId) throw fail('setup', 'Sign-in is not set up for this page yet: paste a token instead');
      const verifier = randomText(48);
      const state = randomText(16);
      const popup = win.open('about:blank', 'openbastion-oidc', 'width=480,height=720');
      if (!popup) throw fail('popup', 'The sign-in window was blocked: allow pop-ups for this page');
      const cfg = await discover();
      const u = new URL(cfg.authorization_endpoint);
      u.search = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: callbackUrl, scope, state, code_challenge: await challengeOf(verifier), code_challenge_method: 'S256' }).toString();
      popup.location.href = u.toString();
      const code = await new Promise((resolve, reject) => {
        let bc = null;
        const done = (d) => {
          if (!d || d.type !== MESSAGE || d.state !== state) return;
          win.removeEventListener('message', onMsg);
          bc?.close();
          clearInterval(watch);
          if (d.code) resolve(d.code); else reject(fail('cancelled', 'The sign-in was cancelled'));
        };
        const onMsg = (e) => { if (e.origin === win.location.origin) done(e.data); };
        win.addEventListener('message', onMsg);
        try { bc = new BroadcastChannel(MESSAGE); bc.onmessage = (e) => done(e.data); } catch { /* none */ }
        const watch = setInterval(() => { if (popup.closed) { clearInterval(watch); setTimeout(() => reject(fail('cancelled', 'The sign-in window was closed')), 800); } }, 500);
      });
      const r = await fetch(cfg.token_endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: callbackUrl, client_id: clientId, code_verifier: verifier }).toString(),
      });
      if (!r.ok) throw fail('token', `the identity provider refused the sign-in (${r.status})`);
      const j = await r.json();
      keep(j.access_token);
      return j.access_token;
    },
  };
}
