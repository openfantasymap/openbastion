// Nothing old changes: the shipped rules make the same bastions as before the bastion systems
// existed, an old save goes on exactly as it did, and a save of a group's own rules opens only
// with those very rules (by id and hash), never silently with others.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shippedSet, ctxFor, root } from './helpers.mjs';
import { compileRules, packageHash } from '../js/package.js';
import { createBastion, apply, fingerprint } from '../js/engine.js';
import { fromSave, toSave, bindRules, rulesNeeded } from '../js/saves.js';
import { aboveSpots, forget } from '../js/places.js';
import { testModel, testSet } from './book-fixture.mjs';
import { toPackage } from '../js/book.js';

const fixture = JSON.parse(readFileSync(`${root}tests/fixtures/old-save.bastion.json`, 'utf8'));
const set = await shippedSet();
const C = ctxFor(set);

test('an old save opens and goes on exactly as it did before', () => {
  forget();
  const { state, packages } = fromSave(fixture.save);
  assert.deepEqual(packages, []);
  assert.deepEqual(bindRules(state, []), { packages: [], missing: [] }, 'shipped rules need nothing');
  assert.equal(fingerprint(state), fixture.fingerprintSaved);
  for (const c of fixture.later) apply(state, C(state), c);
  assert.equal(fingerprint(state), fixture.fingerprintLater);
  assert.equal(state.day, fixture.day);
  assert.equal(state.stores.Coin, fixture.coin);
});

test('the shipped rules make the same bastion, from scratch, as before', () => {
  // The commands that made the fixture, from a new bastion: the same fingerprint as then.
  forget();
  const st = createBastion(compileRules(set, { preset: 'keep' }), { seed: 'oldsave', name: 'Oldhold', preset: 'keep', characters: [{ id: 'c1', name: 'Kara' }] });
  const A = (c) => apply(st, C(st), c);
  for (const f of ['field', 'village', 'forest']) { const k = { base: 'grass', feature: f }; const s = aboveSpots(st.above, k)[0]; A({ op: 'lay', kind: k, q: s.q, r: s.r, rot: s.rots[0] }); }
  const v = st.above.moves[1];
  A({ op: 'build', type: 'farm', at: `a:${v.q},${v.r}`, by: 'c1' });
  A({ op: 'recruit', kind: 'guard' });
  A({ op: 'advance', days: 12 });
  const farm = Object.values(st.facilities).find((f) => f.type === 'farm');
  A({ op: 'hire', fid: farm.id, role: 'untrained', by: 'c1' });
  A({ op: 'order', fid: farm.id, order: Object.keys(C(st).cat.facilities.farm.orders)[0], by: 'c1' });
  A({ op: 'advance', days: 25 });
  // The shipped package has since gained the one-building fields (squares, rooms, furnish, and
  // the room settings), so the set's hash is new; everything else is as it was.
  assert.equal(fingerprint({ ...st, rules: fromSave(fixture.save).state.rules }), fixture.fingerprintSaved);
  assert.ok(!('site' in st) && !('plan' in st), 'a countryside bastion has no blueprint');
  assert.equal(C(st).sys, null, 'no bastion system in the shipped rules');
  assert.ok(!('size' in farm) && !('task' in farm) && !('issued' in st), 'no new fields in a bastion of the shipped rules');
});

test('a save remembers its own rules by id and hash; without them it asks, never falls back', async () => {
  const { set: bset, pkg, C: BC } = await testSet();
  forget();
  const st = createBastion(BC({ preset: 'standard' }), { seed: 'bind', name: 'Bound', preset: 'standard' });
  const need = rulesNeeded(st);
  assert.deepEqual(need.map((p) => [p.id, p.hash]), [['test-rules', packageHash(pkg)]]);
  assert.equal(st.rules.hash, bset.hash);
  // The save carries its package: it binds.
  const file = JSON.parse(JSON.stringify(toSave(st, [pkg])));
  const { state, packages } = fromSave(file);
  assert.deepEqual(bindRules(state, packages).missing, []);
  // Without it: missing, with the name to ask for.
  const lost = bindRules(state, []);
  assert.deepEqual(lost.packages, []);
  assert.equal(lost.missing[0].id, 'test-rules');
  assert.equal(lost.missing[0].name, 'Test rules');
  // A package of the same id but other content (edited since) is not it.
  const m = testModel();
  m.facilities[0].name = 'Changed since';
  assert.equal(bindRules(state, [toPackage(m)]).missing.length, 1);
  // The very same file, from the library or chosen by hand, is.
  assert.equal(bindRules(state, [{ dir: 'x', files: { ...pkg.files } }]).packages.length, 1);
});
