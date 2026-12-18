// js/storeyplan.js stands alone (only js/i18n.js's words), so other readers of a bastion can
// vendor it (Tabula for Foundry VTT draws a bastion's floor plans with it); js/plan.js and the
// printed sheet use the same function.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { root, shippedSet } from './helpers.mjs';
import * as alone from '../js/storeyplan.js';
import * as plan from '../js/plan.js';
import { compileRules } from '../js/package.js';
import { createBastion } from '../js/engine.js';
import { forget } from '../js/places.js';

test('the storey renderer stands alone, and the sheet\'s plans are its', async () => {
  const imports = [...readFileSync(`${root}js/storeyplan.js`, 'utf8').matchAll(/^import .* from '(.*)';$/gm)].map((m) => m[1]);
  assert.deepEqual(imports, ['./i18n.js']);
  assert.equal(plan.storeyPlan, alone.storeyPlan);
  forget();
  const ctx = compileRules(await shippedSet(), { preset: 'keep' });
  const st = createBastion(ctx, { seed: 'plan', name: 'Hall', preset: 'keep', site: 'building' });
  assert.deepEqual(alone.storeysOf(st.plan), [0]);
  const svg = alone.storeyPlan(st, ctx, 0, { bounds: alone.planBounds(st.plan), nameOf: () => 'The Hall' });
  assert.match(svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  assert.match(svg, /The Hall/);
  assert.equal(alone.storeyName(-1, 'it'), 'Cantina');
});
