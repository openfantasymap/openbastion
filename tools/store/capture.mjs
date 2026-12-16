// Captures the raw pictures for the store art from a served copy of the game, through its hook
// window.__openbastion (tools/store/stage.mjs builds the bastions): the keep of "One building" at
// dusk and by day in its five styles, cut open; the countryside board and its cellars; the
// page itself (the blueprint, the 3D view, a turn's log, a crew's lair, the printed sheet); with
// TABULA=<lilienstern server> also a Tabula table, a master and a player on a phone. Then
// tools/store/compose.mjs lays them out.
//
//   python3 -m http.server 8517 --bind 127.0.0.1                    (in the repository)
//   docker run --rm --network host -v $PWD:/w -w /w mcr.microsoft.com/playwright:v1.49.1-noble \
//     sh -c 'npm i --no-save playwright@1.49.1 >/dev/null && URL=http://127.0.0.1:8517/ node tools/store/capture.mjs /tmp/raw'
// writes /tmp/raw/*.png; names after the directory capture only those (`node … /tmp/raw keep crew`).
// The Tabula pictures need a lilienstern-server with Tabula on and its test-only unsigned tokens
// (LIL_TABULA=on LIL_TABULA_DEV_UNSIGNED=1, LIL_ORIGINS=<the game's origin>): TABULA=http://127.0.0.1:28741.
import { mkdirSync } from 'node:fs';
import {
  launch, openGame, ob, act, clean, buildKeep, showHouse, cam, dusk, noDusk, scenery, buildCountry, showLevel,
} from './stage.mjs';

const base = process.env.URL || 'http://127.0.0.1:8517/';
const [out = 'raw', ...only] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const want = (k) => !only.length || only.includes(k);
const browser = await launch();
const snap = async (page, name, opts = {}) => { await page.waitForTimeout(opts.wait ?? 1800); await page.screenshot({ path: `${out}/${name}.png`, ...opts.shot }); console.log('captured', name); };
// The page's own size for its screenshots: a laptop's 1280 × 800 drawn at 1.5 (1920 × 1200 pixels).
const UI = { width: 1280, height: 800, scale: 1.5 };
const quiet = (page) => page.addStyleTag({ content: '#toasts { display: none !important; }' });

// ---- The keep, as pictures: dusk for the cover and the banners, the styles by day, cut open.
if (want('styles')) {
  const p = await openGame(browser, { url: base, width: 1920, height: 1080 });
  await buildKeep(p);
  await showHouse(p);
  await clean(p);
  // The five styles by day, from one place.
  for (const style of ['stone', 'timber', 'dwarven', 'elven', 'desert']) {
    await showHouse(p, { style });
    await cam(p, { yaw: 0.72, pitch: 0.5, dist: 33, target: [24.5, 2.6, 25.5] });
    await snap(p, `style-${style}`);
  }
  await showHouse(p, { style: 'stone' });
  await b2close(p);
}

// ---- The keep cut open: storey by storey, furnished by use.
if (want('inside')) {
  const p = await openGame(browser, { url: base, width: 1920, height: 1080 });
  await buildKeep(p);
  await showHouse(p);
  await clean(p);
  // Looking inside: the ground floor and the first floor, furnished by use.
  await showHouse(p, { cut: 0 });
  await cam(p, { yaw: 0.5, pitch: 0.95, dist: 21, target: [24.5, 0, 24.2] });
  await snap(p, 'inside-0');
  await showHouse(p, { cut: 1 });
  await cam(p, { yaw: 0.5, pitch: 0.95, dist: 19, target: [24.5, 2.4, 23.6] });
  await snap(p, 'inside-1');
  await showHouse(p, { cut: -1 });
  await cam(p, { yaw: 0.5, pitch: 1.0, dist: 15, target: [22.5, -2.4, 23.5] });
  await snap(p, 'inside-cellar');
  await b2close(p);
}

// ---- Dusk, the windows lit, trees round the keep: the cover and the banners.
if (want('dusk')) {
  const p = await openGame(browser, { url: base, width: 1920, height: 1080 });
  await buildKeep(p);
  await clean(p);
  // Dusk with the windows lit, trees round it: the cover, the banners.
  await showHouse(p, { cut: 'all', night: true });
  await cam(p, { yaw: 0.95, pitch: 0.16, dist: 40, target: [22, 3.5, 25] });
  await dusk(p);
  await scenery(p);
  // The camera looks at the building's middle moved `side` squares to the left of the picture, so the
  // building stands right of the middle (the title goes on the left), and `up` squares above it.
  const at = (yaw, side, up) => [24 - side * Math.cos(yaw), up, 24.8 + side * Math.sin(yaw)];
  for (const [name, style, w, h, c] of [
    ['dusk-cover', 'stone', 1920, 1080, { yaw: 0.98, pitch: 0.12, dist: 31, fov: 36, target: at(0.98, 6.2, 4.4) }],
    ['dusk-elven', 'elven', 1920, 1080, { yaw: 0.98, pitch: 0.12, dist: 31, fov: 36, target: at(0.98, 7, 4.4) }],
    ['dusk-banner', 'stone', 1920, 600, { yaw: 1.04, pitch: 0.1, dist: 40, fov: 22, target: at(1.04, 9, 3.6) }],
    ['dusk-banner-elven', 'elven', 1920, 600, { yaw: 1.04, pitch: 0.1, dist: 40, fov: 22, target: at(1.04, 9, 4.2) }],
    ['dusk-itch', 'stone', 1260, 1000, { yaw: 0.92, pitch: 0.1, dist: 40, fov: 36, target: at(0.92, -3, 8.5) }],
  ]) {
    await p.setViewportSize({ width: w, height: h });
    await ob(p, () => window.dispatchEvent(new Event('resize')));
    await showHouse(p, { night: true, style });
    await cam(p, c);
    await snap(p, name, { wait: 2500 });
  }
  await noDusk(p);
  await b2close(p);
}

// ---- The keep in the page: the blueprint, the 3D view with its labels, a raid and its log, the sheet.
if (want('keepui')) {
  const p = await openGame(browser, { url: base, ...UI });
  await quiet(p);
  await buildKeep(p, { name: 'Ravenhold' });
  // A few turns of the bastion's life: events on, the forge staffed and at work.
  await act(p, { op: 'settings', toggles: { events: true } });
  await ob(p, async () => {
    const O = window.__openbastion;
    const fid = Object.values(O.state.facilities).find((f) => f.type === 'forge').id;
    await O.act({ op: 'hire', fid, role: 'skilled' });
    await O.act({ op: 'order', fid, order: Object.keys(O.ctx.cat.facilities.forge.orders)[0] });
  });
  // The blueprint, ground floor, the guide open.
  await ob(p, () => { const O = window.__openbastion; O.showSite('plan'); O.ui.tab = 'build'; O.ui.site.storey = 0; O.editor.setStorey(0); O.render(); O.editor.fit(); });
  await snap(p, 'ui-plan');
  // The room card: what a room can become, with the squares each use needs.
  await ob(p, () => { const O = window.__openbastion; const r = Object.values(O.state.plan.rooms).find((x) => x.s === 1 && x.name === 'Study'); O.ui.site.storey = 1; O.editor.setStorey(1); O.editor.select(r.id); O.selectPlace(`r:${r.id}`); });
  await snap(p, 'ui-card');
  // The blueprint alone, as large as the screen lets it be: the ground floor.
  await ob(p, () => { const O = window.__openbastion; O.selectPlace(null); O.editor.select(null); O.ui.site.storey = 0; O.editor.setStorey(0); });
  await clean(p);
  await ob(p, () => window.__openbastion.editor.fit());
  await snap(p, 'plan-clean');
  await clean(p, false);
  // The 3D view, its labels and "Look inside".
  await ob(p, () => { const O = window.__openbastion; O.selectPlace(null); O.ui.tab = 'facilities'; O.showSite('house'); });
  await cam(p, { yaw: 0.72, pitch: 0.62, dist: 30, target: [24.5, 2.2, 25.5] });
  await snap(p, 'ui-house', { wait: 2500 });
  // Turns pass, then a raid: the log writes the sum out; the building shows the damage.
  for (let i = 0; i < 3; i++) await act(p, { op: 'advance', days: 10 });
  const raid = await ob(p, async () => {
    const O = window.__openbastion;
    for (const id of O.ctx.script.attacks.map((x) => x.id)) {
      await O.act({ op: 'raid', id });
      if (Object.values(O.state.facilities).some((f) => f.status === 'damaged')) return id;
    }
    return null;
  });
  console.log('raid', raid);
  await ob(p, () => { const O = window.__openbastion; O.ui.tab = 'log'; O.render(); document.getElementById('panel').scrollTop = 0; });
  await cam(p, { yaw: 0.72, pitch: 0.66, dist: 33, target: [24.5, 3.6, 25] });
  await snap(p, 'ui-log', { wait: 2500 });
  // The sheet, as it prints.
  await ob(p, () => { window.print = () => {}; window.__openbastion.printSheet(); });
  await p.waitForTimeout(800);
  await p.emulateMedia({ media: 'print' });
  await p.setViewportSize({ width: 860, height: 1200 });
  await snap(p, 'sheet', { shot: { fullPage: true } });
  await b2close(p);
}

// ---- The countryside: the board round the keep, and the cellars under it.
if (want('country')) {
  // Square-ish pictures, one for each half of screenshot-1, framed as the game frames them.
  const p = await openGame(browser, { url: base, width: 1032, height: 1008 });
  await buildCountry(p);
  for (const [which, c] of [['above', { yaw: 0.35, pitch: 0.82, k: 0.86 }], ['below', { yaw: 0.3, pitch: 0.95, k: 0.98, right: 1.6 }]]) {
    await showLevel(p, which);
    await clean(p);
    await ob(p, ({ which, c }) => {
      const O = window.__openbastion; const v = O.views[which];
      O.views.frame(O.state, O.ctx);
      const g = v.camGoal; v.camGoal = null;
      v.cam.target.copy(g.target); v.cam.target.x += (c.right || 0) * Math.cos(c.yaw); v.cam.target.z -= (c.right || 0) * Math.sin(c.yaw); v.cam.dist = g.dist * c.k; v.cam.yaw = c.yaw; v.cam.pitch = c.pitch; v.updateCamera();
    }, { which, c });
    await snap(p, `country-${which}`, { wait: 3000 });
  }
  await b2close(p);
}

// ---- A crew's lair (Crew and Lair, Forged in the Dark): a score, downtime, the Crew tab.
if (want('crew')) {
  const p = await openGame(browser, { url: base, ...UI, query: 'rules=forged&site=building' });
  await quiet(p);
  await p.fill('#wChars', 'Isra\nPell\nVey');
  await p.click('#wStart');
  await p.waitForTimeout(1500);
  await ob(p, async () => {
    const O = window.__openbastion;
    const h = O.state.plan.rooms[1].rects[0];
    const plan = (c) => O.act({ op: 'plan', ...c });
    await plan({ do: 'room', s: 0, kind: 'room', rects: [[h[0] + h[2], h[1], 3, 4]] });
    await plan({ do: 'open', s: 0, x: h[0] + h[2] - 1, y: h[1] + 1, d: 'e', t: 'door' });
    await plan({ do: 'room', s: 0, kind: 'room', rects: [[h[0] - 4, h[1], 4, 4]] });
    await plan({ do: 'open', s: 0, x: h[0] - 1, y: h[1] + 1, d: 'e', t: 'door' });
    await O.act({ op: 'build', type: 'quarters', at: 'r:2' });
    await O.act({ op: 'build', type: 'vault', at: 'r:3' });
  });
  await p.click('.tab[data-tab="time"]');
  await p.waitForTimeout(400);
  const answerAll = async () => { for (let i = 0; i < 5; i++) { const b = await p.$('#panel [data-resolve]:not([disabled])'); if (!b) break; await b.click(); await p.waitForTimeout(300); } };
  await p.click('#panel [data-crew="score"]');
  await p.waitForTimeout(400);
  await p.selectOption('#scCoin', '6');
  await p.selectOption('#scExp', '4');
  await p.selectOption('#scTier', '1');
  await p.click('#scGo');
  await p.waitForTimeout(700);
  await answerAll();
  for (const [pc, kind] of [['c1', 'reduce-heat'], ['c2', 'indulge-vice'], ['c3', 'train']]) {
    await p.click(`#panel [data-crew="activity"][data-pc="${pc}"]`);
    await p.waitForTimeout(300);
    await p.check(`input[name=acKind][value="${kind}"]`);
    await p.waitForTimeout(150);
    await p.click('#acGo');
    await p.waitForTimeout(500);
    await answerAll();
  }
  // The lair in town: a timber hall.
  await ob(p, () => window.__openbastion.planAct({ op: 'plan', do: 'style', style: 'timber' }));
  await ob(p, () => { const O = window.__openbastion; O.showSite('house'); document.getElementById('panel').scrollTop = 0; });
  await showHouse(p);
  await cam(p, { yaw: 0.62, pitch: 0.62, dist: 27, target: [24, 2.4, 24.4] });
  await snap(p, 'ui-crew', { wait: 2500 });
  await b2close(p);
}

// ---- A Tabula table: the master's page and a player's phone (needs TABULA=<lilienstern server>).
if (want('tabula') && process.env.TABULA) {
  const tab = process.env.TABULA;
  const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const devToken = (user) => `${b64url({ alg: 'none', typ: 'JWT' })}.${b64url({ sub: `dev:${user}`, preferred_username: user, exp: Math.floor(Date.now() / 1000) + 7200 })}.`;
  const SHEET = { name: 'Wenna Thistlecombe', type: 'character', game: 'dnd5e', system: { currency: { pp: 0, gp: 40, ep: 0, sp: 0, cp: 0 }, attributes: { hp: { value: 12, max: 12, temp: 0 } }, details: { xp: { value: 300 } } }, items: [{ _id: 'cls0000000000001', name: 'Rogue', type: 'class', system: { levels: 2 } }, { _id: 'pot0000000000001', name: 'Potion of Healing', type: 'consumable', system: { quantity: 1 } }] };
  const until = async (pg, fn, arg, what, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await pg.evaluate(fn, arg)) return; await pg.waitForTimeout(200); } throw new Error(`timed out: ${what}`); };
  const M = await openGame(browser, { url: base, ...UI, query: `tabula=${encodeURIComponent(tab)}` });
  await quiet(M);
  await M.fill('#wName', 'Greywatch');
  await M.click('#wStart');
  await M.waitForTimeout(800);
  await act(M, { op: 'settings', toggles: { events: false, attacks: false, buildtime: false } });
  await ob(M, () => window.__openbastion.openTabula());
  await M.fill('#tToken', devToken('mira'));
  await M.click('#tUseToken');
  await M.fill('#tName', 'Thistle Downtime');
  await M.click('#tCreate');
  await until(M, () => !!window.__openbastion.tabula && document.getElementById('modal').hidden, null, 'the master at the table');
  await M.click('#bTabInvite');
  await until(M, () => !!document.getElementById('tabInviteCode'), null, 'an invitation');
  const code = await M.locator('#tabInviteCode').textContent();
  await ob(M, () => { document.getElementById('modal').hidden = true; });
  const P = await openGame(browser, { url: base, phone: true, query: `tabula=${encodeURIComponent(tab)}` });
  await quiet(P);
  await P.locator('#wStart').tap();
  await P.waitForTimeout(800);
  await ob(P, () => window.__openbastion.openTabula());
  await P.fill('#tToken', devToken('wenna'));
  await P.locator('#tUseToken').tap();
  await P.fill('#tInvite', code);
  await P.fill('#tChar', 'Wenna');
  await P.setInputFiles('#tSheet', { name: 'wenna.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(SHEET)) });
  await P.locator('#tJoin').tap();
  await until(P, () => window.__openbastion.tabula?.role === 'player' && document.getElementById('modal').hidden, null, 'the player at the table');
  await until(M, () => window.__openbastion.tabula.st.seats.length === 1, null, 'the seat');
  await ob(M, () => { window.__openbastion.ui.tab = 'party'; window.__openbastion.render(); });
  await M.click('#bTabAttach');
  await until(P, () => !!window.__openbastion.tabula.holding, null, 'the bastion at the player');
  const cid = await ob(P, () => window.__openbastion.tabula.character.id);
  // The master lays land and builds; a herb garden for Wenna, staffed and stocked.
  const garden = await ob(M, async (c) => {
    const o = window.__openbastion;
    for (const feature of ['meadow', 'field', 'forest', 'village', 'field', 'forest']) {
      const k = { base: 'grass', feature };
      const s = o.aboveSpots(o.state.above, k)[0];
      await o.act({ op: 'lay', kind: k, q: s.q, r: s.r, rot: s.rots[0] });
    }
    const at = `a:${o.state.above.moves[0].q},${o.state.above.moves[0].r}`;
    await o.act({ op: 'build', type: 'herbgarden', at });
    const g = Object.values(o.state.facilities).find((f) => f.type === 'herbgarden');
    await o.act({ op: 'give', fid: g.id, owner: c });
    await o.act({ op: 'hire', fid: g.id, role: 'skilled' });
    await o.act({ op: 'adjust', res: 'Bastion.Herbs', delta: 80 });
    return g.id;
  }, cid);
  await until(P, (g) => window.__openbastion.state.facilities[g]?.owner, garden, 'the garden at the player');
  await ob(P, (g) => window.__openbastion.act({ op: 'order', fid: g, order: 'brew' }), garden);
  await until(M, (g) => window.__openbastion.state.facilities[g].order === 'brew', garden, 'the order at the master');
  await ob(M, () => { window.__openbastion.ui.tab = 'time'; window.__openbastion.render(); });
  await M.fill('#iDays', '7');
  await M.click('#bDays');
  await until(P, () => window.__openbastion.state.day === 7, null, 'a week at the player');
  await ob(M, () => { window.__openbastion.ui.tab = 'facilities'; window.__openbastion.render(); });
  await M.locator('select[data-take="Bastion.Stock.potions"]').selectOption('srd.potion-of-healing');
  await M.locator(`[data-to="${cid}"]`).click();
  await until(P, () => { const pr = window.__openbastion.tabula.projection(); return pr && pr.inventory.some((i) => i.name === 'Potion of Healing' && i.qty === 2); }, null, 'the potion on the sheet');
  await ob(M, () => { window.__openbastion.ui.tab = 'party'; window.__openbastion.render(); });
  await M.fill('#tNoteTitle', 'In the herb basket');
  await M.fill('#tNoteText', 'The well behind the hall is not dry.');
  await M.click('#bTabNote');
  await ob(P, () => { window.__openbastion.ui.tab = 'party'; window.__openbastion.render(); });
  await until(P, () => document.body.innerText.includes('not dry'), null, 'the note at the player');
  for (const pg of [M, P]) await ob(pg, () => { const O = window.__openbastion; O.views.frame?.(O.state, O.ctx); });
  await P.evaluate(() => document.getElementById('panel').scrollTo(0, 99999));
  await snap(P, 'tabula-player', { wait: 2500 });
  await ob(M, () => { const el = document.getElementById('panel'); const h = [...el.querySelectorAll('h3, h4, b, strong')].find((e) => /Tabula/.test(e.textContent)); if (h) el.scrollTop = h.offsetTop - 10; });
  await snap(M, 'tabula-master', { wait: 2500 });
  await b2close(M);
  await b2close(P);
}

await browser.close();

async function b2close(page) {
  if (page.errors.length) console.error('page errors:', page.errors.slice(0, 5));
  await page.context().close();
}
