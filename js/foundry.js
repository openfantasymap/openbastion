// One storey of a one-building bastion as a Foundry VTT scene description (js/ofm-scene.js):
// walls on every side of a room that meets another room or the outside, doors and gates where
// the blueprint opens them, windows as windows (seen through, not walked through), arches left
// open, light at hearths, candles, torches and lamps, furniture as props, rooms named in notes.
// Pure: no DOM, no three.js. One grid space is one square of the blueprint: 5 feet.
//
// Only the scene: what a party does in the bastion at a Foundry table is Tabula's (js/tabula*).

import { roomList, cellsOf, storeyMap, enclosed, STOREYS } from './blueprint.js';
import { setFor, placeFurniture, parts } from './building/furnish.js';
import { SCENE_FORMAT, mergeWalls, r3 } from './ofm-scene.js';

// The menu's "Export to Foundry" (false hides it; so does ?foundry=off).
export const FOUNDRY_EXPORT = true;
export const MARGIN = 2; // ground around the building, in squares

// Light sources, in metres (a torch: bright to 20 ft, dim to 40 ft).
export const LIGHTS = {
  hearth: { bright_m: 4.5, dim_m: 9, color: '#ff8a30', kind: 'fire' },
  torch: { bright_m: 6, dim_m: 12, color: '#ff9b40', kind: 'torch' },
  candle: { bright_m: 1.5, dim_m: 3, color: '#ffc870', kind: 'candle' },
  lamp: { bright_m: 3, dim_m: 6, color: '#ffd08a', kind: 'lantern' },
  crystal: { bright_m: 3, dim_m: 6, color: '#8fd0ff', kind: 'crystal' },
};

const FLOOR = { stone: 'stone', dwarven: 'stone', timber: 'wood', elven: 'wood', desert: 'sand' };

// What a furnishing model is in the scene.
export function itemKind(name) {
  const n = String(name).toLowerCase();
  if (n === '@hearth' || n.includes('campfire')) return { light: 'hearth', prop: 'hearth' };
  if (n.includes('torch')) return { light: 'torch' };
  if (n.includes('candle')) return { light: 'candle' };
  if (n.includes('crystal')) return { light: 'crystal', prop: 'ore' };
  const props = [
    ['bed', 'bed'], ['bunk', 'bed'], ['pallet', 'bed'], ['bookcase', 'crate'], ['shelf', 'crate'], ['shelves', 'crate'],
    ['table', 'table'], ['bench', 'table'], ['keg', 'barrel'], ['barrel', 'barrel'], ['crate', 'crate'], ['boxes', 'crate'],
    ['sacks', 'crate'], ['chest', 'chest'], ['trunk', 'chest'], ['coins', 'treasure'], ['gold', 'treasure'], ['pillar', 'pillar'],
    ['anvil', 'machine'], ['grindstone', 'machine'], ['workbench', 'machine'], ['altar', 'altar'], ['coffin', 'chest'],
    ['weaponrack', 'crate'], ['target', 'table'], ['rubble', 'rubble'], ['rocks', 'rubble'], ['@well', 'well'], ['@pool', 'well'],
    ['@stall', 'table'], ['@bars', 'timber'], ['@hay', 'crate'],
  ];
  for (const [k, v] of props) if (n.includes(k)) return { prop: v };
  return null;
}

/** The storeys a blueprint has rooms on, lowest first. */
export const exportableStoreys = (plan) => STOREYS.filter((s) => roomList(plan).some((r) => r.s === s && r.built !== false));

/** The building's extent over every storey (one frame for all its scenes), in squares. */
export function buildingBounds(plan) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of roomList(plan)) for (const [x, y] of cellsOf(r)) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1);
  }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
}

/**
 * The scene description of one storey.
 * @param state       the bastion's state (state.plan, state.facilities)
 * @param opts        { storey = 0, ctx (rules: facility names and furnishing sets), furnishing
 *                    (data/furnishing.json), nameOf(room, facility) → name, storeyName(s), title, link }
 */
export function toFoundryScene(state, { storey = 0, ctx = null, furnishing = null, nameOf = null, storeyName = null, title = null, link = null } = {}) {
  const plan = state?.plan;
  if (!plan || !roomList(plan).length) throw new Error('There is no building to export.');
  // What stands: rooms raised (built, or being built), not those only drawn on the plan.
  const standing = (r) => r.built !== false;
  const rooms = roomList(plan).filter((r) => r.s === storey && standing(r));
  if (!rooms.length) throw new Error('Nothing is built on that storey.');
  const b = buildingBounds(plan);
  const ox = b.x0 - MARGIN;
  const oy = b.y0 - MARGIN;
  const map = new Map([...storeyMap(plan, storey, { future: false })].filter(([, r]) => standing(r)));
  const open = new Map(plan.open.filter((o) => o.s === storey).map((o) => [`${o.x},${o.y},${o.d}`, o]));
  const facOf = new Map();
  for (const f of Object.values(state.facilities || {})) if (String(f.at?.[0]).startsWith('r:')) facOf.set(Number(f.at[0].slice(2)), f);

  const walls = [];
  const floors = [];
  const lights = [];
  const props = [];
  const notes = [];
  const style0 = plan.style || 'stone';
  for (const r of rooms) {
    const cells = cellsOf(r);
    const role = r.kind === 'yard' ? 'yard' : FLOOR[r.style || style0] || 'stone';
    for (const [x, y] of cells) floors.push({ role, poly: [[x - ox, y - oy], [x + 1 - ox, y - oy], [x + 1 - ox, y + 1 - oy], [x - ox, y + 1 - oy]] });
    // Walls: each side of a cell whose neighbour is not this room, once (a shared wall from the
    // room with the lower id, an outer one always). Two yards side by side have no wall.
    for (const [x, y] of cells) {
      for (const [dx, dy, d, ex, ey] of [[1, 0, 'e', x, y], [0, 1, 's', x, y], [-1, 0, 'e', x - 1, y], [0, -1, 's', x, y - 1]]) {
        const n = map.get(`${x + dx},${y + dy}`);
        if (n === r) continue;
        if (n && n.id < r.id) continue;
        if (r.kind === 'yard' && n?.kind === 'yard') continue;
        const c = d === 'e' ? [ex + 1 - ox, ey - oy, ex + 1 - ox, ey + 1 - oy] : [ex - ox, ey + 1 - oy, ex + 1 - ox, ey + 1 - oy];
        const o = open.get(`${ex},${ey},${d}`);
        if (!o) walls.push({ c, kind: 'wall' });
        else if (o.t === 'door' || o.t === 'gate') walls.push({ c, kind: 'door' });
        else if (o.t === 'window') walls.push({ c, kind: 'window' });
        // an arch: open
      }
    }
    // Furniture, as the 3D view places it (js/building/view.js).
    const f = facOf.get(r.id);
    const def = f && ctx?.cat?.facilities ? ctx.cat.facilities[f.type] : null;
    let lit = false;
    if (furnishing?.sets && f?.status !== 'building') {
      let setId = def ? setFor(def, furnishing) : r.name ? setFor({ id: '', name: r.name }, furnishing) : null;
      if (!def && setId === 'generic') setId = null;
      const set = setId ? furnishing.sets[setId] : null;
      for (const it of set ? placeFurniture(plan, r, set) : []) {
        for (const p of parts(it.hint)) {
          const c = Math.cos(it.rot), sn = Math.sin(it.rot);
          const x = it.x + p.x * c + p.z * sn - ox;
          const y = it.z - p.x * sn + p.z * c - oy;
          const k = itemKind(p.name);
          if (!k) continue;
          if (k.light) { lights.push({ x: r3(x), y: r3(y), ...LIGHTS[k.light] }); lit = true; }
          if (k.prop) props.push({ x: r3(x), y: r3(y), w: 0.8, h: k.prop === 'table' || k.prop === 'bed' ? 0.5 : 0.8, rot: Math.round(-((it.rot + p.rot) * 180) / Math.PI), kind: k.prop });
        }
      }
    }
    const cx = cells.reduce((a, c) => a + c[0] + 0.5, 0) / cells.length - ox;
    const cy = cells.reduce((a, c) => a + c[1] + 0.5, 0) / cells.length - oy;
    // An enclosed room with no light of its own gets a lamp; yards are lit by the sky.
    if (enclosed(r) && !lit) lights.push({ x: r3(cx), y: r3(cy), ...LIGHTS.lamp });
    const name = nameOf ? nameOf(r, f) : (r.name || (def ? def.name?.en ?? def.name : ''));
    if (name) notes.push({ x: r3(cx), y: r3(cy), text: String(name) });
  }
  // Stairs: up from this storey, or arriving from the one below.
  for (const st of plan.stairs) {
    if (st.s !== storey && st.s + 1 !== storey) continue;
    props.push({ x: st.x + 0.5 - ox, y: st.y + 0.5 - oy, w: 0.9, h: 0.9, rot: 0, kind: 'stairs' });
    notes.push({ x: st.x + 0.5 - ox, y: st.y + 0.5 - oy, text: st.s === storey ? 'Stairs up' : 'Stairs down' });
  }

  const cols = b.x1 - b.x0 + 2 * MARGIN;
  const rows = b.y1 - b.y0 + 2 * MARGIN;
  const sName = storeyName ? storeyName(storey) : String(storey);
  return {
    format: SCENE_FORMAT,
    source: 'openbastion',
    title: title ? `${title} · ${sName}` : sName,
    ref: `storey ${storey}`,
    link,
    grid: { type: 'square', distance: 5, units: 'ft' },
    size: [cols, rows],
    origin: [ox, oy], // the blueprint square at the scene's (0, 0)
    storey,
    ground: storey < 0 ? 'rock' : 'grass',
    floors,
    lines: [],
    walls: mergeWalls(walls),
    lights,
    props,
    notes,
  };
}
