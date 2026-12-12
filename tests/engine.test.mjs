// The engine: days and turns, orders and what they make, costs and upkeep, building and
// enlarging, permissions, and the two maps linked into one graph of places.
import test from 'node:test';
import assert from 'node:assert/strict';
import { shippedSet, ctxFor } from './helpers.mjs';
import { compileRules } from '../js/package.js';
import { createBastion, apply, advance, fingerprint, defenseOf, enlargeSpots, CommandError, areaOf, staffRoom } from '../js/engine.js';
import { aboveSpots, belowSpots, buildGraph, forget } from '../js/places.js';

const set = await shippedSet();
const C = ctxFor(set);

/** A small bastion: fields, a forest and villages round the keep, a farm, a corridor and a storeroom below. */
export function starter(opts = {}) {
  forget();
  const st = createBastion(compileRules(set, { preset: opts.preset || 'keep', toggles: opts.toggles || {} }), { seed: opts.seed || 'test', name: 'Testhold', preset: opts.preset || 'keep', toggles: opts.toggles || {}, characters: opts.characters });
  const A = (cmd) => apply(st, C(st), cmd);
  const lay = (feature) => { const k = { base: 'grass', feature }; const s = aboveSpots(st.above, k)[0]; A({ op: 'lay', kind: k, q: s.q, r: s.r, rot: s.rots[0] }); return `a:${s.q},${s.r}`; };
  const t = { field1: lay('field'), field2: lay('field'), meadow: lay('meadow'), forest: lay('forest'), village: lay('village') };
  return { st, A, lay, t };
}

test('a new bastion: the keep on the hearth, the stairs below it, the starting stores', () => {
  const { st } = starter();
  const keep = Object.values(st.facilities)[0];
  assert.equal(keep.type, 'keep');
  assert.deepEqual(keep.at, ['a:0,0']);
  assert.equal(keep.status, 'ready');
  assert.equal(st.stores.Coin, 500 - 4 * 10 - 25, 'four 10 gp tiles and a 25 gp village');
  const g = buildGraph(st);
  assert.ok(g.graph[g.index.get('a:0,0')].includes(g.index.get('b:1')), 'the keep\'s tile and the stairs are neighbours');
  assert.ok(g.graph[g.index.get('w:village')].includes(g.index.get('a:0,0')), 'the village beyond the gate');
  assert.ok(g.boundary.length > 0 && g.boundary.every((k) => g.graph[g.index.get('w:wilds')].includes(g.index.get(k))));
});

test('time passes by days; a turn ends every turn_days', () => {
  const { st, A } = starter();
  A({ op: 'advance', days: 7 });
  assert.equal(st.day, 7);
  assert.equal(st.turn, 0);
  assert.equal(st.log.length, 0);
  A({ op: 'advance', days: 3 });
  assert.equal(st.turn, 1);
  assert.equal(st.log.length, 1);
  assert.equal(st.log[0].day, 10);
  A({ op: 'advance', days: 25 });
  assert.equal(st.day, 35);
  assert.equal(st.turn, 3, 'days 20 and 30 end turns');
  A({ op: 'settings', turnDays: 7 });
  A({ op: 'advance', days: 7 });
  assert.equal(st.turn, 4, 'day 42 ends a 7-day turn');
  assert.equal(st.tick, 42, 'one GlassBox tick a day');
});

test('orders make things: a staffed farm by fields grows food, by the day and the season', () => {
  const { st, A, t } = starter({ toggles: { events: false } });
  // The meadow touches both fields' maps? Build where Fields are high.
  const ctx = C(st);
  A({ op: 'build', type: 'farm', at: t.meadow });
  const farm = Object.values(st.facilities).find((f) => f.type === 'farm');
  assert.equal(farm.status, 'building');
  assert.equal(farm.left, ctx.cat.facilities.farm.build.days);
  A({ op: 'advance', days: farm.left });
  assert.equal(farm.status, 'ready');
  A({ op: 'advance', days: 10 - st.day });
  A({ op: 'order', fid: farm.id, order: 'gather' });
  for (let i = 0; i < 3; i++) A({ op: 'hire', fid: farm.id, role: 'untrained' });
  assert.throws(() => A({ op: 'hire', fid: farm.id, role: 'untrained' }), /No room/);
  const grain = st.maps['Bastion.land.Grain']?.[t.meadow] || 0;
  assert.ok(grain > 0.4, `fields beside the farm (${grain})`);
  const before = st.stores['Bastion.Food'];
  A({ op: 'advance', days: 10 });
  const made = st.log.at(-1).ledger['farm-summer']['Bastion.Food'];
  // Labour arrives the day after it is done: 9 days of 3 labourers at 4 food each.
  assert.ok(made >= 9 * 12 - 1e-9 && made <= 10 * 12, `made ${made}`);
  const eaten = -st.log.at(-1).ledger.rations['Bastion.Food'];
  assert.ok(Math.abs(st.stores['Bastion.Food'] - (before + made - eaten)) < 1e-6);
  // Wages: 3 untrained at 2 sp a day for 10 days.
  assert.ok(Math.abs(st.log.at(-1).ledger['srd-untrained-hireling'].Coin + 6) < 1e-6);
});

test('a facility needs its land: a lumber camp away from woods does nothing', () => {
  const { st, A, t } = starter({ toggles: { events: false, buildtime: false } });
  A({ op: 'build', type: 'lumber', at: t.field1 === 'a:1,0' ? t.village : t.village });
  const camp = Object.values(st.facilities).find((f) => f.type === 'lumber');
  A({ op: 'order', fid: camp.id, order: 'gather' });
  A({ op: 'hire', fid: camp.id, role: 'untrained' });
  A({ op: 'advance', days: 10 });
  const wood = st.maps['Bastion.land.Wood']?.[camp.at[0]] || 0;
  const made = st.log.at(-1).ledger.lumber?.['Bastion.Timber'] || 0;
  if (wood > 0.4) assert.ok(made > 0); else assert.equal(made, 0);
});

test('costs, upkeep switches and the sandbox switch', () => {
  const { st, A, t } = starter({ toggles: { events: false } });
  const coin = st.stores.Coin;
  A({ op: 'build', type: 'herbgarden', at: t.meadow });
  assert.equal(st.stores.Coin, coin - 40);
  assert.throws(() => A({ op: 'build', type: 'keep', at: t.village }), (e) => e instanceof CommandError && e.code === 'unique');
  assert.throws(() => A({ op: 'build', type: 'market', at: t.meadow }), (e) => e.code === 'taken');
  assert.throws(() => A({ op: 'build', type: 'vault', at: t.village }), (e) => e.code === 'where');
  assert.throws(() => A({ op: 'build', type: 'archery', at: t.village }), (e) => e.code === 'requires');
  A({ op: 'adjust', res: 'Coin', delta: -st.stores.Coin });
  assert.throws(() => A({ op: 'build', type: 'market', at: t.village }), /Not enough Coin/);
  assert.equal(Object.values(st.facilities).length, 2, 'a refused command changes nothing');
  A({ op: 'settings', toggles: { costs: false, buildtime: false } });
  A({ op: 'build', type: 'market', at: t.village });
  const m = Object.values(st.facilities).find((f) => f.type === 'market');
  assert.equal(m.status, 'ready');
  // Upkeep off: no wages, no upkeep.
  A({ op: 'settings', toggles: { upkeep: false } });
  A({ op: 'hire', fid: m.id, role: 'skilled' });
  A({ op: 'advance', days: 10 });
  const led = st.log.at(-1).ledger;
  assert.ok(!led['srd-skilled-hireling']?.Coin && !led['upkeep-grand']?.Coin, JSON.stringify(led));
});

test('enlarging is building more: a farm grows onto the tile beside it, and employs more', () => {
  const { st, A, t, lay } = starter({ toggles: { events: false, buildtime: false } });
  A({ op: 'build', type: 'farm', at: t.meadow });
  const farm = Object.values(st.facilities).find((f) => f.type === 'farm');
  let spots = enlargeSpots(st, C(st), farm);
  if (!spots.length) { lay('meadow'); spots = enlargeSpots(st, C(st), farm); }
  assert.ok(spots.length);
  assert.equal(staffRoom(st, C(st), farm).untrained, 3);
  A({ op: 'enlarge', fid: farm.id, at: spots[0] });
  assert.equal(areaOf(st, farm), 2);
  assert.equal(staffRoom(st, C(st), farm).untrained, 6);
});

test('below ground: rooms dug with OpenDelve\'s rules, facilities sized by their cells', () => {
  const { st, A } = starter({ toggles: { events: false, buildtime: false } });
  let s = belowSpots(st.below, 'corridor', 'dungeon');
  A({ op: 'dig', kind: 'corridor', style: 'dungeon', ...s[0].options[0] });
  s = belowSpots(st.below, 'wide', 'dungeon');
  A({ op: 'dig', kind: 'wide', style: 'dungeon', ...s[0].options[0] });
  assert.equal(st.stores.Coin, 500 - 65 - 2 - 30, 'a corridor cell and a 5x3 room at 2 gp a cell');
  A({ op: 'build', type: 'library', at: 'b:3' });
  const lib = Object.values(st.facilities).find((f) => f.type === 'library');
  assert.equal(areaOf(st, lib), 2, '15 cells / 9, rounded up');
  assert.equal(staffRoom(st, C(st), lib).skilled, 4);
  assert.throws(() => A({ op: 'dig', kind: 'corridor', style: 'dungeon', x: 50, y: 50, rot: 0 }), /does not fit/);
});

test('permissions: players order their own facilities; only the DM lets time pass', () => {
  const { st, A, t } = starter({ characters: [{ name: 'Kara' }, { name: 'Odo' }], toggles: { buildtime: false } });
  A({ op: 'build', type: 'farm', at: t.meadow, by: 'c1' });
  const farm = Object.values(st.facilities).find((f) => f.type === 'farm');
  assert.equal(farm.owner, 'c1');
  assert.throws(() => A({ op: 'order', fid: farm.id, order: 'gather', by: 'c2' }), /another character/);
  A({ op: 'order', fid: farm.id, order: 'gather', by: 'c1' });
  assert.throws(() => A({ op: 'advance', days: 1, by: 'c1' }), /Only the Dungeon Master/);
  A({ op: 'order', fid: farm.id, order: null, by: 'dm' });
  assert.throws(() => A({ op: 'order', fid: farm.id, order: 'gather', by: 'zz' }), /Unknown character/);
});

test('the same commands give the same bastion: replaying the history', () => {
  const { st, A, t } = starter({ seed: 'replay' });
  A({ op: 'build', type: 'farm', at: t.meadow });
  A({ op: 'advance', days: 35 });
  const first = createBastion(compileRules(set, { preset: 'keep' }), { seed: 'replay', name: 'Testhold', preset: 'keep' });
  forget();
  const again = structuredClone(first);
  for (const c of st.history) apply(again, C(again), c);
  assert.equal(fingerprint(again), fingerprint(st));
  assert.deepEqual(again.log, st.log);
});

test('defence is a plain sum of its parts', () => {
  const { st, A, t } = starter({ toggles: { buildtime: false } });
  A({ op: 'recruit', kind: 'guard' });
  A({ op: 'recruit', kind: 'guard' });
  A({ op: 'build', type: 'watchtower', at: t.village });
  const d = defenseOf(st, C(st));
  const parts = d.parts.reduce((a, p) => a + p.n, 0);
  assert.equal(d.total, parts, 'no hidden terms without factors');
  assert.deepEqual(d.parts.map((p) => p.what), ['defenders', 'facility', 'facility', 'land']);
  assert.equal(d.parts[0].n, 2, 'two Guards: 25 XP each, 25 XP a point');
});
