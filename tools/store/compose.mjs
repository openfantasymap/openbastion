// Composes the store art from the raw pictures of tools/store/capture.mjs, in the game's own look
// (Cinzel and Fredoka, parchment, slate and gold): store/cover.png (1920 × 1080), itch-cover.png
// (630 × 500), itch-banner.png (1920 × 600), itch-banner-960.png (960 × 300) and
// screenshot-1…8.png (1920 × 1080), each with a title line.
//   node tools/store/compose.mjs <raw dir> [out dir = store]
// in the Playwright image (the fonts come from Google Fonts, as in the game).
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const require = createRequire(`${process.env.NODE_PATH || process.cwd()}/`);
const { chromium } = require('playwright');
const [raw = 'raw', out = 'store'] = process.argv.slice(2);

/** A raw picture: its data URL and its size in pixels. */
function pic(name) {
  const f = join(raw, `${name}.png`);
  if (!existsSync(f)) throw new Error(`missing ${f}: run tools/store/capture.mjs first`);
  const b = readFileSync(f);
  return { src: `data:image/png;base64,${b.toString('base64')}`, w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
/**
 * A window onto a picture: `w` × `h` on the page, showing the part of the picture from (x, y), `cw`
 * pixels wide (the height follows), with an optional frame class and label.
 */
function pane(name, { w, h, x = 0, y = 0, cw, cls = '', label = '', above = '' }) {
  const p = pic(name);
  const k = w / (cw || p.w);
  if (above) return `<div class="col" style="gap:14px;align-items:center"><div class="tag">${above}</div>${pane(name, { w, h, x, y, cw, cls, label })}</div>`;
  return `<figure class="pane ${cls}" style="width:${w}px;height:${h}px"><img src="${p.src}" style="width:${p.w * k}px;left:${-x * k}px;top:${-y * k}px">${label ? `<figcaption>${label}</figcaption>` : ''}</figure>`;
}

const FONTS = '<link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@700;900&family=Fredoka:wght@500;600&display=swap" rel="stylesheet">';
const CSS = `
* { box-sizing: border-box; margin: 0; padding: 0; }
:root { --ink: #2b2118; --paper: #f6efdd; --line: #b9a57a; --gold: #b8912f; --slate: #2f3b2a; }
body { overflow: hidden; font-family: 'Fredoka', system-ui, sans-serif; color: var(--ink); }
.page { position: relative; width: 1920px; height: 1080px; overflow: hidden; background: radial-gradient(ellipse at 30% 15%, #faf4e4, #e6d8b4 80%); }
.page.dark { background: radial-gradient(ellipse at 30% 15%, #3b4a34, #1c2419 85%); color: #f4ecd9; }
.head { position: absolute; left: 80px; right: 80px; top: 40px; display: flex; align-items: baseline; gap: 28px; white-space: nowrap; }
.head h2 { font-family: 'Cinzel', Georgia, serif; font-weight: 900; font-size: 52px; line-height: 1.1; }
.head p { font-size: 27px; font-weight: 500; color: #5b4a35; }
.dark .head p { color: #d9ceb2; }
.head::after { content: ''; position: absolute; left: 0; top: 78px; width: 160px; height: 4px; background: var(--gold); }
.body { position: absolute; left: 80px; right: 80px; top: 150px; bottom: 44px; display: flex; gap: 32px; align-items: center; justify-content: center; }
.col { display: flex; flex-direction: column; gap: 28px; }
.row { display: flex; gap: 28px; justify-content: center; }
.pane { position: relative; overflow: hidden; border-radius: 14px; border: 6px solid var(--ink); box-shadow: 0 18px 44px rgba(40, 25, 10, .35); background: var(--ink); flex: none; }
.dark .pane { border-color: #10150e; box-shadow: 0 18px 44px rgba(0, 0, 0, .5); }
.pane img { position: absolute; display: block; max-width: none; }
.pane.phone { border-radius: 40px; border-width: 12px; }
.pane.paper { border: none; border-radius: 2px; background: #fff; }
figcaption, .tag { position: absolute; left: 16px; top: 14px; padding: 6px 16px 7px; border-radius: 999px; background: #f6efddee; border: 1px solid var(--line); font-family: 'Cinzel', Georgia, serif; font-weight: 700; font-size: 24px; color: var(--ink); box-shadow: 0 2px 8px rgba(0,0,0,.25); }
.tag { position: static; align-self: center; }
.arrow { font-size: 64px; color: var(--gold); flex: none; font-weight: 600; }
/* The title over the art. */
.art { position: absolute; inset: 0; }
.art > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.veil { position: absolute; inset: 0; }
.title { position: absolute; color: #f8f0dc; text-shadow: 0 3px 18px rgba(10, 10, 30, .55); }
.title h1 { font-family: 'Cinzel', Georgia, serif; font-weight: 900; line-height: 1; letter-spacing: .01em; white-space: nowrap; }
.title .rule { height: 5px; background: #d9b04a; margin: 26px 0 24px; box-shadow: none; }
.title p { font-weight: 600; line-height: 1.25; color: #f6e8c8; }
.title p.small { font-weight: 500; color: #e9dcc0; margin-top: 14px; }
`;
const html = (w, h, body) => `<!doctype html><html><head><meta charset="utf-8">${FONTS}<style>${CSS} body{width:${w}px;height:${h}px}</style></head><body>${body}</body></html>`;
const shot = (cls, title, line, body) => html(1920, 1080, `<div class="page ${cls}"><div class="head"><h2>${title}</h2><p>${line}</p></div><div class="body">${body}</div></div>`);

const TAG = 'Your party’s stronghold, between adventures.';
const TAG2 = 'Your party’s stronghold,<br>between adventures.';
const art = (name, veil, title) => `<div class="art"><img src="${pic(name).src}"><div class="veil" style="background:${veil}"></div>${title}</div>`;

const PAGES = [
  ['cover.png', 1920, 1080, html(1920, 1080, `<div class="page">${art('dusk-cover', 'linear-gradient(90deg, rgba(14,16,34,.82) 0%, rgba(14,16,34,.62) 26%, rgba(14,16,34,.18) 44%, rgba(14,16,34,0) 56%), linear-gradient(0deg, rgba(14,16,34,.35), rgba(14,16,34,0) 30%)',
    `<div class="title" style="left:96px;top:330px;width:820px"><h1 style="font-size:104px">OpenBastion</h1><div class="rule" style="width:220px"></div>
      <p style="font-size:44px">${TAG2}</p><p class="small" style="font-size:29px">Raise it on the land or as one keep, room by room;<br>run it as the days of the campaign pass.</p></div>`)}</div>`)],
  ['itch-cover.png', 630, 500, html(630, 500, `<div style="position:relative;width:630px;height:500px;overflow:hidden">${art('dusk-itch', 'linear-gradient(180deg, rgba(14,16,34,.55) 0%, rgba(14,16,34,.2) 42%, rgba(14,16,34,0) 60%)',
    `<div class="title" style="left:0;right:0;top:40px;text-align:center"><h1 style="font-size:62px">OpenBastion</h1><div class="rule" style="width:110px;margin:16px auto 14px;height:4px"></div><p style="font-size:24px">${TAG}</p></div>`)}</div>`)],
  ['itch-banner.png', 1920, 600, html(1920, 600, banner())],
  ['itch-banner-960.png', 960, 300, html(960, 300, `<div style="width:1920px;height:600px;transform:scale(.5);transform-origin:0 0">${banner()}</div>`)],
  // The screenshots.
  ['screenshot-1.png', 1920, 1080, shot('', 'Lay the land, dig the cellars', 'Hex tiles round the keep above, rooms below: the stairs join them.', `
    ${pane('country-above', { w: 860, h: 840, label: 'Above ground' })}
    ${pane('country-below', { w: 860, h: 840, label: 'Below ground' })}`)],
  ['screenshot-2.png', 1920, 1080, shot('', 'Draw it on the blueprint, see it rise', 'Rooms, towers, a yard and its gate, storey by storey.', `
    <div class="col">${pane('plan-clean', { w: 760, h: 690, x: 330, y: 60, cw: 1150 })}${pane('ui-plan', { w: 760, h: 130, x: 0, y: 812, cw: 1420 })}</div>
    <div class="arrow">→</div>
    ${pane('style-stone', { w: 900, h: 830, x: 470, y: 150, cw: 980 })}`)],
  ['screenshot-3.png', 1920, 1080, shot('', 'Five styles', 'For the whole building, or wing by wing.', `
    <div class="col" style="gap:24px"><div class="row">${['stone', 'timber', 'dwarven'].map((s) => stylePane(s)).join('')}</div><div class="row">${['elven', 'desert'].map((s) => stylePane(s)).join('')}</div></div>`)],
  ['screenshot-4.png', 1920, 1080, shot('', 'Look inside', 'Cut it open storey by storey: each room furnished by its use.', `
    ${pane('inside-0', { w: 1060, h: 840, x: 330, y: 40, cw: 1240, label: 'Ground floor' })}
    <div class="col">${pane('inside-1', { w: 620, h: 406, x: 380, y: 60, cw: 1200, label: 'First floor' })}${pane('inside-cellar', { w: 620, h: 406, x: 560, y: 200, cw: 880, label: 'Cellar' })}</div>`)],
  ['screenshot-5.png', 1920, 1080, shot('', 'A turn, written out', 'Visitors, trouble and raids; every attack a plain sum in the log.', pane('ui-log', { w: 1392, h: 870 }))],
  ['screenshot-6.png', 1920, 1080, shot('dark', 'Crew and Lair', 'Forged in the Dark rules: scores, heat, downtime, the lair’s rooms.', pane('ui-crew', { w: 1392, h: 870 }))],
  ['screenshot-7.png', 1920, 1080, shot('', 'At the table, together', 'Online rooms, or a Tabula table: each player orders from their own phone.', `
    ${pane('tabula-master', { w: 1200, h: 750, above: 'The master, at the table' })}
    ${pane('tabula-player', { w: 376, h: 814, cls: 'phone', above: 'A player, on a phone' })}`)],
  ['screenshot-8.png', 1920, 1080, shot('', 'On paper, too', 'A bastion sheet with each storey’s plan and the turn log, for black and white.', `
    ${pane('sheet', { w: 860, h: 840, x: 0, y: 0, cw: 1290, cls: 'paper' })}
    ${pane('sheet', { w: 860, h: 840, x: 0, y: 1240, cw: 1290, cls: 'paper' })}`)],
];

function stylePane(s) {
  const name = { stone: 'Stone keep', timber: 'Timber hall', dwarven: 'Dwarven hold', elven: 'Elven spire', desert: 'Desert fort' }[s];
  return pane(`style-${s}`, { w: 560, h: 400, x: 470, y: 150, cw: 1040, label: name });
}
function banner() {
  return `<div style="position:relative;width:1920px;height:600px;overflow:hidden">${art('dusk-banner', 'linear-gradient(90deg, rgba(14,16,34,.8) 0%, rgba(14,16,34,.55) 30%, rgba(14,16,34,0) 52%)',
    `<div class="title" style="left:96px;top:170px;width:760px"><h1 style="font-size:100px">OpenBastion</h1><div class="rule" style="width:200px;margin:22px 0 20px"></div><p style="font-size:40px">${TAG2}</p></div>`)}</div>`;
}

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [file, w, h, doc] of PAGES) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(doc, { waitUntil: 'networkidle' }).catch(() => page.setContent(doc));
  await page.evaluate(() => document.fonts.ready);
  // Nothing may run off its box: a title wider than its block, a caption wider than its pane.
  const over = await page.evaluate(() => [...document.querySelectorAll('.title h1, .title p, .head h2, .head p, figcaption, .tag')].filter((e) => {
    const r = document.createRange(); r.selectNodeContents(e); const t = r.getBoundingClientRect(); const box = (e.closest('.pane') || e.closest('.title') || document.body).getBoundingClientRect();
    return t.left < 8 || t.right > innerWidth - 8 || t.right > box.right + 1 || t.bottom > innerHeight - 4;
  }).map((e) => e.textContent.trim().slice(0, 40)));
  if (over.length) console.error(file, 'runs over:', over);
  await page.screenshot({ path: join(out, file) });
  console.log('composed', file);
}
await browser.close();
