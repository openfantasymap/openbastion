// Ported from OpenInn (https://github.com/sirmmo/openinn, crates/openinn/src/dwellings.rs,
// GPL-3.0-or-later): the reading and writing of the JSON that watabou's Dwellings generator exports
// (https://watabou.itch.io/dwellings, "Export as JSON"; "You can use plans created by the generator
// as you like"; attribution appreciated: Dwellings is by watabou, part of Procgen Arcana). OpenInn's
// Rust works on an inn's grid of cells; this JavaScript works on OpenBastion's blueprint
// (js/blueprint.js), whose rooms are rectangles: the parts kept from OpenInn are the format, turning
// the house so its way out faces the front, the floors as storeys, a room per Dwellings room, its
// doors and doorways, and stairs as flights between storeys.
//
//   { "floors": [ { "level": 0,
//                   "rooms":   [ { "name": "Kitchen", "cells": [ {"i": 2, "j": 5}, ... ] } ],
//                   "doors":   [ { "edge": { "cell": {"i": 2, "j": 5}, "dir": "n" }, "type": "REGULAR" } ],
//                   "windows": [ { "cell": {...}, "dir": "e" } ],
//                   "stairs":  [ { "cell": {...}, "dir": "s", "up": true } ] } ],
//     "exit": { "cell": {...}, "dir": "s" } }
//
// `i` is the row (north is i - 1), `j` the column; an edge is the side `dir` of `cell`. Floors are
// levels 0 (the ground floor) and up, and -1 for a basement. Doors are REGULAR (a door) or DOORWAY
// (an opening: an arch here).
import { cellsToRects, connected, roomList, cellsOf, storeyMap, edgeOf, enclosed, STOREYS, GRID } from '../blueprint.js';

const SIDES = ['n', 'e', 's', 'w'];
const cw = (d) => SIDES[(SIDES.indexOf(d) + 1) % 4];
const DELTA = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };

function int(v, k) {
  const n = v?.[k];
  if (!Number.isInteger(n)) throw new Error(`\`${k}\` is missing or not a whole number`);
  return n;
}
const ij = (c) => [int(c, 'j'), int(c, 'i')];

/**
 * A Dwellings document as a blueprint for `plan`-import: the house is turned so its way out
 * faces south (the front, towards the camera) and set in the middle of the grid; each floor is a
 * storey (from the cellar to the third floor; others are left out); each room a room (its cells
 * cut into rectangles), named as Dwellings named it; doors are doors, doorways arches, windows
 * windows; each flight of stairs joins its floor to the next. Upper rooms stand only over walled
 * rooms: what would float is left out. Returns { plan, warnings } or throws an Error.
 */
export function importDwellings(doc) {
  const floors = doc?.floors;
  if (!Array.isArray(floors)) throw new Error('This is not a Dwellings export: there are no floors.');
  const warnings = [];
  const exit = doc.exit;
  if (!exit?.cell || !SIDES.includes(exit.dir)) throw new Error('This Dwellings export has no exit.');
  // Turn so the exit faces south: a quarter turn clockwise (y down) is (x, y) -> (-y, x).
  let turns = 0;
  for (let d = exit.dir; d !== 's'; d = cw(d)) turns++;
  const turn = ([x, y]) => { for (let i = 0; i < turns; i++) [x, y] = [-y, x]; return [x, y]; };
  const turnSide = (d) => { for (let i = 0; i < turns; i++) d = cw(d); return d; };

  // Every cell, turned, to find the house's extent.
  const all = [];
  for (const f of floors) for (const r of f.rooms || []) for (const c of r.cells || []) all.push(turn(ij(c)));
  if (!all.length) throw new Error('This Dwellings export has no rooms.');
  const minX = Math.min(...all.map((c) => c[0])); const maxX = Math.max(...all.map((c) => c[0]));
  const minY = Math.min(...all.map((c) => c[1])); const maxY = Math.max(...all.map((c) => c[1]));
  if (maxX - minX + 1 > GRID - 2 || maxY - minY + 1 > GRID - 2) throw new Error(`The house is larger than the plan (${GRID - 2} squares a side).`);
  const ox = Math.floor((GRID - (maxX - minX + 1)) / 2) - minX;
  const oy = Math.floor((GRID - (maxY - minY + 1)) / 2) - minY;
  const place = (c) => { const [x, y] = turn(ij(c)); return [x + ox, y + oy]; };

  const rooms = [];
  const open = [];
  const stairs = [];
  let dropped = 0;
  const byLevel = [...floors].sort((a, b) => (a.level ?? 0) - (b.level ?? 0));
  for (const f of byLevel) {
    const s = Number.isInteger(f.level) ? f.level : 0;
    if (!STOREYS.includes(s)) { dropped++; continue; }
    const taken = new Set(rooms.filter((r) => r.s === s).flatMap((r) => r.cells.map(([x, y]) => `${x},${y}`)));
    for (const r of f.rooms || []) {
      const cells = [];
      for (const c of r.cells || []) {
        const [x, y] = place(c);
        const k = `${x},${y}`;
        if (taken.has(k)) continue;
        taken.add(k);
        cells.push([x, y]);
      }
      if (cells.length) rooms.push({ s, name: String(r.name || '').slice(0, 40), cells });
    }
    const add = (cell, dir, t) => {
      const [x, y] = place(cell);
      const e = edgeOf(x, y, turnSide(dir));
      if (e) open.push({ s, ...e, t });
    };
    for (const d of f.doors || []) if (d?.edge?.cell && SIDES.includes(d.edge.dir)) add(d.edge.cell, d.edge.dir, d.type === 'DOORWAY' ? 'arch' : 'door');
    for (const w of f.windows || []) if (w?.cell && SIDES.includes(w.dir)) add(w.cell, w.dir, 'window');
    for (const st of f.stairs || []) {
      if (!st?.cell) continue;
      const [x, y] = place(st.cell);
      const flight = { s: st.up === false ? s - 1 : s, x, y };
      if (!stairs.some((o) => o.s === flight.s && o.x === x && o.y === y)) stairs.push(flight);
    }
  }
  if (dropped) warnings.push(`${dropped} floor(s) beyond the cellar and three upper floors were left out`);
  // The way out: a door on the ground floor.
  {
    const [x, y] = place(exit.cell);
    const e = edgeOf(x, y, turnSide(exit.dir));
    if (e && !open.some((o) => o.s === 0 && o.x === e.x && o.y === e.y && o.d === e.d)) open.push({ s: 0, ...e, t: 'door' });
  }
  // Upper rooms stand on walled rooms: keep what has a floor under it, storey by storey upwards.
  const out = [];
  for (const s of [...STOREYS].sort((a, b) => a - b)) {
    const below = new Set(out.filter((r) => r.s === s - 1).flatMap((r) => r.cells.map(([x, y]) => `${x},${y}`)));
    for (const r of rooms.filter((x) => x.s === s)) {
      let cells = s >= 1 ? r.cells.filter(([x, y]) => below.has(`${x},${y}`)) : r.cells;
      if (cells.length < r.cells.length) warnings.push(`${r.cells.length - cells.length} square(s) of “${r.name || 'a room'}” had nothing below and were left out`);
      cells = largestPart(cells);
      if (cells.length < 2) continue;
      out.push({ ...r, cells });
    }
  }
  const plan = {
    rooms: out.map((r, i) => ({ id: i + 1, s: r.s, kind: 'room', name: r.name, rects: cellsToRects(r.cells) })),
    open,
    stairs,
  };
  return { plan, warnings };
}

function largestPart(cells) {
  if (connected(cells)) return cells;
  const set = new Set(cells.map(([x, y]) => `${x},${y}`));
  const seen = new Set();
  let best = [];
  for (const c of cells) {
    const k = `${c[0]},${c[1]}`;
    if (seen.has(k)) continue;
    const part = [];
    const q = [c];
    seen.add(k);
    while (q.length) {
      const [x, y] = q.shift();
      part.push([x, y]);
      for (const [dx, dy] of Object.values(DELTA)) {
        const n = `${x + dx},${y + dy}`;
        if (set.has(n) && !seen.has(n)) { seen.add(n); q.push([x + dx, y + dy]); }
      }
    }
    if (part.length > best.length) best = part;
  }
  return best;
}

/**
 * A blueprint as a Dwellings document. `nameOf(room)` names each room (its own name, its
 * facility's, else its kind); yards are written as rooms too (Dwellings has no open courts).
 * Doors and gates are REGULAR, arches DOORWAY; each floor lists the flights that leave it.
 */
export function exportDwellings(plan, nameOf = (r) => r.name || r.kind) {
  const cell = (x, y) => ({ i: y, j: x });
  const floors = [];
  let exit = null;
  for (const s of STOREYS) {
    const rooms = roomList(plan).filter((r) => r.s === s);
    if (!rooms.length) continue;
    const m = storeyMap(plan, s, { future: false });
    const doors = [];
    const windows = [];
    for (const o of plan.open.filter((x) => x.s === s)) {
      const a = m.get(`${o.x},${o.y}`);
      const [bx, by] = o.d === 'e' ? [o.x + 1, o.y] : [o.x, o.y + 1];
      const b = m.get(`${bx},${by}`);
      // The side as seen from the room that has it (from inside, for a way out).
      const from = a ? { c: cell(o.x, o.y), dir: o.d } : { c: cell(bx, by), dir: o.d === 'e' ? 'w' : 'n' };
      if (o.t === 'window') { windows.push({ cell: from.c, dir: from.dir }); continue; }
      doors.push({ edge: { cell: from.c, dir: from.dir }, type: o.t === 'arch' ? 'DOORWAY' : 'REGULAR' });
      if (s === 0 && (!a || !b) && (!exit || o.t === 'gate')) exit = { cell: from.c, dir: from.dir };
    }
    const st = [];
    for (const x of plan.stairs) {
      if (x.s === s) st.push({ cell: cell(x.x, x.y), dir: 'n', up: true });
      if (x.s + 1 === s) st.push({ cell: cell(x.x, x.y), dir: 'n', up: false });
    }
    floors.push({
      level: s,
      rooms: rooms.map((r) => ({ name: nameOf(r), cells: cellsOf(r).map(([x, y]) => cell(x, y)) })),
      doors,
      windows,
      stairs: st,
    });
  }
  if (!exit) {
    // No way out drawn: the first ground-floor wall that faces outside.
    const m = storeyMap(plan, 0, { future: false });
    outer: for (const r of roomList(plan).filter((x) => x.s === 0 && enclosed(x))) {
      for (const [x, y] of cellsOf(r)) for (const d of SIDES) if (!m.get(`${x + DELTA[d][0]},${y + DELTA[d][1]}`)) { exit = { cell: cell(x, y), dir: d }; break outer; }
    }
  }
  return { floors, exit: exit || { cell: cell(0, 0), dir: 's' } };
}
