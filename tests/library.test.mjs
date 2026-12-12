// The rules library in IndexedDB (js/library.js), on a stand-in for the browser's: packages kept,
// automatic backups of earlier versions (not one per keystroke), restoring, deleting and getting
// a deleted package back. The browser test runs it on the real IndexedDB.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeIndexedDB } from './fake-idb.mjs';
import { Library } from '../js/library.js';
import { testModel } from './book-fixture.mjs';
import { toPackage } from '../js/book.js';
import { packageHash } from '../js/package.js';

const entry = (model) => { const pkg = toPackage(model); return { id: model.meta.id, name: model.meta.name, model, packages: [pkg], hash: packageHash(pkg), origin: 'editor' }; };

test('the library keeps packages in IndexedDB, with automatic backups', async () => {
  let clock = 1000;
  const idb = fakeIndexedDB();
  const lib = await Library.open({ idb, now: () => clock, every: 60000, keep: 3 });
  const m = testModel();
  await lib.put(entry(m));
  assert.deepEqual((await lib.list()).map((x) => x.id), ['test-rules']);
  assert.equal((await lib.get('test-rules')).model.facilities.length, 3);
  // Typing on: the first change backs up the previous version, the next ones within a minute do not.
  m.facilities[0].name = 'A1'; clock += 1000;
  assert.equal((await lib.put(entry(m))).backedUp, true);
  m.facilities[0].name = 'A2'; clock += 1000;
  assert.equal((await lib.put(entry(m))).backedUp, false);
  m.facilities[0].name = 'A3'; clock += 61000;
  assert.equal((await lib.put(entry(m))).backedUp, true);
  // Saving the same thing again is no change.
  clock += 120000;
  assert.equal((await lib.put(entry(m))).backedUp, false);
  let backups = await lib.backups('test-rules');
  assert.equal(backups.length, 2);
  // A reopened library (another visit) still has it all.
  const again = await Library.open({ idb, now: () => clock });
  assert.equal((await again.get('test-rules')).model.facilities[0].name, 'A3');
  // Restore the oldest: the current one is backed up first.
  const restored = await again.restore(backups[backups.length - 1].key);
  assert.equal(restored.model.facilities[0].name, 'Test Facility A');
  backups = await again.backups('test-rules');
  assert.equal(backups[0].why, 'restore');
  // Only the newest `keep` are kept.
  const small = await Library.open({ idb, now: () => clock, every: 0, keep: 3 });
  for (let i = 0; i < 6; i++) { m.facilities[0].name = `B${i}`; clock += 10; await small.put(entry(m)); }
  assert.equal((await small.backups('test-rules')).length, 3);
  // Deleting keeps a backup, so it can come back.
  await small.remove('test-rules');
  assert.equal((await small.list()).length, 0);
  const gone = await small.deleted();
  assert.equal(gone[0].id, 'test-rules');
  await small.restore(gone[0].key);
  assert.equal((await small.get('test-rules')).model.facilities[0].name, 'B5');
  // Its packages are there for a save that needs them.
  const pk = await small.packages();
  assert.equal(pk[0].libraryId, 'test-rules');
  assert.ok(pk[0].files['book.toml'].includes('B5'));
});
