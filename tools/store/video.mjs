// The store's preview video (about 42 s, 1280 × 720, VP8 WebM, no sound), played through the game's
// hook window.__openbastion with the stage of tools/store/stage.mjs. The title over the keep at dusk;
// the countryside board laid tile by tile round the keep, then the stairs down and the cellars dug;
// a new bastion as one building: its blueprint drawn room by room and the rooms given uses; the keep
// rising in 3D with its scaffolding, the camera turning slowly; a change of style (stone, dwarven,
// elven); "Look inside", storey by storey; the windows lit at night; a raid's damage, then the
// repairs; the end card. The page's bars and dock are hidden; a short caption says what is shown.
//
// WebGL without a GPU is slow (SwiftShader), so the video is not recorded in real time: the page runs
// on Playwright's fake clock, advanced 1/25 s a frame, and each frame is a screenshot piped into the
// ffmpeg that comes with Playwright. Every frame is a whole frame, smooth however slow the machine.
//
//   python3 -m http.server 8517 --bind 127.0.0.1                    (in the repository)
//   docker run --rm --network host -v $PWD:/w -w /w mcr.microsoft.com/playwright:v1.49.1-noble \
//     sh -c 'npm i --no-save playwright@1.49.1 >/dev/null && URL=http://127.0.0.1:8517/ node tools/store/video.mjs'
// writes store/preview.webm (OUT= for another path). FFMPEG= points at another ffmpeg (it needs libvpx
// and the mjpeg decoder).
import { readdirSync, existsSync, statSync } from 'node:fs';
import { spawn } from 'node:child_process';
import {
  launch, openGame, ob, act, clean, buildKeep, foundBuilding, foundCountry, drawRoom, drawStairs, useRoom, KEEP,
  showHouse, cam, dusk, noDusk, scenery, layTile, buildAbove, digPiece, LAND, ABOVE, BELOW, BELOW_USE,
} from './stage.mjs';

const base = process.env.URL || 'http://127.0.0.1:8517/';
const out = process.env.OUT || 'store/preview.webm';
const FPS = 25;
const ffmpeg = process.env.FFMPEG || (() => { const root = process.env.PLAYWRIGHT_BROWSERS_PATH || '/ms-playwright'; const d = existsSync(root) && readdirSync(root).find((x) => x.startsWith('ffmpeg-')); return d ? `${root}/${d}/ffmpeg-linux` : 'ffmpeg'; })();

const browser = await launch();
const p = await openGame(browser, { url: base, width: 1280, height: 720, clock: true });
await p.addStyleTag({ content: `
  #vcap { position: fixed; left: 44px; bottom: 40px; z-index: 90; padding: 10px 22px 12px 18px; border-left: 5px solid #d9b04a; border-radius: 4px 12px 12px 4px;
    background: rgba(24, 26, 20, .62); color: #f8f0dc; font: 700 32px 'Cinzel', Georgia, serif; letter-spacing: .01em; white-space: nowrap; opacity: 0; pointer-events: none; }
  #vtitle { position: fixed; inset: 0; z-index: 91; display: flex; flex-direction: column; justify-content: center; padding-left: 90px; opacity: 0; pointer-events: none;
    background: linear-gradient(90deg, rgba(14,16,34,.82) 0%, rgba(14,16,34,.55) 34%, rgba(14,16,34,0) 62%); color: #f8f0dc; text-shadow: 0 3px 16px rgba(10,10,30,.6); }
  #vtitle h1 { font: 900 92px 'Cinzel', Georgia, serif; line-height: 1; }
  #vtitle i { display: block; width: 170px; height: 5px; background: #d9b04a; margin: 22px 0 20px; }
  #vtitle p { font: 600 34px 'Fredoka', sans-serif; line-height: 1.25; color: #f6e8c8; }
  #vtitle p.url { font: 500 26px 'Fredoka', sans-serif; color: #e9dcc0; margin-top: 16px; }
  #vfade { position: fixed; inset: 0; z-index: 95; background: #0d0f0b; opacity: 0; pointer-events: none; }` });
await ob(p, () => {
  for (const id of ['vcap', 'vtitle', 'vfade']) { const d = document.createElement('div'); d.id = id; document.body.append(d); }
  const O = window.__openbastion;
  window.__v = {
    spin: 0.0025,
    // Each frame: the caption's and the title's opacity, the fade, the camera turning.
    tick({ cap, title, fade, spin }) {
      const c = document.getElementById('vcap');
      if (cap) { c.textContent = cap.text; c.style.opacity = cap.a; } else c.style.opacity = 0;
      document.getElementById('vtitle').style.opacity = title ?? 0;
      document.getElementById('vfade').style.opacity = fade ?? 0;
      const s = spin ?? this.spin;
      const v = O.ui.view === 'house' ? O.bview : O.ui.view === 'below' ? O.views.below : O.ui.view === 'above' ? O.views.above : null;
      if (v && s) { v.cam.yaw += s; }
    },
    titleCard(html) { document.getElementById('vtitle').innerHTML = html; },
  };
});

/** Moves the page's clock on without recording (loading, a command's work). */
async function idle(ms) { for (let t = 0; t < ms; t += 50) { await p.clock.runFor(50); if (t % 500 === 0) await p.waitForTimeout(30); } }

const enc = spawn(ffmpeg, ['-loglevel', 'error', '-y', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', String(FPS), '-i', 'pipe:0',
  '-c:v', 'libvpx', '-b:v', '2200k', '-crf', '8', '-qmin', '4', '-qmax', '36', '-deadline', 'good', '-cpu-used', '1', '-g', '125', '-pix_fmt', 'yuv420p', '-an', out], { stdio: ['pipe', 'inherit', 'inherit'] });
let frames = 0;
const ease = (x) => Math.max(0, Math.min(1, x));
/**
 * A segment of n frames. `cap`: its caption (or [[from frame, text], …]); `title`: the title card's
 * opacity by frame; `each(k)`: Node-side work before frame k (commands, the camera). It fades in from
 * dark over its first frames and out over its last unless told not to.
 */
async function segment(n, { cap = null, title = null, each = null, spin, fadeIn = 6, fadeOut = 6 } = {}) {
  for (let k = 0; k < n; k++) {
    if (each) await each(k);
    let text = null;
    if (Array.isArray(cap)) { for (const [from, t] of cap) if (k >= from) text = t; } else text = cap;
    const starts = Array.isArray(cap) ? cap.map((c) => c[0]) : [0];
    const from = Math.max(...starts.filter((s) => s <= k));
    const next = Math.min(n, ...starts.filter((s) => s > k));
    const a = text ? Math.min(ease((k - from - 4) / 10), ease((next - k - 2) / 8)) : 0;
    const fade = Math.max(fadeIn ? 1 - ease(k / fadeIn) : 0, fadeOut ? 1 - ease((n - 1 - k) / fadeOut) : 0);
    await p.evaluate((t) => window.__v.tick(t), { cap: text ? { text, a } : null, title: title ? title(k) : 0, fade, spin });
    await p.clock.runFor(1000 / FPS);
    const jpg = await p.screenshot({ type: 'jpeg', quality: 92 });
    if (!enc.stdin.write(jpg)) await new Promise((r) => enc.stdin.once('drain', r));
    frames++;
  }
  console.log(`${frames} frames`);
}
const every = (k, step, list, fn) => { if (k % step === 0 && k / step < list.length) return fn(list[k / step], k / step); return null; };

// The keep at dusk, right of the title: the camera looks at a point 10 squares to the picture's left.
const DUSK = { yaw: 0.7, pitch: 0.12, dist: 35, fov: 36, target: [24 - 10 * Math.cos(0.7), 4.6, 24.8 + 10 * Math.sin(0.7)] };

// ---- Before recording: the keep, built, at dusk among trees, for the title card. Every model the
// keep's furniture needs is loaded now, not while recording.
await buildKeep(p);
await showHouse(p, { night: true });
await clean(p);
await cam(p, DUSK);
await dusk(p);
await scenery(p);
await idle(4000);
await p.clock.pauseAt(await p.evaluate(() => Date.now() + 100));
const TITLE = '<h1>OpenBastion</h1><i></i><p>Your party’s stronghold,<br>between adventures.</p>';
await ob(p, (h) => window.__v.titleCard(h), TITLE);

// 1. The title.
await segment(80, { title: (k) => ease((k - 8) / 18), spin: 0.0016, fadeIn: 10 });

// 2. The countryside: tiles laid round the keep, facilities raised; then the cellars.
await noDusk(p);
await ob(p, () => { const v = window.__openbastion.bview; v.scene.remove(v.__scenery); });
await foundCountry(p);
await clean(p);
await ob(p, () => { const O = window.__openbastion; const v = O.views.above; O.views.frame(O.state, O.ctx); v.camGoal = null; v.cam.target.set(0, 0, 0); v.cam.dist = 13; v.cam.pitch = 0.82; v.cam.yaw = 0.2; });
await idle(1500);
const reframe = (which) => ob(p, (w) => { const O = window.__openbastion; O.views.frame(O.state, O.ctx); const v = O.views[w]; if (v.camGoal) v.camGoal.dist *= w === 'above' ? 0.9 : 1.05; }, which);
const above = [...LAND];
await segment(150, {
  cap: 'Lay the land round the keep',
  each: async (k) => {
    if (k % 7 === 2 && above.length) { await layTile(p, above.shift()); if (k % 21 === 2) await reframe('above'); }
    if (k > 40 && k % 14 === 5) { const t = ABOVE.shift(); if (t) await buildAbove(p, t); }
    // The days pass: what is raised stands.
    if (k > 50 && k % 12 === 0) await act(p, { op: 'advance', days: 3 });
  },
});
for (const t of above) await layTile(p, t);
await ob(p, () => { const O = window.__openbastion; O.selectPlace(null); O.switchView('below'); });
await clean(p);
await ob(p, () => { const v = window.__openbastion.views.below; v.camGoal = null; v.cam.yaw = 0.3; v.cam.pitch = 1.0; v.cam.dist = 16; });
await reframe('below');
await idle(400);
const below = [...BELOW];
await segment(100, {
  cap: 'Take the stairs down, dig the cellars',
  each: async (k) => {
    if (k % 9 === 3 && below.length) {
      const kind = below.shift();
      const at = await digPiece(p, kind);
      if (at && BELOW_USE[kind]) await act(p, { op: 'build', type: BELOW_USE[kind], at });
      await reframe('below');
    }
    if (k > 24 && k % 10 === 0) await act(p, { op: 'advance', days: 3 });
  },
});

// 3. One building: the blueprint, drawn room by room; the rooms given uses.
await foundBuilding(p, { name: 'Ravenhold' });
await clean(p);
const planView = (s) => ob(p, (s) => { const O = window.__openbastion; const e = O.editor; O.ui.site.storey = s; e.setStorey(s); e.zoom = 33; e.ox = 640 - 24.5 * 33; e.oy = 360 - 24.6 * 33; e.redraw(); }, s);
await planView(0);
await idle(500);
const ids = {};
const ground = KEEP.map((r, i) => i).filter((i) => KEEP[i].s === 0);
const upper = KEEP.map((r, i) => i).filter((i) => KEEP[i].s === 1);
const others = KEEP.map((r, i) => i).filter((i) => KEEP[i].s !== 0 && KEEP[i].s !== 1);
const g1 = [...ground]; const g2 = [...ground];
await segment(80, {
  cap: [[0, 'Or one building: draw it on the blueprint'], [44, 'Give each room a use']],
  each: async (k) => {
    await planView(0);
    if (k % 8 === 2 && g1.length) { const i = g1.shift(); ids[i] = await drawRoom(p, i); }
    if (k >= 44 && k % 6 === 2 && g2.length) { const i = g2.shift(); await useRoom(p, i, ids[i]); }
  },
  fadeOut: 0,
});
await planView(1);
const u1 = [...upper]; const u2 = [...upper];
await segment(64, {
  cap: 'Storey by storey',
  fadeIn: 0,
  each: async (k) => {
    await planView(1);
    if (k % 7 === 1 && u1.length) { const i = u1.shift(); ids[i] = await drawRoom(p, i); }
    if (k >= 36 && k % 5 === 1 && u2.length) { const i = u2.shift(); await useRoom(p, i, ids[i]); }
  },
});
for (const i of others) { ids[i] = await drawRoom(p, i); await useRoom(p, i, ids[i]); }
await drawStairs(p);
for (const i of [...ground, ...upper]) if (!(await ob(p, (id) => window.__openbastion.state.plan.rooms[id]?.built, ids[i]))) await useRoom(p, i, ids[i]);

// 4. It rises in 3D: scaffolding while each room is built, the days passing.
await showHouse(p);
await clean(p);
await cam(p, { yaw: 0.35, pitch: 0.55, dist: 36, target: [24.5, 2.2, 25] });
await idle(1500);
await segment(140, {
  cap: 'It rises in 3D, scaffolding and all',
  each: async (k) => { if (k > 10 && k % 5 === 0) await act(p, { op: 'advance', days: 1 }); },
  spin: 0.003,
});
await act(p, { op: 'advance', days: 20 });

// 5. Styles: stone, then dwarven, then elven.
const styles = ['dwarven', 'elven'];
await segment(96, {
  cap: 'Five styles: stone, dwarven, elven…',
  each: async (k) => { if (k === 30 || k === 64) await ob(p, (s) => window.__openbastion.planAct({ op: 'plan', do: 'style', style: s }), styles.shift()); },
  spin: 0.003,
});
await ob(p, () => window.__openbastion.planAct({ op: 'plan', do: 'style', style: 'stone' }));

// 6. Look inside, storey by storey (the game's camera glides to each).
const cuts = [1, 0, -1];
await segment(132, {
  cap: [[0, 'Look inside: the first floor'], [44, 'The ground floor'], [88, 'The cellar']],
  each: async (k) => {
    if (k % 44 === 0) {
      await ob(p, (c) => {
        const O = window.__openbastion; O.setSiteOpt({ cut: c }); O.bview.cam.pitch = 0.95;
        // The cellar is small: closer.
        if (c < 0 && O.bview.camGoal) O.bview.camGoal.dist *= 0.55;
      }, cuts.shift());
    }
  },
  spin: 0.002,
});

// 7. Night: the windows lit.
await ob(p, () => { const O = window.__openbastion; O.setSiteOpt({ cut: 'all', night: true }); });
await cam(p, { pitch: 0.42, dist: 34, target: [24.5, 2.6, 25] });
await segment(64, { cap: 'By night, the windows lit', spin: 0.003 });

// 8. A raid breaks walls; the repairs.
await ob(p, () => window.__openbastion.setSiteOpt({ night: false }));
const hit = await ob(p, async () => {
  const O = window.__openbastion;
  for (const id of O.ctx.script.attacks.map((x) => x.id)) {
    await O.act({ op: 'raid', id });
    const d = Object.values(O.state.facilities).filter((f) => f.status === 'damaged');
    if (d.length) return d.map((f) => f.id);
  }
  return [];
});
console.log('damaged', hit);
// The camera on the damaged rooms.
const spot = await ob(p, (hit) => {
  const O = window.__openbastion; let x = 0; let z = 0; let n = 0;
  for (const fid of hit) { const r = O.state.plan.rooms[Number(O.state.facilities[fid].at[0].slice(2))]; for (const [a, b, w, h] of r.rects) { x += (a + w / 2) * w * h; z += (b + h / 2) * w * h; n += w * h; } }
  return n ? [x / n, z / n] : [24.5, 25];
}, hit);
const ya = Math.atan2(spot[0] - 24.5, spot[1] - 25);
// The ground floor cut open, to see the broken walls and the rubble inside.
await ob(p, () => window.__openbastion.setSiteOpt({ cut: 0 }));
await cam(p, { yaw: ya, pitch: 0.85, dist: 20, target: [spot[0], 0.5, spot[1]] });
await idle(300);
await segment(110, {
  cap: [[0, 'A raid: broken walls, rubble'], [52, 'Mend them']],
  each: async (k) => {
    if (k === 52) {
      for (const fid of hit) await act(p, { op: 'repair', fid });
      await ob(p, () => window.__openbastion.setSiteOpt({ cut: 'all' }));
      await cam(p, { pitch: 0.6, dist: 26 });
    }
    if (k > 56 && k % 4 === 0) await act(p, { op: 'advance', days: 1 });
  },
  spin: 0.002,
});

// 9. The end card: the keep at dusk.
await act(p, { op: 'advance', days: 20 });
await showHouse(p, { night: true });
await cam(p, DUSK);
await dusk(p);
await ob(p, () => { const v = window.__openbastion.bview; v.scene.add(v.__scenery); });
await idle(800);
await ob(p, (h) => window.__v.titleCard(h), `${TITLE}<p class="url" style="margin-top:28px;font-weight:600;font-size:32px;color:#f6e8c8">Play free in your browser</p><p class="url">fantasymaps.org/openbastion</p>`);
await segment(100, { title: (k) => ease((k - 6) / 16), spin: 0.0016, fadeOut: 12 });

enc.stdin.end();
await new Promise((r) => enc.on('close', r));
if (p.errors.length) console.error('page errors:', p.errors.slice(0, 5));
await browser.close();
console.log(`${out}: ${frames} frames, ${(frames / FPS).toFixed(1)} s, ${(statSync(out).size / 1e6).toFixed(1)} MB`);
