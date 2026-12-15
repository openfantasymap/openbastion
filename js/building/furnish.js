// Furnishing the rooms of one building by their use. Which pieces a use gets is data
// (data/furnishing.json); where they stand is worked out here from the room's shape, its walls,
// doors and stairs, the same way on every device (no randomness), so the 3D view and the tests
// agree. The model hints are OpenInn's (web/js/view.js, `parts`): `name:x:z:degrees:scale:y`.
import { cellsOf, storeyMap, enclosed } from '../blueprint.js';

// Copied from OpenInn (https://github.com/sirmmo/openinn, web/js/view.js, `parts`, GPL-3.0-or-later),
// with x, z and y in squares here: a model hint, `name` or `name:x:z:degrees:scale:y` parts
// separated by spaces, e.g. `table chair:0:-0.42:0 chair:0:0.42:180`.
export function parts(hint) {
  return (hint || '').split(/\s+/).filter(Boolean).map((t) => {
    const [name, x, z, deg, k, y] = t.split(':');
    return { name, x: +x || 0, z: +z || 0, y: +y || 0, rot: ((+deg || 0) * Math.PI) / 180, scale: +k || 1 };
  });
}

/** The furnishing set for a facility: its catalogue's `furnish`, else by words in its id or name, else generic. */
export function setFor(def, data) {
  const sets = data.sets;
  if (!def) return 'generic';
  if (def.furnish && sets[def.furnish]) return def.furnish;
  if (sets[def.id]) return def.id;
  const words = `${def.id || ''} ${def.name || ''}`.toLowerCase();
  let best = null;
  for (const [id, s] of Object.entries(sets)) {
    for (const m of s.match || []) if (words.includes(m) && (!best || m.length > best.len)) best = { id, len: m.length };
  }
  return best ? best.id : 'generic';
}

const SIDE = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };
// Facing away from a wall on that side (the models face +z at rotation 0).
const AWAY = { n: 0, s: Math.PI, e: -Math.PI / 2, w: Math.PI / 2 };

/**
 * Where a room's furniture stands: [{ hint, x, z, rot }] in squares (x, z: the square's centre),
 * from the set's `floor`, `corner`, `wall` and `centre` pieces. Squares by a door, under stairs and
 * where stairs come up stay clear; wall pieces stand every other square along the walls; centre
 * pieces in rows `gap` squares apart (a chapel's in rows either side of an aisle).
 */
export function placeFurniture(plan, room, set) {
  if (!set) return [];
  const cells = cellsOf(room);
  const map = storeyMap(plan, room.s, { future: false });
  const mine = (x, y) => map.get(`${x},${y}`) === room;
  const opening = (x, y, d) => {
    const e = d === 'e' || d === 's' ? { x, y, d } : d === 'w' ? { x: x - 1, y, d: 'e' } : { x, y: y - 1, d: 's' };
    return plan.open.find((o) => o.s === room.s && o.x === e.x && o.y === e.y && o.d === e.d) || null;
  };
  const clear = new Set();
  for (const st of plan.stairs) if ((st.s === room.s || st.s + 1 === room.s) && mine(st.x, st.y)) clear.add(`${st.x},${st.y}`);
  for (const [x, y] of cells) {
    for (const d of Object.keys(SIDE)) {
      const o = opening(x, y, d);
      if (o && o.t !== 'window') {
        clear.add(`${x},${y}`);
        // The square in front of the door, too.
        const [dx, dy] = SIDE[d];
        if (mine(x - dx, y - dy)) clear.add(`${x - dx},${y - dy}`);
      }
    }
  }
  const out = [];
  for (const hint of set.floor || []) out.push({ hint, x: 0, z: 0, rot: 0, floor: true, cells: cells.length });
  const { x0, y0 } = cells.reduce((b, [x, y]) => ({ x0: Math.min(b.x0, x), y0: Math.min(b.y0, y) }), { x0: Infinity, y0: Infinity });
  let wallN = 0; let cornerN = 0; let centreN = 0;
  const gap = Math.max(1, set.gap || 2);
  const yard = !enclosed(room);
  for (const [x, y] of cells) {
    if (clear.has(`${x},${y}`)) continue;
    // Walls: sides with no room of its own beyond them and no door (a window is still a wall).
    const walls = Object.keys(SIDE).filter((d) => !mine(x + SIDE[d][0], y + SIDE[d][1]) && !(opening(x, y, d) && opening(x, y, d).t !== 'window'));
    const corner = (walls.includes('n') || walls.includes('s')) && (walls.includes('e') || walls.includes('w'));
    const cx = x + 0.5;
    const cz = y + 0.5;
    if (corner && set.corner?.length) {
      out.push({ hint: set.corner[cornerN++ % set.corner.length], x: cx, z: cz, rot: AWAY[walls[0]] });
    } else if (walls.length && set.wall?.length) {
      if ((x + y) % 2 === 0) {
        const hint = set.wall[wallN++ % set.wall.length];
        // A window keeps tall pieces away: only the low ones stand under it.
        if (!opening(x, y, walls[0]) || !/bookcase|bunk|shelves|hearth|bars|weaponrack/.test(hint)) out.push({ hint, x: cx, z: cz, rot: AWAY[walls[0]], wall: walls[0] });
      }
    } else if (!walls.length && set.centre?.length) {
      const along = set.aisle ? (x - x0) % 2 === 1 || cells.length < 6 : (x - x0) % gap === 1 % gap && (y - y0) % gap === 1 % gap;
      if (set.aisle) {
        // Pews: every square off the aisle (the middle column) in each row.
        const xs = cells.filter(([, yy]) => yy === y).map(([xx]) => xx);
        const mid = (Math.min(...xs) + Math.max(...xs)) / 2;
        if (Math.abs(x - mid) >= 0.5 && (y - y0) % 2 === 1) out.push({ hint: set.centre[centreN++ % set.centre.length], x: cx, z: cz, rot: 0 });
      } else if (along) out.push({ hint: set.centre[centreN++ % set.centre.length], x: cx, z: cz, rot: 0 });
    }
  }
  void yard;
  return out;
}
