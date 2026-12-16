// The loader behind every model (js/retry.js): a few at a time, retried, and never stopping the game.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadWithRetry, LIMITS, missing } from '../js/retry.js';

LIMITS.pause = 1;

test('a model that fails twice is loaded on the third try', async () => {
  let n = 0;
  const v = await loadWithRetry('a.glb', async () => { if (++n < 3) throw new Error('503'); return 'ok'; }, () => 'fallback');
  assert.equal(v, 'ok');
  assert.equal(n, 3);
});

test('a model that never loads becomes the fallback and is listed as missing', async () => {
  let n = 0;
  const v = await loadWithRetry('b.glb', async () => { n++; throw new Error('503'); }, () => 'fallback');
  assert.equal(v, 'fallback');
  assert.equal(n, LIMITS.attempts);
  assert.match(missing.get('b.glb'), /503/);
});

test('an essential file whose fallback throws still rejects', async () => {
  await assert.rejects(loadWithRetry('rules.toml', async () => { throw new Error('503'); }, () => { throw new Error('could not be loaded'); }), /could not be loaded/);
});

test('no more than LIMITS.concurrent loads run at once', async () => {
  let running = 0; let peak = 0;
  const load = async () => { running++; peak = Math.max(peak, running); await new Promise((r) => setTimeout(r, 5)); running--; return 1; };
  await Promise.all(Array.from({ length: 40 }, (_, i) => loadWithRetry(`m${i}`, load, () => 0)));
  assert.ok(peak <= LIMITS.concurrent, `peak ${peak}`);
  assert.equal(peak, LIMITS.concurrent);
});
