// The two views of one bastion: OpenDorf's hex board above ground, OpenDelve's dungeon below,
// each on its own canvas with its own three.js renderer (js/dorf/view.js, js/delve/view.js). Only
// the one shown draws. The views draw what the bastion's facilities make of the two maps: a
// facility's building stands on its tile (OpenDorf's buildings where one fits, a few more KayKit
// models where none does), and a room below is furnished once a facility works in it.
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/jsm/loaders/GLTFLoader.js';
import { View as DorfView, hexToWorld } from './dorf/view.js';
import { View as DelveView, CELL } from './delve/view.js';
import { BUILDINGS } from './dorf/tiles.js';
import { PIECES } from './delve/pieces.js';
import * as Delve from './delve/rules.js';
import { aboveState, belowState } from './places.js';

// OpenDorf draws a tile's building from BUILDINGS: add the bastion's own.
BUILDINGS.catapult = { name: 'Catapult tower', pts: 0, tiles: 0, model: 'building_tower_catapult_blue' };
BUILDINGS.site = { name: 'Building site', pts: 0, tiles: 0, model: 'building_scaffolding' };
BUILDINGS.ruin = { name: 'Damaged', pts: 0, tiles: 0, model: 'building_destroyed' };
const EXTRA_MODELS = ['building_tower_catapult_blue', 'building_destroyed'];

// A facility with no model of its own (a group's own rules name none): one of these, by its id.
const FALLBACK = ['tavern', 'blacksmith', 'academy', 'society', 'church', 'watchtower', 'market', 'well', 'windmill', 'barracks', 'lumbermill', 'castle'];
function fallbackModel(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  const ok = FALLBACK.filter((m) => BUILDINGS[m]);
  return ok.length ? ok[h % ok.length] : 'site';
}

/** OpenDorf's state as the bastion shows it: its facilities' buildings and nothing else. */
export function aboveDisplay(state, ctx) {
  const ds = structuredClone(aboveState(state.above));
  for (const t of Object.values(ds.tiles)) { delete t.building; delete t.camp; delete t.dungeon; delete t.cut; }
  for (const f of Object.values(state.facilities)) {
    if (f.view !== 'above') continue;
    const [q, r] = f.at[0].slice(2).split(',').map(Number);
    const t = ds.tiles[`${q},${r}`];
    if (!t) continue;
    const def = ctx.cat.facilities[f.type];
    t.building = f.status === 'building' ? 'site' : f.status === 'damaged' || f.status === 'repairing' ? 'ruin' : (def?.model && BUILDINGS[def.model] ? def.model : def ? fallbackModel(def.id) : 'site');
  }
  return ds;
}

/** OpenDelve's state as the bastion shows it: rooms furnished where a facility works, no monsters. */
export function belowDisplay(state) {
  const bs = structuredClone(belowState(state.below));
  const working = new Set();
  for (const f of Object.values(state.facilities)) if (f.view === 'below' && f.status === 'ready') for (const k of f.at) working.add(Number(k.slice(2)));
  for (const p of Object.values(bs.pieces)) {
    delete p.home;
    p.treasure = false;
    if (PIECES[p.kind]?.room) p.done = working.has(p.id);
  }
  return bs;
}

/** World position of a place key, for labels and the camera. */
export function placePoint(key, state) {
  if (key.startsWith('a:')) {
    const [q, r] = key.slice(2).split(',').map(Number);
    const p = hexToWorld(q, r);
    return { view: 'above', x: p.x, z: p.z };
  }
  const p = belowState(state.below).pieces[Number(key.slice(2))];
  if (!p) return null;
  const cells = Delve.pieceCells(p);
  let x = 0; let z = 0;
  for (const [cx, cy] of cells) { x += (cx + 0.5) * CELL; z += (cy + 0.5) * CELL; }
  return { view: 'below', x: x / cells.length, z: z / cells.length };
}

export class Views {
  constructor(aboveCanvas, belowCanvas) {
    this.above = new DorfView(aboveCanvas);
    this.below = new DelveView(belowCanvas);
    this.active = 'above';
    this.canvases = { above: aboveCanvas, below: belowCanvas };
    // Only the view shown draws (and only while the page is visible).
    for (const k of ['above', 'below']) {
      const v = this[k];
      const render = v.renderer.render.bind(v.renderer);
      v.renderer.render = (scene, camera) => { if (this.active === k || this.forceRender) render(scene, camera); };
    }
    // The bars cover the top of the screen and the dock its bottom: keep the scene centred in
    // the space between, on any screen (the games shift it only on tall ones).
    for (const v of [this.above, this.below]) {
      v.setInsets = (top, bottom) => { v.insets = { top, bottom }; v.shiftGoal = (top - bottom) / 2; };
    }
    this.markers = { above: new THREE.Group(), below: new THREE.Group() };
    this.above.scene.add(this.markers.above);
    this.below.scene.add(this.markers.below);
  }

  async load(onProgress) {
    let a = 0; let b = 0;
    const report = () => onProgress?.((a + b) / 2);
    await Promise.all([
      this.above.load((k) => { a = k; report(); }),
      this.below.load((k) => { b = k; report(); }),
    ]);
    const loader = new GLTFLoader();
    for (const name of EXTRA_MODELS) {
      const gltf = await loader.loadAsync(`models/${name}.gltf`);
      gltf.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      this.above.templates[name] = gltf.scene;
    }
    this.flagGeo = new THREE.ConeGeometry(0.12, 0.5, 4);
    // Where a tile or piece fits glows brighter than in the games, so it reads on a small screen.
    this.above.markerMat.opacity = 0.42;
    this.above.ringMat.opacity = 0.95;
    this.below.markerMat.opacity = 0.42;
  }

  get view() { return this[this.active]; }

  show(which) {
    this.active = which;
    this.canvases.above.hidden = which !== 'above';
    this.canvases.below.hidden = which !== 'below';
    this.view.resize();
  }

  /** The screen's free middle: `top` px of bars, `bottom` px of dock. */
  setInsets(top, bottom) {
    this.insets = { top, bottom };
    for (const v of [this.above, this.below, this.building].filter(Boolean)) { v.setInsets(top, bottom); v.shift = v.shiftGoal; v.applyShift(); }
  }

  start() { this.above.start(); this.below.start(); }

  sync(state, ctx, { animate = true } = {}) {
    this.above.sync(aboveDisplay(state, ctx), { animate });
    this.below.sync(belowDisplay(state), { animate });
    this.syncMarkers(state, ctx);
  }

  /** Small pennants on the extra tiles of facilities, and on the stairs. */
  syncMarkers(state, ctx) {
    for (const g of Object.values(this.markers)) g.clear();
    const mat = (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 });
    const pennant = mat(0xd8b24a);
    for (const f of Object.values(state.facilities)) {
      for (const k of f.at.slice(1)) {
        const p = placePoint(k, state);
        if (!p) continue;
        const m = new THREE.Mesh(this.flagGeo, pennant);
        m.position.set(p.x + 0.45, p.view === 'above' ? 0.55 : 0.6, p.z - 0.3);
        this.markers[p.view].add(m);
      }
    }
  }

  /** Frames the camera on everything in the active view. */
  frame(state, ctx) {
    if (this.active === 'above') this.above.frame(aboveDisplay(state, ctx));
    else this.below.frame(belowDisplay(state));
    // A young bastion is small: stand back enough to see where it can grow.
    const v = this.view;
    if (v.camGoal) v.camGoal.dist = Math.max(v.camGoal.dist, this.active === 'above' ? 17 : 26);
  }

  /** Glides the camera to a place. */
  focus(key, state) {
    const p = placePoint(key, state);
    if (!p) return;
    const v = this[p.view];
    v.camGoal = { target: new THREE.Vector3(p.x, 0, p.z), dist: Math.min(v.cam.dist, p.view === 'above' ? 14 : 20) };
  }

  /** Screen position of a place key in the active view (or null if it is in the other one). */
  screenOf(key, state, y = 0.9) {
    const p = placePoint(key, state);
    if (!p || p.view !== this.active) return null;
    const v = this.view;
    const w = new THREE.Vector3(p.x, y, p.z).project(v.camera);
    if (w.z > 1) return null;
    return { x: (w.x + 1) / 2 * window.innerWidth, y: (1 - w.y) / 2 * window.innerHeight };
  }

  /** A picture of one view from above, for the printed sheet. */
  snapshot(which, state, ctx, w = 900, h = 640) {
    const v = this[which];
    const keepCam = { target: v.cam.target.clone(), yaw: v.cam.yaw, pitch: v.cam.pitch, dist: v.cam.dist };
    const keepGoal = v.camGoal;
    this.forceRender = true;
    try {
      v.renderer.setSize(w, h, false);
      v.camera.aspect = w / h;
      v.camera.clearViewOffset();
      v.camera.updateProjectionMatrix();
      if (which === 'above') v.frame(aboveDisplay(state, ctx)); else v.frame(belowDisplay(state));
      if (v.camGoal) { v.cam.target.copy(v.camGoal.target); v.cam.dist = v.camGoal.dist * 0.9; }
      v.cam.pitch = 1.2;
      v.cam.yaw = 0.2;
      v.updateCamera();
      v.camera.updateMatrixWorld();
      v.renderer.render(v.scene, v.camera);
      return v.renderer.domElement.toDataURL('image/png');
    } catch {
      return null;
    } finally {
      this.forceRender = false;
      Object.assign(v.cam, { yaw: keepCam.yaw, pitch: keepCam.pitch, dist: keepCam.dist });
      v.cam.target.copy(keepCam.target);
      v.camGoal = keepGoal;
      v.resize();
    }
  }
}
