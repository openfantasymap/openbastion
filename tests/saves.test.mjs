// Saves and export: a bastion written to a file and read back is the same bastion, and goes on
// the same way; a custom rules package travels with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { shippedSet, ctxFor, shippedPackages, schema } from './helpers.mjs';
import { compileRules, loadPackages } from '../js/package.js';
import { createBastion, apply, fingerprint } from '../js/engine.js';
import { toSave, fromSave, storeSave, loadStored, listSaves } from '../js/saves.js';
import { forget } from '../js/places.js';

const set = await shippedSet();
const C = ctxFor(set);

function memoryStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test('export and import: the same fingerprint, and the same future', () => {
  forget();
  const st = createBastion(compileRules(set, { preset: 'keep' }), { seed: 'save', name: 'Savehold', preset: 'keep' });
  apply(st, C(st), { op: 'recruit', kind: 'guard' });
  apply(st, C(st), { op: 'advance', days: 25 });
  const file = JSON.stringify(toSave(st));
  const { state } = fromSave(JSON.parse(file));
  assert.equal(fingerprint(state), fingerprint(st));
  apply(st, C(st), { op: 'advance', days: 30 });
  apply(state, C(state), { op: 'advance', days: 30 });
  assert.equal(fingerprint(state), fingerprint(st), 'both go on alike');
});

test('a broken save file says so', () => {
  assert.throws(() => fromSave({ hello: 1 }), /not an OpenBastion save/);
  assert.throws(() => fromSave({ format: 'openbastion-save/1', state: { format: 'openbastion/1' } }), /missing id/);
});

test('local storage keeps one slot per bastion, and a list', () => {
  forget();
  const store = memoryStore();
  const a = createBastion(compileRules(set, {}), { seed: 'a', name: 'Alpha' });
  const b = createBastion(compileRules(set, {}), { seed: 'b', name: 'Beta' });
  storeSave(store, a);
  storeSave(store, b);
  assert.deepEqual(listSaves(store).map((x) => x.name), ['Beta', 'Alpha']);
  assert.equal(fingerprint(loadStored(store, a.id).state), fingerprint(a));
});

test('a custom rules package travels with the save and loads again', async () => {
  const base = await shippedPackages();
  const mine = base.map((p) => (p.dir.endsWith('openbastion') ? { ...p, origin: 'imported', files: { ...p.files, 'params.toml': p.files['params.toml'].replace('start_coin = 500', 'start_coin = 777') } } : p));
  const cset = loadPackages(mine, schema);
  const ctx = compileRules(cset, {});
  const st = createBastion(ctx, { seed: 'custom', name: 'Custom' });
  assert.equal(st.stores.Coin, 777);
  const saved = JSON.parse(JSON.stringify(toSave(st, cset.packages.filter((p) => p.origin === 'imported'))));
  const back = fromSave(saved);
  assert.equal(back.packages.length, 1);
  const again = loadPackages([...base, ...back.packages.map((p) => ({ ...p, origin: 'imported' }))], schema);
  assert.equal(again.hash, cset.hash, 'the same rules');
});
