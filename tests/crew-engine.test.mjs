// A crew and its lair (`[crew]`, js/crew.js), on a small invented package (tests/crew-fixture.mjs):
// loading and checking it, the Forged in the Dark roll, heat into wanted, rep and turf, a score's
// payoff and heat, downtime activities and coin after the roll, entanglements, the vault, raids,
// presets and determinism.
import test from 'node:test';
import assert from 'node:assert/strict';
import { crewSet, files } from './crew-fixture.mjs';
import { shippedPackages, schema } from './helpers.mjs';
import { loadPackages, RulesError } from '../js/package.js';
import { createBastion, apply, fingerprint, replay, CommandError, canBuild } from '../js/engine.js';
import { fitdRoll, repNeeded, vaultCap, turf, developCost, activitiesLeft, effective, scorePreview, R, parseExpr } from '../js/crew.js';
import { lineText } from '../js/text.js';
import { setLang } from '../js/i18n.js';

const errorsOf = (fn) => { try { fn(); } catch (e) { if (e instanceof RulesError) return e.errors; throw e; } return []; };
const throwsCode = (fn, code) => assert.throws(fn, (e) => e instanceof CommandError && e.code === code, `expected ${code}`);

async function crew({ preset = 'standard', toggles = {}, chars = [{ id: 'c1', name: 'Isra' }, { id: 'c2', name: 'Pell' }], seed = 'crew' } = {}) {
  const { C } = await crewSet();
  const settings = { preset, toggles, params: {} };
  const st = createBastion(C(settings), { seed, name: 'Lamp Room', preset, toggles, characters: chars, site: 'building' });
  const A = (cmd) => apply(st, C(st), { by: 'dm', ...cmd });
  return { st, C, A, ctx: () => C(st) };
}
/** Draws a 4×4 room on the ground floor east of the hall and returns its key. */
function room(st, A, n = 0) {
  const hall = st.plan.rooms[1].rects[0];
  A({ op: 'plan', do: 'room', s: 0, kind: 'room', rects: [[hall[0] + hall[2] + n * 4, hall[1], 4, 4]] });
  return `r:${st.plan.next - 1}`;
}

test('a crew package loads: its tracks are stores, its parts are checked', async () => {
  const { set, C } = await crewSet();
  assert.deepEqual(set.packages.map((p) => p.id), ['test-crew'], 'it replaces both shipped packages');
  const c = C({ preset: 'standard' });
  for (const id of Object.values(R)) assert.equal(c.cat.resources[id]?.scope, 'global', id);
  assert.equal(c.cat.resources.Coin.unit, 'coin', 'Coin comes with the crew when no package has it');
  assert.equal(c.crew.n.rep_track, 12, 'the SRD default');
  assert.equal(c.crew.activities.length, 6);
  assert.equal(c.sys.attack.method, 'fitd');
  const base = await shippedPackages();
  const load = (patch) => errorsOf(() => loadPackages([...base, { dir: 'rules/test-crew', origin: 'imported', files: { ...files, ...patch } }], schema));
  // A trouble the table names but nobody wrote, a hole in the table, a bad effect, a bad sum.
  let errs = load({ 'crew.toml': files['crew.toml'].replace('options = ["talk"]', 'options = ["gossip"]') });
  assert.ok(errs.some((e) => /entanglement row 2: there is no trouble gossip/.test(e)), errs.join('\n'));
  errs = load({ 'crew.toml': files['crew.toml'].replace('roll = [4, 6]', 'roll = [5, 6]') });
  assert.ok(errs.some((e) => /no row for heat 0 and a result of 4/.test(e)), errs.join('\n'));
  errs = load({ 'crew.toml': files['crew.toml'].replace('effects = { status = -1 }', 'effects = { glory = 1 }') });
  assert.ok(errs.some((e) => /crew\.toml:\d+: crew\.trouble\[0\]\.choice\[1\]\.effects\.glory: is not a known key/.test(e)), errs.join('\n'));
  errs = load({ 'crew.toml': files['crew.toml'].replace('coin = "-tier"', 'coin = "-(tier+luck)"') });
  assert.ok(errs.some((e) => /there is no value luck/.test(e)), errs.join('\n'));
  errs = load({ 'book.toml': files['book.toml'].replace('claim = "clinic"', 'claim = "spa"') });
  assert.ok(errs.some((e) => /houses the claim spa, which is not on the claim map/.test(e)), errs.join('\n'));
  // [crew] needs a bastion system.
  errs = load({ 'book.toml': files['book.toml'].replace('[system]\nname = "Test crew"\nspace_squares = 1\n', '') });
  assert.ok(errs.some((e) => /\[crew\] belongs to a bastion system|belong to a bastion system/.test(e)), errs.join('\n'));
  assert.deepEqual(parseExpr('-(wanted+3)'), { op: 'neg', a: { op: '+', a: { v: 'wanted' }, b: { n: 3 } } });
  assert.equal(parseExpr('2 +'), null);
});

test('the Forged in the Dark roll: the highest die, two 6s critical, no dice the lowest of two', () => {
  const st = { rng: 12345 };
  const seen = new Set();
  for (let i = 0; i < 4000; i++) {
    const n = i % 5;
    const r = fitdRoll(st, n);
    seen.add(r.level);
    if (!n) {
      assert.equal(r.faces.length, 2);
      assert.equal(r.result, Math.min(...r.faces));
      assert.notEqual(r.level, 'critical', 'no critical with no dice');
    } else {
      assert.equal(r.faces.length, n);
      assert.equal(r.result, Math.max(...r.faces));
      const sixes = r.faces.filter((x) => x === 6).length;
      assert.equal(r.level, sixes >= 2 ? 'critical' : r.result === 6 ? 'full' : r.result >= 4 ? 'partial' : 'poor');
    }
  }
  assert.deepEqual([...seen].sort(), ['critical', 'full', 'partial', 'poor']);
});

test('heat rolls over into the wanted level; at the highest level the track stays full', async () => {
  const { st, A } = await crew();
  A({ op: 'adjust', res: R.heat, delta: 11 });
  assert.equal(st.stores[R.wanted], 1);
  assert.equal(st.stores[R.heat], 2, 'the excess rolls over');
  assert.ok(st.journal.some((l) => l.t === 'crewWanted' && l.wanted === 1));
  for (let i = 0; i < 5; i++) A({ op: 'adjust', res: R.heat, delta: 9 });
  assert.equal(st.stores[R.wanted], 4, 'four at most');
  assert.equal(st.stores[R.heat], 9);
  // A slower preset: a longer track.
  const slow = await crew({ preset: 'slow-heat' });
  slow.A({ op: 'adjust', res: R.heat, delta: 11 });
  assert.equal(slow.st.stores[R.wanted], 0);
  assert.equal(slow.st.stores[R.heat], 11);
});

test('rep: turf shortens the track, a weak hold firms up, developing costs the new Tier × 8 coin', async () => {
  const { st, A, ctx } = await crew();
  assert.equal(repNeeded(st, ctx()), 12);
  A({ op: 'claim', id: 'turf-a' });
  A({ op: 'claim', id: 'turf-b' });
  assert.equal(turf(st, ctx()), 2);
  assert.equal(repNeeded(st, ctx()), 10);
  A({ op: 'adjust', res: R.rep, delta: 15 });
  assert.equal(st.stores[R.rep], 10, 'never beyond the track');
  assert.deepEqual(developCost(st, ctx()), { ok: true, coin: 8 });
  throwsCode(() => A({ op: 'develop' }), 'cost');
  A({ op: 'adjust', res: 'Coin', delta: 2 }); // the vault holds 4
  A({ op: 'claim', id: 'turf-a', lose: true });
  assert.equal(repNeeded(st, ctx()), 11);
  // Develop with enough coin (costs off for the vault's sake).
  const { st: s2, A: A2, ctx: c2 } = await crew({ toggles: { costs: false } });
  A2({ op: 'adjust', res: R.rep, delta: 12 });
  A2({ op: 'develop' });
  assert.equal(s2.stores[R.tier], 1);
  assert.equal(s2.stores[R.rep], 0);
  assert.equal(s2.stores[R.hold], 0, 'a new Tier starts with a weak hold');
  A2({ op: 'adjust', res: R.rep, delta: 12 });
  assert.equal(s2.stores[R.hold], 1, 'a full track firms the hold');
  assert.equal(s2.stores[R.rep], 0);
  throwsCode(() => A2({ op: 'develop' }), 'rep');
  assert.equal(effective(s2, c2()).tier, 1);
});

test('a score: rep by the target’s Tier, coin and the claims’ bonuses, heat with its parts', async () => {
  const { st, A, ctx } = await crew();
  A({ op: 'claim', id: 'fence' });
  const p = scorePreview(st, ctx(), { outcome: 'success', target_tier: 2, coin: 4, exposure: 4, killing: true, high_profile: true, tags: ['burglary'] });
  assert.equal(p.rep, 4, '2 + 2 for a target two Tiers up');
  assert.equal(p.coin, 6, '4 and the fence’s 2');
  assert.equal(p.heat, 7, '4 + 1 + 2');
  assert.equal(scorePreview(st, ctx(), { outcome: 'success', quiet: true, coin: 2 }).rep, 0, 'quiet: no rep');
  assert.equal(scorePreview(st, ctx(), { outcome: 'failure', exposure: 2, coin: 6 }).coin, 0, 'no payoff for a failure, heat all the same');
  assert.equal(scorePreview(st, ctx(), { outcome: 'success', exposure: 2, coin: 6, tithe: true }).coin, 5, 'a tithe of Tier + 1');
  A({ op: 'score', target_tier: 2, coin: 4, exposure: 4, killing: true, high_profile: true, tags: ['burglary'], entangle: false });
  assert.equal(st.crew.phase, 'downtime');
  assert.equal(st.stores[R.rep], 4);
  assert.equal(st.stores[R.heat], 7);
  assert.equal(st.stores.Coin, 4, 'the lair keeps 4');
  assert.equal(st.crew.pcs.c1.coin + st.crew.pcs.c2.coin, 4, 'the rest goes to the scoundrels');
  setLang('en');
  const words = st.journal.map((l) => lineText(l, st, ctx())).join('\n');
  assert.match(words, /Score 1: \+4 rep \(a score \+2, the target’s Tier \+2\), \+6 coin \(the take \+4, Fence \+2\)/);
  assert.match(words, /Heat \+7 \(exposure \+4, a high-profile target \+1, killing \+2\): now 7/);
  assert.match(words, /The lair keeps 4 coin/);
  // At war: one more heat, one activity each.
  A({ op: 'faction', id: 'rivals', status: -3 });
  assert.equal(scorePreview(st, ctx(), { outcome: 'success', exposure: 0 }).heat, 1);
  assert.equal(activitiesLeft(st, ctx(), 'c1'), 1);
});

test('downtime: two activities each, then a coin or a rep; results by level; coin after the roll', async () => {
  const { st, A, ctx } = await crew({ toggles: { entanglements: false } });
  throwsCode(() => A({ op: 'downtime', pc: 'c1', act: 'train', track: 'insight' }), 'phase');
  A({ op: 'score', coin: 2, exposure: 6 });
  throwsCode(() => apply(st, ctx(), { op: 'downtime', pc: 'c2', act: 'train', track: 'insight', by: 'c1' }), 'owner');
  apply(st, ctx(), { op: 'downtime', pc: 'c1', act: 'train', track: 'insight', by: 'c1' });
  throwsCode(() => A({ op: 'downtime', pc: 'c1', act: 'train', track: 'insight' }), 'trained');
  A({ op: 'downtime', pc: 'c1', act: 'reduce-heat', dice: 2 });
  const red = st.journal.filter((l) => l.t === 'crewActivity' && l.kind === 'heat').pop();
  assert.equal(red.amount, { poor: 1, partial: 2, full: 3, critical: 5 }[red.level], 'the ladder');
  assert.equal(st.stores[R.heat], 6 - red.cleared);
  assert.equal(activitiesLeft(st, ctx(), 'c1'), 0);
  throwsCode(() => A({ op: 'downtime', pc: 'c1', act: 'train', track: 'resolve' }), 'more');
  const rep = st.stores[R.rep];
  A({ op: 'downtime', pc: 'c1', act: 'train', track: 'resolve', pay: 'rep' });
  assert.equal(st.stores[R.rep], rep - 1, 'an extra activity for a rep');
  assert.equal(st.crew.pcs.c1.xp.resolve, 1);
  // Coin after the roll raises a project's result one level.
  A({ op: 'adjust', res: 'Coin', delta: 2 });
  A({ op: 'downtime', pc: 'c2', act: 'project', name: 'The old map', dice: 0 });
  const proj = st.journal.filter((l) => l.t === 'crewActivity' && l.kind === 'project').pop();
  const clock = st.crew.clocks[proj.project];
  assert.equal(clock.ticks, proj.amount);
  const purse = () => st.stores.Coin + st.crew.pcs.c2.coin;
  const coin = purse();
  A({ op: 'improve', id: proj.id });
  const up = st.journal.filter((l) => l.t === 'crewImprove').pop();
  assert.equal(purse(), coin - 1, 'a coin: the scoundrel’s own first, else the crew’s');
  assert.equal(clock.ticks, proj.amount + up.amount);
  // A training room: two xp.
  A({ op: 'adjust', res: R.boxes, delta: 1 });
  const at = room(st, A);
  A({ op: 'build', type: 'gym', at });
  A({ op: 'downtime', pc: 'c2', act: 'train', track: 'prowess' });
  assert.equal(st.crew.pcs.c2.xp.prowess, 2);
  // Downtime ends with the turn: free play again.
  A({ op: 'advance', days: 7 });
  assert.equal(st.crew.phase, 'free');
  const entry = st.log[st.log.length - 1];
  assert.ok(entry.actions.some((l) => l.t === 'crewScore') && entry.actions.some((l) => l.t === 'crewActivity'), 'the score and the activities are the turn’s');
  assert.ok(Object.keys(entry.ledger).some((k) => k.startsWith('crew:')), 'where it came from');
});

test('indulging a vice: stress cleared by the highest die; overindulging waits for a choice; vice’s pull', async () => {
  const { st, A } = await crew({ toggles: { entanglements: false } });
  A({ op: 'score', coin: 0, exposure: 0 });
  A({ op: 'pc', pc: 'c1', stress: 1 });
  A({ op: 'downtime', pc: 'c1', act: 'vice', dice: 2 });
  const v = st.journal.filter((l) => l.t === 'crewActivity').pop();
  assert.equal(st.crew.pcs.c1.stress, Math.max(0, 1 - v.result));
  if (v.result > 1) {
    const p = st.crew.pending.find((x) => x.kind === 'overindulge');
    assert.ok(p, 'an overindulgence to choose');
    A({ op: 'resolve', id: p.id, choice: 'brag' });
    assert.equal(st.stores[R.heat], 2);
  }
  // A scoundrel with trauma who does not indulge takes stress equal to it.
  A({ op: 'pc', pc: 'c2', stress: 9 });
  assert.equal(st.crew.pcs.c2.trauma, 1, 'the last box is a trauma');
  assert.equal(st.crew.pcs.c2.stress, 0);
  A({ op: 'advance', days: 7 });
  assert.equal(st.crew.pcs.c2.stress, 0, 'not this downtime: the trauma satisfied the vice');
  A({ op: 'score', coin: 0, exposure: 0 });
  A({ op: 'advance', days: 7 });
  assert.equal(st.crew.pcs.c2.stress, 1, 'this time it pulls');
  assert.ok(st.log[st.log.length - 1].lines.some((l) => l.t === 'crewWithdrawal'));
});

test('entanglements: the wanted level’s dice, the heat’s column, a pick, a choice; defaults at the end', async () => {
  for (const seed of ['e1', 'e2', 'e3', 'e4', 'e5', 'e6']) {
    const { st, A, ctx } = await crew({ seed });
    A({ op: 'score', coin: 2, exposure: 2 });
    const e = st.journal.find((l) => l.t === 'crewEntangle');
    assert.ok(e, 'rolled after the score');
    assert.equal(e.dice, 0, 'wanted 0: two dice, the lowest');
    assert.equal(e.result, Math.min(...e.faces));
    const want = e.result <= 3 ? ['pay-up', 'talk'] : ['talk'];
    assert.deepEqual(e.options.map((o) => o.id), want);
    if (want.length === 2) {
      const p = st.crew.pending.find((x) => x.kind === 'pick');
      A({ op: 'resolve', id: p.id, choice: 'pay-up' });
      const q = st.crew.pending.find((x) => x.kind === 'trouble');
      assert.equal(q.faction, 'rivals', 'an enemy faction');
      const coin = st.stores.Coin;
      A({ op: 'resolve', id: q.id, choice: 'pay' });
      assert.equal(st.stores.Coin, Math.max(0, coin - 1), 'their Tier in coin');
    } else {
      // Left open: its default at the end of downtime.
      assert.ok(st.crew.pending.some((x) => x.kind === 'trouble' && x.trouble === 'talk'));
      A({ op: 'advance', days: 7 });
      assert.equal(st.crew.pending.length, 0);
      const c = st.log[st.log.length - 1].lines.find((l) => l.t === 'crewChoice');
      assert.ok(c.auto && c.faces.length === 2, 'the default, with its fortune roll');
      assert.ok(lineText(c, st, ctx()).includes('nobody chose'));
    }
  }
  // Switched off: no entanglement.
  const off = await crew({ toggles: { entanglements: false } });
  off.A({ op: 'score', coin: 2, exposure: 2 });
  assert.ok(!off.st.journal.some((l) => l.t === 'crewEntangle'));
});

test('the vault: 4 coin, 8 with a vault, 16 enlarged; the rest to the scoundrels, theirs beyond 4 to the stash', async () => {
  const { st, A, ctx } = await crew();
  assert.equal(vaultCap(st, ctx()), 4);
  const at = room(st, A);
  A({ op: 'build', type: 'vault', at });
  assert.equal(st.stores[R.boxes], 3);
  assert.equal(vaultCap(st, ctx()), 8);
  const r = st.plan.rooms[Number(at.slice(2))].rects[0];
  A({ op: 'enlarge', fid: Object.values(st.facilities).find((f) => f.type === 'vault').id, rects: [[r[0], r[1], 4, 5]] });
  assert.equal(vaultCap(st, ctx()), 16);
  assert.equal(st.stores[R.boxes], 2);
  A({ op: 'adjust', res: 'Coin', delta: 30 });
  assert.equal(st.stores.Coin, 16);
  const pcs = st.crew.pcs;
  assert.equal(pcs.c1.coin + pcs.c2.coin + pcs.c1.stash + pcs.c2.stash, 16);
  assert.ok(pcs.c1.coin <= 4 && pcs.c2.coin <= 4);
  // Out of the stash: two for one.
  const [coin, stash] = [pcs.c1.coin, pcs.c1.stash];
  A({ op: 'pc', pc: 'c1', stash: -1 });
  assert.equal(pcs.c1.coin + pcs.c1.stash, coin + stash - 1, 'two from the stash for one coin');
});

test('claims run from the lair need the claim; activities get their dice', async () => {
  const { st, A, ctx } = await crew({ toggles: { entanglements: false } });
  A({ op: 'adjust', res: R.boxes, delta: 0 });
  const at = room(st, A);
  assert.equal(canBuild(st, ctx(), 'clinic', at).why, 'claim');
  A({ op: 'claim', id: 'clinic' });
  A({ op: 'build', type: 'clinic', at });
  assert.equal(st.stores[R.boxes], 4, 'free');
  A({ op: 'score', coin: 0, exposure: 0 });
  A({ op: 'pc', pc: 'c1', harm: { level: 2, text: 'Cut' } });
  A({ op: 'downtime', pc: 'c1', act: 'recover', dice: 1 });
  const l = st.journal.filter((x) => x.t === 'crewActivity').pop();
  assert.equal(l.dice, 2, 'the clinic’s die');
  assert.ok(l.parts.some((p) => p.why === 'claim' && p.id === 'clinic'));
});

test('a rival’s raid: two fortune rolls compared, the lair’s defences in the dice, every part in the log', async () => {
  const outcomes = new Set();
  for (let i = 0; i < 20; i++) {
    const { st, A, ctx } = await crew({ seed: `raid${i}`, toggles: { entanglements: false } });
    const at = room(st, A);
    A({ op: 'build', type: 'alarms', at });
    A({ op: 'adjust', res: 'Coin', delta: 2 });
    A({ op: 'raid', book: true, faction: 'rivals' });
    const l = st.log[st.log.length - 1].lines.find((x) => x.t === 'crewAttack');
    assert.ok(l, 'a raid line');
    assert.deepEqual(l.att.map((p) => p.why), ['tier', 'scale'], 'the raiders: their Tier, and a die for outnumbering a crew with no gang');
    assert.ok(l.def.some((p) => p.why === 'secure' && p.n === 1), 'the alarms: a die');
    assert.equal(l.ra.dice, 2);
    outcomes.add(l.outcome);
    if (l.outcome === 'breached' || l.outcome === 'sacked') assert.ok(l.losses.damaged?.length, 'a room damaged');
    setLang('en');
    assert.match(lineText(l, st, ctx()), /Rivals raid the lair! They roll 2 \(Tier \+1, scale \+1\)/);
  }
  assert.ok(outcomes.size >= 2, [...outcomes].join());
  // A full raid clock brings one.
  const { st, A } = await crew({ toggles: { entanglements: false } });
  for (let i = 0; i < 6 && !st.journal.some((l) => l.t === 'crewAttack'); i++) { A({ op: 'score', coin: 0, exposure: 0 }); }
  assert.ok(st.journal.some((l) => l.t === 'crewClock' && l.full) || st.log.some((e) => e.lines.some((l) => l.t === 'crewClock' && l.full)));
  // Switched off.
  const off = await crew({ toggles: { attacks: false } });
  off.A({ op: 'raid', book: true, faction: 'rivals' });
  assert.equal(off.st.log[off.st.log.length - 1].lines[0].t, 'attacksOff');
});

test('crew advances, upgrades and cohorts cost boxes; the same commands give the same fingerprint', async () => {
  const { st, A } = await crew();
  A({ op: 'adjust', res: R.xp, delta: 8 });
  assert.equal(st.stores[R.boxes], 6, 'two boxes');
  assert.equal(st.crew.pcs.c1.stash, 2, 'Tier + 2 to each stash');
  A({ op: 'cohort', add: { kind: 'gang', name: 'The Lamplit' } });
  assert.equal(st.stores[R.boxes], 4);
  A({ op: 'score', target_tier: 1, coin: 6, exposure: 4 });
  for (const p of st.crew.pending.filter((x) => x.kind === 'pick')) A({ op: 'resolve', id: p.id, choice: p.options[1] });
  A({ op: 'downtime', pc: 'c1', act: 'acquire', asset: 'a carriage' });
  A({ op: 'downtime', pc: 'c2', act: 'vice', dice: 1 });
  A({ op: 'advance', days: 7 });
  // Replaying the history from a fresh bastion gives the same fingerprint.
  const fresh = await crew();
  const copy = replay(fresh.C, fresh.st, st.history);
  assert.equal(fingerprint(copy), fingerprint(st));
  const twice = replay(fresh.C, fresh.st, st.history);
  assert.equal(fingerprint(twice), fingerprint(st));
});
