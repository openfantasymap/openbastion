// Online play over a mock realtime room: a Dungeon Master and two players order the same bastion;
// every copy ends with the same fingerprint; only the DM's commits count; a late joiner and a
// room opened again from a save catch up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { shippedSet, ctxFor } from './helpers.mjs';
import { compileRules } from '../js/package.js';
import { createBastion, fingerprint, DM } from '../js/engine.js';
import { Party, MockHub } from '../js/party.js';
import { aboveSpots, forget } from '../js/places.js';
import { loadPackages } from '../js/package.js';
import { testSet } from './book-fixture.mjs';
import { shippedPackages, schema } from './helpers.mjs';

const set = await shippedSet();
const C = ctxFor(set);
// Settle until every mock room has been quiet for a while (snapshots are compressed and
// decompressed asynchronously, slower on CI runners than locally), at most about 3 s.
const allHubs = [];
const newHub = () => { const h = new MockHub(); allHubs.push(h); return h; };
const seqs = () => allHubs.reduce((n, h) => n + [...h.rooms.values()].reduce((m, r) => m + r.seq, 0), 0);
const settle = async () => {
  let last = -1; let still = 0;
  for (let i = 0; i < 150 && still < 4; i++) {
    await new Promise((r) => setTimeout(r, 20));
    const s = seqs();
    still = s === last ? still + 1 : 0;
    last = s;
  }
};

async function table(hub, dmState, { approve = false } = {}) {
  const peers = {};
  async function seat(name, role, character) {
    const rt = hub.client(name);
    const box = { state: role === 'dm' ? dmState : null, notices: [] };
    const party = new Party({
      rt, role, character, name, pace: 0,
      getState: () => box.state,
      load: (s) => { box.state = structuredClone(s); },
      ctxFor: C,
      approve: () => approve,
      onNotice: (n) => box.notices.push(n),
    });
    box.party = party;
    box.rt = rt;
    peers[name] = box;
    return box;
  }
  const dm = await seat('dm', 'dm', null);
  const w = await dm.rt.join('');
  await dm.party.open();
  return { peers, seat, code: w.room, dm };
}

function bastion() {
  forget();
  return createBastion(compileRules(set, { preset: 'keep' }), { seed: 'party', name: 'Partyhold', preset: 'keep', characters: [{ id: 'c1', name: 'Kara' }, { id: 'c2', name: 'Odo' }] });
}

test('a DM and two players: proposals, commits, days, the same fingerprint everywhere', async () => {
  const hub = newHub();
  const { seat, code, dm } = await table(hub, bastion());
  const kara = await seat('kara', 'player', 'c1');
  const odo = await seat('odo', 'player', 'c2');
  await kara.rt.join(code); kara.party.hello();
  await odo.rt.join(code); odo.party.hello();
  await settle();
  assert.equal(fingerprint(kara.state), fingerprint(dm.state), 'Kara has the DM\'s copy');
  // Kara lays a village and builds a tavern on it; Odo lays a meadow and builds a herb garden.
  const spot = (box, feature) => { const k = { base: 'grass', feature }; const s = aboveSpots(box.state.above, k)[0]; return { op: 'lay', kind: k, q: s.q, r: s.r, rot: s.rots[0] }; };
  const lay1 = spot(kara, 'village');
  assert.deepEqual(await kara.party.request(lay1), { ok: true });
  await settle();
  const r = await kara.party.request({ op: 'build', type: 'tavern', at: `a:${lay1.q},${lay1.r}` });
  assert.equal(r.ok, true);
  await settle();
  const lay2 = spot(odo, 'meadow');
  await odo.party.request(lay2);
  await settle();
  await odo.party.request({ op: 'build', type: 'herbgarden', at: `a:${lay2.q},${lay2.r}` });
  await settle();
  const tavern = Object.values(dm.state.facilities).find((f) => f.type === 'tavern');
  assert.equal(tavern.owner, 'c1');
  // Odo may not give orders to Kara's tavern; players may not let time pass.
  const no = await odo.party.request({ op: 'order', fid: tavern.id, order: 'serve' });
  assert.equal(no.ok, false);
  assert.match(no.why, /another character/);
  const no2 = await kara.party.request({ op: 'advance', days: 10 });
  assert.equal(no2.ok, false);
  // The DM lets 25 days pass.
  dm.party.request({ op: 'advance', days: 25 });
  await settle();
  for (const p of [kara, odo]) assert.equal(fingerprint(p.state), fingerprint(dm.state));
  assert.equal(kara.state.turn, 2);
  assert.deepEqual(kara.state.log, dm.state.log);
});

test('only the DM\'s commits count: a forged commit from a player changes nothing', async () => {
  const hub = newHub();
  const { seat, code, dm } = await table(hub, bastion());
  const kara = await seat('kara', 'player', 'c1');
  const odo = await seat('odo', 'player', 'c2');
  await kara.rt.join(code); kara.party.hello();
  await odo.rt.join(code); odo.party.hello();
  await settle();
  const fp = fingerprint(odo.state);
  kara.rt.send('commit', { n: odo.state.history.length, cmd: { op: 'adjust', res: 'Coin', delta: 9999, by: DM }, fp: 'x' });
  await settle();
  assert.equal(fingerprint(odo.state), fp);
  assert.equal(fingerprint(dm.state), fp);
  // A player cannot speak for the DM in a proposal either.
  const r = await kara.party.request({ op: 'adjust', res: 'Coin', delta: 5 });
  assert.equal(r.ok, false);
});

test('a late joiner catches up from the room\'s events, and a wrong copy is resynced', async () => {
  const hub = newHub();
  const { seat, code, dm } = await table(hub, bastion());
  dm.party.request({ op: 'recruit', kind: 'guard' });
  dm.party.request({ op: 'advance', days: 30 });
  await settle();
  const late = await seat('late', 'player', 'c2');
  await late.rt.join(code); late.party.hello();
  await settle();
  assert.equal(fingerprint(late.state), fingerprint(dm.state));
  // Spoil the late copy, then a commit arrives: the fingerprint differs, a resync follows.
  late.state.stores.Coin += 1;
  dm.party.request({ op: 'advance', days: 1 });
  await settle();
  await settle();
  assert.ok(late.notices.some((n) => n.t === 'resync'));
  assert.equal(fingerprint(late.state), fingerprint(dm.state));
});

test('with approval on, a player\'s order waits for the DM, who accepts or refuses', async () => {
  const hub = newHub();
  const { seat, code, dm } = await table(hub, bastion(), { approve: true });
  const kara = await seat('kara', 'player', 'c1');
  await kara.rt.join(code); kara.party.hello();
  await settle();
  const p = kara.party.request({ op: 'deposit', amount: 50 });
  await settle();
  assert.equal(dm.party.held.length, 1);
  dm.party.decide(dm.party.held[0].nonce, true);
  assert.deepEqual(await p, { ok: true });
  await settle();
  assert.equal(fingerprint(kara.state), fingerprint(dm.state));
  const q = kara.party.request({ op: 'deposit', amount: 5 });
  await settle();
  dm.party.decide(dm.party.held[0].nonce, false);
  assert.equal((await q).ok, false);
});

test('the room ends, the campaign goes on: a new room opened from the DM\'s save', async () => {
  const hub = newHub();
  const { seat, code, dm } = await table(hub, bastion());
  const kara = await seat('kara', 'player', 'c1');
  await kara.rt.join(code); kara.party.hello();
  dm.party.request({ op: 'advance', days: 20 });
  await settle();
  const saved = JSON.parse(JSON.stringify(dm.state));
  // A day later the room is gone. The DM opens another from the save; Kara joins with her old copy.
  const hub2 = newHub();
  const again = await table(hub2, saved);
  const kara2 = await again.seat('kara', 'player', 'c1');
  kara2.state = structuredClone(kara.state);
  await kara2.rt.join(again.code); kara2.party.hello();
  again.dm.party.request({ op: 'advance', days: 10 });
  await settle();
  assert.equal(fingerprint(kara2.state), fingerprint(again.dm.state));
  assert.equal(kara2.state.day, 30);
});

test('a group\'s own rules in an online room: the DM\'s package goes to the players, and every copy stays in step', async () => {
  const { set: dmSet, pkg, C: DC } = await testSet();
  const base = await shippedPackages();
  forget();
  const first = createBastion(DC({ preset: 'standard', toggles: { party: true, buildtime: false } }), { seed: 'room', name: 'Bookhold', preset: 'standard', toggles: { party: true, buildtime: false }, characters: [{ id: 'c1', name: 'Ada' }, { id: 'c2', name: 'Bo' }] });
  const hub = newHub();
  const extra = { rules: { packages: [{ dir: pkg.dir, files: pkg.files }], private: true } };
  const boxes = {};
  async function seat(name, role, character) {
    const rt = hub.client(name);
    const box = { state: role === 'dm' ? first : null, notices: [], set: role === 'dm' ? dmSet : null };
    box.party = new Party({
      rt, role, character, name, pace: 0, extra: role === 'dm' ? extra : null,
      getState: () => box.state,
      // A player builds the rules from what the DM sent: the shipped setting and the DM's package, read-only.
      load: (s, x) => { box.received = x; box.set = loadPackages([...base, ...x.rules.packages.map((p) => ({ ...p, origin: 'imported', room: true }))], schema); box.state = structuredClone(s); },
      ctxFor: (s) => (box.cache ||= new Map()).get(JSON.stringify(s.settings)) || (() => { const c = compileRulesFor(box.set, s.settings); box.cache.set(JSON.stringify(s.settings), c); return c; })(),
      approve: () => false,
      onNotice: (n) => box.notices.push(n),
    });
    box.rt = rt;
    boxes[name] = box;
    return box;
  }
  const dm = await seat('dm', 'dm', null);
  const w = await dm.rt.join('');
  await dm.party.open();
  const ada = await seat('ada', 'player', 'c1');
  const bo = await seat('bo', 'player', 'c2');
  await ada.rt.join(w.room); ada.party.hello();
  await bo.rt.join(w.room); bo.party.hello();
  await settle();
  assert.equal(ada.set.hash, dmSet.hash, 'Ada runs exactly the DM\'s rules');
  assert.equal(ada.state.rules.hash, ada.set.hash, 'and they are the ones the bastion was made with');
  assert.ok(ada.set.packages.find((p) => p.id === 'test-rules').room, 'kept as the room\'s (read-only) package');
  // Players build and order from the book; the DM levels them up, lets days pass, stages an attack.
  const lay = async (box) => { const s = aboveSpots(box.state.above, { base: 'grass' })[0]; await box.party.request({ op: 'lay', kind: { base: 'grass' }, q: s.q, r: s.r, rot: s.rots[0] }); await settle(); return `a:${s.q},${s.r}`; };
  const t1 = await lay(ada);
  assert.equal((await ada.party.request({ op: 'build', type: 'test-facility-a', at: t1 })).ok, true);
  await settle();
  const t2 = await lay(bo);
  const no = await bo.party.request({ op: 'build', type: 'test-facility-b', at: t2 });
  assert.equal(no.ok, false);
  assert.match(no.why, /needs level 4/);
  await dm.party.request({ op: 'character', level: { id: 'c2', level: 4 } });
  await settle();
  assert.equal((await bo.party.request({ op: 'build', type: 'test-facility-b', at: t2 })).ok, true);
  await settle();
  const fa = Object.values(dm.state.facilities).find((f) => f.type === 'test-facility-a');
  assert.equal((await ada.party.request({ op: 'order', fid: fa.id, order: 'make', option: 'gizmo-by-check' })).ok, true);
  await settle();
  await dm.party.request({ op: 'recruit', kind: 'sentry' });
  await dm.party.request({ op: 'advance', days: 21 });
  await dm.party.request({ op: 'raid', book: true });
  await dm.party.request({ op: 'roll', table: 'by-hand' });
  await settle();
  for (const p of [ada, bo]) assert.equal(fingerprint(p.state), fingerprint(dm.state));
  assert.equal(ada.state.turn, 3);
  assert.ok(dm.state.log.some((e) => e.lines.some((l) => l.t === 'bookAttack')));
  assert.ok(!ada.notices.some((n) => n.t === 'resync'), 'never out of step');
});

import { compileRules as compileRulesFor } from '../js/package.js';
