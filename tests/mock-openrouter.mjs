// A stand-in for OpenRouter in the tests, as a fetch function (so nothing here touches the network):
// the PKCE sign-in page (GET /auth: "signs in" and sends back to the callback with a code), the key
// exchange (POST /api/v1/auth/keys: checks the verifier against the challenge), the public list of
// models and prices (GET /api/v1/models) and the chat completions (POST /api/v1/chat/completions),
// whose answers a test sets with `answer(body, n, signal)`. Every request is recorded; any request
// to another address is recorded too, and refused. Models and answers are invented.
import { createHash } from 'node:crypto';

export const BASE = 'https://openrouter.ai';

export const MODELS = [
  { id: 'anthropic/claude-haiku-5.5', name: 'Anthropic: Claude Haiku 5.5', pricing: { prompt: '0.000001', completion: '0.000005' }, supported_parameters: ['response_format', 'structured_outputs'], context_length: 200000 },
  { id: 'test/pricey', name: 'Test: Pricey', pricing: { prompt: '0.00003', completion: '0.00015' }, supported_parameters: ['response_format', 'structured_outputs'], context_length: 200000 },
  { id: 'test/plain', name: 'Test: Plain JSON', pricing: { prompt: '0.0000002', completion: '0.0000006' }, supported_parameters: ['temperature'], context_length: 32000 },
];

const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', ...headers } });
const abortError = () => Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' });

export function mockOpenRouter({ base = BASE, models = MODELS } = {}) {
  const state = { calls: [], elsewhere: [], chats: [], keys: new Set(), revoked: new Set(), codes: new Map(), answer: null };
  let n = 0;
  async function fetchImpl(input, init = {}) {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const method = (init.method || 'GET').toUpperCase();
    state.calls.push({ url: url.href, method });
    if (url.origin !== new URL(base).origin) { state.elsewhere.push(url.href); throw new TypeError(`refused: ${url.href} is not OpenRouter`); }
    if (url.pathname === '/auth' && method === 'GET') return new Response(null, { status: 302, headers: { location: signIn(url.href).href } });
    if (url.pathname === '/api/v1/auth/keys' && method === 'POST') {
      const b = JSON.parse(init.body);
      const challenge = state.codes.get(b.code);
      state.codes.delete(b.code);
      if (!challenge || createHash('sha256').update(b.code_verifier).digest('base64url') !== challenge) return json({ error: 'bad code' }, 403);
      const key = `sk-or-v1-test-${state.keys.size + 1}-${Math.random().toString(36).slice(2, 10)}`;
      state.keys.add(key);
      return json({ key });
    }
    if (url.pathname === '/api/v1/models' && method === 'GET') return json({ data: models });
    if (url.pathname === '/api/v1/chat/completions' && method === 'POST') {
      const key = String(init.headers?.authorization || '').replace(/^Bearer /, '');
      if (!state.keys.has(key) || state.revoked.has(key)) return json({ error: { code: 401, message: 'no such key' } }, 401);
      const body = JSON.parse(init.body);
      const i = n++;
      state.chats.push({ body, headers: init.headers });
      const a = state.answer ? await state.answer(body, i, init.signal) : { json: {} };
      if (a.hang) {
        return new Promise((resolve, reject) => {
          if (init.signal?.aborted) reject(abortError());
          init.signal?.addEventListener('abort', () => reject(abortError()), { once: true });
        });
      }
      if (a.status) return json({ error: { code: a.status, message: 'mock' } }, a.status, a.headers || {});
      const content = a.content !== undefined ? a.content : JSON.stringify(a.json);
      return json({ id: `gen-${i}`, choices: [{ message: { role: 'assistant', content } }], usage: { prompt_tokens: 100, completion_tokens: 100 } });
    }
    return json({ error: 'not found' }, 404);
  }

  /** What OpenRouter's sign-in page does once the user says yes: back to the callback, with a code and the state. */
  function signIn(authUrl) {
    const u = new URL(authUrl);
    const code = `code-${Math.random().toString(36).slice(2, 10)}`;
    state.codes.set(code, u.searchParams.get('code_challenge'));
    const back = new URL(u.searchParams.get('callback_url'));
    back.searchParams.set('code', code);
    back.searchParams.set('state', u.searchParams.get('state'));
    return back;
  }

  return { fetch: fetchImpl, state, signIn, base };
}

const memory = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };

/** Just enough of a browser window for the OpenRouter client. */
export function fakeWindow({ blocked = false } = {}) {
  const listeners = [];
  const win = {
    location: new URL('http://127.0.0.1:8000/openbastion/index.html'),
    localStorage: memory(),
    sessionStorage: memory(),
    history: { replaceState: (s, t, url) => { win.location = new URL(url); } },
    addEventListener: (type, fn) => { if (type === 'message') listeners.push(fn); },
    post: (data, origin = win.location.origin) => listeners.forEach((fn) => fn({ data, origin })),
    assigned: null,
    popup: null,
    open() {
      if (blocked) return null;
      win.popup = { closed: false, url: null, location: { set href(u) { win.popup.url = u; } } };
      return win.popup;
    },
  };
  win.location.assign = (u) => { win.assigned = u; };
  return win;
}

/** Puts the mock in place of fetch for the length of `fn`. */
export async function withFetch(mock, fn) {
  const saved = globalThis.fetch;
  globalThis.fetch = mock.fetch;
  try { return await fn(); } finally { globalThis.fetch = saved; }
}
