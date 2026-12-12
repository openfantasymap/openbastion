// The printable sheet: everything a table needs on one page, the log after it, in both
// languages, with the SRD attribution, and nothing that needs colour to be read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { shippedSet, ctxFor } from './helpers.mjs';
import { compileRules } from '../js/package.js';
import { createBastion, apply } from '../js/engine.js';
import { sheetHTML } from '../js/sheet.js';
import { setLang } from '../js/i18n.js';
import { aboveSpots, forget } from '../js/places.js';

const set = await shippedSet();
const C = ctxFor(set);

function bastion() {
  forget();
  const st = createBastion(compileRules(set, { preset: 'siege' }), { seed: 'sheet', name: 'Ravenmoor', preset: 'siege', characters: [{ name: 'Kara', player: 'Anna' }], location: { world: 'Planetos', place: 'Westwatch' } });
  const A = (c) => apply(st, C(st), c);
  const k = { base: 'grass', feature: 'village' };
  const s = aboveSpots(st.above, k)[0];
  A({ op: 'lay', kind: k, q: s.q, r: s.r, rot: s.rots[0] });
  A({ op: 'build', type: 'tavern', at: `a:${s.q},${s.r}` });
  A({ op: 'recruit', kind: 'guard' });
  A({ op: 'advance', days: 40 });
  return st;
}

test('the sheet has the maps, facilities, stores, defenders, defence and the log', () => {
  setLang('en');
  const st = bastion();
  const html = sheetHTML(st, C(st), { images: { above: 'data:image/png;base64,AAA', below: 'data:image/png;base64,BBB' } });
  const plain = sheetHTML(st, C(st));
  assert.equal((plain.match(/<svg /g) || []).length, 2, 'two plans');
  assert.ok(plain.includes('>Tavern') && plain.includes('▲ keep'), 'facilities named on the plans, the stairs below');
  assert.ok(!/fill="#(?!fff|eee|000|555)[0-9a-f]{3,6}"/i.test(plain), 'only black, white and greys');
  for (const s of ['Ravenmoor', 'Westwatch, Planetos', 'Kara (Anna)', 'Keep', 'Tavern', 'Coin', 'Food', 'Guard', 'CR 1/8', 'Defence', 'Turn log', 'data:image/png;base64,AAA', 'data:image/png;base64,BBB', 'Siege']) assert.ok(html.includes(s), s);
  assert.ok(html.includes('This work includes material from the System Reference Document 5.2.1'), 'the attribution');
  assert.ok(html.includes('the original OpenBastion rules'));
  assert.equal((html.match(/class="sh-turn"/g) || []).length, Math.min(12, st.log.length));
  assert.ok(!/style="[^"]*color/i.test(html), 'no colours set inline: print CSS decides');
});

test('the sheet without map pictures, and in Italian', () => {
  setLang('it');
  const st = bastion();
  const html = sheetHTML(st, C(st));
  assert.ok(html.includes('Taverna') && html.includes('Registro dei turni') && html.includes('Monete'));
  assert.ok(html.includes('class="sh-plan"') && html.includes('<svg'), 'black-and-white plans of both levels');
  setLang('en');
});
