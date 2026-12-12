// Store art: composes screenshots of the game (from the Playwright playthroughs: desktop and
// 390 px phone) into the store images, with the title and a line, in the game's look. Run in the
// Playwright image from the game's folder:
//   node tools/store-art.mjs <shots dir>
// and it writes store/cover.png (1920 × 1080), itch-cover.png (630 × 500), itch-banner.png
// (1920 × 600), itch-banner-960.png (960 × 300) and screenshot-1…6.png (1920 × 1080).
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SVG } from './icons.mjs';

const require = createRequire(`${process.env.NODE_PATH || process.cwd()}/`);
const { chromium } = require('playwright');
const dir = resolve(process.argv[2] || 'shots');
const img = (f) => (existsSync(join(dir, f)) ? `data:image/png;base64,${readFileSync(join(dir, f)).toString('base64')}` : null);
const css = `
body { margin: 0; }
.frame { width: var(--w); height: var(--h); position: relative; overflow: hidden; display: flex; align-items: center; gap: 44px; padding: 0 70px; box-sizing: border-box;
  background: radial-gradient(ellipse at 30% 20%, #f8f1de, #e2d4ae 75%); color: #2b2118; font-family: 'Fredoka', system-ui, sans-serif; }
.frame.dark { background: radial-gradient(ellipse at 30% 20%, #3c4b36, #1b1724 80%); color: #f4ecd9; }
.text { flex: 0 0 auto; max-width: 560px; }
h1 { font-family: 'Cinzel', Georgia, serif; font-size: 82px; line-height: 1; margin: 0 0 14px; font-weight: 900; }
h2 { font-family: 'Cinzel', Georgia, serif; font-size: 54px; margin: 0 0 14px; line-height: 1.08; }
p { font-size: 32px; margin: 0; line-height: 1.3; }
.dark p { color: #e6dcc4; }
.rule { height: 4px; width: 200px; background: #b8912f; margin: 18px 0; }
.shots { flex: 1 1 auto; min-width: 0; display: flex; gap: 22px; justify-content: center; align-items: center; }
.phone { width: 250px; flex: none; border-radius: 30px; border: 10px solid #2b2118; box-shadow: 0 24px 60px rgba(40,25,10,.35); background: #2b2118; }
.phone img { width: 100%; display: block; border-radius: 20px; }
.desk { width: 860px; flex: none; border-radius: 12px; border: 8px solid #2b2118; box-shadow: 0 24px 60px rgba(40,25,10,.35); background: #2b2118; }
.desk img { width: 100%; display: block; border-radius: 6px; }
.paper { width: 520px; flex: none; box-shadow: 0 24px 60px rgba(40,25,10,.35); background: #fff; padding: 10px; }
.paper img { width: 100%; display: block; }
`;
const box = (src) => (!src ? '' : /phone/.test(src.k) ? `<div class="phone"><img src="${src.v}"></div>` : /sheet/.test(src.k) ? `<div class="paper"><img src="${src.v}"></div>` : `<div class="desk"><img src="${src.v}"></div>`);
const S = (k) => ({ k, v: img(k) });
const slide = (w, h, cls, title, line, list, h1 = false) => `<html><head><link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@700;900&family=Fredoka:wght@500;600&display=swap" rel="stylesheet"><style>${css}</style></head><body><div class="frame ${cls}" style="--w:${w}px;--h:${h}px">
  <div class="text">${h1 ? `<h1>${title}</h1>` : `<h2>${title}</h2>`}<div class="rule"></div><p>${line}</p></div><div class="shots">${list.filter((x) => x && x.v).map(box).join('')}</div></div></body></html>`;

const browser = await chromium.launch();
const page = await browser.newPage();
async function render(html, w, h, file) {
  await page.setViewportSize({ width: w, height: h });
  await page.setContent(html, { waitUntil: 'networkidle' }).catch(() => page.setContent(html));
  await page.waitForTimeout(400);
  await page.screenshot({ path: join('store', file) });
}
await render(slide(1920, 1080, '', 'OpenBastion', 'Your party’s stronghold, between adventures.<br>Build above and below ground; run it as the days pass.', [S('phone-03-land.png'), S('phone-07-dug.png'), S('online-04-odo-built.png')], true), 1920, 1080, 'cover.png');
await render(slide(1920, 600, '', 'OpenBastion', 'A stronghold for your D&D party', [S('phone-03-land.png'), S('phone-07-dug.png')], true), 1920, 600, 'itch-banner.png');
await render(slide(960, 300, '', 'OpenBastion', 'Your party’s stronghold', [], true), 960, 300, 'itch-banner-960.png');
await render(`<html><head><link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@900&family=Fredoka:wght@500&display=swap" rel="stylesheet"><style>${css} .frame{padding:0 40px;justify-content:center;text-align:center;flex-direction:column;gap:8px} h1{font-size:58px;margin:0} p{font-size:24px} .rule{margin:12px auto}</style></head><body><div class="frame" style="--w:630px;--h:500px">
  <div style="width:130px;height:130px">${SVG(0).replace('<svg ', '<svg width="130" height="130" ')}</div><h1>OpenBastion</h1><div class="rule"></div><p>Your party’s stronghold,<br>between adventures</p></div></body></html>`, 630, 500, 'itch-cover.png');
const slides = [
  ['', 'Lay the land, raise the walls', 'OpenDorf’s hex tiles above ground: fields, woods, villages, and the facilities that work them.', [S('desk-03-land.png')]],
  ['dark', 'Dig the cellars', 'OpenDelve’s rooms below: storerooms, forges, vaults, crypts, a deep mine. The keep’s stairs join the two.', [S('desk-08-below-built.png')]],
  ['', 'Hirelings, orders, the land', 'Every facility is a GlassBox unit: staff it, give it an order, build it where the land suits it.', [S('desk-04-card.png')]],
  ['', 'Days pass, things happen', 'Visitors, opportunities, trouble, omens and raids. Attacks are a plain sum you can read.', [S('desk-14-attack.png')]],
  ['', 'The whole party, online', 'Each player orders their own facilities; the DM lets time pass. The bastion lives in your saves.', [S('online-02-odo-pick.png'), S('online-04-odo-built.png'), S('online-07-odo-log.png')]],
  ['', 'On paper, too', 'A one-page bastion sheet and the turn log, made for black-and-white printing.', [S('desk-16-sheet.png')]],
];
for (const [i, [cls, title, line, list]] of slides.entries()) await render(slide(1920, 1080, cls, title, line, list), 1920, 1080, `screenshot-${i + 1}.png`);
console.log('store art done');
await browser.close();
