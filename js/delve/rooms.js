// Copied from OpenDelve (https://github.com/sirmmo/opendelve, js/rooms.js, GPL-3.0-or-later) at 8874658, unchanged but for this line.
// The furnished rooms added after the first five: how the kitchen, the feasting hall, the
// barracks, the forge, the prison, the vault, the chapel, the underground lake, the crystal
// grotto, the mine and the chasm are dressed when finished. Pure and deterministic, like
// js/ruins.js, so the tests can check that everything stands on the floor, out of the doorways
// and clear of everything else.
//
// Every item is { m, x, z, ry, s } plus its footprint: model, position in world units from the
// piece's centre in its own unturned frame (x east, z south), turn about the vertical, size
// (world units per model unit) and either a radius `r` or half sizes `hx`, `hz` (before turning),
// in world units. `off` is where the model's footprint sits from its own origin (world units,
// before turning), when it isn't centred on it. `y` lifts it (what hangs on a wall); `flat` items lie on the floor or float on
// the water, and may be walked over; `wall` items hang against a wall and may touch it.

import { PIECES } from './pieces.js';
import { prng } from './ruins.js';

export const CELL = 2;
const TAU = Math.PI * 2;
const Q = Math.PI / 2;

// World units per model unit, by pack: Kenney's Mini Dungeon and Graveyard Kit props (as the
// view draws them), KayKit (its models are about 2.4 times Kenney's), the Nature Kit, the
// Survival Kit (small) and the Tower Defense Kit's crystals (smaller).
const P = 1.35;
const K = 0.42 * 1.35;
const NAT = 1.9;
const SV = 4.0;
const CR = 1.0;

// What the view must load for these rooms, by folder (models/<folder>/<name>.glb or .gltf).
export const ROOM_MODELS = {
  kaykit: ['table_long_decorated_A', 'table_long_tablecloth_decorated_A', 'table_medium_decorated_A',
    'table_small_decorated_A', 'bench', 'bed_A_stacked', 'keg_decorated', 'barrel_small_stack', 'barrel_large',
    'shelves_decorated', 'crates_stacked', 'chest', 'chest_large', 'trunk_large_A', 'sword_shield', 'bucket_pickaxes',
    'pickaxe', 'torch_lit', 'plate_stack', 'bottle_A_green', 'stool', 'pennant_red', 'pennant_blue',
    'pennant_triple', 'pennant_shield'],
  survival: ['workbench-anvil', 'workbench', 'campfire-pit', 'barrel-open', 'bucket'],
  crystal: ['detail-crystal'],
  train: ['track-single', 'train-carriage-dirt'],
};

// Parts of the dungeon kit's gates used on their own: the iron bars of the barred gate, and the
// door (with its barred window) of the door gate: the prison's cell fronts. { name: [model, part] }
export const PARTS = { 'dungeon/bars': ['dungeon/gate-metal-bars', 'gate'], 'dungeon/cell-door': ['dungeon/gate-door-window', 'door'] };

// Where a treasure room's hoard goes in each of these rooms (same shape as view.js's HOARD).
export const ROOM_HOARD = {
  kitchen: { chest: [1.7, 1.0, 0], coins: [[0.7, 1.7], [2.6, 1.9], [1.0, 0.1]], key: [1.3, -0.2], ore: [0.3, 0.9] },
  feast: { chest: [0, 0, 0], coins: [[-0.75, 0.35], [0.8, -0.3], [0.15, 0.65]], key: [-0.45, -0.55], ore: [0.75, 0.45] },
  barracks: { chest: [-1.3, 1.55, Math.PI], coins: [[-2.25, 1.2], [-0.35, 1.25], [-1.25, 0.7]], key: [-0.6, 1.95], ore: [-2.1, 1.95] },
  forge: { chest: [0, 0.15, 0], coins: [[-0.75, -0.35], [0.75, 0.5], [0.2, -0.7]], key: [-0.55, 0.75], ore: [0.65, -0.6] },
  prison: { chest: [0, 0.75, Math.PI], coins: [[-0.7, 0.4], [0.75, 0.3], [0.1, 0.05]], key: [-0.5, 1.05], ore: [0.6, 1.1] },
  vault: { chest: [0, -0.45, 0], coins: [[-0.75, 0.0], [0.8, 0.05], [0.1, 0.45]], key: [-0.5, -1.0], ore: [0.6, -1.05] },
  chapel: { chest: [2.45, 0, -Q], coins: [[2.4, -0.8], [2.35, 0.8], [1.95, 0.25]], key: [2.85, -0.75], ore: [2.85, 0.75] },
  lake: { chest: [3.1, -3.0, -Math.PI * 0.75], coins: [[2.4, -3.6], [3.7, -2.3], [2.6, -2.5]], key: [1.9, -3.3], ore: [3.6, -1.7] },
  grotto: { chest: [-0.1, 0.45, Math.PI * 0.75], coins: [[-0.55, -0.3], [0.85, -0.5], [-0.65, 1.05]], key: [0.55, 0.15], ore: [0.2, -0.6] },
  mine: { chest: [-1.9, -1.55, 0], coins: [[-2.8, -1.2], [-1.2, -1.0], [-3.6, -1.3]], key: [-1.4, -0.6], ore: [-3.0, -1.7] },
  chasm: { chest: [-3.1, -1.7, 0], coins: [[-2.4, -1.3], [-3.6, -2.0], [-2.5, -2.1]], key: [-2.0, -1.1], ore: [-4.0, -1.35] },
};

// The lake's water, in cells of the piece (unturned): its pool. One Page Dungeon maps take it.
export const POOL = { lake: { cells: [[1, 1], [2, 1], [3, 1], [1, 2], [2, 2], [3, 2], [1, 3], [2, 3], [3, 3]], half: 2.3, round: 1.7 } };

// Columns of a room (in cells from its centre, unturned): the feasting hall's.
export const ROOM_COLUMNS = { feast: [[-2.65, -1.1], [2.65, -1.1], [-2.65, 1.1], [2.65, 1.1]] };

// Where a home's residents stand (piece frame, unturned), as view.js's RESIDENTS.
export const ROOM_RESIDENTS = { prison: [[-0.6, -0.2]] };

function adder(list) {
  return (m, x, z, ry, s, foot, extra = {}) => list.push({ m, x, z, ry, s, ...(typeof foot === 'number' ? { r: foot } : foot), ...extra });
}

const kitchen = (R, a, cave) => {
  // The hearth against the west wall, a larder of shelves against the notch, the table in
  // the crook of the L, barrels and a keg along the south and east.
  a('survival/campfire-pit', -3.75, -2.2, R() * TAU, SV, 0.56);
  a('pot', -3.85, -0.75, R() * TAU, P, 0.3);
  a('kaykit/shelves_decorated', 0.2, -2.2, -Q, K, { hx: 0.6, hz: 0.25 }, { wall: true, off: [0, 0.28] });
  a('kaykit/table_medium_decorated_A', -2.0, 2.0, R() < 0.5 ? 0 : Q, K, { hx: 0.57, hz: 0.57 });
  a('kaykit/stool', -2.0, 0.95, R() * TAU, K, 0.22);
  a('kaykit/stool', -0.95, 2.1, R() * TAU, K, 0.22);
  a('kaykit/keg_decorated', 2.6, 3.6, Math.PI, K, { hx: 1.0, hz: 0.57 });
  a('kaykit/barrel_large', 2.3, 0.25, R() * TAU, K, 0.52);
  a('kaykit/crates_stacked', -3.7, 3.55, R() < 0.5 ? 0 : Q, K, 0.62);
  a('kaykit/plate_stack', -3.9, 1.05, R() * TAU, K, 0.29);
  if (cave) a('stones', -3.65, -3.6, R() * TAU, P * 0.8, 0.35);
  else a('kaykit/bottle_A_green', -3.7, -3.6, R() * TAU, K, 0.11);
};

// The feasting hall: four long tables with benches either side, pennants on the long walls,
// columns and barrels at the ends.
const feast = (R, a) => {
  const pennants = ['pennant_red', 'pennant_blue', 'pennant_shield', 'pennant_triple'];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cloth = R() < 0.5;
      a(`kaykit/${cloth ? 'table_long_tablecloth_decorated_A' : 'table_long_decorated_A'}`, sx * 3.2, sz * 2.1, Q, K, { hx: 0.59, hz: 1.14 });
      for (const bx of [-0.55, 0.55]) {
        a('kaykit/bench', sx * 3.2 + bx, sz * 1.15, 0, K, { hx: 0.5, hz: 0.22 });
        a('kaykit/bench', sx * 3.2 + bx, sz * 3.05, 0, K, { hx: 0.5, hz: 0.22 });
      }
      a('column', sx * 5.3, sz * 2.2, 0, P, 0.34);
      a('kaykit/barrel_large', sx * 5.1, sz * 3.75, R() * TAU, K, 0.52);
    }
  }
  [[-3.2, -4.2, 0], [3.2, -4.2, 0], [-3.2, 4.2, Math.PI], [3.2, 4.2, Math.PI]].forEach(([x, z, ry], i) => {
    const m = pennants[(i + Math.floor(R() * 4)) % 4];
    a(`kaykit/${m}`, x, z, ry, K, { hx: m === 'pennant_triple' ? 1.05 : 0.45, hz: 0.12 }, { wall: true, off: [0, 0.3] });
  });
};

// The barracks: bunks against the long walls, heads to the wall, a weapons rack, a chest, a
// table, barrels and a torch by the doors.
const barracks = (R, a, cave, treasure) => {
  for (const x of [-3.8, -1.3, 3.8]) a('kaykit/bed_A_stacked', x, -1.45, 0, K, { hx: 0.6, hz: 0.92 });
  for (const x of [-3.8, 3.8]) a('kaykit/bed_A_stacked', x, 1.45, Math.PI, K, { hx: 0.6, hz: 0.92 });
  a('kaykit/sword_shield', 1.3, -2.25, 0, K, { hx: 0.64, hz: 0.12 }, { y: 0.75, wall: true });
  a('weapon-spear', 0.55, -2.05, 0, P, 0.14);
  a('weapon-spear', 2.05, -2.05, 0, P, 0.14);
  a('kaykit/table_medium_decorated_A', 1.3, 1.55, 0, K, { hx: 0.57, hz: 0.57 });
  a('kaykit/stool', 0.35, 1.2, R() * TAU, K, 0.22);
  a('kaykit/stool', 2.25, 1.2, R() * TAU, K, 0.22);
  if (!treasure) a('kaykit/trunk_large_A', -1.3, 1.75, Math.PI, K, { hx: 0.43, hz: 0.37 });
  a('kaykit/chest', -5.3, -1.75, 0, K, 0.5);
  a('kaykit/barrel_large', 5.3, 1.75, R() * TAU, K, 0.52);
  a(cave ? 'stones' : 'kaykit/torch_lit', -5.4, 1.85, R() * TAU, cave ? P * 0.7 : K * 1.4, 0.3, cave ? {} : { y: 0.25 });
  a('shield-round', 5.4, -1.85, -Math.PI * 0.75, P, 0.3);
};

// The forge: an anvil, the furnace, a quenching barrel and a workbench in the four corners.
const forge = (R, a) => {
  a('survival/campfire-pit', -1.7, -1.7, R() * TAU, SV * 0.9, 0.52);
  a('survival/workbench-anvil', 1.65, -1.65, -Math.PI * 0.75, SV, 0.62);
  a('survival/barrel-open', 1.75, 1.75, R() * TAU, SV, 0.5);
  a('survival/workbench', -1.7, 1.7, Math.PI * 0.75, SV, 0.62);
};

// The prison: two cells either side of the way through, each closed by iron bars and a door
// with a barred window (the dungeon kit's), a gaoler's table in the north alcove.
const prison = (R, a) => {
  for (const sz of [-1, 1]) {
    for (const sx of [-1, 1]) {
      a('dungeon/cell-door', sx * 1.95, sz * 1.12, sz < 0 ? 0 : Math.PI, 0.55, { hx: 0.83, hz: 0.22 }, { fence: true });
      a('dungeon/bars', sx * 3.55, sz * 1.12, 0, 0.55, { hx: 0.8, hz: 0.08 }, { fence: true });
      a('treasure/bed_floor', sx * 3.4, sz * 1.85, Q, K, { hx: 0.33, hz: 0.83 });
      const roll = R();
      if (roll < 0.4) a('survival/bucket', sx * 1.85, sz * 1.95, R() * TAU, SV, 0.3);
      else if (roll < 0.7) a('ruins/Skull', sx * 1.9, sz * 1.9, R() * TAU, 0.55 * 0.8, 0.16);
      else a('graveyard/candle', sx * 1.85, sz * 2.0, R() * TAU, P, 0.12);
    }
  }
  a('kaykit/table_small_decorated_A', 0, -1.08, 0, K, { hx: 0.3, hz: 0.3 });
  a('kaykit/stool', 0, -0.45, R() * TAU, K, 0.22);
};

// The vault: chests, crates and a trunk round the walls, coins spilt on the floor.
const vault = (R, a, cave, treasure) => {
  a('kaykit/chest_large', 0, -1.85, 0, K, { hx: 0.63, hz: 0.5 });
  a('kaykit/crates_stacked', -1.75, -1.55, R() < 0.5 ? 0 : Q, K, 0.62);
  a('kaykit/chest', 1.7, -1.4, -Math.PI / 4, K, 0.5);
  a('kaykit/trunk_large_A', -1.85, 0.7, Q, K, { hx: 0.43, hz: 0.37 });
  a('kaykit/barrel_small_stack', 1.85, 0.7, Q, K, { hx: 0.53, hz: 0.29 });
  if (!treasure) {
    a('treasure/coin_stack_small', -0.6, -0.4, R() * TAU, K, 0.17);
    a('treasure/coin_stack_medium', 0.7, -0.2, R() * TAU, K, 0.17);
    a('treasure/coin_stack_small', 0.1, 0.45, R() * TAU, K, 0.17);
  }
};

// The chapel: an altar under a cross at the east end, candles either side, two rows of pews
// facing it.
const chapel = (R, a) => {
  a('graveyard/altar-wood', 3.55, 0, Q, P, { hx: 0.71, hz: 0.45 });
  a('graveyard/cross', 4.25, 0, -Q, P * 1.6, { hx: 0.72, hz: 0.2 }, { wall: true });
  a('graveyard/candle-multiple', 3.7, -1.45, R() * TAU, P * 1.4, 0.3);
  a('graveyard/candle-multiple', 3.7, 1.45, R() * TAU, P * 1.4, 0.3);
  for (const x of [-0.3, 1.3]) for (const sz of [-1, 1]) a('graveyard/bench', x, sz * 1.05, Q, P, { hx: 0.55, hz: 0.31 });
  a('kaykit/pennant_shield', 0.5, -2.15, 0, K, { hx: 0.64, hz: 0.12 }, { wall: true, off: [0, 0.3] });
  a('graveyard/candle-multiple', -3.85, -1.5, R() * TAU, P * 1.2, 0.26);
};

// The underground lake: lily pads on the pool (the water itself is part of the room), rocks on
// the shore, a lantern.
const lake = (R, a) => {
  for (const [x, z] of [[0.9, -0.7], [-1.2, 0.9], [1.4, 1.3], [-0.3, -1.6]]) a('nature/lily_large', x, z, R() * TAU, NAT * 1.2, 0.3, { flat: true, y: 0.18 });
  a('nature/stone_largeA', -2.85, -2.8, R() * TAU, NAT * 0.6, 0.42);
  a('nature/stone_largeA', 2.85, 2.85, R() * TAU, NAT * 0.55, 0.4);
  a('nature/stone_largeA', 3.55, -3.5, R() * TAU, NAT * 0.45, 0.33);
  a('nature/campfire_stones', -3.35, 3.35, R() * TAU, NAT * 1.2, 0.48);
  a('nature/log_stack', -3.6, 1.6, Q, NAT * 0.9, { hx: 0.36, hz: 0.62 });
};

// The crystal grotto: a great cluster in the far corner, smaller ones along the walls.
const grotto = (R, a) => {
  const c = (x, z, s) => a('crystal/detail-crystal', x, z, R() * TAU, CR * s, 0.125 * s);
  c(1.0, 1.0, 3.2);
  c(0.3, 1.45, 2.0);
  c(1.5, 0.3, 2.2);
  c(-0.9, 1.7, 2.2);
  c(-1.45, 1.35, 1.3);
  c(1.7, -0.9, 2.4);
  c(1.3, -1.7, 1.4);
  c(-1.75, -1.75, 1.8);
};

// The mine: rails down the middle with a cart full of ore, timber props against the walls,
// picks, crates and gold ore.
const mine = (R, a) => {
  for (let i = -2; i <= 2; i++) a('train/track-single', i * CELL, 0, Q, CELL, { hx: 0.7, hz: 1.0 }, { flat: true });
  a('train/train-carriage-dirt', R() < 0.5 ? 3.1 : -4.2, 0, Q, 0.55, { hx: 0.34, hz: 0.75 });
  for (const x of [-2.8, 2.6]) {
    a('wood-support', x, -2.15, 0, P, { hx: 0.73, hz: 0.17 }, { wall: true });
    a('wood-support', x, 2.15, 0, P, { hx: 0.73, hz: 0.17 }, { wall: true });
  }
  a('kaykit/bucket_pickaxes', -4.6, 1.75, R() * TAU, K, 0.42);
  a('kaykit/pickaxe', 4.6, 1.6, R() * TAU, K, 0.46, { y: 0.15 });
  a('treasure/rocks_gold', 1.0, 1.85, R() * TAU, K * 0.8, 0.4);
  a('treasure/rocks_gold', 4.6, -1.7, R() * TAU, K * 0.7, 0.36);
  a('kaykit/crates_stacked', -5.3, -1.6, 0, K, 0.6);
  a('kaykit/torch_lit', 5.2, -1.75, 0, K * 1.4, 0.2, { y: 0.25 });
};

// The chasm: rocks on its lips, torches at the ends of the bridge (which is part of the room),
// a pile of logs and a skull.
const chasm = (R, a) => {
  a('nature/stone_largeA', -1.7, -1.75, R() * TAU, NAT * 0.55, 0.42);
  a('nature/stone_largeA', 1.7, 1.75, R() * TAU, NAT * 0.5, 0.38);
  a('kaykit/torch_lit', -1.6, 1.15, 0, K * 1.4, 0.2, { y: 0.25 });
  a('kaykit/torch_lit', 1.6, -1.15, 0, K * 1.4, 0.2, { y: 0.25 });
  a('nature/log_stack', 3.3, 1.55, Q, NAT, { hx: 0.4, hz: 0.68 });
  a('nature/stone_largeA', 3.6, -1.6, R() * TAU, NAT * 0.45, 0.33);
  a('ruins/Skull', -3.2, 1.6, R() * TAU, 0.55 * 0.8, 0.15);
};

const DRESS = { kitchen, feast, barracks, forge, prison, vault, chapel, lake, grotto, mine, chasm };
export const ROOM_KINDS = Object.keys(DRESS);
export const isDressed = (kind) => !!DRESS[PIECES[kind]?.room];

// A finished room's furniture (empty for any other piece, and for these before they are finished).
export function roomDressing(p) {
  const room = PIECES[p.kind]?.room;
  const out = [];
  if (p.done && DRESS[room]) DRESS[room](prng((p.v || 0) * 7907 + 3), adder(out), p.style === 'cave', !!p.treasure);
  return out;
}
