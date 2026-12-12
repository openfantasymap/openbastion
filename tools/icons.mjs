// Draws OpenBastion's icons (icons/*.png) from one SVG: a keep on a green hex above, the arch of
// the cellars below. Run in the Playwright image from the game's folder:
//   docker run --rm -v $PWD:/w -w /w -e NODE_PATH=<node_modules> mcr.microsoft.com/playwright:v1.49.1-noble node tools/icons.mjs
import { createRequire } from 'node:module';
const require = createRequire(`${process.env.NODE_PATH || process.cwd()}/`);
const { chromium } = require('playwright');

export const SVG = (pad = 0) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${100 + 2 * pad} ${100 + 2 * pad}">
  <rect x="${-pad}" y="${-pad}" width="${100 + 2 * pad}" height="${100 + 2 * pad}" rx="${pad ? 0 : 18}" fill="#2f3b2a"/>
  <path d="M50 8 84 27v30L50 76 16 57V27z" fill="#8fb04a" stroke="#1c2418" stroke-width="3"/>
  <path d="M38 54V30h4v-5h4v5h8v-5h4v5h4v24z" fill="#cfc6b0" stroke="#1c2418" stroke-width="2.5" stroke-linejoin="round"/>
  <path d="M46 54v-9a4 4 0 0 1 8 0v9z" fill="#2b2118"/>
  <path d="M50 14v11" stroke="#1c2418" stroke-width="2"/><path d="M50 14h9l-3 3 3 3h-9z" fill="#d8b24a"/>
  <path d="M28 96V80a22 14 0 0 1 44 0v16" fill="#1b1724" stroke="#b8912f" stroke-width="3"/>
  <path d="M38 96h24M41 91h18M44 86h12" stroke="#b8912f" stroke-width="2.5"/>
</svg>`;

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [file, size, pad] of [['favicon-32.png', 32, 0], ['apple-touch-icon.png', 180, 0], ['icon-192.png', 192, 0], ['icon-512.png', 512, 0], ['maskable-512.png', 512, 12]]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${SVG(pad).replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
  await page.screenshot({ path: `icons/${file}`, omitBackground: true });
}
await browser.close();
console.log('icons drawn');
