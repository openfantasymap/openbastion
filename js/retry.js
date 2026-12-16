// Every model the game loads goes through here (js/loadmodel.js; this part has no three.js, so
// the tests can run it). GitHub Pages answers a burst of several hundred
// requests with the odd 503, and one model that failed used to stop the whole game at the loading
// screen. So: at most a few requests at a time, each retried with a growing pause, and a model
// that still cannot be had becomes an empty group (that piece is missing; the game goes on).

export const LIMITS = { concurrent: 8, attempts: 4, pause: 400 };

/** The models that could not be loaded, after every retry (url → last error). */
export const missing = new Map();

let active = 0;
const queue = [];

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function slot() {
  if (active < LIMITS.concurrent) { active++; return Promise.resolve(); }
  return new Promise((r) => queue.push(r));
}

function release() {
  const next = queue.shift();
  if (next) next(); else active--;
}

/**
 * Loads `url` with `load` (a function url → Promise), at most LIMITS.concurrent at a time, trying
 * LIMITS.attempts times with pauses of pause, 3×pause, 9×pause… Resolves to what `load` gives, or,
 * when every attempt failed, to `fallback()` (the failure is kept in `missing`).
 */
export async function loadWithRetry(url, load, fallback) {
  await slot();
  try {
    let last;
    for (let i = 0; i < LIMITS.attempts; i++) {
      if (i) await wait(LIMITS.pause * 3 ** (i - 1));
      try {
        return await load(url);
      } catch (err) {
        last = err;
      }
    }
    missing.set(url, String(last?.message || last));
    console.warn(`OpenBastion: could not load ${url} after ${LIMITS.attempts} tries; it is left out.`, last);
    return fallback();
  } finally {
    release();
  }
}
