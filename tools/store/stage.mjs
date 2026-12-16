// The stage for the store art and the preview video: opens the game in Playwright's Chromium (WebGL
// through SwiftShader) and builds the bastions they show through the game's own hook,
// window.__openbastion, with the same commands the page sends. Used by tools/store/capture.mjs and
// tools/store/video.mjs; nothing here changes the game.
import { createRequire } from 'node:module';

const require = createRequire(`${process.env.NODE_PATH || process.cwd()}/`);
export const { chromium } = require('playwright');

export const GL_ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

/** A browser for the game. */
export const launch = () => chromium.launch({ args: GL_ARGS });

/**
 * A page of the game, in English, from a clean browser (no save, no service worker: the files come
 * from the server). `clock`: Playwright's fake clock installed before the page loads (the video).
 */
export async function openGame(browser, { url, width = 1280, height = 800, scale = 1, phone = false, clock = false, query = '' }) {
  const ctx = await browser.newContext(phone
    ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', locale: 'en-GB' }
    : { viewport: { width, height }, deviceScaleFactor: scale, serviceWorkers: 'block', locale: 'en-GB' });
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('store')) { localStorage.clear(); localStorage.setItem('openbastion.lang', 'en'); localStorage.setItem('openbastion.guide', 'on'); sessionStorage.setItem('store', '1'); } } catch { /* private */ } });
  if (clock) await ctx.clock.install();
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => { page.errors.push(e.message); console.error('page error:', e.message); });
  await page.goto(`${url}${query ? `?${query}` : ''}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__openbastion, null, { timeout: 240000 });
  await page.evaluate(() => document.fonts.ready);
  // Achievements' toasts would sit over every picture.
  await page.addStyleTag({ content: '.oa-toasts, .oa-toast { display: none !important; }' });
  return page;
}

export const ob = (page, fn, arg) => page.evaluate(fn, arg);
export const act = (page, cmd) => page.evaluate((c) => window.__openbastion.act(c), cmd);

/** Hides (or shows again) the page's bars, dock, labels and dialogs: the scene alone, full screen. */
export async function clean(page, on = true) {
  await page.evaluate((on) => {
    const O = window.__openbastion;
    document.getElementById('hud').hidden = on;
    document.getElementById('modal').hidden = true;
    for (const w of [O.bview, O.views.above, O.views.below]) {
      if (!w) continue;
      if (on) { w.setInsets(0, 0); w.shift = 0; w.shiftGoal = 0; w.applyShift?.(); } else window.dispatchEvent(new Event('resize'));
    }
  }, on);
}

// ---------------------------------------------------------------------------------------------
// One building: a keep with a bailey, drawn on the blueprint, given uses, built.

/** The keep's rooms, in the order they are drawn (`use`: the facility given to the room). */
export const KEEP = [
  // The ground floor round the hall (room 1, the keep, drawn by the game): a library west, a
  // kitchen north, a forge east, a tower at the north-east corner, the bailey south with its gate.
  { s: 0, kind: 'room', rects: [[18, 22, 4, 4]], use: 'library', doors: [[21, 23, 'e']], windows: [[18, 23, 'w'], [18, 24, 'w']] },
  { s: 0, kind: 'room', rects: [[22, 18, 3, 4]], use: 'kitchen', doors: [[23, 21, 's']], windows: [[22, 19, 'w'], [24, 19, 'e'], [23, 18, 'n']] },
  { s: 0, kind: 'room', rects: [[27, 22, 4, 3]], use: 'forge', doors: [[26, 23, 'e']], windows: [[30, 23, 'e']] },
  { s: 0, kind: 'tower', rects: [[27, 19, 3, 3]], use: 'watchtower', doors: [[28, 21, 's']] },
  { s: 0, kind: 'yard', rects: [[17, 26, 15, 6]], name: 'Bailey', gate: [24, 31, 's'] },
  // Upstairs: barracks and a chapel over the hall and the library, a study over the forge; the
  // tower rises two more storeys.
  { s: 1, kind: 'room', rects: [[18, 22, 5, 4]], use: 'barracks', windows: [[18, 23, 'w'], [20, 25, 's'], [19, 22, 'n']] },
  { s: 1, kind: 'room', rects: [[23, 22, 4, 4]], use: 'chapel', doors: [[22, 23, 'e']], windows: [[24, 25, 's'], [25, 22, 'n']] },
  { s: 1, kind: 'room', rects: [[27, 22, 4, 3]], name: 'Study', use: 'armoury', doors: [[26, 23, 'e']], windows: [[30, 23, 'e'], [28, 24, 's']] },
  { s: 1, kind: 'tower', rects: [[27, 19, 3, 3]], doors: [[28, 21, 's']], windows: [[29, 20, 'e'], [28, 19, 'n']] },
  { s: 2, kind: 'tower', rects: [[27, 19, 3, 3]], windows: [[29, 20, 'e'], [28, 19, 'n']] },
  // The cellar: a storeroom and a vault.
  { s: -1, kind: 'room', rects: [[22, 22, 5, 4]], use: 'storeroom' },
  { s: -1, kind: 'room', rects: [[18, 22, 4, 3]], use: 'vault', doors: [[21, 23, 'e']] },
];
export const KEEP_STAIRS = [[0, 25, 23], [0, 28, 20], [1, 28, 20], [-1, 23, 24]];

/** A new one-building bastion (no welcome dialog), with coin and stores enough for the keep. */
export async function foundBuilding(page, { name = 'Ravenhold', style = 'stone' } = {}) {
  await page.evaluate(({ name, style }) => {
    const O = window.__openbastion;
    O.newBastion({ name, keep: false, site: 'building', style, seed: 'store-1' });
    document.getElementById('modal').hidden = true;
  }, { name, style });
  await act(page, { op: 'settings', toggles: { events: false, attacks: false } });
  await act(page, { op: 'deposit', amount: 6000 });
  for (const [res, n] of [['Bastion.Stone', 300], ['Bastion.Timber', 300], ['Bastion.Iron', 60]]) await act(page, { op: 'adjust', res, delta: n });
}

/** Draws room `i` of KEEP (with its doors and windows); returns its id. */
export async function drawRoom(page, i) {
  const r = KEEP[i];
  return page.evaluate(async (r) => {
    const O = window.__openbastion;
    const plan = (c) => O.planAct({ op: 'plan', ...c });
    await plan({ do: 'room', s: r.s, kind: r.kind, rects: r.rects, ...(r.name ? { name: r.name } : {}) });
    const id = O.state.plan.next - 1;
    for (const [x, y, d] of r.doors || []) await plan({ do: 'open', s: r.s, x, y, d, t: 'door' });
    for (const [x, y, d] of r.windows || []) await plan({ do: 'open', s: r.s, x, y, d, t: 'window' });
    if (r.gate) await plan({ do: 'open', s: r.s, x: r.gate[0], y: r.gate[1], d: r.gate[2], t: 'gate' });
    return id;
  }, r);
}

export async function drawStairs(page) {
  for (const [s, x, y] of KEEP_STAIRS) await page.evaluate((c) => window.__openbastion.planAct({ op: 'plan', do: 'stairs', ...c }), { s, x, y });
}

/** Gives room `i` of KEEP its use (or raises it plain). */
export async function useRoom(page, i, id) {
  const r = KEEP[i];
  const ok = r.use ? await act(page, { op: 'build', type: r.use, at: `r:${id}` }) : await act(page, { op: 'raise', rid: id });
  if (!ok) console.error('could not build', r.use || 'room', id);
  return ok;
}

/** The whole keep, drawn and built, the days passed until it stands. */
export async function buildKeep(page, opts = {}) {
  await foundBuilding(page, opts);
  const ids = [];
  for (let i = 0; i < KEEP.length; i++) ids.push(await drawRoom(page, i));
  await drawStairs(page);
  for (let i = 0; i < KEEP.length; i++) await useRoom(page, i, ids[i]);
  await act(page, { op: 'advance', days: 40 });
  return ids;
}

/** The 3D view of the building: `opts` for "Look inside" (cut) and night. */
export async function showHouse(page, { cut = 'all', night = false, style = null } = {}) {
  await page.evaluate(async ({ cut, night, style }) => {
    const O = window.__openbastion;
    if (style) await O.planAct({ op: 'plan', do: 'style', style });
    O.selectPlace(null);
    if (O.ui.view !== 'house') O.showSite('house');
    O.setSiteOpt({ cut, night });
    // The game keeps the pitch at 0.3 or more; the pictures may come lower (see cam()).
    const v = O.bview;
    if (!v.__low) {
      v.__low = true;
      const up = v.updateCamera;
      v.updateCamera = function () {
        const want = this.cam.pitch;
        up.call(this);
        if (want < 0.3) {
          const k = this.cam; k.pitch = want;
          const cp = Math.cos(k.pitch);
          this.camera.position.set(k.target.x + Math.sin(k.yaw) * cp * k.dist, k.target.y + Math.sin(k.pitch) * k.dist, k.target.z + Math.cos(k.yaw) * cp * k.dist);
          this.camera.lookAt(k.target);
        }
      };
    }
  }, { cut, night, style });
}

/**
 * The building camera: yaw, pitch, distance and the point looked at ([x, y, z] in squares). The
 * game keeps the pitch at 0.3 or more (a player looks down on the bastion); the pictures may come
 * lower, to see the building against the sky.
 */
export async function cam(page, c) {
  await page.evaluate((c) => {
    const v = window.__openbastion.bview;
    v.camGoal = null;
    Object.assign(v.cam, { yaw: c.yaw ?? v.cam.yaw, pitch: c.pitch ?? v.cam.pitch, dist: c.dist ?? v.cam.dist });
    if (c.target) v.cam.target.set(...c.target);
    if (c.fov) { v.camera.fov = c.fov; v.camera.updateProjectionMatrix(); }
    v.updateCamera();
  }, c);
}

/** Trees and rocks of the game's own models round the building, for the stills' scenery. */
export async function scenery(page, { seed = 3, n = 46 } = {}) {
  await page.evaluate(async ({ seed, n }) => {
    const v = window.__openbastion.bview;
    const { loadGLTF } = await import('./js/loadmodel.js');
    const names = ['trees_A_large', 'trees_B_large', 'trees_A_medium', 'trees_B_medium', 'tree_single_A', 'tree_single_B', 'rock_single_A', 'rock_single_C'];
    const models = {};
    for (const m of names) models[m] = (await loadGLTF(`models/${m}.gltf`)).scene;
    const G = new v.root.constructor();
    let s = seed;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    const c = v.cam.target;
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2; const r = 17 + rnd() * 26;
      const x = c.x + Math.cos(a) * r; const z = c.z + Math.sin(a) * r;
      const k = i % 9 === 8 ? names[6 + (i % 2)] : names[Math.floor(rnd() * 6)];
      // None between the camera and the building.
      const cx = Math.sin(v.cam.yaw); const cz = Math.cos(v.cam.yaw);
      if (((x - c.x) * cx + (z - c.z) * cz) / r > 0.8 && r < 34) continue;
      const o = models[k].clone();
      const sc = k.startsWith('rock') ? 2.2 : 3.2 + rnd() * 1.4;
      o.scale.setScalar(sc); o.position.set(x, 0, z); o.rotation.y = rnd() * 6.3;
      o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      G.add(o);
    }
    v.scene.add(G);
    v.__scenery = G;
  }, { seed, n });
}

/**
 * Dusk instead of the game's deep night: the same lit windows, under a sky dome going from deep
 * blue overhead to the last orange at the horizon, with a low warm sun. Only the picture's lights
 * change; the bastion is as the game draws it at night. It stays on through redraws until noDusk().
 */
export async function dusk(page, { glow = 1, light = 1.2 } = {}) {
  await page.evaluate(async ({ glow, light }) => {
    const v = window.__openbastion.bview;
    const THREE = await import('three');
    const HAZE = '#eaa67c';
    if (!v.__build) {
      v.__build = v.build;
      v.__color = v.scene.background;
      v.__upd = v.updateCamera;
      const geo = new THREE.SphereGeometry(320, 48, 24);
      const stops = [[-1, HAZE], [0.004, HAZE], [0.035, '#f0a06e'], [0.09, '#d07c78'], [0.17, '#7a5c88'], [0.3, '#363a6a'], [1, '#141833']];
      const col = new Float32Array(geo.attributes.position.count * 3);
      const a = new THREE.Color(); const b = new THREE.Color();
      for (let i = 0; i < geo.attributes.position.count; i++) {
        const y = geo.attributes.position.getY(i) / 320;
        let k = 1; while (k < stops.length - 1 && y > stops[k][0]) k++;
        const [y0, c0] = stops[k - 1]; const [y1, c1] = stops[k];
        const q = Math.max(0, Math.min(1, (y - y0) / (y1 - y0)));
        a.set(c0); b.set(c1); a.lerp(b, q); // set() takes sRGB to the working (linear) space
        col.set([a.r, a.g, a.b], i * 3);
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      v.__sky = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
      v.__sky.renderOrder = -1;
    }
    v.__glow = glow;
    v.__light = light;
    const look = () => {
      v.scene.background = new THREE.Color(HAZE);
      if (!v.__sky.parent) v.scene.add(v.__sky);
      v.scene.fog.color.set(HAZE);
      v.hemi.color.set('#a8a6dc'); v.hemi.groundColor.set('#4a3a36'); v.hemi.intensity = 1.45 * v.__light;
      v.sun.color.set('#ffb070'); v.sun.intensity = 2.0 * v.__light;
      v.groundMat.color.set('#5b7a40');
      for (const [k, m] of v.mats) if (k.includes('|glass|n')) m.emissiveIntensity = 1.8 * v.__glow;
    };
    v.build = (s, c) => { v.scene.background = v.__color; v.__build.call(v, s, c); look(); };
    // The sun low, to the camera's left whatever the yaw; the dome follows the camera.
    v.updateCamera = () => {
      v.__upd.call(v);
      const t = v.cam.target; const ang = v.cam.yaw + 1.0;
      v.sun.position.set(t.x + Math.sin(ang) * 30, t.y + 9, t.z + Math.cos(ang) * 30);
      v.sun.target.position.copy(t);
      v.__sky.position.copy(v.camera.position);
    };
    look();
    v.updateCamera();
  }, { glow, light });
}

/** Undoes dusk(): the game's own lights from the next drawing on. */
export async function noDusk(page) {
  await page.evaluate(() => {
    const v = window.__openbastion.bview;
    if (!v.__build) return;
    v.build = v.__build; v.updateCamera = v.__upd;
    v.scene.background = v.__color;
    v.scene.remove(v.__sky);
    delete v.__build;
    v.key = '';
    v.sync(v.state, v.ctx, { force: true });
  });
}

// ---------------------------------------------------------------------------------------------
// The countryside: OpenDorf's hex tiles round the keep above, OpenDelve's cellars below.

/** The tiles laid round the keep, in order. */
export const LAND = ['field', 'forest', 'village', 'field', 'meadow', 'forest', 'hills', 'field', 'pasture', 'forest', 'village', 'field', 'forest', 'mountain', 'field', 'forest', 'meadow', 'forest'];
/** Facilities raised on the land, each on the first tile where the rules let it stand. */
export const ABOVE = ['farm', 'lumber', 'market', 'herbgarden', 'watchtower', 'quarry', 'blacksmith', 'barracks', 'well', 'tavern', 'shrine', 'woolshed'];
/** The cellars, piece by piece from the stairs, and what is built in the rooms. */
export const BELOW = ['corridor', 'junction', 'small', 'corridor', 'forge', 'corridor', 'wide', 'vault', 'library'];
export const BELOW_USE = { small: 'storeroom', forge: 'forge', vault: 'vault', wide: 'armoury', library: 'library' };

/** A new countryside bastion, with coin enough. */
export async function foundCountry(page, { name = 'Ravenmoor' } = {}) {
  await page.evaluate(({ name }) => {
    const O = window.__openbastion;
    // From a one-building bastion the page's view is 'plan' or 'house', which newBastion's setMode
    // cannot read for a countryside one: start from the land's view.
    if (O.ui.view !== 'below') O.ui.view = 'above';
    O.newBastion({ name, keep: false, seed: 'store-2' });
    document.getElementById('modal').hidden = true;
  }, { name });
  await act(page, { op: 'settings', toggles: { events: false, attacks: false } });
  await act(page, { op: 'deposit', amount: 8000 });
  for (const [res, n] of [['Bastion.Stone', 300], ['Bastion.Timber', 300], ['Bastion.Iron', 60]]) await act(page, { op: 'adjust', res, delta: n });
}

/** Lays one tile of `feature` on the free spot nearest the keep. */
export async function layTile(page, feature) {
  return page.evaluate(async (feature) => {
    const O = window.__openbastion;
    const kind = { base: 'grass', feature };
    const spots = O.aboveSpots(O.state.above, kind);
    const d = (s) => (Math.abs(s.q) + Math.abs(s.r) + Math.abs(s.q + s.r)) / 2;
    spots.sort((a, b) => d(a) - d(b) || a.q - b.q || a.r - b.r);
    const s = spots[0];
    if (!s) return false;
    return O.act({ op: 'lay', kind, q: s.q, r: s.r, rot: s.rots[0] });
  }, feature);
}

/** Raises a facility on the first tile where it may stand. */
export async function buildAbove(page, type) {
  return page.evaluate(async (type) => {
    const O = window.__openbastion;
    const used = new Set(Object.values(O.state.facilities).flatMap((f) => f.at));
    for (const m of O.state.above.moves) {
      const k = `a:${m.q},${m.r}`;
      if (used.has(k)) continue;
      const ok = await O.act({ op: 'build', type, at: k }).catch(() => false);
      if (ok) return k;
    }
    return false;
  }, type);
}

/** Digs one piece below, joined to the cellars where it first fits. */
export async function digPiece(page, kind) {
  return page.evaluate(async (kind) => {
    const O = window.__openbastion;
    const spots = O.belowSpots(O.state.below, kind, 'dungeon');
    for (const s of spots) for (const o of s.options || [s]) {
      const ok = await O.act({ op: 'dig', kind, style: 'dungeon', x: o.x ?? s.x, y: o.y ?? s.y, rot: o.rot ?? 0 }).catch(() => false);
      if (ok) return `b:${O.state.below.moves.length + 1}`;
    }
    return false;
  }, kind);
}

/** The whole countryside bastion: land, facilities, cellars, the days for building them. */
export async function buildCountry(page) {
  await foundCountry(page);
  for (const f of LAND) if (!(await layTile(page, f))) console.error('could not lay', f);
  for (const t of ABOVE) if (!(await buildAbove(page, t))) console.error('could not build', t);
  for (const k of BELOW) {
    const at = await digPiece(page, k);
    if (!at) { console.error('could not dig', k); continue; }
    if (BELOW_USE[k] && !(await act(page, { op: 'build', type: BELOW_USE[k], at }))) console.error('could not build', BELOW_USE[k], 'in', k);
  }
  await act(page, { op: 'advance', days: 40 });
}

/** One of the two countryside views, shown and framed. */
export async function showLevel(page, which) {
  await page.evaluate((which) => {
    const O = window.__openbastion;
    O.selectPlace(null);
    if (O.ui.view !== which) O.switchView(which);
  }, which);
}

/** A countryside view's camera (OpenDorf's and OpenDelve's: yaw, pitch, dist, target). */
export async function levelCam(page, which, c) {
  await page.evaluate(({ which, c }) => {
    const v = window.__openbastion.views[which];
    v.camGoal = null;
    Object.assign(v.cam, { yaw: c.yaw ?? v.cam.yaw, pitch: c.pitch ?? v.cam.pitch, dist: c.dist ?? v.cam.dist });
    if (c.target) v.cam.target.set(...c.target);
    v.updateCamera();
  }, { which, c });
}
