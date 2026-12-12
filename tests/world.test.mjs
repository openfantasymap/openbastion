// A bastion as one place among many: its package loaded into a bigger GlassBox world (here a
// village and a market town of a host, on a graph), exchanging maps through its ports, by the
// day, deterministically.
import test from 'node:test';
import assert from 'node:assert/strict';
import { shippedSet, ctxFor } from './helpers.mjs';
import { compileRules } from '../js/package.js';
import { createBastion, apply, advance, fingerprint } from '../js/engine.js';
import { compile as compileGlassBox } from '../js/glassbox/glassbox.js';
import { aboveSpots, forget } from '../js/places.js';

const set = await shippedSet();

// The host's own rules: a village that breeds people and wealth, a town that wants goods.
const HOST = `
unitRule host-village
    appliesTo Host.village
    map World.Population out 4
    map World.Prosperity out 3
end

unitRule host-town
    appliesTo Host.town
    map World.Demand out 10
    log TownDemand 10
end
`;

function hostedCtx() {
  // A world host compiles the bastion's packages without their built-in surroundings, and adds
  // its own units and rules to the same GlassBox rules.
  const ctx = compileRules(set, { preset: 'keep', toggles: { events: false } }, { standalone: false });
  const gb = Object.assign(Object.create(Object.getPrototypeOf(ctx.gb)), structuredClone(ctx.gb));
  gb.declareUnit('Host.village', 'Village');
  gb.declareUnit('Host.town', 'Market town');
  compileGlassBox(gb, 'host.gbx', HOST);
  return { ...ctx, gb };
}

function run() {
  forget();
  const ctx = hostedCtx();
  const st = createBastion(ctx, { seed: 'world', name: 'Hosted', toggles: { events: false } });
  const host = {
    places: ['host:village', 'host:town'],
    links: [['host:village', 'gate'], ['host:town', 'host:village']],
    units: [{ key: 'host:village', def: 'Host.village', place: 'host:village' }, { key: 'host:town', def: 'Host.town', place: 'host:town' }],
  };
  const A = (c) => apply(st, ctx, c);
  for (const f of ['village', 'field', 'field']) { const k = { base: 'grass', feature: f }; const s = aboveSpots(st.above, k)[0]; A({ op: 'lay', kind: k, q: s.q, r: s.r, rot: s.rots[0] }); }
  const vil = st.above.moves[0];
  A({ op: 'settings', toggles: { buildtime: false } });
  const ctx2 = hostedCtx();
  apply(st, ctx2, { op: 'build', type: 'market', at: `a:${vil.q},${vil.r}` });
  const m = Object.values(st.facilities).find((f) => f.type === 'market');
  apply(st, ctx2, { op: 'order', fid: m.id, order: 'sell' });
  apply(st, ctx2, { op: 'hire', fid: m.id, role: 'skilled' });
  apply(st, ctx2, { op: 'adjust', res: 'Bastion.Timber', delta: 200 });
  // The host steps its world and the bastion together, a day at a time.
  advance(st, ctx2, 60, { host });
  return st;
}

test('a bastion inside a host world: ports exchange maps, trade happens, all deterministic', () => {
  const a = run();
  const b = run();
  assert.equal(fingerprint(a), fingerprint(b), 'the same world, the same result');
  assert.ok(a.places.includes('host:village') && a.places.includes('host:town'));
  assert.ok(!a.places.some((k) => k.startsWith('w:')), 'no built-in surroundings with a host');
  assert.ok((a.maps['World.Renown']['host:village'] || 0) > 0, 'the bastion\'s renown spreads into the host\'s village');
  assert.ok((a.maps['World.Population']['a:0,0'] || 0) > 0, 'the host\'s people reach the gate');
  const sold = a.log.flatMap((e) => Object.entries(e.ledger['sell-timber'] || {})).filter(([r]) => r === 'Coin').reduce((s, [, v]) => s + v, 0);
  assert.ok(sold > 0, 'timber sold into the host\'s demand');
  assert.ok(a.stores['Bastion.Timber'] < 200);
});
