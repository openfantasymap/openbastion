// Events and attacks: drawn from the bastion's seed, so the same bastion and commands give the
// same events everywhere; attacks are a plain sum, switched off by the Attacks switch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { shippedSet, ctxFor } from './helpers.mjs';
import { compileRules } from '../js/package.js';
import { createBastion, apply, fingerprint, attack, defenseOf, pickEvent } from '../js/engine.js';
import { aboveSpots, forget } from '../js/places.js';

const set = await shippedSet();
const C = ctxFor(set);

function run(seed, preset = 'siege', turns = 20, toggles = {}) {
  forget();
  const st = createBastion(compileRules(set, { preset, toggles }), { seed, name: 'Ev', preset, toggles });
  const A = (c) => apply(st, C(st), c);
  for (const f of ['field', 'village', 'forest', 'pasture']) { const k = { base: 'grass', feature: f }; const s = aboveSpots(st.above, k)[0]; A({ op: 'lay', kind: k, q: s.q, r: s.r, rot: s.rots[0] }); }
  A({ op: 'recruit', kind: 'guard' });
  for (let i = 0; i < turns; i++) {
    A({ op: 'advance', days: 10 });
    for (const p of [...st.pending]) A({ op: 'answer', pid: p.id });
  }
  return st;
}

test('the same seed and commands give the same events, attacks and bastion', () => {
  const a = run('alpha');
  const b = run('alpha');
  assert.equal(fingerprint(a), fingerprint(b));
  assert.deepEqual(a.log, b.log);
  const c = run('beta');
  assert.notEqual(fingerprint(a), fingerprint(c), 'another seed, another story');
  const events = a.log.flatMap((e) => e.lines.filter((l) => l.t === 'event'));
  assert.ok(events.length >= 12, `siege: an event most turns (${events.length} in 20)`);
  assert.ok(a.log.flatMap((e) => e.lines).some((l) => l.t === 'attack'), 'siege brings attacks');
});

test('attacks are a plain sum: foes against defence parts, a die, a ratio, an outcome', () => {
  const a = run('gamma', 'siege', 30);
  const fights = a.log.flatMap((e) => e.lines).filter((l) => l.t === 'attack');
  assert.ok(fights.length > 0);
  const ctx = C(a);
  for (const f of fights) {
    const A = f.foes.reduce((s, x) => s + x.n * x.threat, 0);
    assert.ok(Math.abs(A - f.A) < 1e-9, 'attack = sum of foes');
    for (const x of f.foes) assert.equal(x.threat, ctx.cat.creatures[x.creature].xp / 25, 'threat = SRD XP / 25');
    let D = f.defense.parts.reduce((s, p) => s + (p.what === 'defenders' ? 0 : p.n), 0);
    let men = f.defense.parts.reduce((s, p) => s + (p.what === 'defenders' ? p.n : 0), 0);
    for (const k of f.defense.factors.filter((x) => x.what !== 'warned')) men *= k.k;
    D += men;
    for (const k of f.defense.factors.filter((x) => x.what === 'warned')) D *= k.k;
    assert.ok(Math.abs(D - f.defense.total) < 1e-9, 'defence = parts, then factors');
    const withAllies = f.defense.total + f.allies.reduce((s, x) => s + x, 0);
    assert.ok(Math.abs(withAllies * f.luck - f.D) < 1e-9, 'then allies, then the die');
    assert.ok(Math.abs(f.D / f.A - f.ratio) < 1e-9);
    const want = f.ratio >= 1.5 ? 'routed' : f.ratio >= 1 ? 'held' : f.ratio >= 0.6 ? 'breached' : 'sacked';
    assert.equal(f.outcome, want);
  }
});

test('the Attacks switch: no raids drawn, and an attack an event calls for does not come', () => {
  const st = run('delta', 'siege', 30, { attacks: false });
  const lines = st.log.flatMap((e) => e.lines);
  assert.ok(!lines.some((l) => l.t === 'attack'));
  assert.ok(!lines.some((l) => l.t === 'event' && l.table === 'raid'));
  const h = run('delta', 'hearth', 30);
  assert.ok(!h.log.flatMap((e) => e.lines).some((l) => l.t === 'attack' || (l.t === 'event' && l.table === 'raid')), 'hearth: no attacks');
});

test('the Events switch: quiet turns only', () => {
  const st = run('eps', 'keep', 10, { events: false });
  assert.ok(st.log.every((e) => !e.lines.some((l) => l.t === 'event')));
});

test('a staged attack: the DM can raise one, resolved and logged the same way', () => {
  forget();
  const st = createBastion(compileRules(set, { preset: 'keep' }), { seed: 'stage', name: 'S', preset: 'keep' });
  const A = (c) => apply(st, C(st), c);
  A({ op: 'recruit', kind: 'guard' });
  const before = defenseOf(st, C(st)).total;
  const r = A({ op: 'raid', id: 'bandits' });
  const fight = r.lines.find((l) => l.t === 'attack');
  assert.equal(fight.defense.total, before);
  assert.ok(['routed', 'held', 'breached', 'sacked'].includes(fight.outcome));
  assert.equal(st.log.at(-1).staged, true);
  assert.throws(() => A({ op: 'raid', id: 'bandits', by: 'c1' }), /Unknown character|Only the Dungeon Master/);
});

test('omens and lore foretell the next event, which then comes', () => {
  forget();
  const st = createBastion(compileRules(set, { preset: 'keep' }), { seed: 'omen', name: 'O', preset: 'keep' });
  const A = (c) => apply(st, C(st), c);
  A({ op: 'adjust', res: 'Bastion.Lore', delta: 10 });
  A({ op: 'research', what: 'foretell' });
  assert.ok(st.foretold);
  const want = st.foretold.event;
  A({ op: 'advance', days: 10 });
  assert.ok(st.log.at(-1).lines.some((l) => l.t === 'event' && l.id === want) || st.log.at(-1).lines.some((l) => l.t === 'quiet'));
  assert.equal(st.foretold, null);
});

test('questions: a pending choice, answered or left to its default at the next turn', () => {
  forget();
  const st = createBastion(compileRules(set, { preset: 'keep' }), { seed: 'ask', name: 'Q', preset: 'keep' });
  const A = (c) => apply(st, C(st), c);
  A({ op: 'event', id: 'merchant' });
  assert.equal(st.pending.length, 1);
  const p = st.pending[0];
  assert.ok(p.options.includes('caravan-none'));
  A({ op: 'advance', days: 10 });
  A({ op: 'advance', days: 10 });
  assert.equal(st.pending.filter((x) => x.id === p.id).length, 0, 'answered by default');
  assert.ok(st.log.flatMap((e) => e.lines).some((l) => l.t === 'answered' && l.auto && l.decision === 'caravan-none'));
});
