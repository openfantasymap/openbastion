// The rules packages: the shipped ones load and validate; a broken custom package is refused
// with errors that name the file, the line and what is wrong.
import test from 'node:test';
import assert from 'node:assert/strict';
import { shippedPackages, shippedSet, schema } from './helpers.mjs';
import { loadPackages, compileRules, RulesError, effectiveParams, togglesOf } from '../js/package.js';
import { validate } from '../js/schema.js';
import { parseToml } from '../js/glassbox/toml.js';

const errorsOf = (fn) => {
  try { fn(); } catch (e) { if (e instanceof RulesError) return e.errors; throw e; }
  return [];
};
const withFile = (pkgs, id, file, edit) => pkgs.map((p) => (p.dir.endsWith(id) ? { ...p, files: { ...p.files, [file]: edit(p.files[file]) } } : p));

test('the shipped packages load, validate against the schema and compile', async () => {
  const set = await shippedSet();
  assert.deepEqual(set.packages.map((p) => p.id), ['srd52-lite', 'openbastion'], 'the setting first, then the bastion that requires it');
  for (const preset of ['hearth', 'keep', 'siege']) {
    const c = compileRules(set, { preset });
    assert.ok(Object.keys(c.cat.facilities).length >= 30);
    assert.ok(c.script.events.length >= 40 && c.script.attacks.length >= 10 && c.script.outcomes.length === 4);
    assert.equal(c.warnings.length, 0);
  }
  assert.equal(compileRules(set, { preset: 'hearth' }).toggles.attacks, false, 'hearth switches attacks off');
  assert.equal(compileRules(set, { preset: 'siege' }).engine.attack_scale, 1.3);
});

test('every shipped manifest and catalogue passes the JSON Schema by itself', async () => {
  const set = await shippedSet();
  for (const p of set.packages) {
    assert.deepEqual(validate({ ...schema, $ref: '#/$defs/manifest' }, p.man, schema), [], p.id);
    for (const f of p.man.catalogues) {
      const { value } = parseToml(p.files[f].replace(/\$[a-z_]+/g, '1'), f);
      assert.deepEqual(validate({ ...schema, $ref: '#/$defs/catalogue' }, value, schema), [], `${p.id}/${f}`);
    }
  }
});

test('the SRD layer carries the exact CC-BY attribution, and only the setting package is not original', async () => {
  const c = compileRules(await shippedSet(), {});
  assert.deepEqual(c.attribution, ['This work includes material from the System Reference Document 5.2.1 (“SRD 5.2.1”) by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.']);
  assert.deepEqual(c.packages.map((p) => [p.id, p.original]), [['srd52-lite', false], ['openbastion', true]]);
});

test('a bad custom package: schema errors name the file, the line and the key', async () => {
  const pkgs = withFile(await shippedPackages(), 'openbastion', 'facilities.toml', (t) => t.replace('id = "farm"\nname = "Farm"', 'id = "farm"\nname = 12').replace('where = "below"\nseat = ["vault"]', 'where = "underground"\nseat = ["vault"]'));
  const errs = errorsOf(() => loadPackages(pkgs, schema));
  assert.ok(errs.some((e) => /facilities\.toml:\d+: facility\[\d+\]\.name: must be a string, not 12/.test(e)), errs.join('\n'));
  assert.ok(errs.some((e) => /facility\[\d+\]\.where: must be one of "above", "below", "either", not "underground"/.test(e)), errs.join('\n'));
});

test('a bad custom package: GlassBox errors come with the file and line', async () => {
  const pkgs = withFile(await shippedPackages(), 'openbastion', 'economy.gbx', (t) => t.replace('    global Bastion.Timber out 4.5\n', '    global Bastion.Timber out lots\n'));
  const errs = errorsOf(() => loadPackages(pkgs, schema));
  assert.equal(errs.length, 1);
  assert.match(errs[0], /^rules\/openbastion\/economy\.gbx:\d+: expected a number after "global Bastion.Timber out"$/);
});

test('a bad custom package: script errors, missing names and missing ends', async () => {
  const base = await shippedPackages();
  let errs = errorsOf(() => loadPackages(withFile(base, 'openbastion', 'events.bst', (t) => t.replace('    foe bandit 2d4+2', '    foe dragonling 2d4+2')), schema));
  assert.match(errs[0], /events\.bst:\d+: there is no creature "dragonling"/);
  errs = errorsOf(() => loadPackages(withFile(base, 'openbastion', 'events.bst', (t) => t.replace('    do attack goblins', '    do attack orcs')), schema));
  assert.match(errs.join('\n'), /do attack orcs: there is no attack orcs/);
  errs = errorsOf(() => loadPackages(withFile(base, 'openbastion', 'events.bst', (t) => `${t}\nevent unfinished\n    table omen\n`), schema));
  assert.match(errs[0], /events\.bst:\d+: event unfinished is missing `end`/);
  errs = errorsOf(() => loadPackages(withFile(base, 'openbastion', 'events.bst', (t) => t.replace('    if facility mine\n', '    if facility moon\n')), schema));
  assert.match(errs[0], /there is no facility "moon"/);
});

test('a bad custom package: a missing requirement, an unknown parameter, a clash of ids', async () => {
  const base = await shippedPackages();
  let errs = errorsOf(() => loadPackages(base.filter((p) => !p.dir.endsWith('srd52-lite')), schema));
  assert.match(errs.join('\n'), /requires the package srd52-lite, which is not loaded/);
  errs = errorsOf(() => loadPackages(withFile(base, 'openbastion', 'lands.gbx', (t) => t.replace('$rent_village', '$rent_villages')), schema));
  assert.match(errs.join('\n'), /lands\.gbx:\d+: unknown parameter \$rent_villages/);
  const clash = { dir: 'rules/mine', origin: 'imported', files: { 'package.toml': 'id = "mine"\nname = "Mine"\nkind = "setting"\nversion = "1.0.0"\nlicense = "CC0-1.0"\ncatalogues = ["c.toml"]\n', 'c.toml': '[[facility]]\nid = "farm"\nname = "Farm again"\nwhere = "above"\nseat = ["grass"]\nbuild = { Coin = 1, days = 1 }\n' } };
  errs = errorsOf(() => loadPackages([...base, clash], schema));
  assert.match(errs.join('\n'), /facility farm is also defined in/);
});

test('a custom package replaces the shipped one of the same id; presets and switches set parameters', async () => {
  const base = await shippedPackages();
  const mine = withFile(base, 'openbastion', 'params.toml', (t) => t.replace('rent_village = 0.5', 'rent_village = 2')).find((p) => p.dir.endsWith('openbastion'));
  const set = loadPackages([...base, { ...mine, origin: 'imported' }], schema);
  assert.equal(set.packages.length, 2);
  assert.equal(set.defaults.rent_village, '2');
  assert.equal(set.packages.find((p) => p.id === 'openbastion').origin, 'imported');
  assert.equal(effectiveParams(set, { preset: 'siege' }).start_coin, '1000');
  assert.equal(effectiveParams(set, { toggles: { upkeep: false } }).srd_wage_skilled, '0');
  assert.equal(togglesOf(set, { preset: 'hearth', toggles: { attacks: true } }).attacks, true, 'a switch overrides its preset');
  assert.throws(() => effectiveParams(set, { params: { nope: 1 } }), /no parameter nope/);
});
