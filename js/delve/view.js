// Copied from OpenDelve (https://github.com/sirmmo/opendelve, js/view.js, GPL-3.0-or-later) at 8874658, unchanged but for this line and the ../vendor/ imports (../../vendor/ here).
// The 3D dungeon: loads the Kenney models, keeps one group per laid piece in step with the
// game state, frames joined doorways with arches, furnishes finished rooms, draws the ghost
// piece and the doorways it can go, and turns screen points into grid cells.

import * as THREE from 'three';
import { loadGLTF } from '../loadmodel.js';
import { loadWithRetry } from '../retry.js';
import { clone as cloneSkinned } from '../../vendor/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from '../../vendor/jsm/utils/BufferGeometryUtils.js';
import { PIECES } from './pieces.js';
import { layout, shapeOf, pieceDoors, pieceAt, depths, DX, DY, key } from './rules.js';
import { DOOR } from './opd.js';
import { ruinDressing, isAncient, RUIN_MODELS, ANCIENT_HOARD } from './ruins.js';
import { roomDressing, isDressed, ROOM_MODELS, ROOM_HOARD, ROOM_RESIDENTS, POOL, PARTS } from './rooms.js';

export const CELL = 2; // world units per grid cell (models are 4 units per cell)
const MODEL_SCALE = CELL / 4;
const PROP_SCALE = 1.35;
const TAU = Math.PI * 2;

const KIT = ['corridor', 'corridor-corner', 'corridor-junction', 'corridor-intersection', 'corridor-end',
  'room-small', 'room-small-variation', 'room-corner', 'room-wide', 'room-wide-variation', 'room-large',
  'room-large-variation', 'gate', 'gate-metal-bars', 'stairs'];
// The kits' templates: what the built rooms are made of (see buildRoom).
const TEMPLATES = ['floor', 'floor-detail', 'floor-detail-a', 'wall', 'wall-detail-a', 'corner', 'wall-corner'];
const PROPS = ['pennant', 'barrel', 'chair', 'character-human', 'character-orc', 'column', 'pot',
  'rocks', 'stones', 'table', 'trap', 'weapon-spear', 'weapon-sword', 'shield-round',
  'shield-rectangle', 'wood-support', 'key', 'stairs'];
// Treasure from the KayKit Dungeon Pack (glTF sharing one texture), in models/treasure/.
const TREASURE = ['chest_gold', 'chest_large_gold', 'chest_mimic', 'coin_stack_small', 'coin_stack_medium',
  'coin_stack_large', 'rocks_gold', 'key_gold', 'keg', 'bed_floor'];
// The monsters and their homes: Kenney's Graveyard Kit (its own colormap) and Nature Kit
// (plain colours), in models/graveyard/ and models/nature/.
const GRAVEYARD = ['character-skeleton', 'character-zombie', 'character-ghost', 'character-vampire', 'coffin',
  'coffin-old', 'gravestone-debris', 'gravestone-broken', 'candle-multiple', 'altar-stone', 'lantern-candle', 'grave',
  'character-keeper', 'bench', 'altar-wood', 'cross', 'candle'];
const NATURE = ['mushroom_redGroup', 'mushroom_tanGroup', 'mushroom_redTall', 'mushroom_tanTall', 'campfire_stones', 'log',
  'bridge_wood', 'lily_large', 'stone_largeA', 'log_stack'];
// The Nature Kit's materials say they are metal, which turns them dark and olive without an
// environment to reflect: they are drawn as the plain colours they are. Its stone is a pale sky
// grey: in the caves it is repainted as their rock, and the bridge's planks as Kenney's wood.
const NATURE_REPAINT = {
  bridge_wood: { stone: '#e7a272', wood: '#e9a072', woodBark: '#b06a45' },
  stone_largeA: { stone: '#c48f74' },
  campfire_stones: { stone: '#b9a39a' },
};
// Each monster's figure (the orc is Mini Dungeon's, with the props).
export const MOB_MODEL = {
  skeleton: 'graveyard/character-skeleton', zombie: 'graveyard/character-zombie', ghost: 'graveyard/character-ghost',
  vampire: 'graveyard/character-vampire', orc: 'character-orc', gaoler: 'graveyard/character-keeper',
};
const NATURE_SCALE = 1.9 / 1.35; // the Nature Kit is drawn smaller than the dungeon props
const GIANT = NATURE_SCALE * 2.6;
const KAYKIT = 0.42; // KayKit pieces are about 2.4 times the size of Kenney's props.
// The ruins pack is dark and olive; repaint its materials in the Kenney kits' pastel palette
// (lavender stone, warm wood, bright books) and let the candle flames glow.
const RUIN_COLORS = {
  Main: '#a09ab8', Highlights: '#bcb6cf', Stone: '#b7b1c9', Wood: '#9a6338', DarkWood: '#6b4127',
  Pages: '#eadfb6', Book: '#b54a3e', Book2: '#5e9445', Book3: '#7a55a8', Book4: '#4469a8',
  Pot_Main: '#c27f45', Pot_Detail: '#a2462f', Bone: '#ece2c8', Candle: '#efe3bb', Light: '#ffb24a',
};
// KayKit's palette is darker and greyer than Kenney's. Its models share one texture of colour
// swatches (8 x 4 tiles of 128 x 256): its greys and blacks are repainted lavender, as Kenney's
// stone and iron, and its browns as Kenney's warm wood; cloth, gold, food and glass keep theirs.
const KAYKIT_REPAINT = {
  lavender: [[0, 0], [1, 0], [5, 0], [7, 0], [2, 1], [3, 0]],
  wood: [[2, 0], [4, 0]],
};
const WATER = { shallow: 0x8fd6ee, deep: 0x4fa9d9 };

function prng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

// Centre of a piece in world space.
export function pieceCenter(kind, rot, x, y) {
  const L = layout(kind, rot);
  return new THREE.Vector3((x + L.w / 2) * CELL, 0, (y + L.h / 2) * CELL);
}

export function centerOf(p) {
  const L = shapeOf(p);
  return new THREE.Vector3((p.x + L.w / 2) * CELL, 0, (p.y + L.h / 2) * CELL);
}

// Imported ruins are drawn from their cells: old stone floor, walls wherever the floor ends.
const RUIN_WALL = { h: 1.7, t: 0.32 };
const ruinFloorGeo = new THREE.BoxGeometry(CELL, 0.1, CELL);
const ruinWallGeo = new THREE.BoxGeometry(CELL + RUIN_WALL.t, RUIN_WALL.h, RUIN_WALL.t);
const ruinFloorMat = new THREE.MeshStandardMaterial({ color: 0x9c7a63, roughness: 1 });
const ruinFloorAlt = new THREE.MeshStandardMaterial({ color: 0x92715b, roughness: 1 });
const ruinWallMat = new THREE.MeshStandardMaterial({ color: 0x7f7898, roughness: 0.95 });

// ---------- furniture ----------
// Positions are in the piece's own unturned frame, in world units from its centre.

function furniture(p, style, R) {
  const room = PIECES[p.kind].room;
  const out = [];
  const add = (m, x, z, ry = 0, s = 1) => out.push({ m, x, z, ry, s });
  const jitter = () => (R() - 0.5) * 0.3;
  switch (room) {
    case 'storeroom':
      add('barrel', -1.7 + jitter(), -1.7 + jitter());
      add('barrel', -1.15, -1.85, R() * TAU);
      add('pot', 1.75, -1.6, R() * TAU);
      add(R() < 0.5 ? 'barrel' : 'pot', 1.7, 1.7, R() * TAU);
      add('pot', -1.75, 1.6, R() * TAU);
      if (style === 'cave') add('stones', 0.9, 1.4, R() * TAU);
      break;
    case 'guardroom':
      add('table', 0.6, 0.6, Math.PI / 4);
      add('chair', 1.4, 0.2, -Math.PI / 2);
      add('chair', 0.2, 1.5, Math.PI);
      add('weapon-spear', 1.9, -0.8);
      add('weapon-sword', -0.6, 1.9, 0.3);
      break;
    case 'armoury':
      for (let i = 0; i < 4; i++) add(i % 2 ? 'shield-round' : 'shield-rectangle', -3 + i * 2, -1.95, 0);
      add('weapon-spear', -3.6, 1.6);
      add('weapon-spear', -3.2, 1.75);
      add('weapon-sword', 3.4, 1.6, 0.4);
      add('barrel', 3.8, -1.7);
      break;
    case 'crypt':
      for (const x of [-2.4, 0, 2.4]) {
        add('column', x, -1.4);
        add('column', x, 1.4);
      }
      add('pot', -3.7, 0.2, R() * TAU);
      add(style === 'cave' ? 'rocks' : 'stones', 3.6, -0.3, R() * TAU, 0.8);
      add('trap', 1.2, 0, 0, 0.8);
      break;
    case 'hall':
      add('table', 0, 0, 0, 1.2);
      add('chair', -0.9, 0, Math.PI / 2);
      add('chair', 0.9, 0, -Math.PI / 2);
      add('chair', 0, 0.8, Math.PI);
      for (const [x, z] of [[-2.9, -2.9], [2.9, -2.9], [-2.9, 2.9], [2.9, 2.9]]) add('column', x, z);
      add('pennant', -1.6, -3.7);
      add('pennant', 1.6, -3.7);
      add(style === 'cave' ? 'character-orc' : 'character-human', 1.6, 1.8, Math.PI * 0.85);
      break;
  }
  // Ancient rooms give up their finds (their ruins stand from the moment they are laid).
  if (isAncient(p.kind)) out.push(...toProps(ruinDressing(p).finds));
  if (isDressed(p.kind)) out.push(...toProps(roomDressing(p)));
  if (HOME_DRESSING[room]) out.push(...HOME_DRESSING[room](R));
  if (p.treasure) out.push(...hoard(room, style, R));
  if (style === 'cave' && room && room !== 'hall' && !isAncient(p.kind) && !isDressed(p.kind) && !HOME_DRESSING[room]) add('character-orc', -0.3, 0.4, R() * TAU);
  if (p.home) out.push(...residents(p, R));
  return out;
}

// Monster homes, furnished when finished (their residents come later, when they move in).
const G = (m) => `graveyard/${m}`;
const NAT = (m) => `nature/${m}`;
const HOME_DRESSING = {
  ossuary: (R) => [
    { m: G('coffin'), x: -1.75, z: -1.2, ry: 0 }, { m: G('coffin-old'), x: 1.75, z: -1.2, ry: 0 },
    { m: G('gravestone-debris'), x: -1.7, z: 1.75, ry: R() * TAU }, { m: G('candle-multiple'), x: 1.8, z: 1.8, ry: R() * TAU },
    { m: G('altar-stone'), x: 1.75, z: 0.95, ry: Math.PI / 2, s: 0.8 },
  ],
  pit: (R) => [
    { m: G('grave'), x: 0.9, z: 0.9, ry: Math.PI / 4 }, { m: G('grave'), x: 1.75, z: -0.9, ry: R() * 0.4 },
    { m: G('gravestone-broken'), x: -1.6, z: 1.7, ry: R() * TAU }, { m: G('lantern-candle'), x: 1.9, z: 1.9, ry: R() * TAU },
  ],
  coffins: (R) => [
    { m: G('coffin'), x: -2.8, z: -1.65, ry: Math.PI / 2 }, { m: G('coffin'), x: 2.8, z: -1.65, ry: Math.PI / 2 },
    { m: G('coffin-old'), x: -2.8, z: 1.65, ry: Math.PI / 2 }, { m: G('altar-stone'), x: 0, z: -1.7, ry: 0 },
    { m: G('candle-multiple'), x: -1.1, z: -1.85, ry: R() * TAU }, { m: G('candle-multiple'), x: 1.1, z: -1.85, ry: R() * TAU },
    { m: 'pennant', x: 0, z: -2.05 }, { m: G('lantern-candle'), x: 2.9, z: 1.7, ry: R() * TAU },
  ],
  warren: (R) => [
    { m: NAT('campfire_stones'), x: 2.3, z: 2.3, ry: R() * TAU, s: NATURE_SCALE * 1.5 },
    { m: 'treasure/bed_floor', x: -3.1, z: -3.0, ry: 0, s: KAYKIT }, { m: 'treasure/bed_floor', x: 3.1, z: -3.0, ry: 0, s: KAYKIT },
    { m: 'treasure/bed_floor', x: -3.1, z: 3.0, ry: Math.PI, s: KAYKIT }, { m: 'treasure/keg', x: 3.6, z: 0.9, ry: R() * TAU, s: KAYKIT },
    { m: NAT('mushroom_tanGroup'), x: -3.6, z: 0.9, ry: R() * TAU, s: GIANT * 0.8 },
  ],
  // Giant mushrooms: the Nature Kit's, grown to knee and waist height.
  grove: (R) => [
    { m: NAT('mushroom_redGroup'), x: -1.7, z: -1.7, ry: R() * TAU, s: GIANT },
    { m: NAT('mushroom_tanTall'), x: 1.75, z: -1.75, ry: R() * TAU, s: GIANT * 1.3 },
    { m: NAT('mushroom_tanGroup'), x: 1.7, z: 1.7, ry: R() * TAU, s: GIANT },
    { m: NAT('mushroom_redTall'), x: -1.75, z: 1.75, ry: R() * TAU, s: GIANT * 1.3 },
    { m: NAT('mushroom_redGroup'), x: 0.95, z: -0.9, ry: R() * TAU, s: GIANT * 0.7 },
    { m: NAT('mushroom_tanGroup'), x: -1.0, z: -0.35, ry: R() * TAU, s: GIANT * 0.6 },
    { m: NAT('mushroom_redTall'), x: 0.6, z: 1.1, ry: R() * TAU, s: GIANT * 0.9 },
    { m: NAT('log'), x: -0.8, z: 1.0, ry: R() * TAU, s: NATURE_SCALE },
  ],
};

// Where a home's residents stand (piece frame, unturned): clear of the dressing and the doors.
const RESIDENTS = {
  ossuary: [[-0.8, 0.7], [0.8, -0.6], [-0.6, -0.9]],
  pit: [[-0.7, 0.2], [0.1, -0.9], [-0.4, 1.0]],
  coffins: [[0, 0.8]],
  warren: [[-1.6, -1.6], [1.4, 1.5], [-1.5, 1.4], [1.7, -1.4]],
  ...ROOM_RESIDENTS,
};

function residents(p, R) {
  const { mob, n, kind } = p.home;
  let spots = RESIDENTS[kind];
  if (kind === 'haunt') {
    const at = ANCIENT_HOARD[PIECES[p.kind].room];
    spots = [at.key, at.ore];
  }
  return spots.slice(0, n).map(([x, z]) => ({ m: MOB_MODEL[mob], x, z, ry: R() * TAU, mob: true }));
}

// A treasure room's hoard: a gold chest (the big one in halls and crypts; one chest in eight is a
// mimic), coin stacks, a gold key, and gold ore in caves.
// A treasure room's hoard: a gold chest (the big one in halls and crypts; one chest in eight is a
// mimic), coin stacks, a gold key, and gold ore in caves. Halls keep theirs in the corner between
// the table and the east columns: the only spot clear in every large room (both room models have a
// pillar near the middle, and the cave variation has rocks to the west). Crypts keep it west of the
// middle column pair.
const HOARD = {
  hall: { chest: [3.0, -1.3, -Math.PI / 2], coins: [[2.1, -2.2], [2.3, -0.6], [3.4, 0.1]], key: [2.0, -1.4], ore: [3.3, -2.3] },
  crypt: { chest: [-1.1, -0.5, 0], coins: [[-2.15, 0.05], [-0.35, 0.25], [-1.6, 0.75]], key: [-0.4, -0.75], ore: [-2.7, -0.7] },
  room: { chest: [0.3, -1.0, 0], coins: [[-0.75, -0.45], [1.05, -0.25]], key: [1.0, -1.25], ore: [-1.3, -1.2] },
  // Ancient rooms keep theirs clear of the ruins (js/ruins.js), the newer rooms of their
  // furniture (js/rooms.js).
  ...ANCIENT_HOARD,
  ...ROOM_HOARD,
};

// Ruins items are sized in world units per metre; props are scaled by PROP_SCALE in pieceGroup.
function toProps(items) {
  return items.map((d) => ({ ...d, s: d.s / PROP_SCALE }));
}

function hoard(room, style, R) {
  const out = [];
  const add = (m, [x, z], ry, s = 1) => out.push({ m: `treasure/${m}`, x, z, ry, s: KAYKIT * s });
  const big = room === 'hall' || room === 'crypt' || room === 'feast';
  const at = HOARD[room] || HOARD.room;
  const chest = R() < 0.125 ? 'chest_mimic' : big ? 'chest_large_gold' : 'chest_gold';
  add(chest, at.chest, at.chest[2] + R() * 0.6 - 0.3);
  const stacks = ['coin_stack_small', 'coin_stack_medium', 'coin_stack_large'];
  at.coins.forEach((c, i) => add(i === 0 ? stacks[big ? 2 : 1] : stacks[Math.floor(R() * (big ? 3 : 2))], c, R() * TAU));
  add('key_gold', at.key, R() * TAU, 0.8);
  if (style === 'cave') add('rocks_gold', at.ore, R() * TAU, 0.8);
  return out;
}

function corridorBits(p, style, R) {
  const out = [];
  if (p.kind === 'stairs') return out;
  const roll = R();
  if (style === 'cave' && roll < 0.35) out.push({ m: 'stones', x: (R() - 0.5) * 0.8, z: (R() - 0.5) * 0.8, ry: R() * TAU, s: 0.7 });
  else if (style === 'dungeon' && roll < 0.12) out.push({ m: 'barrel', x: 0.55, z: 0.55, ry: R() * TAU, s: 0.9 });
  else if (roll > 0.94) out.push({ m: 'key', x: 0, z: 0, ry: R() * TAU, s: 0.9 });
  return out;
}

// KayKit's texture, repainted once (KAYKIT_REPAINT) and shared by every KayKit model.
async function kaykitTexture() {
  const img = await loadWithRetry('models/kaykit/dungeon_texture.png', (u) => new THREE.ImageLoader().loadAsync(u), () => {
    // Without the texture the KayKit pieces are plain grey, and the game goes on.
    const g = document.createElement('canvas');
    g.width = 8; g.height = 4;
    const x = g.getContext('2d'); x.fillStyle = '#8a8580'; x.fillRect(0, 0, 8, 4);
    return g;
  });
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const tw = img.width / 8;
  const th = img.height / 4;
  const col = new THREE.Color();
  const hsl = {};
  for (const [kind, tiles] of Object.entries(KAYKIT_REPAINT)) {
    for (const [tx, ty] of tiles) {
      const data = ctx.getImageData(tx * tw, ty * th, tw, th);
      const px = data.data;
      for (let i = 0; i < px.length; i += 4) {
        col.setRGB(px[i] / 255, px[i + 1] / 255, px[i + 2] / 255, THREE.SRGBColorSpace);
        col.getHSL(hsl, THREE.SRGBColorSpace);
        if (kind === 'wood') col.setHSL(19 / 360, Math.min(0.72, hsl.s * 1.3 + 0.1), Math.min(0.9, hsl.l * 1.12 + 0.05), THREE.SRGBColorSpace);
        else col.setHSL(252 / 360, 0.17, Math.min(0.92, hsl.l < 0.2 ? 0.2 + hsl.l : hsl.l * 1.08 + 0.04), THREE.SRGBColorSpace);
        const out = {};
        col.getRGB(out, THREE.SRGBColorSpace);
        px[i] = out.r * 255;
        px[i + 1] = out.g * 255;
        px[i + 2] = out.b * 255;
      }
      ctx.putImageData(data, tx * tw, ty * th);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------- the view ----------

export class View {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0x1b1724, 45, 110);
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
    this.cam = { target: new THREE.Vector3(1, 0, -2), yaw: 0.3, pitch: 1.0, dist: 22 };
    this.camGoal = null;
    this.shift = 0;
    this.shiftGoal = 0;

    this.scene.add(new THREE.HemisphereLight(0xd9d2ff, 0x3a2c22, 1.7));
    const sun = new THREE.DirectionalLight(0xffe7c4, 2.4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 100 });
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
    this.sun = sun;
    this.scene.add(sun, sun.target);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(600, 600),
      new THREE.MeshStandardMaterial({ color: 0x2c2638, roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    this.scene.add(ground);

    this.board = new THREE.Group();
    this.gates = new THREE.Group();
    this.markers = new THREE.Group();
    this.lore = new THREE.Group();
    this.scene.add(this.board, this.gates, this.markers, this.lore);
    this.views = new Map();
    this.anims = [];
    this.templates = {};
    this.clips = {}; // animations, by model (the characters walk)
    this.offsets = {};
    this.driver = null; // while walking, moves the camera instead of the orbit (js/walker.js)
    this.ghost = null;
    this.ghostKey = '';
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.ray = new THREE.Raycaster();
    this.clock = new THREE.Clock();
    this.onFrame = null;

    this.markerGeo = new THREE.PlaneGeometry(CELL * 0.86, CELL * 0.86).rotateX(-Math.PI / 2);
    this.markerMat = new THREE.MeshBasicMaterial({ color: 0xffcf6b, transparent: true, opacity: 0.25, depthWrite: false });
    this.markerDim = new THREE.MeshBasicMaterial({ color: 0xffcf6b, transparent: true, opacity: 0.09, depthWrite: false });
    this.markerHot = new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0.6, depthWrite: false });
    const h = CELL * 0.43;
    this.ringGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-h, 0.03, -h), new THREE.Vector3(h, 0.03, -h), new THREE.Vector3(h, 0.03, h), new THREE.Vector3(-h, 0.03, h), new THREE.Vector3(-h, 0.03, -h),
    ]);
    this.ringMat = new THREE.LineBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.8 });

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  async load(onProgress) {
    const jobs = [];
    for (const style of ['dungeon', 'cave']) for (const m of KIT) jobs.push([`${style}/${m}`, `models/${style}/${m}.glb`, true]);
    for (const m of PROPS) jobs.push([m, `models/props/${m}.glb`, false]);
    for (const m of TREASURE) jobs.push([`treasure/${m}`, `models/treasure/${m}.gltf`, false]);
    for (const m of RUIN_MODELS) jobs.push([`ruins/${m}`, `models/ruins/${m}.glb`, false]);
    for (const m of GRAVEYARD) jobs.push([`graveyard/${m}`, `models/graveyard/${m}.glb`, false]);
    for (const m of NATURE) jobs.push([`nature/${m}`, `models/nature/${m}.glb`, false]);
    for (const style of ['dungeon', 'cave']) for (const m of TEMPLATES) jobs.push([`${style}/template-${m}`, `models/${style}/template-${m}.glb`, false]);
    for (const [dir, list] of Object.entries(ROOM_MODELS)) {
      for (const m of list) jobs.push([`${dir}/${m}`, `models/${dir}/${m}.${dir === 'kaykit' ? 'gltf' : 'glb'}`, false]);
    }
    jobs.push(['dungeon/gate-door-window', 'models/dungeon/gate-door-window.glb', false]);
    const kaykit = await kaykitTexture();
    let done = 0;
    await Promise.all(jobs.map(async ([name, url, kit]) => {
      const gltf = await loadGLTF(url);
      gltf.scene.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
        }
      });
      if (name.startsWith('kaykit/') || name.startsWith('treasure/')) {
        gltf.scene.traverse((o) => {
          if (!o.isMesh) return;
          for (const m of [o.material].flat()) if (m.map) m.map = kaykit;
        });
      }
      if (name.startsWith('crystal/')) {
        // Crystals glow a little.
        gltf.scene.traverse((o) => {
          if (o.isMesh) for (const m of [o.material].flat()) m.emissive.set('#e05ad0').multiplyScalar(0.35);
        });
      }
      if (name.startsWith('nature/')) {
        const paint = NATURE_REPAINT[name.slice(7)] || {};
        gltf.scene.traverse((o) => {
          if (!o.isMesh) return;
          for (const m of [o.material].flat()) {
            m.metalness = 0;
            if (paint[m.name]) m.color.set(paint[m.name]);
          }
        });
      }
      if (name.startsWith('ruins/')) {
        gltf.scene.traverse((o) => {
          if (!o.isMesh) return;
          for (const m of [o.material].flat()) {
            const c = RUIN_COLORS[m.name];
            if (c) m.color.set(c);
            if (m.name === 'Light') m.emissive.set(c).multiplyScalar(0.9);
          }
        });
      }
      if (kit) {
        // Kit pieces are centred on their footprint except the stairs; find the offset.
        const box = new THREE.Box3().setFromObject(gltf.scene);
        const c = box.getCenter(new THREE.Vector3());
        this.offsets[name] = new THREE.Vector3(Math.round(c.x / 2) * 2, 0, Math.round(c.z / 2) * 2);
      }
      this.templates[name] = gltf.scene;
      if (gltf.animations?.length) this.clips[name] = gltf.animations;
      onProgress?.(++done / jobs.length);
    }));
    // Parts of models used on their own, where they stand in the model.
    for (const [name, [model, part]] of Object.entries(PARTS)) {
      const g = new THREE.Group();
      g.add(this.templates[model].getObjectByName(part).clone(true));
      this.templates[name] = g;
    }
    for (const [kind, p] of Object.entries(PIECES)) {
      if (!p.built) continue;
      for (const style of p.style ? [p.style] : ['dungeon', 'cave']) {
        this.templates[`${style}/${p.model}`] = this.buildRoom(kind, style);
        this.offsets[`${style}/${p.model}`] = new THREE.Vector3();
      }
    }
    this.thumbs = new Thumbs(this);
  }

  // ---------- built rooms ----------

  // A room the kits don't have (PIECES[kind].built), laid out from the kit's templates as the
  // kits' own rooms are: a floor tile in every cell but the gaps, a wall panel along every side
  // that is neither a door nor open to the room, a rounded corner in a cell walled on two
  // adjacent sides, and pillars at the door jambs, the inside corners and between panels. In
  // model units (4 a cell), centred on the footprint, merged into a mesh a material. The chasm's
  // gaps get a dark drop and a bridge, the lake its water.
  buildRoom(kind, style) {
    const p = PIECES[kind];
    const C = 4;
    const k = (x, y) => `${x},${y}`;
    const cells = layout(kind, 0).cells;
    const own = new Set(cells.map(([x, y]) => k(x, y)));
    const gaps = new Set((p.gaps || []).map(([x, y]) => k(x, y)));
    const doors = new Set(p.doors.map(([x, y, d]) => `${x},${y},${d}`));
    const R = prng([...kind + style].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0, 2166136261));
    const parts = new THREE.Group();
    const put = (name, x, z, ry = 0, y = 0) => {
      const o = this.model(name.includes('/') ? name : `${style}/template-${name}`);
      o.position.set(x, y, z);
      o.rotation.y = ry;
      parts.add(o);
      return o;
    };
    const X = (x) => (x + 0.5 - p.w / 2) * C;
    const Z = (y) => (y + 0.5 - p.h / 2) * C;
    const wall = (x, y, d) => !own.has(k(x + DX[d], y + DY[d])) && !doors.has(`${x},${y},${d}`);
    // A pillar at a grid point, in the quadrant (qx, qz) of it: the template stands in -x, -z.
    const QUAD = { '-1,-1': 0, '-1,1': 1, '1,1': 2, '1,-1': 3 };
    const thick = style === 'cave' ? 0.9 : 0.4;
    const pillars = new Set();
    // `along`: 'x' or 'z' to centre it on the point along that axis (a joint between panels).
    const pillar = (px, pz, qx, qz, along) => {
      const at = `${px},${pz}`;
      if (pillars.has(at)) return;
      pillars.add(at);
      if (along === 'x') px -= (qx * thick) / 2;
      if (along === 'z') pz -= (qz * thick) / 2;
      put('wall-corner', px, pz, QUAD[`${qx},${qz}`] * Math.PI / 2);
    };
    // The rounded corner of a cell walled on two adjacent sides: the first of the two (or -1).
    const cornerOf = (x, y) => {
      const walls = [0, 1, 2, 3].map((d) => wall(x, y, d));
      if (walls.filter(Boolean).length !== 2) return -1;
      for (let d = 0; d < 4; d++) if (walls[d] && walls[(d + 1) % 4]) return d;
      return -1;
    };
    for (const [x, y] of cells) {
      const cx = X(x);
      const cz = Z(y);
      const corner = cornerOf(x, y);
      // The rounded corner brings its own floor, up to the curve.
      if (!gaps.has(k(x, y)) && corner < 0) {
        const roll = R();
        put(roll < 0.55 ? 'floor' : roll < 0.8 ? 'floor-detail' : 'floor-detail-a', cx, cz, Math.floor(R() * 4) * Math.PI / 2);
      }
      const walls = [0, 1, 2, 3].map((d) => wall(x, y, d));
      if (corner >= 0) put('corner', cx, cz, -corner * Math.PI / 2);
      for (let d = 0; d < 4; d++) {
        if (!walls[d] || d === corner || d === (corner + 1) % 4) continue;
        put(R() < 0.3 ? 'wall-detail-a' : 'wall', cx + DX[d] * C / 2, cz + DY[d] * C / 2, Math.atan2(DX[d], DY[d]));
      }
    }
    // Pillars: either side of each door, against the wall.
    for (const [x, y, d] of p.doors) {
      const ex = X(x) + DX[d] * C / 2;
      const ez = Z(y) + DY[d] * C / 2;
      for (const s of [-1, 1]) {
        const ax = DY[d] !== 0 ? s : 0; // along the edge
        const az = DX[d] !== 0 ? s : 0;
        pillar(ex + ax * C / 2, ez + az * C / 2, ax || -DX[d], az || -DY[d]);
      }
    }
    // Inside corners (the crook of an L), and joints between two panels in line.
    for (const [x, y] of cells) {
      for (let d = 0; d < 4; d++) {
        const e = (d + 1) % 4;
        const px = X(x) + (DX[d] + DX[e]) * C / 2;
        const pz = Z(y) + (DY[d] + DY[e]) * C / 2;
        const a = own.has(k(x + DX[d], y + DY[d]));
        const b = own.has(k(x + DX[e], y + DY[e]));
        if (a && b && !own.has(k(x + DX[d] + DX[e], y + DY[d] + DY[e]))) pillar(px, pz, -(DX[d] + DX[e]), -(DY[d] + DY[e]));
        // A straight run: this cell and its neighbour along the wall, both walled on side d with
        // panels (not a rounded corner).
        const n = [x + DX[e], y + DY[e]];
        if (wall(x, y, d) && b && wall(n[0], n[1], d) && cornerOf(x, y) < 0 && cornerOf(n[0], n[1]) < 0) {
          pillar(px, pz, DX[d] ? -DX[d] : 1, DY[d] ? -DY[d] : 1, DX[d] ? 'z' : 'x');
        }
      }
    }
    for (const [x, y] of p.gaps || []) {
      // The drop: dark, and no floor to stand on (the walker leaves it out of its floor map).
      const drop = new THREE.Mesh(new THREE.BoxGeometry(C, 0.2, C), DROP);
      drop.position.set(X(x), -0.12, Z(y));
      drop.userData.drop = true;
      parts.add(drop);
    }
    if (kind === 'chasm') {
      // A wooden bridge across the drop, its rails along the way over.
      const b = put('nature/bridge_wood', 0, 0, 0, -0.05);
      b.scale.set(C * 1.3 / 1.04, 4.4, C * 0.62 / 1.04);
    }
    if (POOL[kind]) {
      const { half, round } = POOL[kind];
      const pool = (h, r, y, color) => {
        const m = new THREE.Mesh(roundedRect(h * 4, r * 2), new THREE.MeshStandardMaterial({ color, roughness: 0.25, metalness: 0.05 }));
        m.rotation.x = -Math.PI / 2;
        m.position.y = y;
        m.receiveShadow = true;
        parts.add(m);
      };
      pool(half, round, 0.12, WATER.shallow);
      pool(half - 0.7, round * 0.8, 0.14, WATER.deep);
    }
    return mergeParts(parts);
  }

  // A monster standing in its home, breathing (the idle animation, each at its own pace).
  creature(name, group) {
    const o = cloneSkinned(this.templates[name]);
    const clip = this.clips[name]?.find((c) => c.name === 'idle');
    if (clip) {
      const mixer = new THREE.AnimationMixer(o);
      const a = mixer.clipAction(clip);
      a.time = Math.random() * clip.duration;
      a.timeScale = 0.8 + Math.random() * 0.4;
      a.play();
      (group.userData.mixers ||= []).push(mixer);
    }
    o.traverse((m) => { if (m.isMesh) m.frustumCulled = false; });
    return o;
  }

  model(name) {
    const t = this.templates[name];
    if (!t) throw new Error('missing model ' + name);
    return t.clone(true);
  }

  ruinGroup(p) {
    const g = new THREE.Group();
    const L = p.shape;
    const open = new Set(L.doors.map(([x, y, d]) => `${x},${y},${d}`));
    const mine = new Set(L.cells.map(([x, y]) => `${x},${y}`));
    for (const [cx, cy] of L.cells) {
      const f = new THREE.Mesh(ruinFloorGeo, (p.x + cx + p.y + cy) % 2 ? ruinFloorMat : ruinFloorAlt);
      f.position.set((cx + 0.5) * CELL, 0.05, (cy + 0.5) * CELL);
      f.receiveShadow = true;
      g.add(f);
      for (let d = 0; d < 4; d++) {
        if (open.has(`${cx},${cy},${d}`) || mine.has(`${cx + DX[d]},${cy + DY[d]}`)) continue;
        const w = new THREE.Mesh(ruinWallGeo, ruinWallMat);
        const off = CELL / 2 - RUIN_WALL.t / 2;
        w.position.set((cx + 0.5) * CELL + DX[d] * off, RUIN_WALL.h / 2, (cy + 0.5) * CELL + DY[d] * off);
        if (d % 2 === 0) w.rotation.y = Math.PI / 2;
        w.castShadow = true;
        w.receiveShadow = true;
        g.add(w);
      }
    }
    const prop = (name, x, z, ry = 0, s = 1) => {
      const o = this.model(name);
      o.scale.setScalar(PROP_SCALE * s);
      o.position.set(x, 0.1, z);
      o.rotation.y = ry;
      g.add(o);
    };
    if (p.door) {
      const t = p.door.type;
      const along = p.door.dir.x !== 0; // passage runs east-west
      if (t !== DOOR.SECRET && t !== DOOR.EMPTY) {
        const gate = this.model(`dungeon/${t === DOOR.PORTCULLIS || t === DOOR.BARRED ? 'gate-metal-bars' : 'gate'}`);
        gate.scale.setScalar(MODEL_SCALE * 0.92);
        gate.position.set(CELL / 2, 0, CELL / 2);
        gate.rotation.y = along ? Math.PI / 2 : 0;
        g.add(gate);
      }
      // The steps climb out through the door, towards the side that leads off the map (the
      // import lists it last), or along the door's axis. The model's high end is its north (-z).
      const { x: ax, y: ay } = p.door.dir;
      const sides = L.doors.filter(([x, y, d]) => x === 0 && y === 0 && Math.abs(DX[d]) === Math.abs(ax) && Math.abs(DY[d]) === Math.abs(ay));
      const out = sides.length ? { x: DX[sides[sides.length - 1][2]], y: DY[sides[sides.length - 1][2]] } : p.door.dir;
      const climb = Math.atan2(-out.x, -out.y);
      if (t === DOOR.STAIRS || t === DOOR.STEPS || t === DOOR.EXIT) prop('stairs', CELL / 2, CELL / 2, climb, 0.9);
    }
    if (p.rect?.ending) {
      prop('treasure/chest_gold', (L.w / 2) * CELL, (L.h / 2) * CELL - 0.3, 0, KAYKIT);
      prop('treasure/coin_stack_medium', (L.w / 2) * CELL + 0.8, (L.h / 2) * CELL + 0.2, 0.5, KAYKIT);
    }
    if (p.rect?.rotunda) prop('column', (L.w / 2) * CELL, (L.h / 2) * CELL);
    g.userData.top = new THREE.Group();
    g.position.set(p.x * CELL, 0, p.y * CELL);
    return g;
  }

  // A piece's group, centred on its footprint, turned.
  pieceGroup(p, extras = []) {
    if (p.kind === 'ruin') return this.ruinGroup(p);
    const name = `${PIECES[p.kind].style || p.style}/${PIECES[p.kind].model}`; // homes keep their style, in the tray too
    const g = new THREE.Group();
    const inner = new THREE.Group();
    const m = this.model(name);
    m.scale.setScalar(MODEL_SCALE);
    m.position.copy(this.offsets[name]).multiplyScalar(-MODEL_SCALE);
    inner.add(m);
    const top = new THREE.Group();
    // An ancient room's ruins belong to the piece: they show in the hand, the ghost and the tray.
    if (isAncient(p.kind)) {
      for (const d of toProps(ruinDressing({ ...p, done: false }).ruin)) {
        const o = this.model(d.m);
        o.scale.setScalar(PROP_SCALE * d.s);
        o.position.set(d.x, 0, d.z);
        o.rotation.y = d.ry;
        inner.add(o);
      }
    }
    for (const d of extras) {
      const o = d.mob ? this.creature(d.m, g) : this.model(d.m);
      o.scale.setScalar(PROP_SCALE * (d.s || 1));
      const ry = d.ry || 0;
      // A model whose footprint isn't round its origin (js/rooms.js): stand the footprint there.
      const [ox, oz] = d.off || [0, 0];
      o.position.set(d.x - (ox * Math.cos(ry) + oz * Math.sin(ry)), d.y || 0, d.z - (oz * Math.cos(ry) - ox * Math.sin(ry)));
      o.rotation.y = ry;
      top.add(o);
    }
    inner.add(top);
    inner.rotation.y = -p.rot * Math.PI / 2;
    g.add(inner);
    g.userData.top = top;
    g.position.copy(pieceCenter(p.kind, p.rot, p.x, p.y));
    return g;
  }

  sync(state, { animate = true } = {}) {
    const seen = new Set();
    for (const p of Object.values(state.pieces)) {
      const k = String(p.id);
      seen.add(k);
      const vis = [p.kind, p.style, p.rot, p.x, p.y, p.done, p.treasure, p.shape?.doors.length, p.home?.n].join('|');
      const cur = this.views.get(k);
      if (cur && cur.vis === vis) continue;
      const R = prng(p.v * 7919 + 13);
      const extras = PIECES[p.kind].room ? (p.done ? furniture(p, p.style, R) : []) : corridorBits(p, p.style, R);
      const g = this.pieceGroup(p, extras);
      this.board.add(g);
      if (cur) {
        this.board.remove(cur.group);
        if (animate) this.furnish(g);
      } else if (animate) {
        this.drop(g);
      }
      this.views.set(k, { group: g, vis });
    }
    for (const [k, v] of this.views) {
      if (!seen.has(k)) {
        this.board.remove(v.group);
        this.views.delete(k);
      }
    }
    this.syncGates(state);
    this.syncLore(state);
  }

  // An arch in every joined doorway that leads into a room; bars on treasure rooms.
  syncGates(state) {
    this.gates.clear();
    const done = new Set();
    for (const p of Object.values(state.pieces)) {
      if (!PIECES[p.kind].room) continue;
      for (const [x, y, d] of pieceDoors(p)) {
        const nx = x + DX[d];
        const ny = y + DY[d];
        const o = pieceAt(state, nx, ny);
        if (!o) continue;
        const k = [key(x, y), key(nx, ny)].sort().join('|');
        if (done.has(k)) continue;
        done.add(k);
        const gate = this.model(`${p.style}/${p.treasure ? 'gate-metal-bars' : 'gate'}`);
        gate.scale.setScalar(MODEL_SCALE);
        gate.position.set((x + 0.5 + DX[d] * 0.5) * CELL, 0, (y + 0.5 + DY[d] * 0.5) * CELL);
        gate.rotation.y = d % 2 === 0 ? Math.PI / 2 : 0;
        // The bars are their own part of the model: a walker lifts them (js/walker.js).
        if (p.treasure) gate.userData.bars = gate.getObjectByName('gate');
        gate.userData.between = [p.id, o.id]; // an adventure shows it once either side is seen
        this.gates.add(gate);
      }
    }
  }

  // Columns from an imported map.
  syncLore(state) {
    const k = state.opd ? state.seed : '';
    if (this.loreKey === k) return;
    this.loreKey = k;
    this.lore.clear();
    for (const c of state.opd?.columns || []) {
      const o = this.model('column');
      o.scale.setScalar(PROP_SCALE);
      o.position.set(c.x * CELL, 0.1, c.y * CELL);
      this.lore.add(o);
    }
    // Its water: a cell each (a lake exported by OpenDelve comes back as water too).
    for (const w of state.opd?.water || []) {
      if (!Number.isFinite(w?.x) || !Number.isFinite(w?.y)) continue;
      const o = new THREE.Mesh(waterGeo, waterMat);
      o.position.set((Math.floor(w.x) + 0.5) * CELL, 0.12, (Math.floor(w.y) + 0.5) * CELL);
      o.receiveShadow = true;
      this.lore.add(o);
    }
  }

  clear() {
    for (const v of this.views.values()) this.board.remove(v.group);
    this.views.clear();
    this.gates.clear();
    this.lore.clear();
    this.loreKey = null;
  }

  drop(g) {
    const y0 = 2.2;
    g.position.y = y0;
    this.tween(0.36, (k) => { g.position.y = y0 * (1 - easeOutBack(k)); });
  }

  furnish(g) {
    const top = g.userData.top;
    top.children.forEach((o, i) => {
      const s = o.scale.x;
      o.scale.setScalar(0.001);
      this.tween(0.3, (k) => o.scale.setScalar(Math.max(0.001, s * easeOutBack(k))), 0.15 + i * 0.05);
    });
  }

  tween(dur, fn, delay = 0) {
    this.anims.push({ t: -delay, dur, fn });
  }

  // ---------- spots and ghost ----------

  setSpots(spots, hot) {
    this.markers.clear();
    for (const s of spots) {
      const isHot = hot && hot.x === s.x && hot.y === s.y;
      const m = new THREE.Mesh(this.markerGeo, isHot ? this.markerHot : s.breach ? this.markerDim : this.markerMat);
      m.position.set((s.x + 0.5) * CELL, 0.03, (s.y + 0.5) * CELL);
      m.renderOrder = 1;
      this.markers.add(m);
      if (s.breach && !isHot) continue;
      const line = new THREE.LineLoop(this.ringGeo, this.ringMat);
      line.position.copy(m.position);
      this.markers.add(line);
    }
  }

  setGhost(piece, option) {
    if (!piece || !option) {
      if (this.ghost) this.ghost.visible = false;
      return;
    }
    const k = [piece.kind, piece.style, option.rot, option.x, option.y].join('|');
    if (k !== this.ghostKey) {
      if (this.ghost) this.scene.remove(this.ghost);
      const g = this.pieceGroup({ ...piece, ...option });
      g.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = false;
        o.material = ghostMaterial(o.material);
      });
      this.ghost = g;
      this.ghostKey = k;
      this.scene.add(g);
    }
    this.ghost.visible = true;
  }

  // ---------- camera and picking ----------

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 55 : 40;
    this.applyShift();
  }

  // On a tall screen the HUD covers the top and the bottom: keep the scene centred in the
  // space between them by shifting the projection (picking follows, it uses the same matrix).
  setInsets(top, bottom) {
    this.insets = { top, bottom };
    const tall = window.innerWidth < window.innerHeight;
    this.shiftGoal = tall ? (top - bottom) / 2 : 0;
  }

  applyShift() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (Math.abs(this.shift) > 0.5) this.camera.setViewOffset(w, h, 0, -this.shift, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  updateCamera() {
    const c = this.cam;
    c.pitch = Math.min(1.4, Math.max(0.55, c.pitch));
    c.dist = Math.min(90, Math.max(8, c.dist));
    const cp = Math.cos(c.pitch);
    this.camera.position.set(
      c.target.x + Math.sin(c.yaw) * cp * c.dist,
      c.target.y + Math.sin(c.pitch) * c.dist,
      c.target.z + Math.cos(c.yaw) * cp * c.dist,
    );
    this.camera.lookAt(c.target);
    // Fog stays behind what is in view, however far out the camera is.
    this.scene.fog.near = Math.max(45, c.dist + 25);
    this.scene.fog.far = this.scene.fog.near + 65;
    this.sun.position.set(c.target.x + 16, 34, c.target.z + 12);
    this.sun.target.position.copy(c.target);
  }

  groundAt(x, y) {
    const ndc = new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    const p = new THREE.Vector3();
    return this.ray.ray.intersectPlane(this.groundPlane, p) ? p : null;
  }

  cellAt(x, y) {
    const p = this.groundAt(x, y);
    return p ? { x: Math.floor(p.x / CELL), y: Math.floor(p.z / CELL) } : null;
  }

  toScreen(wx, wz, wy = 0) {
    const p = new THREE.Vector3(wx, wy, wz).project(this.camera);
    return { x: (p.x + 1) / 2 * window.innerWidth, y: (1 - p.y) / 2 * window.innerHeight };
  }

  cellToScreen(x, y, wy = 0) {
    return this.toScreen((x + 0.5) * CELL, (y + 0.5) * CELL, wy);
  }

  frame(state) {
    const box = new THREE.Box3();
    const points = [];
    for (const p of Object.values(state.pieces)) {
      const L = shapeOf(p);
      for (const [x, y] of [[p.x, p.y], [p.x + L.w, p.y], [p.x, p.y + L.h], [p.x + L.w, p.y + L.h]]) {
        for (const h of [0, 1.7]) points.push(new THREE.Vector3(x * CELL, h, y * CELL));
      }
    }
    for (const q of points) box.expandByPoint(q);
    const c = box.getCenter(new THREE.Vector3()).setY(0);
    this.camGoal = { target: c, dist: this.fitDistance(c, points, 20, 90) };
  }

  // The camera distance at which every point fits on screen, between the HUD bars on a tall
  // screen, seen from the current angle.
  fitDistance(target, points, min, max) {
    const keep = { target: this.cam.target.clone(), dist: this.cam.dist, shift: this.shift };
    const h = window.innerHeight;
    const tall = window.innerWidth < h && this.insets;
    const top = tall ? 1 - (2 * (this.insets.top + 10)) / h : 0.88;
    const bottom = tall ? -1 + (2 * (this.insets.bottom + 10)) / h : -0.88;
    this.shift = this.shiftGoal;
    this.applyShift();
    const v = new THREE.Vector3();
    const fits = (d) => {
      this.cam.target.copy(target);
      this.cam.dist = d;
      this.updateCamera();
      this.camera.updateMatrixWorld();
      return points.every((p) => {
        v.copy(p).project(this.camera);
        return v.z < 1 && Math.abs(v.x) <= 0.92 && v.y <= top && v.y >= bottom;
      });
    };
    let lo = min;
    let hi = max;
    if (fits(lo)) hi = lo;
    else for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (fits(m)) hi = m; else lo = m; }
    this.cam.target.copy(keep.target);
    this.cam.dist = keep.dist;
    this.shift = keep.shift;
    this.applyShift();
    this.updateCamera();
    return hi;
  }


  start() {
    const loop = () => {
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, this.clock.getDelta());
      const now = this.clock.elapsedTime;
      this.anims = this.anims.filter((a) => {
        a.t += dt;
        if (a.t < 0) return true;
        const k = Math.min(1, a.t / a.dur);
        a.fn(k);
        return k < 1;
      });
      if (this.shift !== this.shiftGoal) {
        const d = this.shiftGoal - this.shift;
        this.shift = Math.abs(d) < 0.5 ? this.shiftGoal : this.shift + d * (1 - Math.exp(-dt * 8));
        this.applyShift();
      }
      if (this.camGoal && !this.driver) {
        const g = this.camGoal;
        const f = 1 - Math.exp(-dt * 5);
        this.cam.target.lerp(g.target, f);
        this.cam.dist += (g.dist - this.cam.dist) * f;
        if (this.cam.target.distanceTo(g.target) < 0.01 && Math.abs(g.dist - this.cam.dist) < 0.02) this.camGoal = null;
      }
      for (const v of this.views.values()) for (const m of v.group.userData.mixers || []) m.update(dt);
      if (this.ghost?.visible) this.ghost.position.y = 0.25 + Math.sin(now * 3) * 0.08;
      this.markerMat.opacity = 0.2 + Math.sin(now * 2.5) * 0.08;
      if (this.driver) this.driver(dt);
      else this.updateCamera();
      this.onFrame?.(dt);
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }
}

const DROP = new THREE.MeshBasicMaterial({ color: 0x140f1c });
const waterGeo = new THREE.PlaneGeometry(CELL, CELL).rotateX(-Math.PI / 2);
const waterMat = new THREE.MeshStandardMaterial({ color: WATER.deep, roughness: 0.25, metalness: 0.05 });

// A rounded square, w across with corners of radius r, flat in x, y (model units).
function roundedRect(w, r) {
  const h = w / 2;
  const s = new THREE.Shape();
  s.moveTo(-h + r, -h);
  s.lineTo(h - r, -h);
  s.quadraticCurveTo(h, -h, h, -h + r);
  s.lineTo(h, h - r);
  s.quadraticCurveTo(h, h, h - r, h);
  s.lineTo(-h + r, h);
  s.quadraticCurveTo(-h, h, -h, h - r);
  s.lineTo(-h, -h + r);
  s.quadraticCurveTo(-h, -h, -h + r, -h);
  return new THREE.ShapeGeometry(s, 6);
}

// The parts of a built room merged into one mesh a material (a room is then a few draw calls,
// not a hundred). The drop stays its own mesh, marked for the walker.
function mergeParts(parts) {
  parts.updateMatrixWorld(true);
  const byMat = new Map();
  const out = new THREE.Group();
  parts.traverse((o) => {
    if (!o.isMesh) return;
    if (o.userData.drop) {
      out.add(o.clone());
      return;
    }
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    const sig = Object.keys(g.attributes).sort().join(',') + (g.index ? '+i' : '');
    const k = o.material.uuid + sig;
    if (!byMat.has(k)) byMat.set(k, { mat: o.material, list: [] });
    byMat.get(k).list.push(g);
  });
  for (const { mat, list } of byMat.values()) {
    const m = new THREE.Mesh(mergeGeometries(list), mat);
    m.castShadow = true;
    m.receiveShadow = true;
    out.add(m);
  }
  return out;
}

const ghostCache = new Map();
function ghostMaterial(mat) {
  if (!ghostCache.has(mat.uuid)) {
    const m = mat.clone();
    m.transparent = true;
    m.opacity = 0.72;
    m.emissive = new THREE.Color(0x3a2a10);
    ghostCache.set(mat.uuid, m);
  }
  return ghostCache.get(mat.uuid);
}

function easeOutBack(k) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
}

// Small renders of upcoming pieces for the hand.
class Thumbs {
  constructor(view) {
    this.view = view;
    this.canvas = document.createElement('canvas');
    this.size = 192;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(this.size, this.size, false);
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xe6e0ff, 0x4a3a2c, 2.0));
    const sun = new THREE.DirectionalLight(0xffe7c4, 2.2);
    sun.position.set(4, 8, 5);
    this.scene.add(sun);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  }

  draw(target, piece, rot = 0) {
    const ctx = target.getContext('2d');
    ctx.clearRect(0, 0, target.width, target.height);
    if (!piece) return;
    const L = layout(piece.kind, rot);
    const g = this.view.pieceGroup({ ...piece, rot, x: -L.w / 2, y: -L.h / 2 });
    const span = Math.max(L.w, L.h) * CELL;
    this.camera.position.set(0, span * 2.1 + 5.5, span * 1.3 + 3.6);
    this.camera.lookAt(0, 0.4, 0);
    this.scene.add(g);
    this.renderer.render(this.scene, this.camera);
    this.scene.remove(g);
    ctx.drawImage(this.canvas, 0, 0, target.width, target.height);
  }
}

export { depths };
