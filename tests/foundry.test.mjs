// Export to Foundry: one storey of a one-building bastion as a scene description (js/foundry.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shippedSet, ctxFor, root } from './helpers.mjs';
import { compileRules } from '../js/package.js';
import { createBastion, apply } from '../js/engine.js';
import { forget } from '../js/places.js';
import { toFoundryScene, exportableStoreys, buildingBounds, itemKind, MARGIN } from '../js/foundry.js';
import { sceneCode, readSceneCode } from '../js/ofm-scene.js';

const set = await shippedSet();
const C = ctxFor(set);
const FURNISH = JSON.parse(readFileSync(`${root}data/furnishing.json`, 'utf8'));

function house() {
  forget();
  const toggles = { events: false, buildtime: false };
  const st = createBastion(compileRules(set, { preset: 'keep', toggles }), { seed: 'foundry', name: 'Household', preset: 'keep', toggles, site: 'building' });
  const A = (cmd) => apply(st, C(st), cmd);
  const room = (s, kind, rects, name = '') => { A({ op: 'plan', do: 'room', s, kind, rects, name }); return st.plan.next - 1; };
  const [hx, hy, hw, hh] = st.plan.rooms[1].rects[0];
  const smithy = room(0, 'room', [[hx + hw, hy, 4, 3]], 'Smithy');
  A({ op: 'plan', do: 'open', s: 0, x: hx + hw - 1, y: hy + 1, d: 'e', t: 'door' });
  A({ op: 'plan', do: 'open', s: 0, x: hx, y: hy + 1, d: 'w', t: 'window' });
  room(0, 'yard', [[hx - 2, hy + hh, hw + 4, 4]], 'Courtyard');
  A({ op: 'plan', do: 'open', s: 0, x: hx, y: hy + hh + 3, d: 's', t: 'gate' });
  room(1, 'room', [[hx, hy, 4, 3]], 'Solar');
  A({ op: 'plan', do: 'stairs', s: 0, x: hx + 1, y: hy + 1 });
  A({ op: 'build', type: 'forge', at: `r:${smithy}` });
  for (const r of Object.values(st.plan.rooms)) if (!r.built) A({ op: 'raise', rid: r.id });
  return { st, hx, hy, hw, hh };
}

const has = (walls, kind, c) => walls.some((w) => w.kind === kind && ((w.c[0] === c[0] && w.c[1] === c[1] && w.c[2] === c[2] && w.c[3] === c[3]) || (w.c[0] === c[2] && w.c[1] === c[3] && w.c[2] === c[0] && w.c[3] === c[1])));
const on = (walls, kind, x1, y1, x2, y2) => walls.some((w) => w.kind === kind && (x1 === x2
  ? w.c[0] === x1 && w.c[2] === x1 && Math.min(w.c[1], w.c[3]) <= Math.min(y1, y2) && Math.max(w.c[1], w.c[3]) >= Math.max(y1, y2)
  : w.c[1] === y1 && w.c[3] === y1 && Math.min(w.c[0], w.c[2]) <= Math.min(x1, x2) && Math.max(w.c[0], w.c[2]) >= Math.max(x1, x2)));

test('the ground floor: walls, a door between rooms, a window, a gate in the yard wall', () => {
  const { st, hx, hy, hw, hh } = house();
  const d = toFoundryScene(st, { storey: 0, ctx: C(st), furnishing: FURNISH, title: 'Household', storeyName: () => 'Ground floor' });
  assert.equal(d.format, 'ofm-scene/1');
  assert.equal(d.source, 'openbastion');
  assert.equal(d.title, 'Household · Ground floor');
  assert.deepEqual(d.grid, { type: 'square', distance: 5, units: 'ft' });
  const b = buildingBounds(st.plan);
  assert.deepEqual(d.origin, [b.x0 - MARGIN, b.y0 - MARGIN]);
  const [ox, oy] = d.origin;
  // the door on the hall's east side, between it and the smithy
  const ex = hx + hw - ox;
  assert.ok(has(d.walls, 'door', [ex, hy + 1 - oy, ex, hy + 2 - oy]));
  // the window on the hall's west side
  assert.ok(has(d.walls, 'window', [hx - ox, hy + 1 - oy, hx - ox, hy + 2 - oy]));
  // the gate: a door in the yard's south wall
  assert.ok(has(d.walls, 'door', [hx - ox, hy + hh + 4 - oy, hx + 1 - ox, hy + hh + 4 - oy]));
  // the hall's north wall, whole
  assert.ok(on(d.walls, 'wall', hx - ox, hy - oy, hx + hw - ox, hy - oy));
  assert.ok(d.floors.some((f) => f.role === 'yard'));
  assert.ok(d.notes.some((n) => n.text === 'Smithy') && d.notes.some((n) => n.text === 'Stairs up'));
  assert.ok(d.lights.length >= 2, 'the rooms are lit');
  for (const w of d.walls) assert.ok(w.c.every((v) => v >= 0 && v <= Math.max(...d.size)));
});

test('the storeys to export, and the first floor in the same frame', () => {
  const { st } = house();
  assert.deepEqual(exportableStoreys(st.plan), [0, 1]);
  const g = toFoundryScene(st, { storey: 0 });
  const f = toFoundryScene(st, { storey: 1 });
  assert.deepEqual(f.size, g.size, 'every storey in one frame, so they stack');
  assert.ok(f.notes.some((n) => n.text === 'Stairs down'));
  assert.equal(f.ground, 'grass');
  assert.throws(() => toFoundryScene(st, { storey: 3 }), /Nothing is built/);
  // a room only drawn on the plan does not stand yet
  st.plan.rooms[Object.keys(st.plan.rooms).find((k) => st.plan.rooms[k].s === 1)].built = false;
  assert.deepEqual(exportableStoreys(st.plan), [0]);
});

test('furniture becomes props and lights', () => {
  assert.equal(itemKind('@hearth').light, 'hearth');
  assert.equal(itemKind('candles').light, 'candle');
  assert.equal(itemKind('table_long').prop, 'table');
  const { st } = house();
  const d = toFoundryScene(st, { storey: 0, ctx: C(st), furnishing: FURNISH });
  assert.ok(d.props.length > 0);
});

test('the share code goes there and back', async () => {
  const { st } = house();
  const d = toFoundryScene(st, { storey: 0, ctx: C(st), furnishing: FURNISH });
  const back = await readSceneCode(await sceneCode(d));
  assert.deepEqual(back, JSON.parse(JSON.stringify(d)));
});
