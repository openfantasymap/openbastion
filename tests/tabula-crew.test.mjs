// A crew's lair (the Crew and Lair rules, rules/forged) at a Blades in the Dark table (Tabula's
// `blades` model), over table-protocol's mocks: the master brings a new lair to the table (a
// holding of type `lair`), enters a score as an order, a player's scoundrel trains in downtime
// (a proposal the master's OpenBastion accepts), the master ends the downtime (the table's
// `downtime` phase, one turn of the lair), and the master's OpenBastion reports the turn (tick:
// the turn) and raises the table tracks that moved. Every reader of the log has the same lair.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { shippedPackages, schema, readText, root } from './helpers.mjs';
import { loadPackages, compileRules, readAlternatives } from '../js/package.js';
import { createBastion, fingerprint, turnDays } from '../js/engine.js';
import { forget } from '../js/places.js';
import { TabulaBastion } from '../js/tabula.js';
import { BastionReplay } from '../js/replay.js';
import { MockAOTM } from '../vendor/tabula/mock/aotm.js';
import { MockRelay } from '../vendor/tabula/mock/relay.js';
import { LiliensternTable } from '../vendor/tabula/lilienstern.js';

const alts = await readAlternatives(readText, 'rules');
const set = loadPackages([...(await shippedPackages()), alts.find((p) => p.dir === 'rules/forged')], schema);
const cache = new Map();
const C = (s) => { const k = JSON.stringify([s.settings.preset, s.settings.toggles, s.settings.params]); if (!cache.has(k)) cache.set(k, compileRules(set, s.settings)); return cache.get(k); };
const blades = JSON.parse(readFileSync(join(root, 'vendor/tabula/models/blades/model.json'), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function settle(...bs) {
  for (let i = 0; i < 200; i++) {
    await sleep(15);
    if (bs.every((b) => !b.busy && !b.scheduled) && new Set(bs.map((b) => b.st.head)).size === 1) {
      await sleep(30);
      if (bs.every((b) => !b.busy && !b.scheduled) && new Set(bs.map((b) => b.st.head)).size === 1) return;
    }
  }
}

test('a crew\'s lair at a Blades in the Dark table: a score, a downtime, the turn\'s report and the table tracks', async () => {
  const aotm = new MockAOTM({ validator: { validate: () => [] }, models: { blades: { model: blades, packages: {} } } });
  const relay = new MockRelay();
  const cid = aotm.addCharacter('isra', { name: 'Isra', game: 'blades-in-the-dark' });
  const pid = aotm.createParty({ owner: 'mira', name: 'The Lamplighters', ruleset: 'bitd', model: 'blades' });
  aotm.join(pid, 'isra', cid);
  let code = '';
  const make = (user) => {
    const rt = relay.client(user);
    const t = new LiliensternTable({ http: { request: (m, p, o = {}) => aotm.request(m, p, { ...o, user }) }, pid, model: blades, packages: {}, room: rt });
    const connect = t.connect.bind(t);
    t.connect = async () => { await rt.join(code, { game: 'tabula' }); code = rt.room; return connect(); };
    return t;
  };
  const notices = [];
  const mira = new TabulaBastion({ table: make('mira'), model: blades, ctxFor: C, onNotice: (n) => notices.push(n) });
  const isra = new TabulaBastion({ table: make('isra'), model: blades, ctxFor: C });
  await mira.connect();
  await isra.connect();

  // Only a crew's lair sits at a Forged in the Dark table.
  forget();
  const keepCtx = compileRules(loadPackages(await shippedPackages(), schema), { preset: 'keep' });
  const keep = createBastion(keepCtx, { seed: 'not-a-lair', name: 'A keep', preset: 'keep' });
  await assert.rejects(() => mira.attach(keep, keepCtx), /crew/);

  forget();
  const toggles = { entanglements: false, attacks: false };
  const lair = createBastion(compileRules(set, { preset: 'srd', toggles }), { seed: 'lamp', name: 'The Lamp Room', preset: 'srd', toggles, site: 'building' });
  await mira.attach(lair, C(lair));
  await settle(mira, isra);
  const attach = (await mira.table.client.entries()).find((e) => e.type === 'holding.attach');
  assert.equal(attach.body.holding.type, 'lair');
  assert.ok(isra.state?.crew, 'the player has the crew from the log');
  assert.deepEqual(isra.state.characters.map((c) => c.id), [cid]);

  const ok = async (p) => { const r = await p; assert.equal(r.ok, true, r.why); };
  // The master enters a score; the player's scoundrel trains in the downtime that follows.
  await ok(mira.request({ op: 'score', outcome: 'success', target_tier: 0, coin: 4, exposure: 4, entangle: false }));
  await settle(mira, isra);
  assert.equal(isra.state.crew.phase, 'downtime');
  await ok(isra.request({ op: 'downtime', pc: cid, act: 'train', track: 'resolve' }));
  await settle(mira, isra);
  assert.equal(isra.state.crew.pcs[cid].xp.resolve, 1);

  // The master ends the downtime: the table's calendar passes one downtime phase, the lair a turn.
  const td = turnDays(mira.state, mira.ctx());
  await ok(mira.request({ op: 'advance', days: td - (mira.state.day % td) }));
  await settle(mira, isra);
  const log = await mira.table.client.entries();
  const adv = log.find((e) => e.type === 'time.advance');
  assert.deepEqual(adv.body.by, [{ unit: 'downtime', n: 1 }]);
  assert.equal(mira.state.turn, 1);
  const report = log.find((e) => e.type === 'holding.report');
  assert.equal(report.body.through, adv.id);
  assert.equal(report.body.tick, 1, 'a lair ticks by turn');
  assert.equal(report.body.fingerprint, fingerprint(isra.state));
  assert.deepEqual(Object.keys(report.body).sort(), ['delta', 'fingerprint', 'holding', 'notes', 'stores', 'through', 'tick']);
  const raise = log.find((e) => e.type === 'event.raise');
  assert.ok(raise, 'the table tracks that moved');
  assert.deepEqual(raise.causes, [adv.id]);
  assert.deepEqual(raise.body.target, { party: true }, 'a target of the protocol\'s shape (common.schema.json#/$defs/target)');
  assert.equal(raise.body.tracks.heat, 4);
  assert.equal(raise.body.tracks.rep, 2);

  // A reader of the log alone (Tabula for Foundry VTT's view) has the same lair, and agrees.
  const reader = new BastionReplay({ model: blades, ctxFor: C, seats: () => mira.st.seats });
  for (const e of log) reader.fold(e);
  assert.equal(reader.fingerprint(), fingerprint(mira.state));
  assert.equal(reader.lastReport().matches, true);
  assert.equal(reader.raised.has(adv.id), true);
  assert.deepEqual(notices.filter((n) => n.t === 'error' || n.t === 'refused'), []);
  mira.close();
  isra.close();
});
