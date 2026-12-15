// Crew and Lair in the rules editor (js/book.js): read into the editor's model, written back as a
// group's own package that plays the same; a crew model's parts; pasting a lair room from a book;
// the "Try it" run; and the Forged in the Dark template (rules/templates/forged).
import test from 'node:test';
import assert from 'node:assert/strict';
import { shippedPackages, schema, readText } from './helpers.mjs';
import { loadPackages, compileRules, readAlternatives, readPackage } from '../js/package.js';
import { createBastion, apply } from '../js/engine.js';
import { fromPackage, toPackage, checkModel, trialRun, ensureIds, blankModel, blankCrew } from '../js/book.js';
import { PasteSession } from '../js/paste.js';
import { forget } from '../js/places.js';
import { R } from '../js/crew.js';

const base = await shippedPackages();
const setting = base.filter((p) => p.dir.endsWith('srd52-lite'));
const forged = (await readAlternatives(readText, 'rules')).find((p) => p.dir === 'rules/forged');
const ctxOf = (pkgs) => { const set = loadPackages([...base, ...pkgs], schema); const cache = new Map(); return (s) => { const k = JSON.stringify(s.settings || s); if (!cache.has(k)) cache.set(k, compileRules(set, s.settings || s)); return cache.get(k); }; };

/** The same crew, played with a set of rules: three scores, activities, a raid. */
function play(C, preset) {
  forget();
  const st = createBastion(C({ preset, toggles: {}, params: {} }), { seed: 'round-trip', name: 'Lamp Room', preset, characters: [{ id: 'c1', name: 'Isra' }, { id: 'c2', name: 'Pell' }], site: 'building' });
  const A = (cmd) => apply(st, C(st), { by: 'dm', ...cmd });
  const h = st.plan.rooms[1].rects[0];
  A({ op: 'plan', do: 'room', s: 0, kind: 'room', rects: [[h[0] + h[2], h[1], 3, 3]] });
  A({ op: 'build', type: 'vault', at: 'r:2' });
  for (let i = 0; i < 3; i++) {
    A({ op: 'score', target_tier: i, coin: 2 * i + 2, exposure: 2 * i, claim: i === 1 ? 'turf-west' : null });
    for (const p of st.crew.pending.slice()) if (p.kind === 'pick') A({ op: 'resolve', id: p.id, choice: p.options[0] });
    A({ op: 'downtime', pc: 'c1', act: 'reduce-heat', dice: 2 });
    A({ op: 'downtime', pc: 'c2', act: 'train', track: 'prowess' });
    A({ op: 'advance', days: 7 });
  }
  A({ op: 'raid', book: true, faction: 'ashen-hand' });
  return st;
}

test('the editor reads Crew and Lair, and writes back a package that plays the same', () => {
  const m = fromPackage(forged.files);
  assert.ok(m.crew, 'the crew is read');
  assert.equal(m.crew.activities.length, 7);
  assert.equal(m.crew.troubles.length, 12);
  assert.equal(m.crew.claims.length, 14);
  assert.equal(m.crew.factions.length, 6);
  assert.equal(m.crew.numbers.heat_track, 9);
  assert.deepEqual(m.presets.map((p) => p.id), ['srd', 'gentle', 'calm', 'solo']);
  assert.ok(['entanglements', 'heat', 'vice', 'war'].every((id) => m.toggles.some((x) => x.id === id)), 'the crew’s switches');
  assert.equal(m.facilities.find((f) => f.id === 'vault').crew.vault, '8, 16');
  assert.deepEqual(m.sizes.map((z) => z.build.boxes), [1, 2], 'costs in upgrade boxes');
  assert.ok(m.meta.attribution.startsWith('This work is based on Blades in the Dark'));
  assert.deepEqual(Object.keys(m.extraFiles), [], 'nothing left to keep by hand');
  m.meta.id = 'our-crew';
  assert.deepEqual(checkModel(m, { setting, schema }).filter((p) => !p.warn), []);
  const pkg = { ...toPackage(m), origin: 'imported' };
  assert.ok(pkg.files['crew.toml'] && /heat_track = \$heat_track/.test(pkg.files['crew.toml']), 'its numbers are parameters');
  const ours = play(ctxOf([pkg]), 'srd');
  const theirs = play(ctxOf([forged]), 'srd');
  assert.deepEqual(ours.stores, theirs.stores, 'the same tracks');
  assert.deepEqual(ours.crew, theirs.crew, 'the same crew');
  assert.deepEqual(ours.log.map((e) => e.lines.map((l) => l.t)), theirs.log.map((e) => e.lines.map((l) => l.t)));
  // Read again: the same model.
  const again = fromPackage(pkg.files);
  assert.deepEqual(ensureIds(again).crew, ensureIds(structuredClone(m)).crew);
  // The presets still change the numbers.
  assert.equal(ctxOf([pkg])({ preset: 'gentle' }).crew.n.heat_track, 12);
});

test('a group’s crew model: its parts, a lair room pasted from a book, “Try it”', () => {
  const m = fromPackage(forged.files);
  m.meta.id = 'our-crew';
  // A lair room pasted from the group's own notes (invented text).
  const s = new PasteSession({ model: m });
  s.read('Name: Smugglers’ Cellar\nCategory: Lair upgrade\nSize: One upgrade\nA damp cellar with a hidden water gate.', { kind: 'auto' });
  const unknown = s.labels().filter((l) => !l.known);
  if (unknown.length) s.mapAll(Object.fromEntries(unknown.map((l) => [l.key, l.guess])));
  for (const q of s.questions()) s.answer(q.key, { as: q.guess, name: q.text });
  for (const d of s.drafts()) s.accept(d.i, d);
  const { model } = s.commit();
  const f = model.facilities.find((x) => /smugglers/i.test(x.name));
  assert.ok(f, 'pasted');
  assert.equal(f.category, 'upgrade');
  assert.equal(f.size, 'one');
  assert.deepEqual(checkModel(model, { setting, schema }).filter((p) => !p.warn), []);
  const C = ctxOf([{ ...toPackage(model), origin: 'imported' }]);
  const t = trialRun((settings) => C(settings), { turns: 2 });
  assert.deepEqual(t.problems, []);
  assert.equal(t.state.crew.score, 2);
  // A trouble that names nobody, and a raid with no crew, are caught.
  const bad = structuredClone(m);
  bad.crew.entanglements[0].options = ['nobody', ''];
  assert.ok(checkModel(bad, { setting, schema }).some((p) => p.section === 'crew' && /no trouble “nobody”/.test(p.message)));
  const none = blankModel();
  none.attack.method = 'fitd';
  assert.ok(checkModel(none, { setting, schema }).some((p) => /needs a crew/.test(p.message)));
  // A new crew from nothing: the SRD's numbers and activities, ready to fill.
  const c = blankCrew();
  assert.equal(c.numbers.rep_track, 12);
  assert.equal(c.activities.length, 6);
});

test('the Forged in the Dark template: SRD mechanics, no invented city, private to the group', async () => {
  const tpl = await readPackage(readText, 'rules/templates/forged');
  const m = fromPackage(tpl.files);
  assert.ok(m.crew);
  assert.equal(m.crew.factions.length, 0, 'no factions: the group’s');
  assert.equal(m.crew.districts.length, 0, 'no districts: the group’s');
  assert.equal(m.crew.troubles.length, 12, 'the SRD’s entanglements');
  assert.match(tpl.files['package.toml'], /private = true/);
  assert.match(tpl.files['package.toml'], /This work is based on Blades in the Dark/);
  const set = loadPackages([...base, { ...tpl, origin: 'imported' }], schema);
  const c = compileRules(set, { preset: 'standard' });
  assert.ok(c.crew);
  forget();
  const st = createBastion(c, { seed: 'tpl', name: 'Our lair', preset: 'standard', characters: [{ id: 'c1', name: 'A' }], site: 'building' });
  apply(st, c, { op: 'score', coin: 4, exposure: 2 });
  assert.equal(st.stores[R.heat], 2);
});
