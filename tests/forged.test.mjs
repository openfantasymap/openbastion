// Crew and Lair (Forged in the Dark), the shipped alternative rules (rules/forged): what it is
// and says (its name, the SRD's attribution, no setting of anyone else's), the SRD's numbers, the
// entanglement table, its presets, and a crew played through three scores in one building.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shippedPackages, schema, readText, root } from './helpers.mjs';
import { loadPackages, compileRules, readAlternatives, ALTERNATIVES } from '../js/package.js';
import { createBastion, apply, fingerprint, replay, canBuild } from '../js/engine.js';
import { R, repNeeded, vaultCap, activitiesLeft, effective } from '../js/crew.js';
import { lineText } from '../js/text.js';
import { sheetHTML } from '../js/sheet.js';
import { setLang } from '../js/i18n.js';
import { forget } from '../js/places.js';

export const ATTRIBUTION = 'This work is based on Blades in the Dark (found at http://www.bladesinthedark.com/), product of One Seven Design, developed and authored by John Harper, and licensed for our use under the Creative Commons Attribution 3.0 Unported license (http://creativecommons.org/licenses/by/3.0/).';

const alts = await readAlternatives(readText, 'rules');
const forgedPkg = alts.find((p) => p.dir === 'rules/forged');
const set = loadPackages([...(await shippedPackages()), forgedPkg], schema);
const cache = new Map();
const C = (s) => { const k = JSON.stringify([s.settings.preset, s.settings.toggles, s.settings.params]); if (!cache.has(k)) cache.set(k, compileRules(set, s.settings)); return cache.get(k); };

/** A crew's lair in one building, with two scoundrels. */
export function lair({ preset = 'srd', toggles = {}, seed = 'lamp-room', chars = [{ id: 'c1', name: 'Isra' }, { id: 'c2', name: 'Pell' }] } = {}) {
  forget();
  const st = createBastion(compileRules(set, { preset, toggles }), { seed, name: 'The Lamp Room', preset, toggles, characters: chars, site: 'building' });
  const A = (cmd) => apply(st, C(st), { by: 'dm', ...cmd });
  const hall = st.plan.rooms[1].rects[0];
  let n = 0;
  const room = (w = 3, h = 3) => { A({ op: 'plan', do: 'room', s: 0, kind: 'room', rects: [[hall[0] + hall[2] + 4 * n++, hall[1], w, h]] }); return `r:${st.plan.next - 1}`; };
  return { st, A, room, ctx: () => C(st) };
}

test('the package: one of the shipped alternatives, valid, replacing both of OpenBastion’s own', () => {
  assert.deepEqual(ALTERNATIVES, ['forged']);
  assert.ok(forgedPkg, 'rules/forged is read');
  assert.deepEqual(set.packages.map((p) => p.id), ['forged']);
  const c = compileRules(set, { preset: 'srd' });
  assert.ok(c.crew && c.sys, 'a bastion system with a crew');
  assert.equal(c.sys.attack.method, 'fitd');
  assert.equal(c.cat.resources.Coin.unit, 'coin', 'coin, not gold pieces');
  assert.deepEqual(Object.keys(c.cat.creatures), [], 'nothing of the D&D SRD');
});

test('licensing: the SRD’s attribution exactly; the name without “Blades in the Dark”; no Doskvol', () => {
  const c = compileRules(set, { preset: 'srd' });
  assert.deepEqual(c.attribution, [ATTRIBUTION], 'only the Blades SRD’s attribution (not the D&D SRD’s)');
  const p = c.packages.find((x) => x.id === 'forged');
  assert.equal(p.name, 'Crew and Lair (Forged in the Dark)');
  assert.ok(!/blades in the dark/i.test(p.name) && !/blades in the dark/i.test(p.name_it), 'not in the title');
  assert.match(forgedPkg.files['package.toml'], /Compatible with Blades in the Dark\./, 'only to say what it is compatible with');
  for (const [name, text] of Object.entries(forgedPkg.files)) {
    for (const word of ['Doskvol', 'Duskwall', 'Ironhook', 'Bluecoat', 'Crow’s Foot', 'Crows Foot', 'Lampblack', 'Red Sashes', 'Iruvia', 'Akoros', 'Skovland', 'Leviathan', 'Spirit Wardens', 'Dimmer', 'Bellweather', 'Hive', 'Path of Echoes']) {
      assert.ok(!text.includes(word), `${name} names ${word}`);
    }
  }
  assert.match(forgedPkg.files['crew.toml'], /\(Ours: rename it\.\)/, 'the example factions say they are ours');
});

test('the SRD’s numbers, and the entanglement table by heat and roll', () => {
  const c = compileRules(set, { preset: 'srd' });
  const n = c.crew.n;
  assert.deepEqual([n.rep_track, n.turf_max, n.rep_min, n.tier_cost, n.heat_track, n.wanted_max, n.vault_base, n.activities, n.activities_war, n.extra_activity, n.pc_coin_max, n.trauma_max, n.advance_boxes, n.cohort_boxes, n.restricted_heat, n.asset_coin, n.project_size], [12, 6, 6, 8, 9, 4, 4, 2, 1, 1, 4, 4, 2, 2, 2, 2, 8]);
  assert.deepEqual(c.crew.activities.map((a) => [a.kind, a.ladder.join()]), [['asset', '-1,0,1,2'], ['project', '1,2,3,5'], ['recover', '1,2,3,5'], ['heat', '1,2,3,5'], ['train', '1,2,3,5'], ['vice', '1,2,3,5'], ['cohort', '1,2,3,5']]);
  const cell = (heat, roll) => c.crew.entanglements.find((e) => heat >= e.heat[0] && heat <= e.heat[1] && roll >= e.roll[0] && roll <= e.roll[1]).options.join(' or ');
  assert.equal(cell(0, 2), 'gang-trouble or usual-suspects');
  assert.equal(cell(3, 5), 'rivals or unquiet-dead');
  assert.equal(cell(2, 6), 'cooperation');
  assert.equal(cell(4, 1), 'gang-trouble or questioning');
  assert.equal(cell(5, 4), 'reprisals or unquiet-dead');
  assert.equal(cell(5, 6), 'show-of-force');
  assert.equal(cell(6, 3), 'flipped or interrogation');
  assert.equal(cell(8, 5), 'demonic-notice or show-of-force');
  assert.equal(cell(9, 6), 'arrest');
  assert.equal(Object.keys(c.crew.troubles).length, 12);
  assert.equal(c.crew.claims.length, 14, 'a claim map of fourteen round the lair');
  assert.equal(c.crew.claims.filter((x) => x.turf).length, 4);
  const { st } = lair();
  assert.deepEqual([st.stores.Coin, st.stores[R.tier], st.stores[R.hold], st.stores[R.rep], st.stores[R.heat], st.stores[R.wanted], st.stores[R.boxes]], [2, 0, 1, 0, 0, 0, 4], 'a new crew: 2 coin, Tier 0, strong hold, four upgrades');
});

test('presets: by the book, gentler heat, no entanglements, solo crew', () => {
  const c = compileRules(set, {});
  assert.deepEqual(c.cat.presets.map((p) => p.id), ['srd', 'gentle', 'calm', 'solo']);
  assert.equal(compileRules(set, { preset: 'gentle' }).crew.n.heat_track, 12);
  const calm = compileRules(set, { preset: 'calm' });
  assert.equal(calm.toggles.entanglements, false);
  assert.equal(calm.toggles.attacks, false);
  const solo = lair({ preset: 'solo', chars: [{ id: 'c1', name: 'Isra' }] });
  assert.equal(solo.st.stores[R.boxes], 6);
  solo.A({ op: 'score', coin: 2, exposure: 2 });
  assert.equal(activitiesLeft(solo.st, solo.ctx(), 'c1'), 3);
  // Every switch can be turned off at the table.
  for (const id of ['entanglements', 'heat', 'attacks', 'vice', 'war', 'costs', 'approve', 'party']) assert.ok(c.cat.toggles.some((x) => x.id === id), id);
  const g = lair({ preset: 'gentle' });
  g.A({ op: 'adjust', res: R.heat, delta: 10 });
  assert.equal(g.st.stores[R.wanted], 0, 'a longer track');
  const noHeat = lair({ toggles: { heat: false } });
  noHeat.A({ op: 'score', coin: 2, exposure: 6, killing: true });
  assert.equal(noHeat.st.stores[R.heat], 0);
});

test('the lair’s rooms: upgrade boxes, a second step for some, claims run from home', () => {
  const { st, A, room, ctx } = lair({ toggles: { entanglements: false } });
  const hall = Object.values(st.facilities)[0];
  assert.equal(hall.type, 'lair');
  assert.equal(st.site, 'building');
  A({ op: 'build', type: 'quarters', at: room() });
  A({ op: 'build', type: 'vault', at: room() });
  assert.equal(st.stores[R.boxes], 2);
  assert.equal(vaultCap(st, ctx()), 8);
  const vault = Object.values(st.facilities).find((f) => f.type === 'vault');
  const r = st.plan.rooms[Number(vault.at[0].slice(2))].rects[0];
  A({ op: 'enlarge', fid: vault.id, rects: [[r[0], r[1], 4, 4]] });
  assert.equal(vault.size, 'two');
  // A room drawn big enough already takes its second step as it is.
  const big = room(4, 4);
  A({ op: 'adjust', res: R.boxes, delta: 2 });
  A({ op: 'build', type: 'alarms', at: big });
  const alarms = Object.values(st.facilities).find((f) => f.type === 'alarms');
  A({ op: 'enlarge', fid: alarms.id, rects: st.plan.rooms[Number(big.slice(2))].rects });
  assert.equal(alarms.size, 'two');
  assert.equal(vaultCap(st, ctx()), 16);
  assert.equal(st.stores[R.boxes], 1);
  const g = room();
  assert.equal(canBuild(st, ctx(), 'gambling-den', g).why, 'claim', 'a gambling den needs the vice den claim');
  A({ op: 'claim', id: 'vice-den' });
  A({ op: 'build', type: 'gambling-den', at: g });
  assert.equal(st.stores[R.boxes], 1, 'free');
  // A room too small for its upgrade is refused.
  A({ op: 'plan', do: 'room', s: -1, kind: 'room', rects: [[2, 2, 2, 2]] });
  const tiny = `r:${st.plan.next - 1}`;
  assert.equal(canBuild(st, ctx(), 'workshop', tiny).why, 'fit');
});

test('a crew through three scores: payoff, heat, entanglements, downtime, a rival’s raid, the log in words', () => {
  setLang('en');
  const { st, A, room, ctx } = lair({ seed: 'three-scores' });
  A({ op: 'build', type: 'quarters', at: room() });
  A({ op: 'build', type: 'alarms', at: room() });
  A({ op: 'cohort', add: { kind: 'gang', type: 'thugs', name: 'The Wickmen' } });
  assert.equal(st.stores[R.boxes], 0);
  const answer = () => {
    for (let i = 0; i < 4 && st.crew.pending.length; i++) {
      const p = st.crew.pending[0];
      if (p.kind === 'pick') A({ op: 'resolve', id: p.id, choice: p.options[0] });
      else if (p.kind === 'trouble') A({ op: 'resolve', id: p.id, choice: ctx().crew.troubles[p.trouble].choices[0].id });
      else A({ op: 'resolve', id: p.id, choice: 'tapped' });
    }
  };
  const scores = [{ target_tier: 1, coin: 4, exposure: 2 }, { target_tier: 0, coin: 6, exposure: 4, tags: ['burglary'], claim: 'turf-west' }, { target_tier: 2, coin: 8, exposure: 4, killing: true, crew_xp: 3 }];
  for (const s of scores) {
    A({ op: 'score', ...s });
    answer();
    A({ op: 'downtime', pc: 'c1', act: 'reduce-heat', dice: 2 });
    A({ op: 'downtime', pc: 'c1', act: 'indulge-vice', dice: 1 });
    A({ op: 'downtime', pc: 'c2', act: 'acquire', asset: 'a fast boat' });
    A({ op: 'downtime', pc: 'c2', act: 'project', name: 'Learn the canal locks', dice: 1 });
    answer();
    A({ op: 'advance', days: 7 });
  }
  assert.equal(st.crew.score, 3);
  assert.equal(st.turn, 3, 'a turn for each downtime');
  assert.equal(st.crew.phase, 'free');
  assert.ok(st.log.some((e) => e.actions.some((l) => l.t === 'crewClaim' && l.held && l.id === 'turf-west')), 'a claim seized on a score');
  assert.equal(repNeeded(st, ctx()), 12 - st.crew.claims.filter((id) => id.startsWith('turf')).length, 'each turf: one less');
  assert.ok(st.log.every((e) => e.actions.some((l) => l.t === 'crewScore')), 'each turn holds its score');
  assert.ok(st.log.some((e) => e.actions.some((l) => l.t === 'crewEntangle')), 'entanglements');
  // The Ashen Hand's raid, staged by the Dungeon Master.
  A({ op: 'raid', book: true, faction: 'ashen-hand' });
  const raid = st.log[st.log.length - 1].lines.find((l) => l.t === 'crewAttack');
  assert.ok(raid.def.some((p) => p.why === 'secure') && raid.def.some((p) => p.why === 'quarters') && raid.def.some((p) => p.why === 'gang'));
  const words = st.log.flatMap((e) => [...(e.actions || []), ...e.lines]).map((l) => lineText(l, st, ctx()));
  assert.ok(words.every((x) => x && !/^crew[A-Z]/.test(x) && !x.includes('undefined') && !x.includes('[object')), words.filter((x) => !x || /^crew|undefined|object/.test(x)).join('\n'));
  setLang('it');
  const parole = st.log.flatMap((e) => [...(e.actions || []), ...e.lines]).map((l) => lineText(l, st, ctx()));
  assert.ok(parole.some((x) => x.includes('Colpo 1')) && parole.every((x) => !x.includes('undefined')));
  setLang('en');
  // Deterministic: the same commands, the same crew.
  const first = lair({ seed: 'three-scores' }).st;
  const copy = replay(C, { ...first, history: [] }, st.history);
  assert.equal(fingerprint(copy), fingerprint(st));
  assert.equal(effective(st, ctx()).tier, st.stores[R.tier]);
});

test('the sheet carries the Blades SRD’s attribution, and names the rules', () => {
  setLang('en');
  const { st, A, room } = lair();
  A({ op: 'build', type: 'vault', at: room() });
  A({ op: 'score', coin: 4, exposure: 2 });
  const html = sheetHTML(st, C(st));
  assert.ok(html.includes(ATTRIBUTION.replace(/’/g, '’')), 'the attribution, whole');
  assert.ok(!html.includes('System Reference Document 5.2.1'), 'not the D&D SRD’s');
  assert.ok(html.includes('Crew and Lair (Forged in the Dark)'));
  assert.ok(!html.includes('the original OpenBastion rules'));
});

test('the files on disk are the ones the service worker keeps', () => {
  const sw = readFileSync(`${root}sw.js`, 'utf8');
  for (const f of Object.keys(forgedPkg.files)) assert.ok(sw.includes(`'rules/forged/${f}'`), f);
});

test('every lair room is furnished: its set exists, its models and drawn pieces are known', async () => {
  const { parts, setFor, placeFurniture } = await import('../js/building/furnish.js');
  const FURNISH = JSON.parse(readFileSync(`${root}data/furnishing.json`, 'utf8'));
  const drawn = ['@hearth', '@pool', '@well', '@bars', '@stall', '@crops', '@hay', '@rug', '@ring', '@cardtable', '@boat', '@trapdoor', '@dummy'];
  const c = compileRules(set, { preset: 'srd' });
  const { st, A, room } = lair();
  for (const def of Object.values(c.cat.facilities)) {
    const id = setFor(def, FURNISH);
    assert.equal(id, def.furnish, `${def.id} gets its own set`);
    const s = FURNISH.sets[id];
    for (const hint of [...(s.wall || []), ...(s.corner || []), ...(s.centre || []), ...(s.floor || [])]) {
      for (const p of parts(hint)) assert.ok(p.name.startsWith('@') ? drawn.includes(p.name) : FURNISH.models[p.name], `${id}: ${p.name}`);
    }
  }
  const at = room(4, 4);
  const items = placeFurniture(st.plan, st.plan.rooms[Number(at.slice(2))], FURNISH.sets.gambling);
  assert.ok(items.some((x) => x.hint === '@cardtable') && items.some((x) => x.floor), 'a gaming table on a rug');
  A({ op: 'plan', do: 'name', id: Number(at.slice(2)), name: 'The back room' });
});

test('the Crew tab, its dialogs and the sheet’s crew part, in English and Italian', async () => {
  const UI = await import('../js/crewui.js');
  const { st, A, ctx } = lair({ seed: 'ui' });
  for (const lang of ['en', 'it']) {
    setLang(lang);
    const free = UI.crewPanel(st, ctx(), { dm: true, me: 'dm' });
    assert.ok(free.includes('data-crew="score"'), 'the master enters a score');
    assert.ok(!UI.crewPanel(st, ctx(), { dm: false, me: 'c1' }).includes('data-crew="score"'), 'players wait for it');
    const dlg = UI.scoreDialog(st, ctx());
    assert.ok(dlg.includes('id="scGo"') && dlg.includes('id="scCancel"'), 'a way out');
    for (const html of [free, dlg, UI.crewChips(st, ctx()), UI.crewSheet(st, ctx())]) assert.ok(!/undefined|NaN|\[object/.test(html), html.match(/.{40}(undefined|NaN|\[object).{40}/)?.[0]);
  }
  setLang('en');
  A({ op: 'score', coin: 4, exposure: 4 });
  const down = UI.crewPanel(st, ctx(), { dm: false, me: 'c1' });
  assert.ok(down.includes('data-crew="activity" data-pc="c1"') && !down.includes('data-crew="activity" data-pc="c2"'), 'a player picks for their own scoundrel');
  assert.ok(!down.includes('data-crew="end"'), 'only the master ends downtime');
  const act = UI.activityDialog(st, ctx(), 'c1');
  assert.ok(act.includes('id="acGo"') && act.includes('id="acCancel"'));
  assert.match(UI.scorePreviewText(st, ctx(), { outcome: 'success', coin: 6, exposure: 6, killing: true, target_tier: 1 }), /Rep \+3 .* coin \+6 .* Heat \+8/);
  assert.equal(UI.crewWhen(st), 'Downtime after score 1');
});

test('a report for a Tabula table: holding.report, the blades model’s table tracks, the scoundrels’ values', async () => {
  const { holdingReport, reportMark, trackRaise, scoundrels } = await import('../js/crewreport.js');
  const { st, A, ctx } = lair({ seed: 'tabula' });
  const mark = reportMark(st);
  A({ op: 'score', target_tier: 1, coin: 4, exposure: 4, entangle: false });
  A({ op: 'pc', pc: 'c1', stress: 3, harm: { level: 2, text: 'Cut arm' } });
  A({ op: 'downtime', pc: 'c2', act: 'train', track: 'resolve' });
  A({ op: 'advance', days: 7 });
  const r = holdingReport(st, ctx(), { holding: 'h-lair', through: 'mira-026-time-advance', since: mark });
  // The shape of Tabula's schemas/bodies/holding.report.schema.json.
  assert.deepEqual(Object.keys(r).sort(), ['delta', 'fingerprint', 'holding', 'notes', 'stores', 'through', 'tick']);
  assert.match(r.fingerprint, /^[0-9a-f]{16,64}$/);
  assert.equal(r.tick, 1, 'a crew’s lair ticks by downtime');
  assert.ok(Object.values(r.stores).every((v) => typeof v === 'number') && Object.values(r.delta).every((v) => typeof v === 'number'));
  assert.equal(r.delta['Crew.Heat'], 4);
  assert.equal(r.delta['Crew.Rep'], 3);
  assert.ok(r.notes.length <= 32 && r.notes.every((n) => typeof n === 'string' && n.length <= 500));
  assert.ok(r.notes.some((n) => n.startsWith('Score 1:')));
  const raise = trackRaise(st, mark);
  assert.deepEqual(raise.tracks, { heat: 4, rep: 3 }, 'the blades model’s names: heat, wanted, rep, tier, hold');
  assert.equal(raise.event, 'heat');
  assert.deepEqual(raise.target, { party: true });
  const pcs = scoundrels(st);
  assert.deepEqual(pcs.c1.tracks, { stress: 3, trauma: 0, healing: 0 });
  assert.deepEqual(pcs.c1.conditions, [{ id: 'harm-moderate', label: 'Cut arm' }]);
  assert.equal(pcs.c2.experience.tracks.resolve, 1);
  assert.ok('coin' in pcs.c1.currencies && 'coin' in pcs.c1.stash);
});
