// "Bring your own book": the bastion system a package can declare (sizes, categories, the level
// table, order kinds and outcomes, hirelings, turn length, event tables, an attack rule), the
// editor's model and the package it writes, the templates. Invented content only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { shippedPackages, schema, readText } from './helpers.mjs';
import { testModel, testSet } from './book-fixture.mjs';
import { readPackage, loadPackages, compileRules, RulesError, packageHash } from '../js/package.js';
import { validate } from '../js/schema.js';
import { parseToml } from '../js/glassbox/toml.js';
import { createBastion, apply, fingerprint, allowance, gate, levelOf, sizeOf, nextSize, bookAttack, canBuild } from '../js/engine.js';
import { aboveSpots, forget } from '../js/places.js';
import { toPackage, fromPackage, checkModel, duplicateFacility, ensureIds, rulesFile, readRulesFile, blankModel, trialRun, SUGGESTED_VERBS, NOTICE } from '../js/book.js';
import { lineText } from '../js/text.js';
import { sheetHTML } from '../js/sheet.js';
import { setLang } from '../js/i18n.js';

const errorsOf = (fn) => { try { fn(); } catch (e) { if (e instanceof RulesError) return e.errors; throw e; } return []; };

/** A bastion of the test rules with a few tiles laid; `toggles` for its settings. */
async function bastion(toggles = {}, chars = [{ id: 'c1', name: 'Ada' }, { id: 'c2', name: 'Bo' }]) {
  const { C } = await testSet();
  forget();
  const settings = { preset: 'standard', toggles, params: {} };
  const st = createBastion(C(settings), { seed: 'book', name: 'Testhold', preset: 'standard', toggles, characters: chars });
  const tiles = [];
  for (let i = 0; i < 6; i++) {
    const s = aboveSpots(st.above, { base: 'grass' })[0];
    apply(st, C(st), { op: 'lay', kind: { base: 'grass' }, q: s.q, r: s.r, rot: s.rots[0] });
    tiles.push(`a:${s.q},${s.r}`);
  }
  const A = (cmd) => apply(st, C(st), cmd);
  const fac = (type) => Object.values(st.facilities).find((f) => f.type === type);
  return { st, C, A, tiles, fac };
}

test('the extended schema: a bastion system validates, a wrong one says where', async () => {
  const { pkg } = await testSet();
  const cat = parseToml(pkg.files['book.toml'], 'book.toml').value;
  assert.deepEqual(validate({ ...schema, $ref: '#/$defs/catalogue' }, cat, schema), []);
  const man = parseToml(pkg.files['package.toml'].replace(/\$[a-z_]+/g, '1'), 'package.toml').value;
  assert.deepEqual(validate({ ...schema, $ref: '#/$defs/manifest' }, man, schema), []);
  // A wrong `when`, a size with a bad cost, an amount that is not dice.
  const bad = pkg.files['book.toml'].replace('when = "manual"', 'when = "sometimes"').replace('build = { Coin = 40, days = 3 }', 'build = { Coin = -4, days = 3 }').replace('give = { "Book.widget" = 3 }', 'give = { "Book.widget" = "lots" }');
  const base = await shippedPackages();
  const errs = errorsOf(() => loadPackages([...base, { ...pkg, origin: 'imported', files: { ...pkg.files, 'book.toml': bad } }], schema));
  assert.ok(errs.some((e) => /book\.toml:\d+: event_table\[2\]\.when: must be one of "turn", "order_all", "order_any", "manual", not "sometimes"/.test(e)), errs.join('\n'));
  assert.ok(errs.some((e) => /size\[0\]\.build\.Coin: must be at least 0/.test(e)), errs.join('\n'));
  assert.ok(errs.some((e) => /outcome\[0\]\.give\.Book\.widget: must be a number or dice/.test(e)), errs.join('\n'));
});

test('the model compiles: categories, sizes in order, the level table, order kinds, outcomes, tables, the attack rule', async () => {
  const { set, C } = await testSet();
  assert.deepEqual(set.packages.map((p) => p.id), ['srd52-lite', 'test-rules'], 'the book replaces the original rules, the SRD layer stays');
  const c = C({ preset: 'standard' });
  assert.deepEqual(c.sys.sizes.map((z) => [z.id, z.space]), [['small', 2], ['big', 5]]);
  assert.deepEqual(Object.keys(c.sys.categories), ['plain', 'gated']);
  assert.deepEqual(c.sys.levels.map((l) => l.level), [1, 4, 8]);
  assert.deepEqual(c.sys.orderKinds.map((k) => k.id), ['make', 'tidy', 'call']);
  const a = c.cat.facilities['test-facility-a'];
  assert.deepEqual(a.build, { Coin: 40, days: 3 }, 'built at its size\'s cost');
  assert.deepEqual(c.cat.facilities['test-facility-b'].build, { days: 0 }, 'a granted category costs nothing');
  assert.deepEqual(c.cat.facilities['test-facility-c'].build, { Coin: 15, days: 1 }, 'its own cost wins');
  assert.equal(a.hirelings, 2);
  assert.equal(a.seat[0], 'any');
  assert.equal(c.sys.tables.length, 3);
  assert.equal(c.sys.attack.method, 'dice');
  assert.equal(c.engine.turn_days, 7, 'a 7-day turn');
  assert.equal(c.packages.find((p) => p.id === 'test-rules').private, true);
  // Cross-references are checked.
  const m = testModel();
  m.facilities[0].orders[0].kind = 'juggle';
  const base = await shippedPackages();
  const p2 = toPackage(m);
  p2.files['book.toml'] = p2.files['book.toml'].replace('counts = { gated = 0 }', 'counts = { gated = 0, nope = 2 }');
  const errs = errorsOf(() => loadPackages([...base, { ...p2, origin: 'imported' }], schema));
  assert.ok(errs.some((e) => /there is no order kind juggle/.test(e)), errs.join('\n'));
  assert.ok(errs.some((e) => /level 1: there is no category nope/.test(e)), errs.join('\n'));
});

test('level gates: a minimum level, and the level table\'s count per category', async () => {
  const { st, A, C, tiles } = await bastion();
  const c = C(st);
  assert.equal(levelOf(st, c, 'c1'), 1, 'the starting level');
  assert.equal(allowance(c, 1, 'gated'), 0);
  assert.equal(allowance(c, 5, 'gated'), 1);
  assert.equal(allowance(c, 9, 'gated'), 2);
  assert.equal(allowance(c, 9, 'plain'), Infinity, 'a category that does not count');
  assert.equal(gate(st, c, 'test-facility-b', 'c1').why, 'level');
  assert.throws(() => A({ op: 'build', type: 'test-facility-b', at: tiles[0], by: 'c1' }), /needs level 4/);
  A({ op: 'character', level: { id: 'c1', level: 4 } });
  A({ op: 'build', type: 'test-facility-b', at: tiles[0], by: 'c1' });
  assert.throws(() => A({ op: 'build', type: 'test-facility-b', at: tiles[1], by: 'c1' }), /At level 4 a character may have 1/);
  A({ op: 'character', level: { id: 'c1', level: 8 } });
  A({ op: 'build', type: 'test-facility-b', at: tiles[1], by: 'c1' });
  // Bo, level 1, may not; the DM's bastion-owned facilities are not gated; the switch turns gates off.
  assert.equal(canBuild(st, C(st), 'test-facility-b', tiles[2], 'c2').why, 'level');
  A({ op: 'build', type: 'test-facility-b', at: tiles[2] });
  A({ op: 'settings', toggles: { gates: false } });
  A({ op: 'build', type: 'test-facility-b', at: tiles[3], by: 'c2' });
  assert.equal(Object.values(st.facilities).filter((f) => f.type === 'test-facility-b').length, 4);
  assert.equal(st.characters[0].level, 8);
});

test('sizes: built at a size, enlarged to the next, with its cost and days', async () => {
  const { st, A, C, tiles, fac } = await bastion();
  const coin = st.stores.Coin;
  A({ op: 'build', type: 'test-facility-a', at: tiles[0] });
  assert.equal(st.stores.Coin, coin - 40);
  const f = fac('test-facility-a');
  assert.equal(f.status, 'building');
  assert.equal(sizeOf(C(st), f).id, 'small');
  assert.throws(() => A({ op: 'enlarge', fid: f.id }), /Finish building/);
  // (A refused command leaves the state as it was, as new objects: look the facility up again.)
  let g = fac('test-facility-a');
  A({ op: 'advance', days: 3 });
  g = fac('test-facility-a');
  assert.equal(g.status, 'ready');
  assert.equal(nextSize(C(st), g).id, 'big');
  A({ op: 'enlarge', fid: g.id });
  assert.equal(st.stores.Coin, coin - 70, 'the next size\'s enlarging cost');
  assert.equal(g.pending.size, 'big');
  A({ op: 'advance', days: 2 });
  assert.equal(g.size, 'big');
  assert.equal(nextSize(C(st), g), null);
  assert.throws(() => A({ op: 'enlarge', fid: g.id }), /as large as it gets/);
  // A category that is not enlarged.
  A({ op: 'character', level: { id: 'c1', level: 4 } });
  A({ op: 'build', type: 'test-facility-b', at: tiles[1], by: 'c1' });
  assert.throws(() => A({ op: 'enlarge', fid: fac('test-facility-b').id, by: 'c1' }), /not enlarged/);
});

test('order kinds and outcomes: a cost, days of work, what it makes; a check; defenders; again and again', async () => {
  const { st, A, tiles, fac } = await bastion({ buildtime: false });
  A({ op: 'build', type: 'test-facility-a', at: tiles[0] });
  const f = fac('test-facility-a');
  const coin = st.stores.Coin;
  A({ op: 'order', fid: f.id, order: 'make', option: 'widgets' });
  assert.equal(st.stores.Coin, coin - 10, 'the outcome\'s cost is paid when ordered');
  assert.equal(f.task.left, 7, 'a turn of work when the order says no days');
  A({ op: 'advance', days: 6 });
  assert.equal(st.stores['Book.widget'] || 0, 0);
  A({ op: 'advance', days: 1 });
  assert.equal(st.stores['Book.widget'], 3);
  assert.equal(f.order, null, 'done: the facility is idle again');
  // A check: success gives, failure gives the `fail` goods; the line says which.
  A({ op: 'order', fid: f.id, order: 'make', option: 'gizmo-by-check' });
  A({ op: 'advance', days: 2 });
  const done = st.journal.filter((l) => l.t === 'orderDone').pop();
  assert.ok(done.roll >= 1 && done.roll <= 20 && done.dc === 11);
  if (done.ok) assert.equal(st.stores['Book.gizmo'], 1); else assert.equal(st.stores['Book.widget'], 4);
  assert.throws(() => A({ op: 'order', fid: f.id, order: 'make', option: 'nonsense' }), /Not one of its outcomes/);
  // Defenders from an order.
  A({ op: 'build', type: 'test-facility-b', at: tiles[1] });
  A({ op: 'order', fid: fac('test-facility-b').id, order: 'call', option: 'a-sentry' });
  A({ op: 'advance', days: 2 });
  assert.equal(Object.values(st.defenders).filter((d) => d.kind === 'sentry').length, 2);
  // A standing order goes on until it cannot be paid.
  A({ op: 'build', type: 'test-facility-c', at: tiles[2] });
  const c = fac('test-facility-c');
  A({ op: 'adjust', res: 'Coin', delta: -st.stores.Coin + 3 });
  A({ op: 'order', fid: c.id, order: 'make-on-repeat', option: 'one-widget' });
  A({ op: 'advance', days: 5 });
  assert.equal(st.stores.Coin, 0);
  assert.equal(c.order, null, 'stopped when the coin ran out');
  assert.ok(st.log.flatMap((e) => [...e.lines, ...(e.actions || [])]).concat(st.journal).some((l) => l.t === 'orderStopped'));
  // Every line reads as a sentence, in both languages.
  for (const lang of ['en', 'it']) {
    setLang(lang);
    const c = (await testSet()).C(st);
    for (const l of [...st.journal, ...st.log.flatMap((e) => [...e.lines, ...(e.actions || [])])]) assert.ok(lineText(l, st, c).length > 3, JSON.stringify(l));
  }
  setLang('en');
});

test('event tables: every turn, when an order kind is given to every facility, by hand; rows by the roll', async () => {
  const { st, A, C, tiles, fac } = await bastion({ buildtime: false, attacks: false });
  A({ op: 'build', type: 'test-facility-a', at: tiles[0] });
  A({ op: 'build', type: 'test-facility-c', at: tiles[1] });
  A({ op: 'advance', days: 7 });
  const rolls = (e) => e.lines.filter((l) => l.t === 'tableRoll');
  assert.deepEqual(rolls(st.log[0]).map((l) => l.table), ['test-happenings'], 'only the every-turn table: nobody tidied');
  // Tidy is an order kind only Test Facility A takes here: ordering it there is "every facility that can".
  A({ op: 'order', fid: fac('test-facility-a').id, order: 'tidy' });
  A({ op: 'advance', days: 7 });
  assert.deepEqual(rolls(st.log[1]).map((l) => l.table), ['test-happenings', 'tidy-bonus']);
  assert.equal(st.log[1].lines.find((l) => l.table === 'tidy-bonus').label.en, 'Tidy reward');
  // Built B (which also tidies) but tidy only A: not every facility, no bonus.
  A({ op: 'build', type: 'test-facility-b', at: tiles[2] });
  A({ op: 'order', fid: fac('test-facility-a').id, order: 'tidy' });
  A({ op: 'advance', days: 7 });
  assert.deepEqual(rolls(st.log[2]).map((l) => l.table), ['test-happenings']);
  // The rows match the roll.
  const c = C(st);
  for (const e of st.log) for (const l of rolls(e)) {
    const tb = c.sys.tables.find((x) => x.id === l.table);
    const row = tb.rows.find((r) => l.roll >= r.min && l.roll <= r.max);
    assert.equal(l.label.en, row.label.en);
  }
  // By hand: only the DM, and it does what its row says.
  const w = st.stores['Book.widget'] || 0;
  A({ op: 'roll', table: 'by-hand' });
  assert.equal(st.stores['Book.widget'], w + 5);
  assert.throws(() => A({ op: 'roll', table: 'by-hand', by: 'c1' }), /Only the Dungeon Master/);
  // The events switch stops them.
  A({ op: 'settings', toggles: { events: false } });
  A({ op: 'advance', days: 7 });
  assert.equal(rolls(st.log[st.log.length - 1]).length, 0);
});

test('the attack rule: dice that take defenders, modifiers from facilities, an undefended bastion', async () => {
  const { st, A, C, tiles } = await bastion({ buildtime: false });
  for (let i = 0; i < 3; i++) A({ op: 'recruit', kind: 'sentry' });
  A({ op: 'build', type: 'test-facility-c', at: tiles[0] });
  A({ op: 'build', type: 'test-facility-c', at: tiles[1] });
  A({ op: 'raid', book: true });
  const l = st.log[st.log.length - 1].lines[0];
  assert.equal(l.t, 'bookAttack');
  assert.equal(l.n, 2, '4 dice, one fewer for each Test Facility C');
  assert.deepEqual(l.mods, [{ facility: 'test-facility-c', dice: -2 }]);
  assert.equal(l.hits, l.faces.filter((x) => x <= 2).length);
  assert.equal(Object.keys(st.defenders).length, 3 - Math.min(3, l.hits));
  assert.match(lineText(l, st, C(st)), /^Test raid! 2 d6 \(Test Facility C -2\)/);
  // With no defenders, a facility is damaged instead.
  for (const d of Object.keys(st.defenders)) A({ op: 'release', did: d });
  A({ op: 'raid', book: true, dice: '3' });
  const u = st.log[st.log.length - 1].lines;
  assert.equal(u[0].undefended, true);
  assert.equal(u[1].t, 'damaged');
  // Attacks off: nothing happens.
  A({ op: 'settings', toggles: { attacks: false } });
  assert.equal(bookAttack(st, C(st))[0].t, 'attacksOff');
  // OpenBastion's own sum stays the default of the shipped rules, and a book may pick it.
  const m = testModel();
  m.attack = { method: 'sum', name: 'Sum raid', name_it: '', foes: [{ creature: 'srd.bandit', count: '2' }], modifiers: [], lose_on: [], sides: 6, dice: '', undefended_damage: 0 };
  const { C: C2 } = await testSet(m);
  forget();
  const s2 = createBastion(C2({ preset: 'standard' }), { seed: 'sum', preset: 'standard' });
  apply(s2, C2(s2), { op: 'raid', book: true });
  const sum = s2.log[s2.log.length - 1].lines[0];
  assert.equal(sum.t, 'attack');
  assert.equal(sum.A, 2 * 25 / 25, 'two bandits, SRD XP ÷ 25');
});

test('hirelings come with a facility; a turn is the package\'s length; the printable sheet says the rules are private', async () => {
  const { st, A, C, tiles } = await bastion({ buildtime: false });
  A({ op: 'build', type: 'test-facility-a', at: tiles[0], by: 'c1' });
  const c = C(st);
  assert.equal(c.cat.facilities['test-facility-a'].hirelings, 2);
  A({ op: 'advance', days: 7 });
  assert.equal(st.turn, 1, 'a 7-day turn');
  A({ op: 'settings', turnDays: 10 });
  A({ op: 'advance', days: 10 });
  assert.equal(st.turn, 2, 'the DM may change it');
  for (const lang of ['en', 'it']) {
    setLang(lang);
    const html = sheetHTML(st, C(st));
    assert.match(html, lang === 'en' ? /Rules: your group’s own \(private\)/ : /Regole: del vostro gruppo \(private\)/);
    assert.match(html, /Test Facility A/);
    assert.match(html, lang === 'en' ? /Ada/ : /Ada/);
    assert.match(html, new RegExp(lang === 'en' ? NOTICE.en.slice(0, 30) : NOTICE.it.slice(0, 30)));
  }
  setLang('en');
});

test('the same commands, the same bastion: a book\'s rules stay deterministic', async () => {
  const run = async () => {
    const { st, A, tiles, fac } = await bastion({ buildtime: false });
    A({ op: 'build', type: 'test-facility-a', at: tiles[0] });
    A({ op: 'build', type: 'test-facility-c', at: tiles[1] });
    A({ op: 'recruit', kind: 'sentry' });
    A({ op: 'order', fid: fac('test-facility-a').id, order: 'make', option: 'gizmo-by-check' });
    A({ op: 'advance', days: 60 });
    return fingerprint(st);
  };
  assert.equal(await run(), await run());
});

test('the editor\'s model makes a valid package, and reads back from it unchanged', async () => {
  const m = testModel();
  const pkg = toPackage(m);
  assert.deepEqual(Object.keys(pkg.files).sort(), ['book.gbx', 'book.toml', 'package.toml', 'params.toml']);
  assert.deepEqual(checkModel(m, { setting: (await shippedPackages()).filter((p) => p.dir.endsWith('srd52-lite')), schema }).filter((x) => !x.warn), []);
  const back = fromPackage(pkg.files);
  assert.deepEqual(back, m, 'the model comes back as it was');
  assert.deepEqual(toPackage(back).files, pkg.files, 'and makes the same files');
  // Through the file a group shares, and with a file edited by hand.
  const file = JSON.parse(JSON.stringify(rulesFile(m)));
  assert.deepEqual(file.notice, NOTICE);
  assert.equal(file.hash, packageHash(pkg));
  assert.deepEqual(readRulesFile(file).model, m);
  file.packages[0].files['book.toml'] = file.packages[0].files['book.toml'].replace('name = "Test Facility A"', 'name = "Test Facility A, edited"');
  assert.equal(readRulesFile(file).model.facilities[0].name, 'Test Facility A, edited', 'hand edits win over the stored model');
  // The sum attack writes its script too.
  const s = testModel();
  s.attack.method = 'sum';
  s.attack.foes = [{ creature: 'srd.bandit', count: '1d4' }];
  assert.ok(toPackage(s).files['attacks.bst'].includes('foe srd.bandit 1d4'));
  assert.deepEqual(fromPackage(toPackage(s).files).attack.foes, [{ creature: 'srd.bandit', count: '1d4' }]);
});

test('the editor: ids stay when renamed, duplicates get their own, problems name the item', async () => {
  const m = testModel();
  m.facilities[0].name = 'Renamed';
  ensureIds(m);
  assert.equal(m.facilities[0].id, 'test-facility-a', 'renaming keeps the id (saves keep working)');
  const copy = duplicateFacility(m, m.facilities[0]);
  m.facilities.push(copy);
  ensureIds(m);
  assert.equal(copy.name, 'Renamed (2)');
  assert.equal(copy.id, 'renamed-2');
  assert.deepEqual(copy.orders.map((o) => o.outcomes.length), [2, 0]);
  const setting = (await shippedPackages()).filter((p) => p.dir.endsWith('srd52-lite'));
  m.facilities[1].name = '';
  m.tables[0].rows.push({ min: 3, max: 12, label: 'Overlap', give: [], take: [] });
  m.facilities[0].orders[0].outcomes[0].give.push({ good: 'unobtainium', amount: '2' });
  m.attack.lose_on = [9];
  const problems = checkModel(m, { setting, schema });
  const msg = problems.map((p) => `${p.section}:${p.index}: ${p.message}`).join('\n');
  assert.match(msg, /facilities:1: Facility 2 has no name/);
  assert.match(msg, /events:0: Test happenings: rows .* overlap/);
  assert.match(msg, /facilities:0: Renamed, order 1, outcome 1, makes: there is no good “unobtainium”/);
  assert.match(msg, /attacks:null: a d6 never shows 9/);
  // Suggested verbs are plain verbs, offered, not filled in.
  assert.deepEqual(blankModel().orderKinds, []);
  assert.deepEqual(SUGGESTED_VERBS.map((v) => v.id), ['craft', 'empower', 'harvest', 'maintain', 'recruit', 'research', 'trade']);
});

test('the templates: the blank one has every section and nothing in it; the example uses every feature', async () => {
  const base = await shippedPackages();
  const blank = await readPackage(readText, 'rules/templates/blank');
  const cat = parseToml(blank.files['book.toml'], 'book.toml').value;
  for (const k of ['system', 'category', 'size', 'level', 'order_kind', 'facility', 'defender', 'event_table', 'attack_rule']) assert.ok(k in cat, k);
  for (const k of ['category', 'size', 'level', 'order_kind', 'facility', 'defender', 'event_table']) assert.deepEqual(cat[k], [], k);
  const bset = loadPackages([...base, { ...blank, origin: 'imported' }], schema);
  const bc = compileRules(bset, {});
  assert.equal(Object.keys(bc.cat.facilities).length, 0);
  assert.equal(bc.engine.turn_days, 10, 'OpenBastion\'s own turn length by default');
  assert.equal(bc.sys.attack.method, 'none');
  const ex = await readPackage(readText, 'rules/templates/example');
  const eset = loadPackages([...base, { ...ex, origin: 'imported' }], schema);
  const ec = compileRules(eset, {});
  assert.match(ec.packages.find((p) => p.id === 'example-keep').name, /^Example Keep rules$/);
  assert.ok(ec.sys.sizes.length >= 3 && ec.sys.levels.length >= 3 && ec.sys.tables.some((t) => t.when === 'order_all') && ec.sys.attack.modifiers.length);
  assert.ok(Object.values(ec.cat.facilities).some((f) => Object.values(f.orders).some((o) => o.outcomes.some((x) => x.rollDice))));
  assert.deepEqual(fromPackage(ex.files).facilities.length, 4);
  assert.deepEqual(toPackage(fromPackage(ex.files)).files, ex.files, 'the example is exactly what the editor writes');
  // A trial run on a test bastion: everything built, orders given, turns played, no problems.
  const r = trialRun((s) => compileRules(eset, s), { turns: 3 });
  assert.deepEqual(r.problems, []);
  assert.equal(r.state.turn, 3);
  assert.ok(Object.values(r.state.stores).some((v) => v > 0));
});
