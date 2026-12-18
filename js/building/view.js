// The 3D building that rises from the blueprint: walls with thickness and openings, floors
// stacked by storey, roofs (gabled, hipped or flat with battlements, by style), towers with their
// tops, a curtain wall round the yards with its gate, spiral stairs, and the rooms furnished by
// their use (data/furnishing.json, js/building/furnish.js), in the manner of OpenInn's inns.
// It shows the bastion's state: scaffolding while a room is built, broken walls and rubble after a
// raid, lit windows by night. A cutaway shows one storey from above. Walls, floors and roofs are a
// few merged meshes per material; furniture is instanced: smooth on a phone.
import * as THREE from 'three';
import { loadGLTF } from '../loadmodel.js';
import { mergeGeometries } from '../../vendor/jsm/utils/BufferGeometryUtils.js';
import { roomList, cellsOf, storeyMap, enclosed, roomAt, cellsToRects, STOREYS } from '../blueprint.js';
import { parts, placeFurniture, setFor } from './furnish.js';

export const H = 2.4; // a storey's height, in squares (12 ft)
const TAU = Math.PI * 2;

// One palette per style; every material of the building is tinted from it.
export const STYLE = {
  stone: {
    wall: 0xa7a197, dark: 0x726c64, roof: 0x535d6b, floor: 0x9a9184, upper: 0x8d6b4b, wood: 0x5b3f2b, trim: 0x6e675e, accent: 0x9c2f2f,
    ground: 0x6f9248, yard: 0xa8997e, sky: 0x9cc5e6, roofType: 'gable', pitch: 0.8, tower: 'crenel', crenel: true, T: 0.32, wallTex: 'blocks', roofTex: 'slate',
  },
  timber: {
    wall: 0xece0c4, dark: 0x7a6a58, roof: 0x7b4f33, floor: 0xa47f58, upper: 0x9a7650, wood: 0x4a3221, trim: 0x4a3221, accent: 0x2f5f8f,
    ground: 0x7ea54f, yard: 0xb19f7e, sky: 0xa8d0ee, roofType: 'gable', pitch: 1.1, tower: 'pyramid', crenel: false, T: 0.26, wallTex: 'plaster', roofTex: 'shingle', beams: true,
  },
  dwarven: {
    wall: 0x6a666b, dark: 0x45424a, roof: 0x3d3a42, floor: 0x76706b, upper: 0x6b5a48, wood: 0x4a3526, trim: 0xc99a3c, accent: 0xc99a3c,
    ground: 0x6d665b, yard: 0x8a8070, sky: 0x9ab2c8, roofType: 'flat', pitch: 0, tower: 'crenel', crenel: true, T: 0.46, wallTex: 'blocks', roofTex: 'flags', runes: 0xff8a3a, heavy: true,
  },
  elven: {
    wall: 0xf0ece2, dark: 0xcfc8b5, roof: 0x2f7d7a, floor: 0xd9d1bf, upper: 0xb89a6e, wood: 0x6b5236, trim: 0xd8b65c, accent: 0x2f7d7a,
    ground: 0x8bb85e, yard: 0xcfc6ad, sky: 0xb4dcf2, roofType: 'gable', pitch: 1.5, tower: 'cone', crenel: false, T: 0.22, wallTex: 'ashlar', roofTex: 'slate', tall: true,
  },
  desert: {
    wall: 0xdcb886, dark: 0xb98d5c, roof: 0xc9a274, floor: 0xcaa77a, upper: 0xa47c52, wood: 0x6a4a2e, trim: 0x2f6f9a, accent: 0x2f6f9a,
    ground: 0xdcc497, yard: 0xd2b98e, sky: 0xa9d4f2, roofType: 'flat', pitch: 0, tower: 'dome', crenel: false, stepped: true, T: 0.34, wallTex: 'plaster', roofTex: 'flags', dome: 0x3f7fae,
  },
};

const hash = (...a) => { let h = 2166136261; for (const v of a) { h ^= (v * 374761393 + 668265263) | 0; h = Math.imul(h, 16777619); } return ((h >>> 0) % 10000) / 10000; };

// ---------------------------------------------------------------------------------------------
// Textures, drawn once on canvases (greys, tinted by each material's colour)

function canvasTex(kind) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const rnd = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
  const fill = (v) => `rgb(${v},${v},${v})`;
  g.fillStyle = fill(225); g.fillRect(0, 0, 128, 128);
  if (kind === 'blocks' || kind === 'ashlar') {
    const rows = kind === 'blocks' ? 6 : 8; const rh = 128 / rows;
    for (let r = 0; r < rows; r++) {
      const cols = kind === 'blocks' ? 3 : 2; const cw = 128 / cols; const off = r % 2 ? cw / 2 : 0;
      for (let k = -1; k <= cols; k++) { g.fillStyle = fill(200 + Math.floor(rnd() * 50)); g.fillRect(k * cw + off + 2, r * rh + 2, cw - 4, rh - 4); }
    }
  } else if (kind === 'plaster') {
    for (let i = 0; i < 900; i++) { g.fillStyle = fill(215 + Math.floor(rnd() * 35)); g.fillRect(rnd() * 128, rnd() * 128, 3, 3); }
  } else if (kind === 'planks') {
    for (let r = 0; r < 8; r++) { g.fillStyle = fill(190 + Math.floor(rnd() * 55)); g.fillRect(0, r * 16 + 1, 128, 14); g.fillStyle = fill(150); g.fillRect(Math.floor(rnd() * 128), r * 16, 2, 16); }
  } else if (kind === 'flags') {
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { g.fillStyle = fill(195 + Math.floor(rnd() * 50)); g.fillRect(x * 32 + 2, y * 32 + 2, 28, 28); }
  } else if (kind === 'slate' || kind === 'shingle') {
    const rows = kind === 'slate' ? 10 : 8; const rh = 128 / rows;
    for (let r = 0; r < rows; r++) {
      const cw = kind === 'slate' ? 16 : 21; const off = r % 2 ? cw / 2 : 0;
      for (let k = -1; k < 128 / cw + 1; k++) { g.fillStyle = fill(170 + Math.floor(rnd() * 70)); g.fillRect(k * cw + off + 1, r * rh + 1, cw - 2, rh - 1); }
      g.fillStyle = fill(110); g.fillRect(0, (r + 1) * rh - 2, 128, 2);
    }
  } else if (kind === 'gravel' || kind === 'grass') {
    for (let i = 0; i < 1400; i++) { g.fillStyle = fill(kind === 'gravel' ? 180 + Math.floor(rnd() * 70) : 200 + Math.floor(rnd() * 50)); g.fillRect(rnd() * 128, rnd() * 128, 2, 2); }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** World-space texture coordinates, by each face's main axis (merged boxes of every size tile alike). */
function worldUV(geo, scale = 0.5) {
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)); const ay = Math.abs(n.getY(i)); const az = Math.abs(n.getZ(i));
    let u; let v;
    if (ay >= ax && ay >= az) { u = p.getX(i); v = p.getZ(i); } else if (ax >= az) { u = p.getZ(i); v = p.getY(i); } else { u = p.getX(i); v = p.getY(i); }
    uv[i * 2] = u * scale; uv[i * 2 + 1] = v * scale;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

// ---------------------------------------------------------------------------------------------
// Geometry, gathered by material and merged

class Batch {
  constructor() { this.lists = new Map(); }
  add(mat, geo) {
    if (!geo) return;
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!this.lists.has(mat)) this.lists.set(mat, []);
    this.lists.get(mat).push(g);
  }
  box(mat, w, h, d, x, y, z, rotY = 0, rotX = 0, rotZ = 0) {
    if (w <= 0.001 || h <= 0.001 || d <= 0.001) return;
    const g = new THREE.BoxGeometry(w, h, d);
    if (rotX) g.rotateX(rotX);
    if (rotZ) g.rotateZ(rotZ);
    if (rotY) g.rotateY(rotY);
    g.translate(x, y, z);
    this.add(mat, g);
  }
  meshes(uvScale = new Map()) {
    const out = [];
    for (const [mat, list] of this.lists) {
      if (!list.length) continue;
      const geo = worldUV(mergeGeometries(list, false), uvScale.get(mat) ?? 0.5);
      for (const g of list) g.dispose();
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = !mat.transparent;
      m.receiveShadow = true;
      out.push(m);
    }
    return out;
  }
}

function gableGeometry(len, span, pitch, over, thick = 0.09) {
  // A roof along X, centred at the origin, its eaves at y = 0: two sloping slabs.
  const half = span / 2 + over;
  const rise = half * pitch;
  const slope = Math.hypot(half, rise);
  const ang = Math.atan2(rise, half);
  const gs = [];
  for (const side of [-1, 1]) {
    const g = new THREE.BoxGeometry(len + over * 2, thick, slope);
    g.rotateX(-side * ang);
    g.translate(0, rise / 2, -side * half / 2);
    gs.push(g.toNonIndexed());
  }
  return { geo: mergeGeometries(gs), rise: (span / 2) * pitch };
}

function gableEnds(len, span, pitch) {
  // The two triangles of wall under a gable, at x = ±len/2.
  const rise = (span / 2) * pitch;
  const pos = [];
  for (const sx of [-1, 1]) {
    const x = (sx * len) / 2;
    const tri = [[x, 0, -span / 2], [x, 0, span / 2], [x, rise, 0]];
    if (sx > 0) tri.reverse();
    for (const p of tri) pos.push(...p);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function hipGeometry(len, span, pitch, over) {
  const L = len / 2 + over; const S = span / 2 + over;
  const rise = S * pitch;
  const r = Math.max(0, L - S);
  const v = (x, y, z) => [x, y, z];
  const A = v(-L, 0, -S); const B = v(L, 0, -S); const C = v(L, 0, S); const D = v(-L, 0, S);
  const P = v(-r, rise, 0); const Q = v(r, rise, 0);
  const tris = [[A, P, Q], [A, Q, B], [B, Q, C], [C, Q, P], [C, P, D], [D, P, A]];
  const pos = [];
  for (const t of tris) for (const p of t) pos.push(...p);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------------------------

export class BuildingView {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9cc5e6);
    this.scene.fog = new THREE.Fog(0x9cc5e6, 60, 140);
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
    this.cam = { target: new THREE.Vector3(24, 0, 24), yaw: 0.55, pitch: 0.85, dist: 30 };
    this.camGoal = null;
    this.shift = 0;
    this.shiftGoal = 0;
    this.hemi = new THREE.HemisphereLight(0xfff4e0, 0x5a5040, 1.5);
    this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xfff0d8, 2.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 120 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    this.sun = sun;
    this.scene.add(sun, sun.target);
    this.groundMat = new THREE.MeshStandardMaterial({ color: 0x6f9248, roughness: 1 });
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), this.groundMat);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.02;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.templates = {};
    this.loading = new Map();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.ray = new THREE.Raycaster();
    this.clock = new THREE.Clock();
    this.onFrame = null;
    this.opts = { storey: 'all', night: false, furniture: true, style: null };
    this.key = '';
    this.tex = null;
    this.mats = new Map();
    this.furnishing = null;
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  async load(furnishingUrl = 'data/furnishing.json') {
    try { this.furnishing = await (await fetch(furnishingUrl)).json(); } catch { this.furnishing = { models: {}, sets: {} }; }
    this.tex = {};
    for (const k of ['blocks', 'ashlar', 'plaster', 'planks', 'flags', 'slate', 'shingle', 'gravel', 'grass']) this.tex[k] = canvasTex(k);
    this.groundMat.map = this.tex.grass;
    this.tex.grass.repeat.set(60, 60);
  }

  // ---- materials, one set per style
  mat(style, part) {
    const k = `${style}|${part}|${this.opts.night ? 'n' : 'd'}`;
    if (this.mats.has(k)) return this.mats.get(k);
    const P = STYLE[style] || STYLE.stone;
    const std = (color, map, extra = {}) => new THREE.MeshStandardMaterial({ color, map: map || null, roughness: 0.92, metalness: 0, ...extra });
    let m;
    switch (part) {
      case 'wall': m = std(P.wall, this.tex[P.wallTex]); break;
      case 'dark': m = std(P.dark, this.tex.blocks); break;
      case 'roof': m = std(P.roof, this.tex[P.roofTex], { side: THREE.DoubleSide }); break;
      case 'floor': m = std(P.floor, this.tex.flags); break;
      case 'upper': m = std(P.upper, this.tex.planks); break;
      case 'wood': m = std(P.wood, this.tex.planks); break;
      case 'trim': m = std(P.trim, null, { roughness: 0.6, metalness: P.trim === 0xc99a3c || P.trim === 0xd8b65c ? 0.5 : 0 }); break;
      case 'accent': m = std(P.accent, null, { roughness: 0.8 }); break;
      case 'yard': m = std(P.yard, this.tex.gravel); break;
      case 'dome': m = std(P.dome || P.roof, null, { roughness: 0.5 }); break;
      case 'glass': m = std(this.opts.night ? 0xffc46b : 0x2b3644, null, { roughness: 0.25, emissive: this.opts.night ? 0xffa940 : 0x000000, emissiveIntensity: this.opts.night ? 1.6 : 0 }); break;
      case 'darkglass': m = std(0x1b2028, null, { roughness: 0.3 }); break;
      case 'glow': m = std(0xff8a2a, null, { emissive: 0xff6a1a, emissiveIntensity: 2.2 }); break;
      case 'runes': m = std(P.runes || P.trim, null, { emissive: P.runes || 0x000000, emissiveIntensity: this.opts.night ? 2.4 : 0.9 }); break;
      case 'water': m = std(0x3a7fa8, null, { roughness: 0.15, metalness: 0.1 }); break;
      case 'scaffold': m = std(0x9a7448, this.tex.planks); break;
      case 'soot': m = std(0x2b2724, this.tex.blocks); break;
      case 'ghost': m = new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0.28, depthWrite: false }); break;
      case 'ghostline': m = new THREE.MeshBasicMaterial({ color: 0xfff1c2, transparent: true, opacity: 0.6, depthWrite: false }); break;
      case 'hay': m = std(0xd9b44a); break;
      case 'crops': m = std(0x5f9a3c); break;
      case 'rug': m = std(P.accent, null, { roughness: 1 }); break;
      case 'cloth': m = std(P.accent, null, { roughness: 1, side: THREE.DoubleSide }); break;
      case 'iron': m = std(0x3b3b40, null, { roughness: 0.5, metalness: 0.6 }); break;
      case 'felt': m = std(0x2f6b3a, null, { roughness: 1 }); break;
      case 'sand': m = std(0xc8a86a, this.tex.gravel, { roughness: 1 }); break;
      default: m = std(0xff00ff);
    }
    this.mats.set(k, m);
    return m;
  }

  setOptions(o) { Object.assign(this.opts, o); this.key = ''; }

  /** Draws the building of a bastion's state. `names(def)`: furnishing set ids are looked up by setFor. */
  sync(state, ctx, { force = false } = {}) {
    if (!state.plan || !this.tex) return;
    const facs = Object.values(state.facilities).filter((f) => f.at[0].startsWith('r:')).map((f) => [f.at[0], f.type, f.status, f.left, f.pending?.left || 0]);
    const key = JSON.stringify([state.plan, facs, this.opts]);
    if (key === this.key && !force) return;
    this.key = key;
    this.state = state;
    this.ctx = ctx;
    this.build(state, ctx);
  }

  clear() {
    for (const c of [...this.root.children]) {
      this.root.remove(c);
      c.traverse?.((o) => { if (o.isMesh && !o.userData.shared) o.geometry?.dispose(); });
    }
  }

  build(state, ctx) {
    this.clear();
    const plan = state.plan;
    const style0 = this.opts.style || plan.style || 'stone';
    const P0 = STYLE[style0] || STYLE.stone;
    const night = this.opts.night;
    this.scene.background.set(night ? 0x0f1628 : P0.sky);
    this.scene.fog.color.set(night ? 0x0f1628 : P0.sky);
    this.hemi.color.set(night ? 0x5a6a9a : 0xfff4e0);
    this.hemi.groundColor.set(night ? 0x141824 : 0x5a5040);
    this.hemi.intensity = night ? 0.55 : 1.5;
    this.sun.color.set(night ? 0x9fb4ff : 0xfff0d8);
    this.sun.intensity = night ? 0.45 : 2.2;
    this.groundMat.color.set(night ? new THREE.Color(P0.ground).multiplyScalar(0.55) : P0.ground);
    const cut = this.opts.storey === 'all' ? null : Number(this.opts.storey);
    this.ground.visible = cut === null || cut >= 0;
    const batch = new Batch();
    const uvScale = new Map();
    const facIn = new Map();
    for (const f of Object.values(state.facilities)) if (f.at[0].startsWith('r:')) facIn.set(Number(f.at[0].slice(2)), f);
    // What each room looks like now.
    const look = (r) => {
      const f = facIn.get(r.id);
      if (f) {
        if (f.status === 'building' || f.status === 'repairing') return { state: 'building', p: f.total ? 1 - f.left / f.total : 0.5, f };
        if (f.status === 'damaged') return { state: 'damaged', f };
        return { state: 'ready', f };
      }
      if (!r.built) return { state: 'planned' };
      if (r.left) return { state: 'building', p: r.total ? 1 - r.left / r.total : 0.5 };
      return { state: 'ready' };
    };
    // Pieces: rooms as they stand, and the part a growing room is adding (under scaffolding).
    const pieces = [];
    for (const r of roomList(plan)) {
      const lk = look(r);
      pieces.push({ room: r, cells: cellsOf(r), ...lk, style: r.style || style0 });
      if (r.grow) {
        const had = new Set(cellsOf(r).map(([x, y]) => `${x},${y}`));
        const extra = cellsOf(r, true).filter(([x, y]) => !had.has(`${x},${y}`));
        const f = facIn.get(r.id);
        if (extra.length) pieces.push({ room: r, cells: extra, state: 'building', p: f?.pending?.total ? 1 - f.pending.left / f.pending.total : 0.4, ext: true, style: r.style || style0 });
      }
    }
    const byStorey = new Map();
    for (const s of STOREYS) byStorey.set(s, new Map());
    for (const pc of pieces) for (const [x, y] of pc.cells) byStorey.get(pc.room.s).set(`${x},${y}`, pc);
    const at = (s, x, y) => byStorey.get(s)?.get(`${x},${y}`) || null;
    const solid = (pc) => pc && enclosed(pc.room) && pc.state !== 'planned';
    const arrive = new Set(plan.stairs.map((st) => `${st.s + 1},${st.x},${st.y}`));
    const openAt = new Map(plan.open.map((o) => [`${o.s},${o.x},${o.y},${o.d}`, o]));
    const furniture = [];
    const posts = new Map();
    const visible = (s) => cut === null || s <= cut;
    // The roof shows over a storey when it is the top one drawn.
    const shown = (s) => visible(s);
    const wallTop = (pc, s, full) => {
      if (cut !== null && s === cut) return 1.05; // the cutaway
      if (pc.state === 'building') return Math.max(0.35, Math.min(1, pc.p || 0.5)) * full;
      return full;
    };

    for (const s of STOREYS) {
      if (!shown(s)) continue;
      const y0 = s * H;
      const map = byStorey.get(s);
      if (!map.size) continue;
      for (const [k, pc] of map) {
        const [x, y] = k.split(',').map(Number);
        const P = STYLE[pc.style] || P0;
        const r = pc.room;
        // ---- the floor
        if (pc.state === 'planned') {
          batch.box(this.mat(pc.style, 'ghost'), 0.96, 0.03, 0.96, x + 0.5, y0 + 0.03, y + 0.5);
        } else if (r.kind === 'yard') {
          batch.box(this.mat(pc.style, 'yard'), 1, 0.06, 1, x + 0.5, 0.02, y + 0.5);
        } else if (!arrive.has(`${s},${x},${y}`)) {
          const fm = s === 0 || s < 0 ? (pc.state === 'damaged' && hash(x, y, 3) < 0.4 ? 'soot' : 'floor') : 'upper';
          batch.box(this.mat(pc.style, fm), 1, 0.14, 1, x + 0.5, y0 - 0.06, y + 0.5);
          if (s > 0) batch.box(this.mat(pc.style, 'wood'), 1, 0.04, 1, x + 0.5, y0 - 0.15, y + 0.5);
        }
        // ---- walls, on the four sides
        for (const [dx, dy, d, ex, ey] of [[1, 0, 'e', x, y], [0, 1, 's', x, y], [-1, 0, 'e', x - 1, y], [0, -1, 's', x, y - 1]]) {
          const nb = at(s, x + dx, y + dy);
          if (nb && nb.room === r) continue;
          const o = openAt.get(`${s},${ex},${ey},${d}`) || null;
          if (pc.state === 'planned') {
            if (!nb || nb.state === 'planned' ? (nb ? r.id < nb.room.id : true) : true) this.ghostWall(batch, pc.style, ex, ey, d, y0);
            continue;
          }
          if (r.kind === 'yard') {
            if (!nb) this.curtain(batch, pc, ex, ey, d, o, posts);
            else if (nb.room.kind === 'yard' && r.id < nb.room.id) this.wallSeg(batch, pc, ex, ey, d, o, 0, 0.7, 0.24, false, posts);
            continue;
          }
          // An enclosed room: a wall to the outside, to a yard, or shared with the room beside.
          if (nb && solid(nb) && nb.room.id < r.id && nb.state !== 'planned') continue; // drawn by the other
          const outer = !nb || !enclosed(nb.room) || nb.state === 'planned';
          const T = outer ? P.T : Math.min(0.18, P.T * 0.6);
          let top = wallTop(pc, s, H);
          if (pc.state === 'damaged' && (outer || hash(r.id, ex, ey) < 0.5)) top *= 0.45 + 0.5 * hash(ex, ey, d === 'e' ? 1 : 2, r.id);
          this.wallSeg(batch, pc, ex, ey, d, o, y0, top, T, outer, posts, s);
        }
        // ---- what stands inside
        if (pc.state === 'building' && !pc.ext) this.scaffold(batch, pc, x, y, s, map);
        if (pc.ext && pc.state === 'building') this.scaffold(batch, pc, x, y, s, map);
      }
      // ---- stairs going up from here
      for (const st of plan.stairs.filter((q) => q.s === s)) {
        const pc = at(s, st.x, st.y);
        if (!pc || pc.state === 'planned') continue;
        this.spiral(batch, pc.style, st.x + 0.5, st.y + 0.5, y0, cut !== null && s === cut ? 1.4 : H);
      }
      // ---- roofs over the rooms with nothing above, when the storey above is not shown or empty
      if (cut !== null && s === cut) continue;
      for (const r of roomList(plan).filter((q) => q.s === s && enclosed(q))) {
        const pc = pieces.find((q) => q.room === r && !q.ext);
        if (!pc || pc.state === 'planned' || pc.state === 'building') continue;
        const open = cellsOf(r).filter(([x, y]) => !(visible(s + 1) && solid(at(s + 1, x, y))) && !arrive.has(`${s + 1},${x},${y}`) || !(visible(s + 1) && solid(at(s + 1, x, y))));
        if (!open.length) continue;
        this.roof(batch, pc, open, s, at);
      }
    }
    // ---- furniture, where the inside can be seen (cutaway) or in the open (yards)
    if (this.opts.furniture && this.furnishing) {
      for (const pc of pieces) {
        if (pc.ext || pc.state === 'planned' || !shown(pc.room.s)) continue;
        const open = pc.room.kind === 'yard' || (cut !== null && pc.room.s === cut);
        if (!open) continue;
        const def = pc.f ? ctx.cat.facilities[pc.f.type] : null;
        let setId = def ? setFor(def, this.furnishing) : pc.room.name ? setFor({ id: '', name: pc.room.name }, this.furnishing) : null;
        if (!def && setId === 'generic') setId = null;
        if (pc.state === 'building') setId = null;
        const set = setId ? this.furnishing.sets[setId] : null;
        const items = set ? placeFurniture(plan, pc.room, set) : [];
        const y0 = pc.room.s * H;
        items.forEach((it, i) => {
          if (pc.state === 'damaged' && i % 2) return;
          if (it.floor) { this.floorItem(batch, pc, it.hint, y0); return; }
          for (const p of parts(it.hint)) {
            const c = Math.cos(it.rot); const sn = Math.sin(it.rot);
            const ox = p.x * c + p.z * sn; const oz = -p.x * sn + p.z * c;
            if (p.name.startsWith('@')) { this.prop(batch, pc, p.name, it.x + ox, y0 + p.y, it.z + oz, it.rot + p.rot, it.wall); continue; }
            furniture.push({ name: p.name, x: it.x + ox, y: y0 + p.y, z: it.z + oz, rot: it.rot + p.rot, scale: p.scale });
          }
        });
        if (pc.state === 'damaged') {
          cellsOf(pc.room).forEach(([x, y], i) => { if (hash(x, y, 9) < 0.35) furniture.push({ name: i % 2 ? 'rubble' : 'rubble_small', x: x + 0.5, y: y0, z: y + 0.5, rot: hash(x, y) * TAU, scale: 1 }); });
        }
      }
    }
    // A path out of the gate.
    const gate = plan.open.find((o) => o.s === 0 && o.t === 'gate') || plan.open.find((o) => o.s === 0 && o.t === 'door' && (!at(0, o.x, o.y) || !at(0, o.d === 'e' ? o.x + 1 : o.x, o.d === 's' ? o.y + 1 : o.y)));
    if (gate && (cut === null || cut >= 0)) {
      const inside = at(0, gate.x, gate.y);
      const [ox, oz, dx, dz] = gate.d === 's' ? (inside ? [gate.x + 0.5, gate.y + 1, 0, 1] : [gate.x + 0.5, gate.y + 1, 0, -1]) : (inside ? [gate.x + 1, gate.y + 0.5, 1, 0] : [gate.x + 1, gate.y + 0.5, -1, 0]);
      const len = 14;
      batch.box(this.mat(style0, 'yard'), dx ? len : 1.3, 0.04, dz ? len : 1.3, ox + dx * len / 2, 0.0, oz + dz * len / 2);
    }
    uvScale.set(this.mat(style0, 'yard'), 0.6);
    for (const m of batch.meshes(uvScale)) this.root.add(m);
    this.placeFurniture(furniture);
  }

  // ---- walls
  seg(batch, mat, ex, ey, d, a, b, y0, y1, t) {
    if (y1 - y0 < 0.01 || b - a < 0.001) return;
    if (d === 's') batch.box(mat, b - a, y1 - y0, t, ex + (a + b) / 2, (y0 + y1) / 2, ey + 1);
    else batch.box(mat, t, y1 - y0, b - a, ex + 1, (y0 + y1) / 2, ey + (a + b) / 2);
  }

  post(posts, batch, mat, px, pz, y0, y1, t) {
    const k = `${px},${pz},${y0}`;
    const cur = posts.get(k);
    if (cur && cur.y1 >= y1 && cur.t >= t) return;
    posts.set(k, { y1, t });
    batch.box(mat, t, y1 - y0, t, px, (y0 + y1) / 2, pz);
  }

  wallSeg(batch, pc, ex, ey, d, o, y0, h, T, outer, posts, s = 0) {
    const P = STYLE[pc.style] || STYLE.stone;
    const wall = this.mat(pc.style, pc.state === 'damaged' && hash(ex, ey, 5) < 0.3 ? 'soot' : 'wall');
    const y1 = y0 + h;
    const S = (a, b, ya, yb, m = wall, t = T) => this.seg(batch, m, ex, ey, d, a, b, ya, Math.min(yb, y1), t);
    // Corner posts keep outer corners closed.
    const ends = d === 's' ? [[ex, ey + 1], [ex + 1, ey + 1]] : [[ex + 1, ey], [ex + 1, ey + 1]];
    for (const [px, pz] of ends) this.post(posts, batch, wall, px, pz, y0, y1, T);
    if (!o) S(0, 1, y0, y1);
    else if (o.t === 'window') {
      S(0, 1, y0, y0 + 0.95); S(0, 0.28, y0 + 0.95, y0 + 1.85); S(0.72, 1, y0 + 0.95, y0 + 1.85); S(0, 1, y0 + 1.85, y1);
      if (h > 1.8) {
        const lit = this.opts.night && pc.state === 'ready';
        this.seg(batch, this.mat(pc.style, lit ? 'glass' : 'darkglass'), ex, ey, d, 0.28, 0.72, y0 + 0.95, y0 + 1.85, 0.05);
        this.seg(batch, this.mat(pc.style, 'trim'), ex, ey, d, 0.22, 0.78, y0 + 0.88, y0 + 0.97, T + 0.1);
        if (P.elvish || P.tall) this.seg(batch, this.mat(pc.style, 'trim'), ex, ey, d, 0.28, 0.72, y0 + 1.85, y0 + 1.95, T + 0.06);
      }
    } else {
      const dh = o.t === 'gate' ? 1.9 : 1.55;
      const a = o.t === 'gate' ? 0.05 : 0.2; const b = 1 - a;
      S(0, a, y0, y1); S(b, 1, y0, y1); S(a, b, y0 + dh, y1);
      if (o.t !== 'arch' && h > dh) {
        // The door leaf, ajar on the inside.
        this.seg(batch, this.mat(pc.style, 'wood'), ex, ey, d, a + 0.02, b - 0.02, y0, y0 + dh - 0.02, 0.07);
        this.seg(batch, this.mat(pc.style, 'iron'), ex, ey, d, a + 0.02, b - 0.02, y0 + dh * 0.3, y0 + dh * 0.3 + 0.05, 0.09);
        this.seg(batch, this.mat(pc.style, 'iron'), ex, ey, d, a + 0.02, b - 0.02, y0 + dh * 0.72, y0 + dh * 0.72 + 0.05, 0.09);
      }
      this.seg(batch, this.mat(pc.style, 'trim'), ex, ey, d, a - 0.05, b + 0.05, y0 + dh, y0 + dh + 0.12, T + 0.08);
    }
    if (!outer || pc.state !== 'ready' && pc.state !== 'damaged') return;
    // Outside: a plinth on the ground, a band at each floor, beams on a timber hall, runes in a hold.
    const dark = this.mat(pc.style, 'dark');
    if (s === 0) S(0, 1, y0, y0 + 0.3, dark, T + 0.08);
    if (h >= H - 0.01) S(0, 1, y1 - 0.12, y1, this.mat(pc.style, 'trim'), T + 0.07);
    if (P.runes && s === 0 && h >= H - 0.01) S(0, 1, y0 + 0.42, y0 + 0.5, this.mat(pc.style, 'runes'), T + 0.05);
    if (P.beams && h >= H - 0.01) {
      const beam = this.mat(pc.style, 'wood');
      const t2 = T + 0.05;
      S(0, 1, y0 + 0.3, y0 + 0.4, beam, t2);
      if (!o || o.t === 'window') S(0, 1, y0 + 1.97, y0 + 2.07, beam, t2);
      for (const [px, pz] of ends) this.post(posts, batch, beam, px, pz, y0 + 0.3, y1 - 0.12, t2 + 0.02);
      if (!o && hash(ex, ey, s) < 0.6) {
        // A brace across the panel.
        const len = Math.hypot(1, 1.55);
        const ang = Math.atan2(1.55, 1) * (hash(ey, ex) < 0.5 ? 1 : -1);
        if (d === 's') batch.box(beam, len, 0.09, t2, ex + 0.5, y0 + 0.4 + 0.78, ey + 1, 0, 0, ang);
        else batch.box(beam, t2, 0.09, len, ex + 1, y0 + 0.4 + 0.78, ey + 0.5, 0, ang, 0);
      }
    }
  }

  ghostWall(batch, style, ex, ey, d, y0) {
    this.seg(batch, this.mat(style, 'ghostline'), ex, ey, d, 0, 1, y0, y0 + 0.35, 0.08);
  }

  curtain(batch, pc, ex, ey, d, o, posts) {
    // The outer wall of a yard: thick and crenellated, with its gate.
    const P = STYLE[pc.style] || STYLE.stone;
    const T = Math.max(0.42, P.T + 0.1);
    let h = pc.state === 'building' ? 1.0 + (pc.p || 0) : 2.1;
    if (pc.state === 'damaged') h *= 0.5 + 0.45 * hash(ex, ey, 7);
    const wall = this.mat(pc.style, 'wall');
    const ends = d === 's' ? [[ex, ey + 1], [ex + 1, ey + 1]] : [[ex + 1, ey], [ex + 1, ey + 1]];
    for (const [px, pz] of ends) this.post(posts, batch, wall, px, pz, 0, h, T);
    if (o && o.t === 'gate') {
      this.seg(batch, wall, ex, ey, d, 0, 0.08, 0, h, T);
      this.seg(batch, wall, ex, ey, d, 0.92, 1, 0, h, T);
      this.seg(batch, wall, ex, ey, d, 0, 1, 1.85, h + 0.2, T);
      this.seg(batch, this.mat(pc.style, 'wood'), ex, ey, d, 0.1, 0.9, 0, 1.8, 0.1);
      for (const k of [0.3, 0.5, 0.7]) this.seg(batch, this.mat(pc.style, 'iron'), ex, ey, d, k - 0.02, k + 0.02, 0, 1.8, 0.13);
      // Gate towers either side.
      for (const [px, pz] of ends) {
        batch.box(this.mat(pc.style, 'dark'), T + 0.3, h + 0.9, T + 0.3, px, (h + 0.9) / 2, pz);
        if (P.crenel || P.heavy) for (const [mx, mz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) batch.box(this.mat(pc.style, 'dark'), 0.18, 0.28, 0.18, px + mx * (T + 0.3) / 2.6, h + 0.9 + 0.14, pz + mz * (T + 0.3) / 2.6);
      }
      return;
    }
    if (o && (o.t === 'door' || o.t === 'arch')) {
      this.seg(batch, wall, ex, ey, d, 0, 0.2, 0, h, T); this.seg(batch, wall, ex, ey, d, 0.8, 1, 0, h, T); this.seg(batch, wall, ex, ey, d, 0.2, 0.8, 1.55, h, T);
      if (o.t === 'door') this.seg(batch, this.mat(pc.style, 'wood'), ex, ey, d, 0.22, 0.78, 0, 1.53, 0.07);
    } else this.seg(batch, wall, ex, ey, d, 0, 1, 0, h, T);
    if (pc.state !== 'ready') return;
    this.merlons(batch, this.mat(pc.style, P.stepped ? 'wall' : 'wall'), ex, ey, d, h, T, P);
  }

  merlons(batch, mat, ex, ey, d, h, T, P) {
    if (P.stepped) {
      for (const k of [0.25, 0.75]) {
        this.seg(batch, mat, ex, ey, d, k - 0.15, k + 0.15, h, h + 0.18, T);
        this.seg(batch, mat, ex, ey, d, k - 0.07, k + 0.07, h + 0.18, h + 0.32, T);
      }
      return;
    }
    if (!P.crenel && !P.heavy) { this.seg(batch, mat, ex, ey, d, 0, 1, h, h + 0.12, T + 0.04); return; }
    const w = P.heavy ? 0.3 : 0.22;
    for (const k of [0.25, 0.75]) this.seg(batch, mat, ex, ey, d, k - w / 2, k + w / 2, h, h + (P.heavy ? 0.36 : 0.3), T);
  }

  // ---- roofs
  roof(batch, pc, cells, s, at) {
    const r = pc.room;
    const P = STYLE[pc.style] || STYLE.stone;
    const base = (s + 1) * H;
    const roofMat = this.mat(pc.style, 'roof');
    const wall = this.mat(pc.style, 'wall');
    const set = new Set(cells.map(([x, y]) => `${x},${y}`));
    if (r.kind === 'tower') {
      // Battlements round the top, then the style's spire, roof or dome.
      const T = P.T;
      for (const [x, y] of cells) {
        for (const [dx, dy, d, ex, ey] of [[1, 0, 'e', x, y], [0, 1, 's', x, y], [-1, 0, 'e', x - 1, y], [0, -1, 's', x, y - 1]]) {
          if (set.has(`${x + dx},${y + dy}`)) continue;
          this.seg(batch, wall, ex, ey, d, 0, 1, base, base + 0.55, T);
          this.merlons(batch, wall, ex, ey, d, base + 0.55, T, { ...P, crenel: true });
        }
        batch.box(this.mat(pc.style, 'dark'), 1, 0.1, 1, x + 0.5, base + 0.02, y + 0.5);
      }
      const b = cells.reduce((o, [x, y]) => ({ x0: Math.min(o.x0, x), y0: Math.min(o.y0, y), x1: Math.max(o.x1, x + 1), y1: Math.max(o.y1, y + 1) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
      const cx = (b.x0 + b.x1) / 2; const cz = (b.y0 + b.y1) / 2;
      const rad = Math.max(b.x1 - b.x0, b.y1 - b.y0) / 2;
      if (P.tower === 'cone') {
        const g = new THREE.ConeGeometry(rad * 0.98, rad * 4.2, 12); g.translate(cx, base + 0.55 + rad * 2.1, cz); batch.add(roofMat, g);
        const tip = new THREE.SphereGeometry(0.12, 8, 6); tip.translate(cx, base + 0.55 + rad * 4.2, cz); batch.add(this.mat(pc.style, 'trim'), tip);
      } else if (P.tower === 'pyramid') {
        const g = new THREE.ConeGeometry(rad * 1.35, rad * 2.2, 4); g.rotateY(Math.PI / 4); g.translate(cx, base + 0.55 + rad * 1.1, cz); batch.add(roofMat, g);
      } else if (P.tower === 'dome') {
        const g = new THREE.SphereGeometry(rad * 0.85, 16, 8, 0, TAU, 0, Math.PI / 2); g.translate(cx, base + 0.3, cz); batch.add(this.mat(pc.style, 'dome'), g);
        const tip = new THREE.ConeGeometry(0.1, 0.5, 6); tip.translate(cx, base + 0.3 + rad * 0.85 + 0.2, cz); batch.add(this.mat(pc.style, 'trim'), tip);
      } else {
        // A flagpole with a pennant.
        batch.box(this.mat(pc.style, 'wood'), 0.06, 1.6, 0.06, cx, base + 0.8, cz);
        batch.box(this.mat(pc.style, 'accent'), 0.5, 0.32, 0.03, cx + 0.27, base + 1.42, cz);
      }
      return;
    }
    const type = P.roofType;
    for (const [x, y, w, d] of cellsToRects(cells)) {
      if (type === 'flat') {
        batch.box(this.mat(pc.style, 'dark'), w, 0.12, d, x + w / 2, base + 0.02, y + d / 2);
        continue;
      }
      const along = w >= d; // the ridge along the longer side
      const len = along ? w : d; const span = along ? d : w;
      const over = 0.18;
      const hipped = P.roofType === 'hip';
      if (hipped) {
        const g = hipGeometry(len, span, P.pitch, over);
        if (!along) g.rotateY(Math.PI / 2);
        g.translate(x + w / 2, base, y + d / 2);
        batch.add(roofMat, g);
        continue;
      }
      const { geo } = gableGeometry(len, span, P.pitch, over);
      if (!along) geo.rotateY(Math.PI / 2);
      geo.translate(x + w / 2, base, y + d / 2);
      batch.add(roofMat, geo);
      const ends = gableEnds(len, span, P.pitch);
      if (!along) ends.rotateY(Math.PI / 2);
      ends.translate(x + w / 2, base, y + d / 2);
      batch.add(wall, ends);
      // A ridge beam.
      const rise = (span / 2 + over) * P.pitch;
      if (along) batch.box(this.mat(pc.style, 'trim'), len + over * 2, 0.08, 0.12, x + w / 2, base + rise + 0.02, y + d / 2);
      else batch.box(this.mat(pc.style, 'trim'), 0.12, 0.08, len + over * 2, x + w / 2, base + rise + 0.02, y + d / 2);
    }
    if (type === 'flat') {
      // A parapet where the roof meets the open air.
      for (const [x, y] of cells) {
        for (const [dx, dy, d, ex, ey] of [[1, 0, 'e', x, y], [0, 1, 's', x, y], [-1, 0, 'e', x - 1, y], [0, -1, 's', x, y - 1]]) {
          if (set.has(`${x + dx},${y + dy}`)) continue;
          const nb = at(s, x + dx, y + dy);
          if (nb && enclosed(nb.room) && nb.state !== 'planned') continue;
          this.seg(batch, wall, ex, ey, d, 0, 1, base, base + 0.45, P.T);
          this.merlons(batch, wall, ex, ey, d, base + 0.45, P.T, P);
        }
      }
    }
  }

  // ---- stairs: a spiral round a post, inside one square
  spiral(batch, style, cx, cz, y0, h) {
    const wood = this.mat(style, style === 'timber' ? 'wood' : 'dark');
    batch.box(wood, 0.1, h, 0.1, cx, y0 + h / 2, cz);
    const n = Math.max(6, Math.round(h / 0.2));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU * 0.9;
      const y = y0 + ((i + 0.5) / n) * h;
      const g = new THREE.BoxGeometry(0.42, 0.07, 0.2);
      g.translate(0.24, 0, 0);
      g.rotateY(-a);
      g.translate(cx, y, cz);
      batch.add(wood, g);
    }
  }

  // ---- scaffolding round a room being built
  scaffold(batch, pc, x, y, s, map) {
    const m = this.mat(pc.style, 'scaffold');
    const y0 = s * H;
    const h = H + 0.4;
    const edge = (dx, dy) => { const n = map.get(`${x + dx},${y + dy}`); return !n || (n.room !== pc.room && n.state !== 'building'); };
    if (edge(0, 1)) { batch.box(m, 0.06, h, 0.06, x + 0.05, y0 + h / 2, y + 1.35); batch.box(m, 1, 0.05, 0.3, x + 0.5, y0 + 1.2, y + 1.3); batch.box(m, 1, 0.04, 0.04, x + 0.5, y0 + 2.0, y + 1.42); }
    if (edge(0, -1)) { batch.box(m, 0.06, h, 0.06, x + 0.05, y0 + h / 2, y - 0.35); batch.box(m, 1, 0.05, 0.3, x + 0.5, y0 + 1.2, y - 0.3); }
    if (edge(1, 0)) { batch.box(m, 0.06, h, 0.06, x + 1.35, y0 + h / 2, y + 0.05); batch.box(m, 0.3, 0.05, 1, x + 1.3, y0 + 1.2, y + 0.5); batch.box(m, 0.04, 0.04, 1, x + 1.42, y0 + 2.0, y + 0.5); }
    if (edge(-1, 0)) { batch.box(m, 0.06, h, 0.06, x - 0.35, y0 + h / 2, y + 0.05); batch.box(m, 0.3, 0.05, 1, x - 0.3, y0 + 1.2, y + 0.5); }
    if (hash(x, y, 11) < 0.25) batch.box(this.mat(pc.style, 'dark'), 0.5, 0.3, 0.4, x + 0.5, y0 + 0.15, y + 0.5);
  }

  // ---- things the game draws itself
  floorItem(batch, pc, name, y0) {
    const cells = cellsOf(pc.room);
    const set = new Set(cells.map(([x, y]) => `${x},${y}`));
    const inner = cells.filter(([x, y]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dy]) => set.has(`${x + dx},${y + dy}`)));
    if (name === '@rug' && inner.length) {
      for (const [x, y, w, d] of cellsToRects(inner)) batch.box(this.mat(pc.style, 'rug'), w - 0.2, 0.02, d - 0.2, x + w / 2, y0 + 0.02, y + d / 2);
    } else if (name === '@pool') {
      for (const [x, y] of inner.length ? inner : cells) batch.box(this.mat(pc.style, 'water'), 1, 0.04, 1, x + 0.5, y0 + 0.05, y + 0.5);
      for (const [x, y, w, d] of cellsToRects(inner.length ? inner : cells)) {
        const m = this.mat(pc.style, 'dark');
        batch.box(m, w + 0.1, 0.18, 0.1, x + w / 2, y0 + 0.09, y); batch.box(m, w + 0.1, 0.18, 0.1, x + w / 2, y0 + 0.09, y + d);
        batch.box(m, 0.1, 0.18, d, x, y0 + 0.09, y + d / 2); batch.box(m, 0.1, 0.18, d, x + w, y0 + 0.09, y + d / 2);
      }
    } else if (name === '@crops') {
      for (const [x, y] of cells) for (const k of [0.25, 0.75]) batch.box(this.mat(pc.style, 'crops'), 0.8, 0.12, 0.14, x + 0.5, y0 + 0.06, y + k);
    } else if (name === '@ring') {
      // A fighting pit: sand inside the room's inner squares, a low wall and corner posts with ropes.
      const area = inner.length ? inner : cells;
      for (const [x, y] of area) batch.box(this.mat(pc.style, 'sand'), 1, 0.03, 1, x + 0.5, y0 + 0.03, y + 0.5);
      for (const [x, y, w, d] of cellsToRects(area)) {
        const m = this.mat(pc.style, 'wood');
        batch.box(m, w, 0.32, 0.08, x + w / 2, y0 + 0.16, y); batch.box(m, w, 0.32, 0.08, x + w / 2, y0 + 0.16, y + d);
        batch.box(m, 0.08, 0.32, d, x, y0 + 0.16, y + d / 2); batch.box(m, 0.08, 0.32, d, x + w, y0 + 0.16, y + d / 2);
        for (const [px, pz] of [[x, y], [x + w, y], [x, y + d], [x + w, y + d]]) batch.box(m, 0.1, 1.1, 0.1, px, y0 + 0.55, pz);
        const rope = this.mat(pc.style, 'hay');
        for (const h of [0.6, 0.9]) {
          batch.box(rope, w, 0.03, 0.03, x + w / 2, y0 + h, y); batch.box(rope, w, 0.03, 0.03, x + w / 2, y0 + h, y + d);
          batch.box(rope, 0.03, 0.03, d, x, y0 + h, y + d / 2); batch.box(rope, 0.03, 0.03, d, x + w, y0 + h, y + d / 2);
        }
      }
    }
  }

  prop(batch, pc, name, x, y, z, rot, wall) {
    const S = pc.style;
    const back = wall ? { n: [0, -0.28], s: [0, 0.28], e: [0.28, 0], w: [-0.28, 0] }[wall] : [0, 0];
    if (name === '@hearth') {
      const [bx, bz] = back;
      batch.box(this.mat(S, 'dark'), 0.9, 0.85, 0.5, x + bx * 0.6, y + 0.42, z + bz * 0.6, rot);
      batch.box(this.mat(S, 'glow'), 0.5, 0.22, 0.2, x + bx * 0.1, y + 0.32, z + bz * 0.1, rot);
      batch.box(this.mat(S, 'dark'), 0.6, H - 0.9, 0.36, x + bx * 0.75, y + 0.85 + (H - 0.9) / 2, z + bz * 0.75, rot);
    } else if (name === '@well') {
      const g = new THREE.CylinderGeometry(0.42, 0.45, 0.55, 14, 1, true); g.translate(x, y + 0.27, z); batch.add(this.mat(S, 'dark'), g);
      const w = new THREE.CircleGeometry(0.4, 14); w.rotateX(-Math.PI / 2); w.translate(x, y + 0.3, z); batch.add(this.mat(S, 'water'), w);
      batch.box(this.mat(S, 'wood'), 0.08, 1.3, 0.08, x - 0.45, y + 0.65, z); batch.box(this.mat(S, 'wood'), 0.08, 1.3, 0.08, x + 0.45, y + 0.65, z);
      batch.box(this.mat(S, 'roof'), 1.2, 0.06, 0.5, x, y + 1.38, z - 0.18, 0, 0.5); batch.box(this.mat(S, 'roof'), 1.2, 0.06, 0.5, x, y + 1.38, z + 0.18, 0, -0.5);
    } else if (name === '@bars') {
      const [bx, bz] = back;
      for (let i = -3; i <= 3; i++) {
        const along = wall === 'n' || wall === 's';
        batch.box(this.mat(S, 'iron'), 0.04, 1.8, 0.04, x + (along ? i * 0.13 : bx * -0.6), y + 0.9, z + (along ? bz * -0.6 : i * 0.13));
      }
    } else if (name === '@stall') {
      for (const [dx, dz] of [[-0.4, -0.35], [0.4, -0.35], [-0.4, 0.35], [0.4, 0.35]]) batch.box(this.mat(S, 'wood'), 0.06, 1.4, 0.06, x + dx, y + 0.7, z + dz);
      batch.box(this.mat(S, 'cloth'), 1.0, 0.05, 0.9, x, y + 1.42, z, 0, 0.15);
      batch.box(this.mat(S, 'wood'), 0.9, 0.5, 0.35, x, y + 0.25, z + 0.2);
    } else if (name === '@hay') {
      batch.box(this.mat(S, 'hay'), 0.6, 0.35, 0.4, x, y + 0.18, z, rot);
    } else if (name === '@cardtable') {
      // A gaming table: a felt top on a pedestal, stools round it, a stack of chips.
      batch.box(this.mat(S, 'wood'), 0.18, 0.62, 0.18, x, y + 0.31, z);
      batch.box(this.mat(S, 'felt'), 0.8, 0.06, 0.8, x, y + 0.64, z);
      batch.box(this.mat(S, 'wood'), 0.86, 0.04, 0.86, x, y + 0.6, z);
      for (const [dx, dz] of [[0, -0.55], [0, 0.55], [-0.55, 0], [0.55, 0]]) batch.box(this.mat(S, 'dark'), 0.22, 0.4, 0.22, x + dx, y + 0.2, z + dz);
      batch.box(this.mat(S, 'trim'), 0.1, 0.08, 0.1, x + 0.15, y + 0.71, z - 0.1);
    } else if (name === '@boat') {
      // A rowing boat moored in the dock's water: a hull, its gunwales and a thwart.
      const m = this.mat(S, 'wood');
      const g = new THREE.BoxGeometry(0.5, 0.22, 1.5);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) if (p.getY(i) < 0) p.setX(i, p.getX(i) * 0.55);
      g.computeVertexNormals();
      g.rotateY(rot);
      g.translate(x, y + 0.14, z);
      batch.add(m, g);
      batch.box(this.mat(S, 'dark'), 0.44, 0.04, 0.12, x, y + 0.26, z, rot);
    } else if (name === '@trapdoor') {
      // A hidden way in: a trapdoor in the floor with an iron ring, and a ladder going down.
      batch.box(this.mat(S, 'wood'), 0.8, 0.04, 0.8, x, y + 0.03, z, rot);
      batch.box(this.mat(S, 'dark'), 0.82, 0.02, 0.06, x, y + 0.05, z, rot);
      batch.box(this.mat(S, 'iron'), 0.14, 0.03, 0.14, x + 0.22, y + 0.07, z, rot);
    } else if (name === '@dummy') {
      // A training dummy: a post, a stuffed body and arms.
      batch.box(this.mat(S, 'wood'), 0.1, 1.5, 0.1, x, y + 0.75, z);
      batch.box(this.mat(S, 'hay'), 0.34, 0.5, 0.24, x, y + 1.05, z, rot);
      batch.box(this.mat(S, 'wood'), 0.8, 0.07, 0.07, x, y + 1.2, z, rot);
      batch.box(this.mat(S, 'hay'), 0.2, 0.2, 0.2, x, y + 1.42, z, rot);
      batch.box(this.mat(S, 'dark'), 0.5, 0.06, 0.5, x, y + 0.03, z);
    }
  }

  // ---- furniture, instanced by model
  placeFurniture(list) {
    const byName = new Map();
    for (const it of list) { if (!byName.has(it.name)) byName.set(it.name, []); byName.get(it.name).push(it); }
    const want = [...byName.keys()].filter((n) => !this.templates[n]);
    if (want.length) this.fetchModels(want);
    const M = new THREE.Matrix4(); const Q = new THREE.Quaternion(); const V = new THREE.Vector3(); const Sc = new THREE.Vector3(); const Y = new THREE.Vector3(0, 1, 0);
    for (const [name, items] of byName) {
      const t = this.templates[name];
      if (!t) continue;
      for (const part of t) {
        const im = new THREE.InstancedMesh(part.geometry, part.material, items.length);
        im.userData.shared = true;
        items.forEach((it, i) => {
          Q.setFromAxisAngle(Y, it.rot);
          V.set(it.x, it.y, it.z);
          Sc.setScalar(part.scale * it.scale);
          M.compose(V, Q, Sc).multiply(part.matrix);
          im.setMatrixAt(i, M);
        });
        im.castShadow = true;
        im.receiveShadow = true;
        this.root.add(im);
      }
    }
  }

  fetchModels(names) {
    for (const name of names) {
      if (this.loading.has(name)) continue;
      const def = this.furnishing.models[name];
      if (!def) { this.templates[name] = []; continue; }
      const p = loadGLTF(`models/${def.file}`).then((gltf) => {
        gltf.scene.updateMatrixWorld(true);
        const partsOf = [];
        gltf.scene.traverse((o) => { if (o.isMesh) partsOf.push({ geometry: o.geometry, material: o.material, matrix: o.matrixWorld.clone(), scale: def.scale }); });
        this.templates[name] = partsOf;
      }).catch(() => { this.templates[name] = []; });
      this.loading.set(name, p);
    }
    clearTimeout(this.refetch);
    Promise.all([...this.loading.values()]).then(() => { this.refetch = setTimeout(() => { if (this.state) { this.key = ''; this.sync(this.state, this.ctx); } }, 30); });
  }

  /** Every model the furnishing names, loaded before the first picture (for the sheet's snapshot). */
  async preload() {
    if (!this.furnishing) return;
    this.fetchModels(Object.keys(this.furnishing.models));
    await Promise.all([...this.loading.values()]);
  }

  // ---- camera, as OpenDelve's
  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 55 : 40;
    this.applyShift();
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
    c.pitch = Math.min(1.45, Math.max(0.3, c.pitch));
    c.dist = Math.min(90, Math.max(5, c.dist));
    const cp = Math.cos(c.pitch);
    this.camera.position.set(c.target.x + Math.sin(c.yaw) * cp * c.dist, c.target.y + Math.sin(c.pitch) * c.dist, c.target.z + Math.cos(c.yaw) * cp * c.dist);
    this.camera.lookAt(c.target);
    this.scene.fog.near = Math.max(50, c.dist + 30);
    this.scene.fog.far = this.scene.fog.near + 90;
    this.sun.position.set(c.target.x - 14, c.target.y + 30, c.target.z + 18);
    this.sun.target.position.copy(c.target);
  }

  /** The storey whose floor the pointer is on: the cutaway's, else the ground. */
  floorY() { return this.opts.storey === 'all' ? 0 : Number(this.opts.storey) * H; }

  groundAt(x, y) {
    const ndc = new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    this.groundPlane.constant = -this.floorY();
    const p = new THREE.Vector3();
    return this.ray.ray.intersectPlane(this.groundPlane, p) ? p : null;
  }

  cellAt(x, y) {
    const p = this.groundAt(x, y);
    return p ? { x: Math.floor(p.x), y: Math.floor(p.z) } : null;
  }

  /** The room under a point of the screen: on the cutaway's storey, else the highest one there. */
  roomAtScreen(plan, x, y) {
    const c = this.cellAt(x, y);
    if (!c) return null;
    if (this.opts.storey !== 'all') return roomAt(plan, Number(this.opts.storey), c.x, c.y);
    for (const s of [...STOREYS].reverse()) { const r = roomAt(plan, s, c.x, c.y); if (r) return r; }
    return null;
  }

  frame(plan) {
    const all = roomList(plan).flatMap((r) => cellsOf(r, true));
    if (!all.length) return;
    const xs = all.map((c) => c[0]); const ys = all.map((c) => c[1]);
    const x0 = Math.min(...xs); const x1 = Math.max(...xs) + 1; const y0 = Math.min(...ys); const y1 = Math.max(...ys) + 1;
    const top = Math.max(0, ...roomList(plan).map((r) => r.s)) + 1;
    const size = Math.max(x1 - x0, y1 - y0, top * H);
    const cut = this.opts.storey !== 'all';
    const ty = cut ? Number(this.opts.storey) * H : Math.min(top * H * 0.35, 3);
    // Looking into a storey: closer, and a little more from above.
    if (cut) this.cam.pitch = Math.max(this.cam.pitch, 0.95);
    // A tall, narrow screen (a phone) stands further back to see the whole width.
    const narrow = Math.max(1, 0.85 / Math.max(0.3, this.camera.aspect));
    this.camGoal = { target: new THREE.Vector3((x0 + x1) / 2, ty, (y0 + y1) / 2), dist: (cut ? Math.max(15, size * 1.75) : Math.max(22, size * 2.5)) * narrow };
  }

  /** World position of a room's label. */
  roomPoint(room) {
    const cs = cellsOf(room);
    const x = cs.reduce((a, c) => a + c[0] + 0.5, 0) / cs.length;
    const z = cs.reduce((a, c) => a + c[1] + 0.5, 0) / cs.length;
    const top = this.opts.storey === 'all' ? (room.s + 1) * H + 0.5 : room.s * H + 1.4;
    return new THREE.Vector3(x, top, z);
  }

  screenOf(v) {
    const w = v.clone().project(this.camera);
    if (w.z > 1) return null;
    return { x: (w.x + 1) / 2 * window.innerWidth, y: (1 - w.y) / 2 * window.innerHeight };
  }

  start() {
    const loop = () => {
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, this.clock.getDelta());
      if (this.shift !== this.shiftGoal) {
        const d = this.shiftGoal - this.shift;
        this.shift = Math.abs(d) < 0.5 ? this.shiftGoal : this.shift + d * (1 - Math.exp(-dt * 8));
        this.applyShift();
      }
      if (this.camGoal) {
        const g = this.camGoal;
        const f = 1 - Math.exp(-dt * 5);
        this.cam.target.lerp(g.target, f);
        this.cam.dist += (g.dist - this.cam.dist) * f;
        if (this.cam.target.distanceTo(g.target) < 0.01 && Math.abs(g.dist - this.cam.dist) < 0.02) this.camGoal = null;
      }
      if (this.canvas.hidden || document.hidden) return;
      this.updateCamera();
      this.onFrame?.(dt);
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  /**
   * One storey seen straight from above, cut away at that storey, for a Foundry scene
   * (js/foundry.js): squares x0 to x0 + cols and y0 to y0 + rows, `px` pixels a square (at most
   * 4096 a side), by day and furnished. The view is put back as it was afterwards.
   */
  async snapshotTopDown(state, ctx, storey, x0, y0, cols, rows, px = 100, quality = 0.86) {
    await this.preload();
    const keep = { ...this.opts };
    const k = Math.max(8, Math.min(px, 4096 / cols, 4096 / rows));
    const w = Math.round(cols * k);
    const h = Math.round(rows * k);
    const cx = x0 + cols / 2;
    const cz = y0 + rows / 2;
    const cam = new THREE.OrthographicCamera(-cols / 2, cols / 2, rows / 2, -rows / 2, 1, 300);
    cam.position.set(cx, storey * H + 80, cz);
    cam.up.set(0, 0, -1);
    cam.lookAt(cx, storey * H, cz);
    const fog = this.scene.fog;
    const sun = this.sun;
    const shadow = { left: sun.shadow.camera.left, right: sun.shadow.camera.right, top: sun.shadow.camera.top, bottom: sun.shadow.camera.bottom, far: sun.shadow.camera.far };
    const ratio = this.renderer.getPixelRatio();
    try {
      this.setOptions({ storey, night: false, furniture: true });
      this.sync(state, ctx, { force: true });
      this.scene.fog = null;
      const span = Math.max(cols, rows) / 2 + 4;
      Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, far: 300 });
      sun.shadow.camera.updateProjectionMatrix();
      sun.position.set(cx - 14, storey * H + 30, cz + 18);
      sun.target.position.set(cx, storey * H, cz);
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(w, h, false);
      this.renderer.render(this.scene, cam);
      return this.canvas.toDataURL('image/jpeg', quality);
    } catch {
      return null;
    } finally {
      this.scene.fog = fog;
      Object.assign(sun.shadow.camera, shadow);
      sun.shadow.camera.updateProjectionMatrix();
      this.renderer.setPixelRatio(ratio);
      this.setOptions(keep);
      this.sync(state, ctx, { force: true });
      this.resize();
    }
  }

  /** A picture of the building, for the printed sheet. */
  snapshot(w = 900, h = 560) {
    const keep = { ...this.cam, target: this.cam.target.clone() };
    const goal = this.camGoal;
    try {
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.clearViewOffset();
      this.camera.updateProjectionMatrix();
      if (this.state) this.frame(this.state.plan);
      if (this.camGoal) { this.cam.target.copy(this.camGoal.target); this.cam.dist = this.camGoal.dist * 0.85; }
      this.cam.pitch = 0.62;
      this.cam.yaw = 0.6;
      this.updateCamera();
      this.camera.updateMatrixWorld();
      this.renderer.render(this.scene, this.camera);
      return this.renderer.domElement.toDataURL('image/png');
    } catch {
      return null;
    } finally {
      Object.assign(this.cam, { yaw: keep.yaw, pitch: keep.pitch, dist: keep.dist });
      this.cam.target.copy(keep.target);
      this.camGoal = goal;
      this.resize();
    }
  }
}
