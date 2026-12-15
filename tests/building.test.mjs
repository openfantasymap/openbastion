// One building: a bastion whose site is a blueprint of rooms, storey by storey. The plan's
// geometry (areas, overlaps, doors on shared walls, stairs between storeys, nothing floating), the
// rooms' size check against the rules, giving rooms a use and enlarging them, furnishing by use,
// watabou's Dwellings plans in and out, saves, an online room, and determinism.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shippedSet, ctxFor, root } from './helpers.mjs';
import { compileRules } from '../js/package.js';
import { createBastion, apply, fingerprint, CommandError, areaOf, canBuild, roomFit, squaresNeeded, replay, defenseOf, gateOf } from '../js/engine.js';
import { rectCells, cellsToRects, shapeProblem, openingProblem, links, unreachable, roomAt, roomsFor, roomTakes, areaOfRoom } from '../js/blueprint.js';
import { buildGraph, forget } from '../js/places.js';
import { toSave, fromSave } from '../js/saves.js';
import { importDwellings, exportDwellings } from '../js/building/dwellings.js';
import { setFor, placeFurniture, parts } from '../js/building/furnish.js';
import { testSet } from './book-fixture.mjs';

const set = await shippedSet();
const C = ctxFor(set);
const FURNISH = JSON.parse(readFileSync(`${root}data/furnishing.json`, 'utf8'));

/** A one-building bastion of the shipped rules; the starting hall is room 1 (keep). */
export function house(opts = {}) {
  forget();
  const toggles = { events: false, ...(opts.toggles || {}) };
  const st = createBastion(compileRules(set, { preset: 'keep', toggles }), { seed: opts.seed || 'house', name: 'Household', preset: 'keep', toggles, site: 'building', characters: opts.characters });
  const A = (cmd) => apply(st, C(st), cmd);
  const room = (s, kind, rects, name = '') => { A({ op: 'plan', do: 'room', s, kind, rects, name }); return st.plan.next - 1; };
  return { st, A, room };
}
const hall = (st) => st.plan.rooms[1];
const throwsCode = (fn, code) => assert.throws(fn, (e) => e instanceof CommandError && e.code === code);

test('a one-building bastion: the site, the hall with the keep in it, its door, the graph of rooms', () => {
  const { st } = house();
  assert.equal(st.site, 'building');
  const keep = Object.values(st.facilities)[0];
  assert.equal(keep.type, 'keep');
  assert.deepEqual(keep.at, ['r:1']);
  assert.ok(areaOfRoom(hall(st)) >= squaresNeeded(C(st), C(st).cat.facilities.keep), 'the hall fits the keep');
  assert.equal(areaOf(st, keep), 1);
  assert.equal(st.plan.open.length, 1, 'a door out');
  const g = buildGraph(st);
  assert.deepEqual(g.keys, ['r:1', 'w:wilds', 'w:village', 'w:market']);
  assert.equal(g.gate, 'r:1');
  assert.ok(g.graph[g.index.get('w:village')].includes(g.index.get('r:1')), 'the village beyond the gate');
  assert.ok(g.graph[g.index.get('w:wilds')].includes(g.index.get('r:1')), 'the wilds touch its outer walls');
});

test('blueprint geometry: areas, L-shapes, overlaps refused, nothing floating, yards on the ground', () => {
  assert.equal(rectCells([[0, 0, 4, 3], [0, 3, 2, 2]]).length, 16, 'an L of 12 and 4 squares');
  assert.equal(rectCells([[0, 0, 4, 4], [2, 2, 4, 4]]).length, 28, 'merged rectangles count each square once');
  const cells = rectCells([[0, 0, 4, 3], [0, 3, 2, 2]]);
  assert.deepEqual(rectCells(cellsToRects(cells)), cells, 'cells back into rectangles');
  const { st, A, room } = house();
  const h = hall(st).rects[0];
  // Overlap with the hall, refused.
  throwsCode(() => A({ op: 'plan', do: 'room', s: 0, kind: 'room', rects: [[h[0] + 1, h[1] + 1, 3, 3]] }), 'overlap');
  assert.equal(Object.keys(st.plan.rooms).length, 1, 'nothing changed');
  // Parts that do not touch, refused; an L-shape, fine.
  throwsCode(() => A({ op: 'plan', do: 'room', s: 0, kind: 'room', rects: [[2, 2, 2, 2], [8, 8, 2, 2]] }), 'shape');
  const east = room(0, 'room', [[h[0] + h[2], h[1], 4, 3], [h[0] + h[2], h[1] + 3, 2, 2]], 'Workshop');
  assert.equal(areaOfRoom(st.plan.rooms[east]), 16);
  // An upper room over nothing: refused; over the hall: fine.
  throwsCode(() => A({ op: 'plan', do: 'room', s: 1, kind: 'room', rects: [[2, 2, 3, 3]] }), 'shape');
  assert.equal(shapeProblem(st.plan, { s: 1, kind: 'room', rects: [[2, 2, 3, 3]] }).code, 'float');
  const up = room(1, 'room', [[h[0], h[1], 3, 3]]);
  assert.ok(st.plan.rooms[up]);
  // A yard is open ground: not upstairs.
  throwsCode(() => A({ op: 'plan', do: 'room', s: 1, kind: 'yard', rects: [[h[0], h[1] + 3, 3, 1]] }), 'shape');
  // The hall carries the upper room: it cannot go (and it has the keep anyway); the workshop can.
  throwsCode(() => A({ op: 'plan', do: 'remove', id: 1 }), 'use');
  A({ op: 'plan', do: 'remove', id: east });
  assert.ok(!st.plan.rooms[east]);
});

test('doors on shared walls, windows outside, a gate in the outer wall, stairs between storeys', () => {
  const { st, A, room } = house();
  const [hx, hy, hw, hh] = hall(st).rects[0];
  const side = room(0, 'room', [[hx + hw, hy, 3, 3]], 'Side room');
  // A door on the wall the two rooms share.
  A({ op: 'plan', do: 'open', s: 0, x: hx + hw - 1, y: hy, d: 'e', t: 'door' });
  assert.deepEqual(links(st.plan).pairs, [[1, side]]);
  // A door in the middle of a room: refused. A window between two rooms: refused.
  throwsCode(() => A({ op: 'plan', do: 'open', s: 0, x: hx, y: hy, d: 'e', t: 'door' }), 'opening');
  throwsCode(() => A({ op: 'plan', do: 'open', s: 0, x: hx + hw - 1, y: hy + 1, d: 'e', t: 'window' }), 'opening');
  // A window on an outer wall, from either side of it ("w" of the room's west square).
  A({ op: 'plan', do: 'open', s: 0, x: hx, y: hy + 1, d: 'w', t: 'window' });
  assert.ok(st.plan.open.some((o) => o.t === 'window' && o.x === hx - 1 && o.d === 'e'), 'stored on its canonical edge');
  // A yard south of the hall with a gate to the outside: the gate's room is the way in.
  const yard = room(0, 'yard', [[hx - 2, hy + hh, hw + 4, 4]], 'Courtyard');
  A({ op: 'plan', do: 'open', s: 0, x: hx, y: hy + hh + 3, d: 's', t: 'gate' });
  const L = links(st.plan);
  assert.equal(L.entrance, yard, 'the gate leads in');
  assert.ok(L.pairs.some(([a, b]) => a === 1 && b === yard), 'the hall\'s door now opens on the yard');
  assert.equal(openingProblem(st.plan, { s: 0, x: hx, y: hy + 1, d: 'e', t: 'gate' }), 'inside');
  // Stairs: up into a room above, and down into a cellar.
  throwsCode(() => A({ op: 'plan', do: 'stairs', s: 0, x: hx + 1, y: hy + 1 }), 'stairs');
  const up = room(1, 'room', [[hx, hy, 4, 3]], 'Solar');
  A({ op: 'plan', do: 'stairs', s: 0, x: hx + 1, y: hy + 1 });
  const cellar = room(-1, 'room', [[hx, hy, 4, 4]], 'Cellar');
  A({ op: 'plan', do: 'stairs', s: -1, x: hx + 2, y: hy + 2 });
  const L2 = links(st.plan);
  assert.ok(L2.pairs.some(([a, b]) => a === 1 && b === up), 'the hall and the solar, by the stairs');
  assert.ok(L2.pairs.some(([a, b]) => a === 1 && b === cellar), 'the hall and the cellar');
  assert.deepEqual(unreachable(st.plan, L2.entrance), [], 'every room can be reached from the gate');
  // Taking the solar away takes its stairs with it.
  A({ op: 'plan', do: 'remove', id: up });
  assert.equal(st.plan.stairs.length, 1);
  const g = buildGraph(st);
  assert.ok(g.graph[g.index.get(`r:${cellar}`)].includes(g.index.get('r:1')));
});

test('the size check: a room must hold the facility\'s squares, refused or warned as the rules say', () => {
  const { st, A, room } = house({ toggles: { buildtime: false } });
  const [hx, hy, hw] = hall(st).rects[0];
  const small = room(0, 'room', [[hx + hw, hy, 4, 3]], 'Small room');
  const ctx = C(st);
  const lib = ctx.cat.facilities.library;
  assert.equal(squaresNeeded(ctx, lib), 16);
  const fit = roomFit(st, ctx, lib, st.plan.rooms[small]);
  assert.deepEqual([fit.ok, fit.need, fit.have], [false, 16, 12], 'needs 16 squares, this room has 12');
  const why = canBuild(st, ctx, 'library', `r:${small}`);
  assert.deepEqual([why.ok, why.why, why.need, why.have], [false, 'fit', 16, 12]);
  throwsCode(() => A({ op: 'build', type: 'library', at: `r:${small}` }), 'fit');
  // A facility that needs land round it is not built in one building; a cellar's only below.
  assert.equal(canBuild(st, ctx, 'farm', `r:${small}`).why, 'room');
  assert.equal(canBuild(st, ctx, 'lake', `r:${small}`).why, 'room');
  // The DM's choice: warn only. It is built, and the log says it is small.
  A({ op: 'settings', fit: 'warn' });
  const r = apply(st, C(st), { op: 'build', type: 'library', at: `r:${small}` });
  assert.deepEqual(r.lines[0].fit, { need: 16, have: 12 });
  A({ op: 'settings', fit: null });
  assert.equal(st.settings.fit, undefined, 'back to the rules\' own');
});

test('a room becomes a facility: built with the room, the room raised; enlarging grows the room', () => {
  const { st, A, room } = house();
  const [hx, hy, hw] = hall(st).rects[0];
  const forgeRoom = room(0, 'room', [[hx + hw, hy, 4, 3]], 'Smithy');
  A({ op: 'plan', do: 'open', s: 0, x: hx + hw - 1, y: hy + 1, d: 'e', t: 'door' });
  const coin = st.stores.Coin;
  A({ op: 'build', type: 'forge', at: `r:${forgeRoom}` });
  // (A refused command puts the state back as it was: look facilities up again after one.)
  const forgeOf = () => Object.values(st.facilities).find((f) => f.type === 'forge');
  let forge = forgeOf();
  const def = C(st).cat.facilities.forge;
  assert.equal(st.stores.Coin, coin - def.build.Coin - 12 * 2, 'the forge, and its room\'s 12 squares at 2 gp');
  assert.equal(forge.status, 'building');
  assert.equal(forge.view, 'above');
  assert.ok(st.plan.rooms[forgeRoom].built);
  // A built facility's room does not move or shrink.
  throwsCode(() => A({ op: 'plan', do: 'shape', id: forgeRoom, rects: [[hx + hw, hy, 3, 3]] }), 'use');
  forge = forgeOf();
  A({ op: 'advance', days: def.build.days });
  assert.equal(forge.status, 'ready');
  assert.equal(areaOf(st, forge), 1);
  // Enlarge: the room grows to 24 squares (two areas of 12): one more area of the forge's enlarging.
  const before = st.stores.Coin;
  A({ op: 'enlarge', fid: forge.id, rects: [[hx + hw, hy, 4, 6]] });
  assert.equal(st.stores.Coin, before - (def.enlarge || def.build).Coin - 12 * 2);
  assert.ok(forge.pending && st.plan.rooms[forgeRoom].grow, 'the new part is being built');
  assert.equal(areaOf(st, forge), 1, 'not bigger until it is done');
  // The squares it grows into are taken already.
  throwsCode(() => A({ op: 'plan', do: 'room', s: 0, kind: 'room', rects: [[hx + hw, hy + 4, 2, 2]] }), 'overlap');
  forge = forgeOf();
  A({ op: 'advance', days: forge.pending.left });
  assert.equal(forge.pending, null);
  assert.equal(areaOfRoom(st.plan.rooms[forgeRoom]), 24);
  assert.equal(areaOf(st, forge), 2);
  throwsCode(() => A({ op: 'enlarge', fid: forge.id, rects: [[hx + hw, hy, 4, 5]] }), 'shrink');
  forge = forgeOf();
  // A plain room raised with no facility: a passage.
  const passage = room(0, 'room', [[hx - 2, hy, 2, 4]], 'Passage');
  A({ op: 'raise', rid: passage });
  assert.ok(st.plan.rooms[passage].built);
});

test('a group\'s own sizes: a size\'s space in squares, and enlarging into the next size by growing the room', async () => {
  const { C: BC } = await testSet();
  forget();
  const st = createBastion(BC({ preset: 'standard' }), { seed: 'sys', name: 'Sized', preset: 'standard', site: 'building' });
  const A = (c) => apply(st, BC(st), c);
  const ctx = BC(st);
  const a = ctx.cat.facilities['test-facility-a'];
  assert.equal(squaresNeeded(ctx, a), 2, 'small: space 2 (squares)');
  A({ op: 'plan', do: 'room', s: 0, kind: 'room', rects: [[2, 2, 2, 1]] });
  const rid = st.plan.next - 1;
  A({ op: 'build', type: 'test-facility-a', at: `r:${rid}` });
  const f = Object.values(st.facilities).find((x) => x.type === 'test-facility-a');
  A({ op: 'advance', days: 7 });
  assert.equal(f.size, 'small');
  // Growing to 4 squares does not reach Big (5): the room grows, the size stays.
  A({ op: 'enlarge', fid: f.id, rects: [[2, 2, 2, 2]] });
  A({ op: 'advance', days: 7 });
  assert.equal(f.size, 'small');
  assert.equal(areaOfRoom(st.plan.rooms[rid]), 4);
  A({ op: 'enlarge', fid: f.id, rects: [[2, 2, 3, 2]] });
  A({ op: 'advance', days: 7 });
  assert.equal(f.size, 'big', '6 squares hold a Big facility');
  assert.deepEqual(roomsFor(a, ctx.sys), ['any'], 'a system\'s facilities stand in any room unless they say');
});

test('furnishing by use: the data names each set; the group\'s own facilities choose one by type or fall back', () => {
  assert.equal(setFor({ id: 'forge', furnish: 'forge' }, FURNISH), 'forge');
  assert.equal(setFor({ id: 'library' }, FURNISH), 'library');
  assert.equal(setFor({ id: 'test-x', name: 'Royal Smithy' }, FURNISH), 'forge', 'by a word in its name');
  assert.equal(setFor({ id: 'test-y', name: 'Hall of Whispers', furnish: 'chapel' }, FURNISH), 'chapel', 'its own choice wins');
  assert.equal(setFor({ id: 'test-z', name: 'Thing' }, FURNISH), 'generic');
  for (const [id, s] of Object.entries(FURNISH.sets)) {
    for (const hint of [...(s.wall || []), ...(s.corner || []), ...(s.centre || []), ...(s.floor || [])]) {
      for (const p of parts(hint)) assert.ok(p.name.startsWith('@') || FURNISH.models[p.name], `${id}: ${p.name} is a model`);
    }
  }
  for (const m of Object.values(FURNISH.models)) assert.ok(readFileSync(`${root}models/${m.file}`).length > 0, m.file);
  // Each use gets its own pieces, the same every time, and nothing stands in a doorway.
  const { st, A, room } = house();
  const [hx, hy, hw] = hall(st).rects[0];
  const rid = room(0, 'room', [[hx + hw, hy, 5, 4]], 'Forge');
  A({ op: 'plan', do: 'open', s: 0, x: hx + hw - 1, y: hy + 1, d: 'e', t: 'door' });
  const r = st.plan.rooms[rid];
  const forge = placeFurniture(st.plan, r, FURNISH.sets.forge);
  const library = placeFurniture(st.plan, r, FURNISH.sets.library);
  assert.ok(forge.some((x) => x.hint === 'anvil') && forge.some((x) => x.hint === '@hearth'), 'a forge has an anvil and a hearth');
  assert.ok(library.some((x) => x.hint.startsWith('bookcase')), 'a library has bookcases');
  assert.deepEqual(placeFurniture(st.plan, r, FURNISH.sets.forge), forge, 'deterministic');
  assert.ok(!forge.some((x) => !x.floor && Math.floor(x.x) === hx + hw && Math.floor(x.z) === hy + 1), 'the doorway stays clear');
  for (const x of forge.filter((y) => !y.floor)) assert.ok(roomAt(st.plan, 0, Math.floor(x.x), Math.floor(x.z)) === r, 'inside the room');
});

// An invented Dwellings export (not from the generator): a two-storey cottage with a cellar.
const COTTAGE = {
  floors: [
    { level: 0, rooms: [{ name: 'Hall', cells: [0, 1, 2, 3].flatMap((j) => [0, 1, 2, 3].map((i) => ({ i, j }))) }, { name: 'Kitchen', cells: [4, 5, 6].flatMap((j) => [0, 1, 2].map((i) => ({ i, j }))) }],
      doors: [{ edge: { cell: { i: 1, j: 3 }, dir: 'e' }, type: 'REGULAR' }, { edge: { cell: { i: 3, j: 1 }, dir: 's' }, type: 'REGULAR' }],
      windows: [{ cell: { i: 0, j: 5 }, dir: 'n' }], stairs: [{ cell: { i: 0, j: 0 }, dir: 'n', up: true }, { cell: { i: 2, j: 6 }, dir: 'n', up: false }] },
    { level: 1, rooms: [{ name: 'Bedroom', cells: [0, 1, 2, 3].flatMap((j) => [0, 1, 2].map((i) => ({ i, j }))) }], doors: [], windows: [{ cell: { i: 0, j: 1 }, dir: 'n' }], stairs: [{ cell: { i: 0, j: 0 }, dir: 'n', up: false }] },
    { level: -1, rooms: [{ name: 'Cellar', cells: [4, 5, 6].flatMap((j) => [0, 1, 2].map((i) => ({ i, j }))) }], doors: [], windows: [], stairs: [{ cell: { i: 2, j: 6 }, dir: 'n', up: true }] },
  ],
  exit: { cell: { i: 3, j: 1 }, dir: 's' },
};

test('Dwellings: an invented plan imported as a blueprint, and exported back the same', () => {
  const { plan, warnings } = importDwellings(COTTAGE);
  assert.deepEqual(warnings, []);
  assert.deepEqual(plan.rooms.map((r) => [r.s, r.name, rectCells(r.rects).length]), [[-1, 'Cellar', 9], [0, 'Hall', 16], [0, 'Kitchen', 9], [1, 'Bedroom', 12]]);
  assert.equal(plan.open.filter((o) => o.t === 'door').length, 2);
  assert.equal(plan.open.filter((o) => o.t === 'window').length, 2);
  assert.deepEqual(plan.stairs.map((s) => s.s).sort(), [-1, 0]);
  const { st, A } = house({ toggles: { buildtime: false } });
  A({ op: 'plan', do: 'import', plan });
  assert.equal(Object.keys(st.plan.rooms).length, 4);
  assert.equal(st.plan.stairs.length, 2);
  const keep = Object.values(st.facilities)[0];
  assert.equal(st.plan.rooms[Number(keep.at[0].slice(2))].name, 'Hall', 'the keep moved into the largest ground room');
  assert.deepEqual(unreachable(st.plan, links(st.plan).entrance), [], 'every room reached from the door');
  // Out and in again: the same plan.
  const doc = exportDwellings(st.plan);
  assert.equal(doc.floors.length, 3);
  assert.deepEqual(doc.exit.dir, 's');
  const back = importDwellings(JSON.parse(JSON.stringify(doc))).plan;
  const shape = (p) => p.rooms.map((r) => [r.s, r.name, rectCells(r.rects).map(String).join(';')]).sort();
  const norm = (p) => { const all = p.rooms.flatMap((r) => rectCells(r.rects)); const x0 = Math.min(...all.map((c) => c[0])); const y0 = Math.min(...all.map((c) => c[1])); return { rooms: p.rooms.map((r) => ({ ...r, rects: r.rects.map(([x, y, w, h]) => [x - x0, y - y0, w, h]) })), open: p.open.map((o) => [o.s, o.x - x0, o.y - y0, o.d, o.t].join()).sort(), stairs: p.stairs.map((s) => [s.s, s.x - x0, s.y - y0].join()).sort() }; };
  const a = norm({ rooms: Object.values(st.plan.rooms), open: st.plan.open, stairs: st.plan.stairs });
  const b = norm(back);
  assert.deepEqual(shape(b), shape(a));
  assert.deepEqual(b.open, a.open);
  assert.deepEqual(b.stairs, a.stairs);
  // Once something else is built, a plan is not imported over it.
  A({ op: 'build', type: 'kitchen', at: 'r:3' });
  throwsCode(() => A({ op: 'plan', do: 'import', plan }), 'built');
  assert.throws(() => importDwellings({ hello: 1 }), /not a Dwellings export/);
});

test('saves remember the site; an old save stays countryside; replaying gives the same building', () => {
  const { st, A, room } = house();
  room(0, 'yard', [[10, 10, 6, 5]], 'Bailey');
  A({ op: 'plan', do: 'style', style: 'timber' });
  A({ op: 'advance', days: 12 });
  const { state } = fromSave(JSON.parse(JSON.stringify(toSave(st))));
  assert.equal(state.site, 'building');
  assert.equal(fingerprint(state), fingerprint(st));
  const old = fromSave(JSON.parse(readFileSync(`${root}tests/fixtures/old-save.bastion.json`, 'utf8')).save).state;
  assert.ok(!('site' in old), 'an old save: countryside');
  // The same commands from the same first state: the same fingerprint.
  forget();
  const first = createBastion(compileRules(set, { preset: 'keep', toggles: { events: false } }), { seed: 'house', name: 'Household', preset: 'keep', toggles: { events: false }, site: 'building' });
  const again = replay(C, first, st.history);
  assert.equal(fingerprint(again), fingerprint(st));
  // Players may not restyle the whole building.
  const p = house({ characters: [{ id: 'c1', name: 'Kara' }] });
  throwsCode(() => p.A({ op: 'plan', do: 'style', style: 'elven', by: 'c1' }), 'dm');
});

test('raids and turns in one building: defence counts its rooms, damage shows on the facilities', () => {
  const { st, A, room } = house({ toggles: { events: true, buildtime: false }, seed: 'raided' });
  const [hx, hy, hw] = hall(st).rects[0];
  const g = room(0, 'room', [[hx + hw, hy, 3, 2]], 'Guardroom');
  A({ op: 'plan', do: 'open', s: 0, x: hx + hw - 1, y: hy, d: 'e', t: 'door' });
  A({ op: 'build', type: 'guardroom', at: `r:${g}` });
  const d = defenseOf(st, C(st));
  assert.ok(d.parts.some((p) => p.type === 'guardroom'), 'the guardroom defends');
  assert.ok(!d.parts.some((p) => p.what === 'land'), 'no land round one building');
  A({ op: 'raid', id: C(st).script.attacks[C(st).script.attacks.length - 1].id });
  A({ op: 'advance', days: 30 });
  assert.equal(gateOf(st), 'r:1');
  assert.ok(st.log.length >= 3);
});

test('the sheet: a black-and-white plan of each storey, rooms named, doors and stairs, the facility table', async () => {
  const { setLang } = await import('../js/i18n.js');
  const { sheetHTML } = await import('../js/sheet.js');
  setLang('en');
  const { st, A, room } = house({ toggles: { buildtime: false } });
  const [hx, hy, hw] = hall(st).rects[0];
  const lib = room(0, 'room', [[hx + hw, hy, 4, 4]], 'Book room');
  A({ op: 'plan', do: 'open', s: 0, x: hx + hw - 1, y: hy + 1, d: 'e', t: 'door' });
  A({ op: 'plan', do: 'open', s: 0, x: hx + hw + 3, y: hy + 1, d: 'e', t: 'window' });
  room(1, 'room', [[hx, hy, 4, 3]], 'Solar');
  A({ op: 'plan', do: 'stairs', s: 0, x: hx + 1, y: hy + 1 });
  room(-1, 'room', [[hx, hy, 3, 3]], 'Cellar');
  A({ op: 'build', type: 'library', at: `r:${lib}` });
  const html = sheetHTML(st, C(st));
  assert.equal((html.match(/<svg /g) || []).length, 3, 'cellar, ground and first floor');
  for (const w of ['Cellar', 'Ground floor', 'First floor', '>Keep', '>Library', '>Solar', '▲ up', '▼ down', 'One building', 'Book room, ground floor']) assert.ok(html.includes(w), w);
  assert.ok(html.includes('<path d="M'), 'a door\'s swing');
  assert.ok(!/(fill|stroke)="#(?!fff|eee|000|555|bbb)[0-9a-f]{3,6}"/i.test(html), 'only black, white and greys');
  setLang('it');
  assert.ok(sheetHTML(st, C(st)).includes('Pianterreno'));
  setLang('en');
});

test('an online room in one building: a DM and a player draw and build, the same fingerprint everywhere', async () => {
  const { Party, MockHub } = await import('../js/party.js');
  const hub = new MockHub();
  const { st: dmState } = house({ characters: [{ id: 'c1', name: 'Kara' }] });
  const boxes = {};
  const seat = async (name, role, character) => {
    const rt = hub.client(name);
    const box = { state: role === 'dm' ? dmState : null };
    box.party = new Party({ rt, role, character, name, pace: 0, getState: () => box.state, load: (s) => { box.state = structuredClone(s); }, ctxFor: C, approve: () => false, onNotice: () => {} });
    box.rt = rt;
    boxes[name] = box;
    return box;
  };
  const settle = () => new Promise((r) => setTimeout(r, 400));
  const dm = await seat('dm', 'dm', null);
  const w = await dm.rt.join('');
  await dm.party.open();
  const kara = await seat('kara', 'player', 'c1');
  await kara.rt.join(w.room);
  kara.party.hello();
  await settle();
  const [hx, hy, hw] = dm.state.plan.rooms[1].rects[0];
  assert.deepEqual(await kara.party.request({ op: 'plan', do: 'room', s: 0, kind: 'room', rects: [[hx + hw, hy, 4, 3]], name: 'Kara\'s forge' }), { ok: true });
  await settle();
  const rid = dm.state.plan.next - 1;
  await kara.party.request({ op: 'plan', do: 'open', s: 0, x: hx + hw - 1, y: hy, d: 'e', t: 'door' });
  await kara.party.request({ op: 'build', type: 'forge', at: `r:${rid}` });
  await dm.party.request({ op: 'plan', do: 'style', style: 'dwarven' });
  await dm.party.request({ op: 'advance', days: 14 });
  await settle();
  assert.equal(kara.state.plan.style, 'dwarven');
  assert.equal(Object.values(kara.state.facilities).find((f) => f.type === 'forge')?.owner, 'c1');
  assert.equal(fingerprint(kara.state), fingerprint(dm.state), 'the same building on both');
  for (const b of Object.values(boxes)) b.party.close?.();
});

test('one building inside a host world: the gate and the outer rooms are its ports, deterministically', async () => {
  const { compile } = await import('../js/glassbox/glassbox.js');
  const { advance } = await import('../js/engine.js');
  const run = () => {
    forget();
    const base = compileRules(set, { preset: 'keep', toggles: { events: false } }, { standalone: false });
    const gb = Object.assign(Object.create(Object.getPrototypeOf(base.gb)), structuredClone(base.gb));
    gb.declareUnit('Host.village', 'Village');
    compile(gb, 'host.gbx', 'unitRule host-village\n    appliesTo Host.village\n    map World.Population out 4\nend\n');
    const ctx = { ...base, gb };
    const st = createBastion(ctx, { seed: 'hosted', name: 'Hosted hall', toggles: { events: false }, site: 'building' });
    const host = { places: ['host:village'], links: [['host:village', 'gate'], ['host:village', 'boundary']], units: [{ key: 'host:village', def: 'Host.village', place: 'host:village' }] };
    advance(st, ctx, 20, { host });
    return st;
  };
  const a = run();
  assert.equal(fingerprint(a), fingerprint(run()));
  assert.ok(a.places.includes('host:village') && a.places.includes('r:1') && !a.places.some((k) => k.startsWith('w:')));
  assert.ok((a.maps['World.Population']['r:1'] || 0) > 0, 'the host\'s people reach the hall');
});

test('the rules editor writes the one-building fields: a facility\'s furnishing and room, squares per space, the size rule', async () => {
  const { testModel } = await import('./book-fixture.mjs');
  const { toPackage, fromPackage } = await import('../js/book.js');
  const m = testModel();
  m.settings.space_squares = 4;
  m.settings.room_fit = 'warn';
  m.facilities[0].furnish = 'library';
  m.facilities[1].rooms = 'tower';
  const { C: BC } = await testSet(m);
  const ctx = BC({ preset: 'standard' });
  assert.equal(ctx.sys.space_squares, 4);
  assert.equal(ctx.sys.room_fit, 'warn');
  assert.equal(squaresNeeded(ctx, ctx.cat.facilities['test-facility-a']), 8, 'small: 2 units of space, 4 squares each');
  assert.equal(setFor(ctx.cat.facilities['test-facility-a'], FURNISH), 'library');
  assert.deepEqual(roomsFor(ctx.cat.facilities['test-facility-b'], ctx.sys), ['tower']);
  assert.ok(roomTakes(['tower'], { kind: 'tower', s: 0 }) && !roomTakes(['tower'], { kind: 'room', s: 0 }));
  const back = fromPackage(toPackage(m).files);
  assert.equal(back.settings.space_squares, 4);
  assert.equal(back.facilities[0].furnish, 'library');
  assert.equal(back.facilities[1].rooms, 'tower');
});

test('stairs stack in a stair tower: a flight up from each storey', () => {
  const { st, A, room } = house();
  for (const s of [0, 1, 2]) room(s, 'tower', [[10, 10, 3, 3]]);
  room(3, 'tower', [[10, 10, 3, 3]]);
  for (const s of [0, 1, 2]) A({ op: 'plan', do: 'stairs', s, x: 11, y: 11 });
  assert.deepEqual(st.plan.stairs.map((x) => x.s), [0, 1, 2]);
  const ids = links(st.plan).pairs.length;
  assert.equal(ids, 3, 'four tower storeys joined by three flights');
});
