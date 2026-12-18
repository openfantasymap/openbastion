// A bastion at a Tabula table (js/tabula.js): a full downtime round trip. The master brings a
// new bastion to the table, a player orders their herb garden to brew, the master lets a week
// pass, the bastion brews Potions of Healing and reports it, the master sends one to the
// player's character, and the potion reaches the character sheet the player's device holds.
// Every OpenBastion at the table ends with the same bastion.
//
// Over the mocks (table-protocol's AOTM and relay, vendor/tabula/mock) always; against a real
// lilienstern-server when LIL_BIN names one (started with Tabula on and its test-only unsigned
// tokens, stopped by its PID), or LIL_URL a running one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { shippedSet, ctxFor, root } from './helpers.mjs';
import { compileRules } from '../js/package.js';
import { createBastion, fingerprint } from '../js/engine.js';
import { aboveSpots, forget } from '../js/places.js';
import { TabulaBastion, daysOf, toTabula, fromTabula, tabulaPartyParam } from '../js/tabula.js';
import { BastionReplay, downtimesOf } from '../js/replay.js';
import { createParty, invite, takeSeat } from '../vendor/tabula/lilienstern.js';
import { MockAOTM } from '../vendor/tabula/mock/aotm.js';
import { MockRelay } from '../vendor/tabula/mock/relay.js';
import { makeDeviceKeys } from '../vendor/tabula/seal.js';
import { verifyChain } from '../vendor/tabula/envelope.js';
import { b64 } from '../vendor/tabula/canonical.js';

const set = await shippedSet();
const C = ctxFor(set);
const model = JSON.parse(readFileSync(join(root, 'vendor/tabula/models/dnd-5.2/model.json'), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const POTION = 'srd.potion-of-healing';

/** A character sheet the player's device holds (a Foundry dnd5e actor, invented). */
const SHEET = () => ({
  name: 'Wenna Thistlecombe', type: 'character', game: 'dnd5e',
  system: { currency: { pp: 0, gp: 40, ep: 0, sp: 0, cp: 0 }, attributes: { hp: { value: 12, max: 12, temp: 0 } }, details: { xp: { value: 300 } } },
  items: [{ _id: 'cls0000000000001', name: 'Rogue', type: 'class', system: { levels: 2 } }],
});
const potionsOn = (proj) => (proj?.inventory || []).filter((x) => x.name === 'Potion of Healing').reduce((a, b) => a + b.qty, 0);

test('daysOf and item ids', () => {
  assert.equal(daysOf(model, { by: [{ unit: 'week', n: 2 }, { unit: 'day', n: 3 }] }), 17);
  assert.equal(daysOf(model, { by: [{ unit: 'score', n: 1 }] }), 0);
  assert.equal(toTabula(POTION), 'srd:potion-of-healing');
  assert.equal(fromTabula('srd:potion-of-healing'), POTION);
  assert.equal(downtimesOf({ by: [{ unit: 'downtime', n: 2 }, { unit: 'day', n: 3 }] }), 2);
  const q = (s) => new URLSearchParams(s);
  assert.equal(tabulaPartyParam(q('?party=p-ab12cd&tabula=https://x')), 'p-ab12cd');
  assert.equal(tabulaPartyParam(q('?party=../x')), null);
  assert.equal(tabulaPartyParam(q('')), null);
});

async function settle(...bs) {
  for (let i = 0; i < 200; i++) {
    await sleep(15);
    if (bs.every((b) => !b.busy && !b.scheduled) && new Set(bs.map((b) => b.st.head)).size === 1) {
      await sleep(30);
      if (bs.every((b) => !b.busy && !b.scheduled) && new Set(bs.map((b) => b.st.head)).size === 1) return;
    }
  }
}

/** The story, given tables for mira (the master) and wenna (the player in seat s1, character cid). */
async function roundTrip({ tableFor, cid }) {
  const notices = { mira: [], wenna: [] };
  const mk = (who, extra) => new TabulaBastion({ table: tableFor(who, extra), model, ctxFor: C, onNotice: (n) => notices[who].push(n) });
  const mira = mk('mira', { keys: await makeDeviceKeys('mira-ob', 'OpenBastion') });
  const wenna = mk('wenna', { keys: await makeDeviceKeys('wenna-ob', 'OpenBastion'), sheets: { [cid]: { format: 'foundry:dnd5e', rev: 0, data: SHEET() } } });
  await mira.connect();
  await wenna.connect();
  assert.equal(mira.role, 'master');
  assert.equal(wenna.role, 'player');
  assert.equal(wenna.character.id, cid);

  // The master brings a new bastion to the table; its characters are the table's seats.
  forget();
  const fresh = createBastion(compileRules(set, { preset: 'keep', toggles: { events: false, attacks: false, buildtime: false } }), { seed: 'thistle', name: 'Thistle Hall', preset: 'keep', toggles: { events: false, attacks: false, buildtime: false } });
  await mira.attach(fresh, C(fresh));
  await settle(mira, wenna);
  assert.ok(wenna.state, 'the player has the bastion from the log');
  assert.deepEqual(wenna.state.characters.map((c) => c.id), [cid]);
  assert.equal(fingerprint(wenna.state), fingerprint(mira.state));

  // The master lays a meadow, builds a herb garden, gives it to Wenna, staffs it, and stocks herbs.
  const k = { base: 'grass', feature: 'meadow' };
  const s = aboveSpots(mira.state.above, k)[0];
  const ok = async (p) => { const r = await p; assert.equal(r.ok, true, r.why); };
  await ok(mira.request({ op: 'lay', kind: k, q: s.q, r: s.r, rot: s.rots[0] }));
  await ok(mira.request({ op: 'build', type: 'herbgarden', at: `a:${s.q},${s.r}` }));
  const garden = Object.values(mira.state.facilities).find((f) => f.type === 'herbgarden');
  await ok(mira.request({ op: 'give', fid: garden.id, owner: cid }));
  await ok(mira.request({ op: 'hire', fid: garden.id, role: 'skilled' }));
  await ok(mira.request({ op: 'adjust', res: 'Bastion.Herbs', delta: 80 }));
  await settle(mira, wenna);

  // The player orders her garden to brew: a proposal, which the master's OpenBastion accepts.
  const r = await wenna.request({ op: 'order', fid: garden.id, order: 'brew' });
  assert.equal(r.ok, true, r.why);
  // Players may not let time pass, nor speak for the master.
  assert.equal((await wenna.request({ op: 'advance', days: 3 })).ok, false);
  assert.equal((await wenna.request({ op: 'adjust', res: 'Coin', delta: 999 })).ok, false);
  await settle(mira, wenna);
  assert.equal(wenna.state.facilities[garden.id].order, 'brew');

  // The master lets a week pass at the table: the bastion brews, and the master reports it.
  const potionsBefore = mira.state.stores['Bastion.Stock.potions'] || 0;
  await ok(mira.request({ op: 'advance', days: 7 }));
  await settle(mira, wenna);
  assert.equal(mira.state.day, 7);
  const made = mira.state.stores['Bastion.Stock.potions'] - potionsBefore;
  assert.ok(made >= 5, `potions brewed: ${made}`);
  const log = await mira.table.client.entries();
  const adv = log.find((e) => e.type === 'time.advance');
  assert.deepEqual(adv.body.by, [{ unit: 'day', n: 7 }]);
  const report = log.find((e) => e.type === 'holding.report');
  assert.ok(report, 'the master reported');
  assert.equal(report.body.through, adv.id);
  assert.equal(report.body.fingerprint, fingerprint(wenna.state), 'the player\'s replay gives the report\'s fingerprint');
  assert.ok(report.body.delta['Bastion.Stock.potions'] >= 5);
  assert.ok(notices.wenna.some((n) => n.t === 'report' && n.ok));

  // A potion for Wenna: a transfer out of the bastion's stocks; her device writes it to her sheet.
  const before = potionsOn(wenna.projection());
  await ok(mira.request({ op: 'take', item: POTION, qty: 1, to: cid }));
  await settle(mira, wenna);
  const after = await mira.table.client.entries();
  const tr = after.find((e) => e.type === 'resource.transfer');
  assert.deepEqual(tr.body.items, [{ kind: 'item', id: 'srd:potion-of-healing', name: 'Potion of Healing', qty: 1 }]);
  const patch = after.find((e) => e.type === 'character.patch');
  assert.ok(patch, 'a sheet patch');
  assert.deepEqual(patch.causes, [tr.id]);
  assert.equal(patch.from.role, 'player');
  assert.ok(after.some((e) => e.type === 'accept' && e.body.ref === patch.id), 'the master accepted it');
  assert.equal(potionsOn(wenna.projection()), before + 1, 'the potion is on Wenna\'s sheet');
  assert.equal(mira.state.stores['Bastion.Stock.potions'], potionsBefore + made - 1, 'and out of the stocks');

  // A sealed note for her seat: she reads it; the log only has ciphertext.
  await mira.sealNote('s1', 'A note in the herb basket', 'The well behind the hall is not dry.');
  await settle(mira, wenna);
  const notes = await wenna.readHandouts();
  assert.equal(notes.find((n) => n.title === 'A note in the herb basket').text, 'The well behind the hall is not dry.');
  assert.ok(!JSON.stringify(await wenna.table.client.entries()).includes('not dry'));

  // Everyone agrees: also a reader that only replays the log (as Tabula for Foundry VTT does,
  // with js/replay.js and the engine vendored), knowing nothing but the entries.
  assert.equal(fingerprint(wenna.state), fingerprint(mira.state));
  const reader = new BastionReplay({ model, ctxFor: C, seats: () => mira.st.seats });
  for (const e of await mira.table.client.entries()) reader.fold(e);
  assert.equal(reader.fingerprint(), fingerprint(mira.state), 'a reader of the log has the same bastion');
  assert.equal(reader.lastReport().matches, true, 'and agrees with the master\'s report');
  assert.ok(reader.orders.some((o) => o.order.op === 'order' && o.order.order === 'brew' && o.by === cid && o.ok), 'the player\'s order, by her character');
  assert.ok(verifyChain(await wenna.table.client.entries()).ok);
  assert.deepEqual(notices.mira.filter((n) => n.t === 'error' || n.t === 'refused'), []);
  mira.close();
  wenna.close();
  return log;
}

test('a downtime round trip over the mocks', async () => {
  const aotm = new MockAOTM({ validator: { validate: () => [] }, models: { 'dnd-5.2': { model, packages: {} } } });
  const relay = new MockRelay();
  const cid = aotm.addCharacter('wenna', SHEET());
  const pid = aotm.createParty({ owner: 'mira', name: 'Thistle', ruleset: 'dnd5e', model: 'dnd-5.2' });
  aotm.join(pid, 'wenna', cid);
  let code = '';
  const tableFor = (user, extra) => {
    const rt = relay.client(user);
    const http = { request: (m, p, o = {}) => aotm.request(m, p, { ...o, user }) };
    return { http, pid, model, packages: {}, room: rt, ...extra };
  };
  // The mock has no room endpoint: each table joins the relay's room first.
  const { LiliensternTable } = await import('../vendor/tabula/lilienstern.js');
  const make = (user, extra) => {
    const o = tableFor(user, extra);
    const t = new LiliensternTable(o);
    const connect = t.connect.bind(t);
    t.connect = async () => { await o.room.join(code, { game: 'tabula' }); code = o.room.room; return connect(); };
    return t;
  };
  await roundTrip({ tableFor: make, cid });
});

const freePort = () => new Promise((res) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const b64url = (o) => b64(new TextEncoder().encode(JSON.stringify(o))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const devToken = (user) => `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url({ sub: `dev:${user}`, preferred_username: user, exp: Math.floor(Date.now() / 1000) + 3600 })}.`;

const BIN = process.env.LIL_BIN;
const URL_ = process.env.LIL_URL;
test('a downtime round trip against a real lilienstern-server', { skip: !BIN && !URL_ && 'set LIL_BIN (a built lilienstern-server) or LIL_URL' }, async () => {
  let child = null;
  let exited = null;
  const data = mkdtempSync(join(tmpdir(), 'ob-tabula-'));
  let url = URL_;
  try {
    if (!url) {
      const port = await freePort();
      child = spawn(BIN, [], { env: { ...process.env, LIL_ADDR: `127.0.0.1:${port}`, LIL_DATA: data, LIL_ORIGINS: 'http://127.0.0.1', LIL_TABULA: 'on', LIL_TABULA_DEV_UNSIGNED: '1' }, stdio: 'ignore' });
      exited = new Promise((r) => child.on('exit', r));
      url = `http://127.0.0.1:${port}`;
      for (let i = 0; i < 100; i++) { try { if ((await fetch(`${url}/health`)).ok) break; } catch { /* not yet */ } await sleep(100); }
    }
    const party = await createParty({ url, token: devToken('mira'), name: 'Thistle', model: 'dnd-5.2', ruleset: 'dnd5e' });
    const inv = await invite({ url, token: devToken('mira'), pid: party.id });
    const cid = 'c-wenna';
    await takeSeat({ url, token: devToken('wenna'), invite: inv.invite, character: { id: cid, format: 'foundry:dnd5e', rev: 0, name: 'Wenna Thistlecombe' } });
    const { LiliensternTable } = await import('../vendor/tabula/lilienstern.js');
    const log = await roundTrip({
      cid,
      tableFor: (user, extra) => new LiliensternTable({ url, token: () => devToken(user), pid: party.id, model, packages: {}, peerToken: `${user}obdevice1`, name: user, ...extra }),
    });
    assert.ok(log.every((e) => e.auth.by === 'lilienstern'));
  } finally {
    if (child) { process.kill(child.pid, 'SIGTERM'); await exited; }
    rmSync(data, { recursive: true, force: true });
  }
});

