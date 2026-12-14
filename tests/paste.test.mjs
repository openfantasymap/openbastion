// "Paste from your own book" (js/paste.js): the cleanup of PDF, ebook and OCR text, labels, dice,
// ranges and units, splitting a batch, tables, learning a layout and using it again, asking about
// a word once, the review that adds nothing until confirmed, undo, speed, and privacy (nothing
// goes to the network). Every text here is invented, in several invented layouts
// (tests/paste-fixtures.mjs): no book's names, numbers, wording or layout.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as F from './paste-fixtures.mjs';
import { root, shippedPackages, schema } from './helpers.mjs';
import { fakeIndexedDB } from './fake-idb.mjs';
import {
  normalise, labelOf, parseDice, parseRange, parseMoney, parseDays, parseSpace, parseLevel, parseCount, parseList, parseOutcome, cellsOf,
  PasteSession, SHIPPED_PROFILES, EXAMPLES, exportProfile, importProfile, undoPaste, guessKind, FACILITY_FIELDS,
} from '../js/paste.js';
import { blankModel, checkModel, toPackage, trialRun, rulesFile, readRulesFile } from '../js/book.js';
import { loadPackages, compileRules, packageHash } from '../js/package.js';
import { Library } from '../js/library.js';
import { testModel } from './book-fixture.mjs';

const MAP = { title: 'name', rank: 'level', grade: 'level', kind: 'category', footprint: 'size', room: 'size', staff: 'hirelings', workers: 'hirelings', duties: 'orders', jobs: 'orders', yield: 'outcome', ref: 'source', needs: 'note' };
const setting = async () => (await shippedPackages()).filter((p) => p.dir.endsWith('srd52-lite'));

/** A paste read, its labels mapped as a user would (MAP), its questions answered with the guesses. */
function paste(model, text, { profiles = [], kind = 'auto', map = MAP, answers = {} } = {}) {
  const s = new PasteSession({ model, profiles });
  s.read(text, { kind });
  const unknown = s.labels().filter((l) => !l.known);
  if (unknown.length) s.mapAll(Object.fromEntries(unknown.map((l) => [l.key, map[l.key] || l.guess])));
  const asked = s.questions();
  for (const q of asked) s.answer(q.key, answers[q.key] || { as: q.guess, name: q.text });
  const drafts = s.drafts();
  return { s, unknown, asked, drafts };
}
const acceptAll = (s, drafts) => { for (const d of drafts) s.accept(d.i, d); return s.commit(); };

test('cleanup: ligatures, soft hyphens, smart quotes, dashes, broken and wrapped lines', () => {
  const n = normalise('An oﬃce for “invented” ﬁles and work­\ners who ﬂee.\nRolls 01–40 and 41 – 60, then 17+.\nA long sentence that wraps\nonto the next line, and this-\nline too.\nA word split by a hyphen at the end of a work-\nshop.');
  const t = n.lines.map((x) => x.t);
  assert.equal(t[0], 'An office for "invented" files and workers who flee.');
  assert.equal(t[1], 'Rolls 01-40 and 41-60, then 17+.');
  assert.equal(t[2], 'A long sentence that wraps onto the next line, and thisline too.');
  assert.equal(t[3], 'A word split by a hyphen at the end of a workshop.');
  assert.deepEqual([n.lines[0].from, n.lines[0].to, n.lines[2].from, n.lines[2].to], [0, 1, 3, 5], 'a joined line remembers the lines it came from');
});

test('cleanup: page numbers and running headers or footers (lines that repeat) are left out', () => {
  const text = F.pdfExtract();
  const n = normalise(text);
  assert.deepEqual(n.dropped.map((d) => d.text.trim()), ['An Invented Handbook of Keeps 41', '41', 'An Invented Handbook of Keeps 42', '42', 'An Invented Handbook of Keeps 43', '43']);
  const t = n.lines.map((x) => x.t).filter(Boolean);
  assert.ok(!t.some((x) => /Handbook/.test(x)));
  // The two columns run together on each line are taken apart, the left one first.
  assert.equal(t[0], 'Test Facility E');
  assert.ok(t.indexOf('Test Facility F') > t.indexOf('Yield: Tinker: 1d6 gadgets in 10 days, costs 15 gp'));
  assert.ok(t.includes('A narrow workshop under the stairs, full of invented smells and old tools, where the staff mend what the keep has broken and make the gadgets it sells.'), t.join('\n'));
  // Repeated labels are not headers: "Staff: 1" comes in every facility.
  assert.equal(t.filter((x) => x === 'Staff: 1').length, 3);
});

test('cleanup: OCR slips in numbers and dice are fixed, and the lines are marked to check', () => {
  const n = normalise('Rank: l\nCost: 5OO gp in l0 days\nYield: ld4 gadgets, 1d1O lamps, DC l2\nStaff: O\nA sentence with Oil and lilies in it.');
  const t = n.lines.map((x) => x.t);
  assert.deepEqual(t, ['Rank: 1', 'Cost: 500 gp in 10 days', 'Yield: 1d4 gadgets, 1d10 lamps, DC 12', 'Staff: 0', 'A sentence with Oil and lilies in it.']);
  assert.deepEqual(n.lines.map((x) => x.ocr), [true, true, true, true, false]);
  assert.ok(n.ocr >= 6);
});

test('dice, ranges, money, days, space, levels, counts and lists', () => {
  assert.equal(parseDice('roll d100').text, '1d100');
  assert.equal(parseDice('2d6 gp').text, '2d6');
  assert.equal(parseDice('1d4 + 1 lamps').text, '1d4+1');
  assert.equal(parseDice(normalise('a d% roll').lines[0].t).text, '1d100');
  assert.deepEqual(parseRange('01-40 Quiet'), { min: 1, max: 40, open: false, rest: 'Quiet' });
  assert.deepEqual(parseRange('00 A tinker'), { min: 100, max: 100, open: false, rest: 'A tinker' });
  assert.deepEqual(parseRange('17+ Raid'), { min: 17, max: null, open: true, rest: 'Raid' });
  assert.deepEqual(parseRange('41-75Found coins'), { min: 41, max: 75, open: false, rest: 'Found coins' });
  assert.deepEqual(parseRange('3 to 5: a note'), { min: 3, max: 5, open: false, rest: 'a note' });
  assert.equal(parseRange('500 gp'), null);
  assert.equal(parseMoney('costs 1,200 gp').amount, 1200);
  assert.equal(parseMoney('earns 2d6 gp').amount, '2d6');
  assert.equal(parseMoney('costa 30 mo').amount, 30);
  assert.equal(parseDays('takes 12 days').days, 12);
  assert.equal(parseDays('2 weeks').days, 14);
  assert.equal(parseDays('in 5 giorni').days, 5);
  assert.equal(parseSpace('Snug (16 squares)').space, 16);
  assert.equal(parseSpace('4 x 4 squares').space, 16);
  assert.equal(parseSpace('9 flagstones', 'flagstones').space, 9);
  assert.equal(parseLevel('5th'), 5);
  assert.equal(parseLevel('Level 9+'), 9);
  assert.equal(parseLevel('—'), 0);
  assert.equal(parseCount('two workers'), 2);
  assert.equal(parseCount('none'), 0);
  assert.deepEqual(parseList('Tinker, Barter or Forage'), ['Tinker', 'Barter', 'Forage']);
  const o = parseOutcome('Tinker: 1d4 gadgets in 7 days, costs 20 gp; check 1d20, DC 12');
  assert.deepEqual({ ...o, unsure: undefined }, { name: 'Tinker', give: [{ good: 'gadgets', amount: '1d4' }], cost: 20, days: 7, roll: '1d20', dc: 12, unsure: undefined });
  assert.deepEqual(parseOutcome('earns 2d6 gp').give, [{ good: 'Coin', amount: '2d6' }]);
  assert.deepEqual(parseOutcome('12 or higher on a d20: 1d4 jars of honey, 2 weeks').give, [{ good: 'jars of honey', amount: '1d4' }]);
});

test('labels: "Label: value", bold, a caps run, "Label — value", and "Label. value" when it repeats', () => {
  assert.deepEqual(labelOf('Footprint: Snug'), { label: 'Footprint', value: 'Snug', how: 'colon' });
  assert.deepEqual(labelOf('**Staff.** 2 workers'), { label: 'Staff', value: '2 workers', how: 'bold' });
  assert.deepEqual(labelOf('STAFF 2 workers'), { label: 'STAFF', value: '2 workers', how: 'caps' });
  assert.equal(labelOf('TEST FACILITY C'), null, 'a line all in capitals is a heading');
  assert.deepEqual(labelOf('Grade — 3', { known: new Set(['grade']) }), { label: 'Grade', value: '3', how: 'dash' });
  assert.equal(labelOf('Staff. 2'), null);
  assert.deepEqual(labelOf('Staff. 2', { dots: new Set(['staff']) }), { label: 'Staff', value: '2', how: 'dot' });
  assert.deepEqual(labelOf('Staff 2', { known: new Set(['staff']) }), { label: 'Staff', value: '2', how: 'known' });
  assert.equal(labelOf('A sentence that has no label in it.'), null);
  // "Word — value" with long dashes, learned from the paste itself (the label repeats).
  const dash = new PasteSession({ model: blankModel() });
  dash.read(F.DASHES);
  assert.deepEqual(dash.blocks.map((b) => b.title), ['Test Facility Alpha', 'Test Facility Beta']);
  assert.deepEqual(dash.labels().map((l) => [l.text, l.guess]).sort(), [['Barter', 'order'], ['Crew', 'note'], ['Footprint', 'size'], ['Group', 'note'], ['Tasks', 'note'], ['Tier', 'note'], ['Tinker', 'order'], ['Where', 'note']]);
  dash.mapAll({ tier: 'level', group: 'category', crew: 'hirelings', tasks: 'orders', where: 'source' });
  for (const q of dash.questions()) dash.answer(q.key, { as: q.guess, name: q.text });
  const alpha = dash.drafts()[0];
  assert.deepEqual(alpha.orders.map((o) => [o.verb, o.outcomes.length]), [['Tinker', 1], ['Barter', 1]], 'a list of kinds, then a line for each: one order each, not two');
  assert.equal(alpha.source, 'sheet 3');
  // Lost bold runs: "Word. value" prefixes that repeat in a paste become labels.
  const s = new PasteSession({ model: blankModel() });
  s.read('Test Facility M\nStaff. 2\nFootprint. Snug\n\nTest Facility N\nStaff. 1\nFootprint. Snug');
  assert.deepEqual(s.labels().map((l) => l.text).sort(), ['Footprint', 'Staff']);
  assert.equal(s.blocks.length, 2);
});

test('layout 1, "Label: value": the first paste asks what the labels mean, then reads everything', async () => {
  const model = blankModel();
  const { s, unknown, asked, drafts } = paste(model, F.LABEL_VALUE);
  assert.deepEqual(unknown.map((l) => l.text).sort(), ['Duties', 'Footprint', 'Kind', 'Rank', 'Ref', 'Staff', 'Title', 'Yield'], 'we do not assume what a book calls things: each label is asked');
  // Guesses come from the values' shape only.
  const guess = Object.fromEntries(unknown.map((l) => [l.key, l.guess]));
  assert.equal(guess.title, 'name', 'first in every block, a different short value each time');
  assert.equal(guess.yield, 'outcome', '"Verb: dice, money, days"');
  assert.equal(guess.ref, 'source', '"p. 12"');
  assert.deepEqual(asked.map((q) => `${q.text}:${q.from}`).sort(), ['Barter:order', 'Garrison:size', 'Gated:category', 'Plain:category', 'Snug:size', 'Tinker:order']);
  assert.equal(drafts.length, 2);
  const a = drafts[0];
  assert.deepEqual({ name: a.name, category: a.category, level: a.level, size: a.size, hirelings: a.hirelings, source: a.source }, { name: 'Test Facility A', category: 'Plain', level: 3, size: 'Snug', hirelings: 2, source: 'p. 12' });
  assert.deepEqual(a.orders.map((o) => [o.verb, o.outcomes.map((x) => [x.name, x.give, x.cost, x.days])]), [['Tinker', [['Gadgets', [{ good: 'gadgets', amount: '1d4', isNew: true }], 20, 7]]], ['Barter', [['Coin', [{ good: 'Coin', amount: '2d6' }], 0, null]]]]);
  assert.deepEqual(drafts[1].orders[0].outcomes[0].roll, '1d20');
  assert.equal(drafts[1].orders[0].outcomes[0].dc, 12);
  assert.equal(a.unsure.size, 0, 'nothing to check: every field came from a label the user mapped');
  assert.deepEqual(a.src.name, [0]);
  assert.deepEqual(a.src.orders, [5, 6, 7], 'each field knows the line it came from');
  // Commit: the model gets the facilities, and what they need (categories, sizes, kinds, goods).
  const r = acceptAll(s, drafts);
  assert.deepEqual(r.summary, { added: 2, updated: 0, tables: 0, levels: 0, sizes: 2, categories: 2, kinds: 2, goods: 2 });
  assert.deepEqual(r.model.orderKinds.map((k) => k.name), ['Tinker', 'Barter']);
  assert.deepEqual(r.model.goods.map((g) => [g.name, g.unit]), [['Gadgets', 'gadgets'], ['Lamps', 'lamps']]);
  assert.equal(r.model.facilities[0].orders[0].outcomes[0].give[0].good, 'gadgets');
  // The usual checks pass, and the rules can be tried.
  const set = await setting();
  assert.deepEqual(checkModel(r.model, { setting: set, schema }).filter((p) => !p.warn), []);
  const ls = loadPackages([...set, { ...toPackage(r.model), origin: 'imported' }], schema);
  const trial = trialRun((st) => compileRules(ls, st), { turns: 3 });
  assert.deepEqual(trial.problems, []);
  assert.ok(trial.state.stores['Book.gadgets'] > 0, 'the pasted orders make what they say');
});

test('a learned layout is used again: the second paste asks nothing and fills every field', () => {
  const first = paste(blankModel(), F.LABEL_VALUE);
  const r1 = acceptAll(first.s, first.drafts);
  assert.ok(r1.profile && !r1.profile.builtin, 'a profile of the user\'s own, from the generic one');
  assert.equal(r1.profile.labels.footprint, 'size');
  assert.equal(r1.profile.values.garrison.as, 'size');
  assert.deepEqual(r1.model.pasteProfiles.map((p) => p.id), [r1.profile.id], 'kept in the private package too');
  // Another visit: the profile comes from IndexedDB (or the package) and is chosen by itself.
  const s = new PasteSession({ model: r1.model, profiles: r1.model.pasteProfiles });
  s.read(F.LABEL_VALUE_2);
  assert.equal(s.profile.id, r1.profile.id);
  assert.deepEqual(s.labels().filter((l) => !l.known), []);
  assert.deepEqual(s.questions(), []);
  const d = s.drafts();
  assert.deepEqual(d.map((x) => [x.name, x.category, x.level, x.size, x.hirelings, x.unsure.size]), [['Test Facility K', 'Plain', 2, 'Snug', 3, 0], ['Test Facility L', 'Gated', 7, 'Garrison', 2, 0]]);
  const r2 = acceptAll(s, d);
  assert.equal(r2.model.facilities.length, 4);
  assert.equal(r2.summary.kinds + r2.summary.categories + r2.summary.sizes + r2.summary.goods, 0, 'nothing new: all known from the first paste');
  assert.equal(r2.profile, null, 'nothing new learned');
});

test('a word the rules do not know is asked once, and the answer is remembered ("Garrison": a size? an order?)', () => {
  const model = blankModel();
  // "Garrison" twice (as a size): one question.
  const s = new PasteSession({ model });
  s.read(`${F.LABEL_VALUE}\n${F.LABEL_VALUE.replaceAll('Test Facility', 'Other Facility')}`);
  s.mapAll(MAP);
  const q = s.questions().find((x) => x.key === 'garrison');
  assert.equal(q.count, 2);
  assert.equal(s.questions().filter((x) => x.key === 'garrison').length, 1);
  // The user says it is an order kind: the facility gets an order "Garrison", and no size.
  s.answer('garrison', { as: 'order', name: 'Garrison' });
  for (const x of s.questions()) s.answer(x.key, { as: x.guess, name: x.text });
  const b = s.drafts().find((d) => d.name === 'Test Facility B');
  assert.equal(b.size, '');
  assert.deepEqual(b.orders.map((o) => o.verb), ['Tinker', 'Garrison']);
  const r = acceptAll(s, s.drafts());
  assert.deepEqual(r.profile.values.garrison, { as: 'order', name: 'Garrison' });
  // Next time: not asked.
  const again = new PasteSession({ model: blankModel(), profiles: [r.profile] });
  again.read(F.LABEL_VALUE_2);
  assert.ok(!again.questions().some((x) => x.key === 'garrison'));
});

test('layout 2, a heading then bullets: capitals, odd bullets, a nested list of orders', () => {
  const { s, unknown, drafts } = paste(blankModel(), F.HEADING_BULLETS);
  assert.deepEqual(s.blocks.map((b) => b.title), ['TEST FACILITY C', 'TEST FACILITY D']);
  assert.equal(unknown.find((l) => l.key === 'jobs').guess, 'orders', 'a label with a list of "Verb: …" under it');
  assert.ok(!unknown.some((l) => l.key === 'forage'), 'the orders under it are not labels');
  const [c, d] = drafts;
  assert.equal(c.name, 'Test Facility C', 'a heading in capitals becomes a name');
  assert.equal(c.size, 'Ample');
  assert.equal(c.space, 9);
  assert.equal(c.hirelings, 1, '"one"');
  assert.ok(c.unsure.has('hirelings'), 'a word for a number is marked to check');
  assert.deepEqual(c.notes, ['Needs: level 4 and a lantern', 'A quiet hall with a long table, invented for the tests.']);
  assert.deepEqual(c.orders.map((o) => [o.verb, o.outcomes.map((x) => [x.give, x.cost, x.days])]), [['Forage', [[[{ good: 'bundles of herbs', amount: '2', isNew: true }], 0, 5]]], ['Muster', [[[{ good: 'recruits', amount: '1d4', isNew: true }], 10, null]]]]);
  assert.equal(d.orders[0].outcomes[0].give[0].amount, '3');
  const r = acceptAll(s, drafts);
  assert.deepEqual(r.model.sizes.map((z) => [z.name, z.space]), [['Ample', 9], ['Snug', 4]], 'new sizes take the space the text gives');
});

test('layout 3, a PDF extract: columns, page headers and hyphenated breaks', () => {
  const { s, drafts } = paste(blankModel(), F.pdfExtract());
  assert.deepEqual(drafts.map((d) => d.name), ['Test Facility E', 'Test Facility F', 'Test Facility G', 'Test Facility H']);
  const e = drafts[0];
  assert.equal(e.level, 2);
  assert.deepEqual(e.orders[0].outcomes[0].give, [{ good: 'gadgets', amount: '1d6', isNew: true }]);
  assert.equal(e.orders[0].outcomes[0].cost, 15, 'the outcome went on the next line in the PDF');
  assert.equal(e.orders[0].outcomes[0].days, 10);
  assert.match(e.notes[0], /^A narrow workshop under the stairs/);
  assert.match(drafts[1].notes[0], /every gadget the workshop next door makes\.$/);
  assert.equal(s.norm.dropped.length, 6);
});

test('layout 4, OCR noise: ligatures and misread digits fixed, the fields from those lines marked to check', () => {
  const { drafts } = paste(blankModel(), F.OCR);
  const [i, j] = drafts;
  assert.equal(i.level, 1);
  assert.equal(i.space, 16);
  assert.deepEqual(i.orders[0].outcomes[0].give, [{ good: 'gadgets', amount: '1d4', isNew: true }]);
  assert.equal(i.orders[0].outcomes[0].cost, 50);
  assert.equal(i.orders[0].outcomes[0].days, 10);
  assert.equal(i.source, 'p. 30');
  assert.deepEqual(i.notes, ['An office for "invented" files and workers who flee at dusk.']);
  for (const f of ['level', 'size', 'orders', 'source']) assert.ok(i.unsure.has(f), `${f} came from a line with an OCR fix`);
  assert.equal(j.hirelings, 0, '"O" read as zero');
  assert.deepEqual([j.orders[0].outcomes[0].roll, j.orders[0].outcomes[0].dc], ['1d20', 12], 'the check, not the coin dice');
  assert.deepEqual(j.orders[0].outcomes[0].give, [{ good: 'Coin', amount: '2d6' }]);
});

test('layout 5, tables: an event table with tabs, pipes, aligned spaces, or run together', () => {
  const read = (text, kind = 'auto', model = blankModel()) => { const s = new PasteSession({ model }); s.read(text, { kind }); return { s, d: s.drafts()[0] }; };
  assert.equal(guessKind(F.EVENTS_TABS), 'events');
  assert.equal(guessKind(F.EVENTS_PIPES), 'events');
  assert.equal(guessKind(F.LABEL_VALUE), 'facilities');
  let { d } = read(F.EVENTS_TABS);
  assert.equal(d.name, 'Test happenings');
  assert.equal(d.dice, '1d100');
  assert.ok(!d.unsure.has('dice'), 'the dice come from the title');
  assert.deepEqual(d.rows.map((r) => [r.min, r.max, r.label]), [[1, 40, 'Quiet days'], [41, 65, 'Found coins: gain 2d6 gp'], [66, 85, 'A leaky roof'], [86, 99, 'An invented raid'], [100, 100, 'A travelling tinker']]);
  assert.equal(d.rows[2].text, 'The stores lose 10 gp to the water and the mould.', 'a wrapped row is put back together');
  assert.deepEqual(d.rows[1].give, [{ good: 'Coin', amount: '2d6' }]);
  assert.deepEqual(d.rows[2].take, [{ good: 'Coin', amount: '10' }]);
  assert.ok(d.rows[3].attack && d.rows[3].unsure.has('effects'), 'an attack is suggested, to check');
  ({ d } = read(F.EVENTS_PIPES));
  assert.equal(d.dice, '1d6');
  assert.deepEqual(d.rows.map((r) => [r.min, r.max, r.label, r.text]), [[1, 2, 'Quiet days', 'Nothing stirs.'], [3, 4, 'Found coins', 'The staff find 2d6 gp.'], [5, 5, 'Leaky roof', 'Pay 5 gp for repairs.'], [6, 6, 'Invented raid', 'Raiders at the gate.']]);
  assert.deepEqual(d.rows[2].take, [{ good: 'Coin', amount: '5' }]);
  ({ d } = read(F.EVENTS_SPACES));
  assert.equal(d.dice, '1d6');
  assert.ok(d.unsure.has('dice'), 'dice guessed from the highest roll are marked to check');
  assert.deepEqual(d.rows.map((r) => [r.min, r.max]), [[1, 3], [4, 5], [6, 6]], '"6+" runs to the top of the dice');
  ({ d } = read(F.EVENTS_RUNON));
  assert.deepEqual(d.rows.map((r) => [r.min, r.max, r.label]), [[1, 40, 'Nothing stirs'], [41, 75, 'Found coins: gain 2d6 gp'], [76, 100, 'An invented raid at the gate']]);
  assert.deepEqual(cellsOf('| a | b |'), ['a', 'b']);
  assert.equal(cellsOf('|---|---|'), null);
  // Added as a table of the rules, which the checks accept.
  const { s } = read(F.EVENTS_TABS);
  const r = acceptAll(s, s.drafts());
  assert.deepEqual(r.model.tables.map((t) => [t.name, t.dice, t.rows.length]), [['Test happenings', '1d100', 5]]);
});

test('layout 5, tables: the level table and sizes, with pipes, tabs and aligned spaces', async () => {
  const model = testModel();
  let s = new PasteSession({ model });
  s.read(F.LEVELS_PIPES, { kind: 'levels' });
  let d = s.drafts()[0];
  assert.deepEqual(d.rows.map((r) => [r.level, r.counts[1]]), [[1, 0], [4, 1], [8, 2], [12, 3]]);
  assert.equal(s.labels()[0].field, 'cat:Gated', 'a column named like a category is that category');
  let r = acceptAll(s, [d]);
  assert.deepEqual(r.model.levels.map((l) => [l.level, l.counts.gated]), [[1, 0], [4, 1], [8, 2], [12, 3]]);
  s = new PasteSession({ model });
  s.read(F.LEVELS_SPACES, { kind: 'levels' });
  assert.deepEqual(s.labels().map((l) => [l.text, l.field, l.known]), [['Gated', 'cat:Gated', true], ['Lofty', 'cat:Lofty', false]], 'an unknown column is asked (a new category, by default)');
  d = s.drafts()[0];
  assert.deepEqual(d.rows.map((r2) => [r2.level, r2.counts[1], r2.counts[2]]), [[1, 0, 0], [4, 1, 0], [8, 2, 1]], '"—" is none');
  r = acceptAll(s, [d]);
  assert.equal(r.model.categories.find((c) => c.name === 'Lofty').counts, true);
  s = new PasteSession({ model: blankModel() });
  s.read(F.SIZES_SPACES, { kind: 'sizes' });
  d = s.drafts()[0];
  assert.deepEqual(d.rows.map((z) => [z.name, z.space, z.build.coin, z.build.days]), [['Snug', 4, 200, 10], ['Ample', 9, 450, 20], ['Garrison', 16, 900, 35]]);
  s = new PasteSession({ model: blankModel() });
  s.read(F.SIZES_TABS, { kind: 'sizes' });
  d = s.drafts()[0];
  assert.deepEqual(d.rows.map((z) => [z.name, z.space, z.build.coin, z.build.days]), [['Snug', 4, 200, 10], ['Ample', 9, 450, 20]], 'no header: columns by what they hold');
  // A column mapped by hand is remembered for the next table.
  s.mapLabel('sizes:column 4', 'edays');
  assert.equal(s.drafts()[0].rows[0].enlarge.days, 10);
  r = acceptAll(s, s.drafts());
  assert.equal(r.profile.columns['sizes:column 4'], 'edays');
  assert.deepEqual(checkModel(r.model, { setting: await setting(), schema }).filter((p) => !p.warn), []);
});

test('a batch splits into facilities, and the split can be adjusted: merge, split, leave out', () => {
  const s = new PasteSession({ model: blankModel() });
  s.read(`Some words before the first facility, from the chapter's start.\n\n${F.HEADING_BULLETS}`);
  assert.deepEqual(s.blocks.map((b) => [b.title, b.skip]), [["Some words before the first facility, from the chapter's start.", true], ['TEST FACILITY C', false], ['TEST FACILITY D', false]], 'text before the first one is shown, left out');
  assert.equal(s.drafts().length, 2);
  s.merge(2);
  assert.equal(s.blocks.length, 2);
  assert.equal(s.drafts().length, 1);
  const at = s.lines.findIndex((x) => x.t === 'TEST FACILITY D');
  s.split(at);
  assert.deepEqual(s.blocks.map((b) => b.title), ["Some words before the first facility, from the chapter's start.", 'TEST FACILITY C', 'TEST FACILITY D']);
  s.toggleSkip(2);
  assert.deepEqual(s.drafts().map((d) => d.name), ['Test Facility C']);
  // Adjustments survive a label being mapped (which reads the blocks again).
  s.mapLabel('room', 'size');
  assert.equal(s.blocks.length, 3);
  // Splitting by blank lines when there are no headings or repeated labels.
  const b = new PasteSession({ model: blankModel() });
  b.read('Test Facility P\nA small invented shed.\n\nTest Facility Q\nAn invented loft.\n\nTest Facility R\nAn invented cellar.');
  assert.deepEqual(b.blocks.map((x) => x.title), ['Test Facility P', 'Test Facility Q', 'Test Facility R']);
});

test('the review adds nothing until confirmed; a skipped draft is left out; a whole paste can be undone', () => {
  const model = testModel();
  const before = structuredClone(model);
  const { s, drafts } = paste(model, F.LABEL_VALUE);
  // Read, mapped, answered, drafts made, one accepted: the model is as it was.
  s.accept(drafts[0].i, drafts[0]);
  s.skip(drafts[1].i);
  assert.deepEqual(model, before, 'nothing changes before commit');
  // The review's edits go into the draft, and only the accepted one is added.
  drafts[0].name = 'Test Facility A, edited';
  s.accept(drafts[0].i, drafts[0]);
  const r = s.commit();
  assert.deepEqual(model, before, 'commit returns a new model; the one passed in is not touched');
  assert.equal(r.model.facilities.length, before.facilities.length + 1);
  assert.ok(r.model.facilities.some((f) => f.name === 'Test Facility A, edited'));
  assert.equal(r.model.facilities.filter((f) => f.name === 'Test Facility B').length, before.facilities.filter((f) => f.name === 'Test Facility B').length, 'the skipped one is not added');
  // Undo: the rules as they were, exactly.
  assert.deepEqual(undoPaste(r.undo), before);
  // Pasting a facility of the same name replaces it and keeps its id (saves keep working).
  const again = paste(r.model, 'Title: Test Facility A, edited\nStaff: 4', { profiles: r.model.pasteProfiles });
  const id = r.model.facilities.find((f) => f.name === 'Test Facility A, edited').id;
  const r2 = acceptAll(again.s, again.drafts);
  assert.equal(r2.summary.updated, 1);
  assert.equal(r2.model.facilities.find((f) => f.id === id).hirelings, 4);
});

test('speed: a chapter of 60 invented facilities is read in well under a second', () => {
  const text = F.batch(60);
  const t0 = performance.now();
  const { s, drafts } = paste(blankModel(), text);
  const r = acceptAll(s, drafts);
  const ms = performance.now() - t0;
  assert.equal(drafts.length, 60);
  assert.equal(r.model.facilities.length, 60);
  assert.ok(drafts.every((d) => d.unsure.size === 0), 'all from mapped labels');
  assert.match(drafts[5].notes[0], /^An invented note about test facility 6, which wraps onto a second line in the paste\.$/);
  assert.ok(ms < 600, `took ${ms.toFixed(0)} ms`);
  // With the layout learned, a second chapter is read again quickly, asking nothing.
  const t1 = performance.now();
  const s2 = new PasteSession({ model: r.model, profiles: r.model.pasteProfiles });
  s2.read(text.replaceAll('Test Facility', 'Second Facility'));
  assert.deepEqual(s2.questions(), []);
  assert.equal(s2.drafts().length, 60);
  assert.ok(performance.now() - t1 < 400);
});

test('privacy, the language-model option off: nothing pasted goes to the network', async () => {
  const calls = [];
  const saved = { fetch: globalThis.fetch, XMLHttpRequest: globalThis.XMLHttpRequest, WebSocket: globalThis.WebSocket, sendBeacon: globalThis.navigator?.sendBeacon };
  globalThis.fetch = (...a) => { calls.push(['fetch', a]); throw new Error('no network'); };
  globalThis.XMLHttpRequest = function XHR() { calls.push(['xhr']); };
  globalThis.WebSocket = function WS() { calls.push(['ws']); };
  try {
    // The paste box's modules load without a word to anyone (the OpenRouter client is made only when the option is turned on).
    await import('../js/extract.js');
    await import('../js/openrouter.js');
    for (const text of [F.LABEL_VALUE, F.HEADING_BULLETS, F.pdfExtract(), F.OCR, F.batch(10)]) {
      const { s, drafts } = paste(blankModel(), text);
      acceptAll(s, drafts);
    }
    for (const [text, kind] of [[F.EVENTS_TABS, 'events'], [F.LEVELS_PIPES, 'levels'], [F.SIZES_SPACES, 'sizes']]) {
      const s = new PasteSession({ model: testModel() });
      s.read(text, { kind });
      acceptAll(s, s.drafts());
    }
  } finally {
    Object.assign(globalThis, { fetch: saved.fetch, XMLHttpRequest: saved.XMLHttpRequest, WebSocket: saved.WebSocket });
  }
  assert.deepEqual(calls, []);
  // And the code itself has no way to: no network calls, no dynamic imports, no remote URLs.
  const code = (f) => readFileSync(root + f, 'utf8').replace(/^\s*\/\/.*$/gm, '');
  for (const f of ['js/paste.js', 'js/pastebox.js', 'js/extract.js']) {
    assert.doesNotMatch(code(f), /\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource|(?<![\w.])import\s*\(|https?:\/\//, f);
  }
  // The paste box reaches OpenRouter only through its client, made in one place; the requests (the
  // price list, the sign-in, the chat) start only from the option's own steps, and "Read it" goes
  // to them only when the user has turned the option on.
  const box = code('js/pastebox.js');
  assert.equal(box.match(/createOpenRouter\(/g).length, 1);
  // The method each match is in: the last method head ("  name(args) {" at two spaces) before it.
  const heads = [...box.matchAll(/\n {2}(?:async )?(\w+)\([^)\n]*\) \{/g)].map((m) => ({ at: m.index, name: m[1] }));
  const where = (re) => [...box.matchAll(re)].map((m) => heads.filter((h) => h.at < m.index).pop()?.name);
  assert.deepEqual([...new Set(where(/\.models\(\)/g))], ['loadRouter']);
  assert.deepEqual([...new Set(where(/\.connect\(/g))], ['do_signIn']);
  assert.deepEqual([...new Set(where(/client: or/g))], ['do_send']);
  assert.deepEqual([...new Set(where(/this\.loadRouter\(\)/g))].sort(), ['closeNotice', 'prepareSend', 'setLlm']);
  assert.deepEqual([...new Set(where(/this\.prepareSend\(\)/g))], ['do_read']);
  assert.match(box, /do_read\(\) \{[^\n]*if \(this\.llm && llmOffered\(\)\) this\.prepareSend\(\); else this\.read\(\);/);
  assert.match(box, /this\.llm = false;/, 'off every time the box opens');
  // The OpenRouter client talks to OpenRouter only.
  const or = code('js/openrouter.js');
  assert.deepEqual([...new Set(or.match(/https?:\/\/[^'"`\s),]*/g))], ['https://openrouter.ai']);
  for (const m of or.matchAll(/\bfetch\s*\(([^,)]*)/g)) assert.match(m[1], /^`\$\{base\}\/api\/v1\//, m[0]);
});

test('privacy, the language-model option on: the text goes to OpenRouter only, never anywhere else', async () => {
  const { mockOpenRouter, fakeWindow } = await import('./mock-openrouter.mjs');
  const { createOpenRouter, MESSAGE } = await import('../js/openrouter.js');
  const { extract, localReading } = await import('../js/extract.js');
  const mock = mockOpenRouter();
  mock.state.answer = (body) => ({ json: body.response_format.json_schema.name === 'openbastion_facilities' ? { facilities: [] } : body.response_format.json_schema.name === 'openbastion_events' ? { name: null, dice: null, rows: [], unsure: [] } : body.response_format.json_schema.name === 'openbastion_levels' ? { categories: [], rows: [] } : { rows: [] } });
  const urls = [];
  const saved = { fetch: globalThis.fetch, XMLHttpRequest: globalThis.XMLHttpRequest, WebSocket: globalThis.WebSocket };
  globalThis.fetch = (u, init) => { urls.push(String(u)); return mock.fetch(u, init); };
  globalThis.XMLHttpRequest = function XHR() { urls.push('xhr'); };
  globalThis.WebSocket = function WS() { urls.push('ws'); };
  try {
    const win = fakeWindow();
    const or = createOpenRouter({ win });
    await or.models();
    const done = or.connect({ redirect: false });
    for (let i = 0; i < 200 && !win.popup?.url; i++) await new Promise((r) => setTimeout(r, 10));
    const back = mock.signIn(win.popup.url);
    win.post({ type: MESSAGE, code: back.searchParams.get('code'), state: back.searchParams.get('state') });
    await done;
    for (const [text, kind] of [[F.LABEL_VALUE, 'auto'], [F.OCR, 'auto'], [F.batch(30), 'auto'], [F.EVENTS_TABS, 'events'], [F.LEVELS_PIPES, 'levels'], [F.SIZES_SPACES, 'sizes']]) {
      const s = new PasteSession({ model: testModel() });
      s.read(text, { kind });
      localReading(s);
      const { report } = await extract(s, { client: or, model: { id: 'anthropic/claude-haiku-5.5', structured: true } });
      assert.equal(report.byModel, report.parts);
    }
  } finally {
    Object.assign(globalThis, saved);
  }
  assert.ok(urls.length > 6);
  assert.deepEqual(urls.filter((u) => !u.startsWith('https://openrouter.ai/')), []);
  assert.deepEqual(mock.state.elsewhere, []);
});

test('layouts (label profiles) are the user\'s: kept in IndexedDB and in the package, exported, imported', async () => {
  const { s, drafts } = paste(blankModel(), F.LABEL_VALUE);
  const r = acceptAll(s, drafts);
  // IndexedDB.
  const lib = await Library.open({ idb: fakeIndexedDB() });
  await lib.putProfile(r.profile);
  assert.deepEqual((await lib.profiles()).map((p) => [p.id, p.labels.footprint]), [[r.profile.id, 'size']]);
  // The package file keeps them in its model; they do not change the package (saves stay bound).
  const file = JSON.parse(JSON.stringify(rulesFile(r.model)));
  assert.deepEqual(readRulesFile(file).model.pasteProfiles.map((p) => p.id), [r.profile.id]);
  const plain = structuredClone(r.model);
  delete plain.pasteProfiles;
  assert.equal(packageHash(toPackage(plain)), packageHash(toPackage(r.model)));
  // A profile file, round trip; a broken one is refused; unknown fields are dropped.
  const out = exportProfile(r.profile);
  assert.equal(out.format, 'openbastion-paste-profile/1');
  const back = importProfile(JSON.parse(JSON.stringify(out)));
  assert.deepEqual([back.labels, back.values], [r.profile.labels, r.profile.values]);
  assert.throws(() => importProfile({ nothing: 1 }), /not a label profile/);
  assert.deepEqual(importProfile({ labels: { Staff: 'hirelings', Odd: 'launch-rockets' } }).labels, { staff: 'hirelings' });
  await lib.removeProfile(r.profile.id);
  assert.deepEqual(await lib.profiles(), []);
});

test('the shipped layouts are generic: only the editor\'s own field names; the examples are invented', () => {
  const own = new Set(['name', 'nome', 'category', 'categoria', 'level', 'minimum level', 'livello', 'livello minimo', 'size', 'dimensione', 'hirelings', 'salariati', 'cost', 'costo', 'build cost', 'days', 'giorni', 'orders', 'ordini', 'outcome', 'outcomes', 'esito', 'esiti', 'notes', 'note', 'description', 'descrizione', 'source', 'fonte', 'page', 'pagina']);
  for (const p of SHIPPED_PROFILES) {
    for (const [k, v] of Object.entries(p.labels)) { assert.ok(own.has(k), `${p.id}: ${k}`); assert.ok(FACILITY_FIELDS.includes(v)); }
    assert.deepEqual(p.values, {}, 'no words of any book');
    assert.deepEqual(p.columns, {});
  }
  // The invented examples read as they should with the generic layouts, asking nothing about labels.
  const s = new PasteSession({ model: blankModel() });
  s.read(EXAMPLES.facilities);
  assert.equal(s.profile.id, 'generic-heading-bullets');
  assert.deepEqual(s.labels().filter((l) => !l.known), []);
  const d = s.drafts();
  assert.deepEqual(d.map((x) => [x.name, x.category, x.level, x.size, x.hirelings]), [['Test Facility A', 'Plain', null, 'Snug', 2], ['Test Facility B', 'Plain', 3, 'Ample', 1]]);
  for (const k of ['events', 'levels', 'sizes']) {
    const t = new PasteSession({ model: testModel() });
    t.read(EXAMPLES[k], { kind: k });
    assert.ok(t.drafts()[0].rows.length >= 2, k);
  }
});
