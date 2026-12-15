// "Bring your own book": the rules editor's model, and the GlassBox package it writes.
//
// A group that owns a book with bastion rules may type those rules in, for itself: the game
// supports the *shape* of such a system (facility categories, level gates, sizes, order kinds
// with outcomes, hirelings, turn length, event tables, an attack rule, per-character ownership)
// and ships none of anyone's content. The editor (js/editor.js) keeps a model, this module turns
// it into an ordinary GlassBox package (package.toml, params.toml, book.toml, book.gbx and, for
// the sum attack, attacks.bst) and reads such a package back. The package stays in the group's
// browser (js/library.js) and goes only where the group sends it.
//
// Pure: no DOM, so the tests run it as the editor does.
import { parseToml } from './glassbox/toml.js';
import { substitute } from './glassbox/params.js';
import { parseAmount } from './dice.js';
import { loadPackages, compileRules, RulesError, packageHash } from './package.js';
import { createBastion, apply, CommandError } from './engine.js';
import { aboveSpots, forget } from './places.js';
import { NUMBERS as CREW_NUMBERS } from './crew.js';

export const BOOK_FORMAT = 'openbastion-book/1';
export const RULES_FILE_FORMAT = 'openbastion-rules/1';

/** The notice every package the editor writes carries (and the game shows), in both languages. */
export const NOTICE = {
  en: 'Your group’s own rules: typed in by your group from a book you own, for your private use at your table. Share them only within your group; do not publish them.',
  it: 'Regole del vostro gruppo: inserite dal vostro gruppo da un libro che possedete, per uso privato al vostro tavolo. Condividetele solo nel gruppo; non pubblicatele.',
};

/** Plain verbs a group may start its order kinds from (none is filled in unless asked). */
export const SUGGESTED_VERBS = [
  { id: 'craft', name: 'Craft', name_it: 'Fabbrica' },
  { id: 'empower', name: 'Empower', name_it: 'Potenzia' },
  { id: 'harvest', name: 'Harvest', name_it: 'Raccogli' },
  { id: 'maintain', name: 'Maintain', name_it: 'Mantieni' },
  { id: 'recruit', name: 'Recruit', name_it: 'Recluta' },
  { id: 'research', name: 'Research', name_it: 'Ricerca' },
  { id: 'trade', name: 'Trade', name_it: 'Commercia' },
];

/** OpenBastion's own defaults (from rules/openbastion), for the settings a book may change. */
export const DEFAULTS = { turn_days: 10, start_coin: 500, start_level: 1, tile_cost: 10, village_cost: 25, dig_cost: 2 };

// ---------------------------------------------------------------------------------------------
// The model

/** An empty model: every section there, nothing in it. */
export function blankModel() {
  return {
    format: BOOK_FORMAT,
    meta: { id: 'our-bastion-rules', name: 'Our bastion rules', name_it: '', version: '1.0.0', source: '', text: '' },
    settings: { ...DEFAULTS, space_unit: '', use: { gates: true, events: true, attacks: true } },
    categories: [],
    sizes: [],
    levels: [],
    orderKinds: [],
    goods: [],
    facilities: [],
    tables: [],
    attack: { method: 'none', name: '', name_it: '', dice: '', sides: 6, lose_on: [], undefended_damage: 0, modifiers: [], foes: [] },
    defenders: [],
    // A crew and its lair, the Forged in the Dark way ([crew], crew.toml): null for a bastion.
    crew: null,
    // Presets and switches of the package beyond the editor's own (kept as they are).
    presets: [],
    toggles: [],
    extraFiles: {},
  };
}

/** A crew's part of the model, empty but for the SRD's numbers and its six downtime activities. */
export function blankCrew() {
  const act = (id, kind, name, name_it, dice, ladder) => ({ id, kind, name, name_it, text: '', text_it: '', dice, ladder });
  return {
    name: '', name_it: '', text: '', text_it: '', lair_at: [2, 1], numbers: { ...CREW_NUMBERS },
    activities: [
      act('acquire', 'asset', 'Acquire an asset', 'Procurarsi una risorsa', 'tier', [-1, 0, 1, 2]),
      act('project', 'project', 'Work on a long-term project', 'Lavorare a un progetto a lungo termine', 'action', [1, 2, 3, 5]),
      act('recover', 'recover', 'Recover', 'Curarsi', 'quality', [1, 2, 3, 5]),
      act('reduce-heat', 'heat', 'Reduce heat', 'Ridurre il calore', 'action', [1, 2, 3, 5]),
      act('train', 'train', 'Train', 'Allenarsi', 'none', [1, 2, 3, 5]),
      act('indulge-vice', 'vice', 'Indulge a vice', 'Sfogare un vizio', 'lowest', [1, 2, 3, 5]),
    ],
    claims: [], upgrades: [], cohortTypes: [], troubles: [], entanglements: [], factions: [], districts: [], attack: {},
  };
}
export const blankClaim = () => ({ id: '', name: '', name_it: '', text: '', text_it: '', turf: false, at: [null, null], payoff_coin: 0, tags: '', heat: 0, rep: 0, income: false, dice: [], scale: [], venue: false });
export const blankUpgrade = () => ({ id: '', name: '', name_it: '', text: '', text_it: '', boxes: 1 });
export const blankCohortType = () => ({ id: '', name: '', name_it: '', text: '', text_it: '' });
export const blankTrouble = () => ({ id: '', name: '', name_it: '', text: '', text_it: '', faction: 'none', none: false, choices: [] });
export const blankChoice = () => ({ id: '', label: '', label_it: '', text: '', default: false, effects: [], fortune: null, poor: [], partial: [], full: [], critical: [] });
export const blankEntanglement = () => ({ heat: [0, 99], roll: [1, 6], options: ['', ''] });
export const blankFaction = () => ({ id: '', name: '', name_it: '', text: '', text_it: '', tier: 1, hold: 1, status: 0, clock: null });
export const blankDistrict = () => ({ id: '', name: '', name_it: '', text: '', text_it: '' });
/** A lair room's crew part in the model (lists as text, dice as pairs). */
export const blankFacilityCrew = () => ({ vault: '', secure: '', quarters: 0, hidden: 0, train: '', claim: '', dice: [] });

export const blankCategory = () => ({ id: '', name: '', name_it: '', counts: false, acquire: 'build', enlarge: true, text: '' });
export const blankSize = () => ({ id: '', name: '', name_it: '', text: '', space: 0, build: { coin: 0, days: 0 }, enlarge: { coin: 0, days: 0 } });
export const blankLevel = (level = 1) => ({ level, counts: {} });
export const blankKind = () => ({ id: '', name: '', name_it: '' });
export const blankGood = () => ({ id: '', name: '', name_it: '', unit: '', value: 0 });
export const blankOutcome = () => ({ id: '', name: '', name_it: '', give: [], cost: 0, days: null, roll: '', dc: null, fail: [], defenders: [], text: '' });
export const blankOrder = (kind = '') => ({ id: '', kind, name: '', name_it: '', days: null, repeat: false, outcomes: [] });
export const blankFacility = () => ({ id: '', name: '', name_it: '', category: '', level: 0, size: '', hirelings: 0, cost: null, text: '', notes: '', source: '', orders: [] });
export const blankTable = () => ({ id: '', name: '', name_it: '', dice: '', when: 'turn', order_kind: '', every: 1, chance: 1, rows: [] });
export const blankRow = (min = 1, max = 1) => ({ min, max, label: '', label_it: '', text: '', text_it: '', give: [], take: [], damage: 0, attack: false, attack_dice: '', defenders_lose: '', note: '' });
export const blankDefender = () => ({ id: '', name: '', name_it: '', creature: 'srd.guard', hire: 0 });

/** A lower-case id from a name: letters, digits and dashes, starting with a letter. */
export function slug(name, fallback = 'item') {
  const s = String(name || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return /^[a-z]/.test(s) ? s : `${fallback}${s ? `-${s}` : ''}`;
}

/** Gives every item of a list an id (from its name) if it has none, unique in the list. */
function ensure(list, fallback) {
  const used = new Set(list.map((x) => x.id).filter(Boolean));
  for (const x of list) {
    if (x.id) continue;
    const base = slug(x.name, fallback);
    let id = base;
    for (let i = 2; used.has(id); i++) id = `${base}-${i}`;
    x.id = id;
    used.add(id);
  }
}

/** Fills in missing ids, everywhere. Ids stay once given, so renaming keeps saves working. */
export function ensureIds(m) {
  if (!m.meta.id) m.meta.id = slug(m.meta.name, 'rules');
  ensure(m.categories, 'category');
  ensure(m.sizes, 'size');
  ensure(m.orderKinds, 'order');
  ensure(m.goods, 'good');
  ensure(m.facilities, 'facility');
  ensure(m.tables, 'table');
  ensure(m.defenders, 'defender');
  if (m.crew) {
    for (const k of ['activities', 'claims', 'upgrades', 'cohortTypes', 'troubles', 'factions', 'districts']) ensure(m.crew[k] ||= [], k.replace(/s$/, ''));
    for (const tb of m.crew.troubles) {
      const used = new Set(tb.choices.map((c) => c.id).filter(Boolean));
      tb.choices.forEach((c, i) => { if (!c.id) { let id = slug(c.label, `choice-${i + 1}`); for (let n = 2; used.has(id); n++) id = `${slug(c.label, 'choice')}-${n}`; c.id = id; used.add(id); } });
    }
  }
  for (const f of m.facilities) {
    for (const o of f.orders) if (!o.id) o.id = '';
    const used = new Set(f.orders.map((o) => o.id).filter(Boolean));
    for (const o of f.orders) {
      if (o.id) continue;
      const base = slug(o.name || o.kind, 'order');
      let id = base;
      for (let i = 2; used.has(id); i++) id = `${base}-${i}`;
      o.id = id;
      used.add(id);
    }
    for (const o of f.orders) ensure(o.outcomes, 'outcome');
  }
  return m;
}

/** A copy of a facility, with a new name and fresh ids. */
export function duplicateFacility(m, f) {
  const copy = structuredClone(f);
  copy.id = '';
  const names = new Set(m.facilities.map((x) => x.name));
  let n = 2;
  const base = f.name.replace(/ \(\d+\)$/, '');
  while (names.has(`${base} (${n})`)) n++;
  copy.name = `${base} (${n})`;
  return copy;
}

/** The resource id of a good (Coin stays Coin). */
export const goodRes = (id) => (id === 'Coin' || id === 'coin' ? 'Coin' : `Book.${id}`);
const resGood = (res) => (res === 'Coin' ? 'Coin' : res.startsWith('Book.') ? res.slice(5) : res);

// ---------------------------------------------------------------------------------------------
// Writing TOML

const q = (s) => JSON.stringify(String(s));
const bare = (k) => (/^[A-Za-z0-9_-]+$/.test(k) ? k : q(k));
function val(v) {
  if (typeof v === 'string') return q(v);
  if (typeof v === 'number') return Number.isFinite(v) ? String(Math.round(v * 1e6) / 1e6) : '0';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (Array.isArray(v)) return `[${v.map(val).join(', ')}]`;
  return `{ ${Object.entries(v).map(([k, x]) => `${bare(k)} = ${val(x)}`).join(', ')} }`;
}
/** key = value lines for the fields that are set (empty strings and nulls are left out). */
function fields(obj, indent = '') {
  return Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && v !== '' && !(typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length)).map(([k, v]) => `${indent}${bare(k)} = ${val(v)}\n`).join('');
}
const words = (x) => ({ name: x.name, name_it: x.name_it || undefined, text: x.text || undefined, text_it: x.text_it || undefined });
const amountOf = (v) => {
  const s = String(v ?? '').trim();
  if (s === '') return null;
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : s;
};
const amountTable = (list) => {
  const out = {};
  for (const x of list || []) {
    const a = amountOf(x.amount);
    if (!x.good || a === null) continue;
    out[goodRes(x.good)] = a;
  }
  return out;
};
const cost = (c) => {
  const out = {};
  if (Number(c?.coin)) out.Coin = Number(c.coin);
  if (Number(c?.boxes)) out['Crew.Upgrade'] = Number(c.boxes);
  if (c && c.days !== null && c.days !== undefined && c.days !== '') out.days = Math.max(0, Math.round(Number(c.days) || 0));
  return out;
};

// ---- A crew's parts (crew.toml) and a lair room's [facility.crew]

const listNums = (s) => String(s ?? '').split(/[,\s]+/).filter(Boolean).map(Number).filter((x) => Number.isFinite(x));
/** { key, value } pairs (the editor's) as a table, values as numbers where they are. */
const pairsTable = (list) => {
  const out = {};
  for (const x of list || []) {
    if (!x.key) continue;
    const s = String(x.value ?? '').trim();
    if (['war', 'clear_heat', 'entangle'].includes(x.key)) { out[x.key] = s !== 'false' && s !== '0'; continue; }
    if (s === '') continue;
    out[x.key] = /^[+-]?\d+(\.\d+)?$/.test(s) ? Number(s) : s;
  }
  return out;
};
const tablePairs = (tbl) => Object.entries(tbl || {}).map(([key, value]) => ({ key, value: String(value) }));
function facilityCrew(c) {
  return {
    vault: listNums(c.vault).length ? listNums(c.vault) : undefined, secure: listNums(c.secure).length ? listNums(c.secure) : undefined,
    quarters: Number(c.quarters) || undefined, hidden: Number(c.hidden) || undefined, train: c.train || undefined, claim: c.claim || undefined,
    dice: Object.keys(pairsTable(c.dice)).length ? pairsTable(c.dice) : undefined,
  };
}
const facilityCrewBack = (c) => ({ vault: (c.vault || []).join(', '), secure: (c.secure || []).join(', '), quarters: c.quarters ?? 0, hidden: c.hidden ?? 0, train: c.train || '', claim: c.claim || '', dice: tablePairs(c.dice) });

/** crew.toml: the [crew] of a model (its numbers are parameters, so presets can change them). */
function crewToml(m) {
  const c = m.crew;
  const w = (x) => ({ name: x.name || x.id, name_it: x.name_it || undefined, text: x.text || undefined, text_it: x.text_it || undefined });
  let s = `${HEADER(m)}\n[crew]\n${fields({ name: c.name || undefined, name_it: c.name_it || undefined, text: c.text || undefined, text_it: c.text_it || undefined })}`;
  s += Object.keys(CREW_NUMBERS).map((k) => `${k} = $${k}\n`).join('');
  if (Array.isArray(c.lair_at) && c.lair_at.every((x) => Number.isInteger(Number(x)))) s += `lair_at = [${c.lair_at.map(Number).join(', ')}]\n`;
  const list = (key, items, body) => items.map((x) => `\n[[crew.${key}]]\n${body(x)}`).join('');
  s += list('activity', c.activities, (a) => fields({ id: a.id, kind: a.kind, ...w(a), dice: a.dice || undefined, ladder: (a.ladder || []).length === 4 ? a.ladder.map(Number) : undefined }));
  s += list('upgrade', c.upgrades, (u) => fields({ id: u.id, ...w(u), boxes: Math.max(0, Math.round(Number(u.boxes) || 0)) }));
  s += list('cohort_type', c.cohortTypes, (x) => fields({ id: x.id, ...w(x) }));
  s += list('claim', c.claims, (x) => {
    const at = Array.isArray(x.at) && x.at.every((v) => v !== null && v !== '' && Number.isInteger(Number(v))) ? x.at.map(Number) : undefined;
    const tags = String(x.tags || '').split(/[,\s]+/).filter(Boolean).map((v) => slug(v, 'tag'));
    return fields({
      id: x.id, ...w(x), turf: x.turf ? true : undefined, income: x.income ? true : undefined, venue: x.venue ? true : undefined, payoff_coin: Number(x.payoff_coin) || undefined,
      tags: tags.length ? tags : undefined, heat: Number(x.heat) || undefined, rep: Number(x.rep) || undefined, dice: pairsTable(x.dice), scale: pairsTable(x.scale), at,
    });
  });
  s += list('trouble', c.troubles, (x) => {
    let b = fields({ id: x.id, ...w(x), faction: x.faction && x.faction !== 'none' ? x.faction : undefined, none: x.none ? 'avoid' : undefined });
    for (const ch of x.choices || []) {
      const fortune = ch.fortune === null || ch.fortune === '' || ch.fortune === undefined ? null : Math.max(0, Math.round(Number(ch.fortune) || 0));
      b += `  [[crew.trouble.choice]]\n${fields({
        id: ch.id, label: ch.label || ch.id, label_it: ch.label_it || undefined, text: ch.text || undefined, default: ch.default ? true : undefined, effects: pairsTable(ch.effects),
        ...(fortune !== null ? { fortune, poor: pairsTable(ch.poor), partial: pairsTable(ch.partial), full: pairsTable(ch.full), critical: pairsTable(ch.critical) } : {}),
      }, '  ')}`;
    }
    return b;
  });
  s += list('entanglement', c.entanglements, (e) => fields({ heat: e.heat.map(Number), roll: e.roll.map(Number), options: (e.options || []).filter(Boolean) }));
  s += list('district', c.districts, (d) => fields({ id: d.id, ...w(d) }));
  s += list('faction', c.factions, (f) => fields({
    id: f.id, ...w(f), tier: Math.round(Number(f.tier) || 0), hold: Number(f.hold) ? 1 : 0, status: Math.round(Number(f.status) || 0),
    clock: f.clock && f.clock.size ? { name: f.clock.name || '', ...(f.clock.name_it ? { name_it: f.clock.name_it } : {}), size: Math.round(Number(f.clock.size) || 8), kind: f.clock.kind || 'other' } : undefined,
  }));
  if (c.attack && Object.keys(c.attack).length) s += `\n[crew.attack]\n${fields(Object.fromEntries(Object.entries(c.attack).map(([k, v]) => [k, Number(v)])))}`;
  return s;
}

/** A model's crew from a catalogue's [crew] (its parameters already filled in). */
function crewBack(raw) {
  const c = blankCrew();
  const own2 = (x, keys) => Object.fromEntries(keys.map((k) => [k, x[k] ?? '']));
  const W = ['id', 'name', 'name_it', 'text', 'text_it'];
  Object.assign(c, own2(raw, ['name', 'name_it', 'text', 'text_it']));
  if (raw.lair_at) c.lair_at = raw.lair_at.slice();
  for (const k of Object.keys(CREW_NUMBERS)) if (raw[k] !== undefined) c.numbers[k] = Number(raw[k]);
  c.activities = (raw.activity || []).map((a) => ({ ...own2(a, W), kind: a.kind || a.id, dice: a.dice || '', ladder: (a.ladder || []).slice() }));
  c.upgrades = (raw.upgrade || []).map((u) => ({ ...own2(u, W), boxes: u.boxes ?? 1 }));
  c.cohortTypes = (raw.cohort_type || []).map((x) => own2(x, W));
  c.claims = (raw.claim || []).map((x) => ({ ...own2(x, W), turf: !!x.turf, income: !!x.income, venue: !!x.venue, payoff_coin: x.payoff_coin ?? 0, tags: (x.tags || []).join(', '), heat: x.heat ?? 0, rep: x.rep ?? 0, dice: tablePairs(x.dice), scale: tablePairs(x.scale), at: x.at ? x.at.slice() : [null, null] }));
  c.troubles = (raw.trouble || []).map((x) => ({
    ...own2(x, W), faction: x.faction || 'none', none: x.none === 'avoid',
    choices: (x.choice || []).map((ch) => ({ id: ch.id || '', label: ch.label || '', label_it: ch.label_it || '', text: ch.text || '', default: !!ch.default, effects: tablePairs(ch.effects), fortune: ch.fortune ?? null, poor: tablePairs(ch.poor), partial: tablePairs(ch.partial), full: tablePairs(ch.full), critical: tablePairs(ch.critical) })),
  }));
  c.entanglements = (raw.entanglement || []).map((e) => ({ heat: (e.heat || [0, 99]).slice(), roll: (e.roll || [1, 6]).slice(), options: [...(e.options || []), '', ''].slice(0, 2) }));
  c.districts = (raw.district || []).map((d) => own2(d, W));
  c.factions = (raw.faction || []).map((f) => ({ ...own2(f, W), tier: f.tier ?? 0, hold: f.hold ?? 1, status: f.status ?? 0, clock: f.clock ? { name: f.clock.name || '', name_it: f.clock.name_it || '', size: f.clock.size ?? 8, kind: f.clock.kind || 'other' } : null }));
  c.attack = { ...(raw.attack || {}) };
  return c;
}

const HEADER = (m) => `# ${m.meta.name}
#
# ${NOTICE.en}
# ${NOTICE.it}
#
# Written by OpenBastion's rules editor (menu › Rules › Your own rules). The editor writes
# package.toml, params.toml, book.toml, book.gbx and attacks.bst${m.crew ? ' (and crew.toml)' : ''}; other files are kept as they are.
`;

const TOGGLES = [
  ['gates', 'Level gates', 'Livelli richiesti', 'Facilities need a character level, and the level table limits how many of a category a character may have.', 'Le strutture richiedono un livello del personaggio, e la tabella dei livelli limita quante di una categoria ne può avere.'],
  ['events', 'Events', 'Eventi', 'The event tables roll when their condition holds.', 'Le tabelle degli eventi si tirano quando vale la loro condizione.'],
  ['attacks', 'Attacks', 'Attacchi', 'Attacks are fought out with the attack rule.', 'Gli attacchi si risolvono con la regola degli attacchi.'],
  ['costs', 'Costs', 'Costi', 'Building, enlarging and orders cost what the rules say. Off: everything is free (a sandbox).', 'Costruire, ampliare e dare ordini costa quanto dicono le regole. Spento: tutto è gratis (una sabbiera).'],
  ['buildtime', 'Construction takes time', 'Costruire richiede tempo', 'Building and enlarging take the days the rules say. Off: done at once.', 'Costruire e ampliare richiedono i giorni indicati. Spento: fatto subito.'],
  ['approve', 'The Dungeon Master approves orders', 'Il Master approva gli ordini', 'Online: players’ orders wait for the Dungeon Master to accept them.', 'Online: gli ordini dei giocatori attendono che il Master li accetti.'],
  ['party', 'Party play', 'Gioco di gruppo', 'Several characters, each with their own facilities and orders; online rooms.', 'Più personaggi, ognuno con le sue strutture e i suoi ordini; stanze online.'],
];

/**
 * The package a model makes: { dir, files }. The model is not changed (ids are filled in on a
 * copy); call ensureIds first to keep the ids it gives.
 */
export function toPackage(model) {
  const m = ensureIds(structuredClone(model));
  const S = m.settings;
  const use = S.use || {};
  const files = {};
  const goods = m.goods.filter((g) => g.id && g.id !== 'Coin');
  const sumAttack = m.attack.method === 'sum';
  // package.toml
  let man = HEADER(m);
  // A crew's lair needs nothing of the D&D SRD: it stands on its own (and carries its SRD's attribution).
  const crew = !!m.crew;
  man += fields({
    id: m.meta.id, name: m.meta.name, name_it: m.meta.name_it || undefined, text: m.meta.text || undefined, kind: 'bastion', version: m.meta.version || '1.0.0', namespace: 'Book',
    license: 'Private: your group’s own rules, not for publication', original: false, private: true, notice: NOTICE.en, notice_it: NOTICE.it,
    source: m.meta.source || undefined, attribution: m.meta.attribution || undefined, requires: crew ? [] : ['srd52-lite'], replaces: crew ? ['openbastion', 'srd52-lite'] : ['openbastion'], params: 'params.toml',
    scripts: ['book.gbx', ...(sumAttack ? ['attacks.bst'] : []), ...Object.keys(m.extraFiles || {}).filter((f) => /\.(gbx|bst)$/.test(f))],
    catalogues: ['book.toml', ...(crew ? ['crew.toml'] : [])],
  });
  for (const g of goods) man += `\n[[resource]]\n${fields({ id: goodRes(g.id), scope: 'global', ...words(g), unit: g.unit || undefined, value: Number(g.value) || undefined })}`;
  man += `\n[engine]\n${fields({ turn_days: '$turn_days', event_chance: 0, threat_xp: 25, fortune: [0.8, 0.9, 1, 1, 1.1, 1.2], tile_cost: '$tile_cost', village_cost: '$village_cost', dig_cost_per_cell: '$dig_cost_per_cell', room_cost_per_square: S.room_cost ?? undefined, room_days_per_square: S.room_days ?? undefined, storage_base: 1000000, repair_share: 0.25, start_season_day: 90 })}`.replace(/"\$([a-z_]+)"/g, '$$$1');
  man += `\n[engine.start]\n"Coin" = $start_coin\n`;
  man += `\n[[preset]]\nid = "standard"\nname = "As written"\nname_it = "Come scritto"\ntext = "The rules as your group typed them in."\ntext_it = "Le regole come le ha inserite il vostro gruppo."\n[preset.params]\n`;
  // The package's own presets (a crew's "Gentler heat"...), as they were.
  for (const p of m.presets || []) {
    man += `\n[[preset]]\n${fields({ id: p.id, name: p.name, name_it: p.name_it, text: p.text, text_it: p.text_it })}[preset.params]\n${fields(p.params || {})}`;
    if (p.toggles && Object.keys(p.toggles).length) man += `[preset.toggles]\n${fields(p.toggles)}`;
  }
  const defaults = { gates: use.gates !== false, events: use.events !== false, attacks: use.attacks !== false && m.attack.method !== 'none', costs: true, buildtime: true, approve: false, party: crew };
  for (const [id, name, nameIt, text, textIt] of TOGGLES) man += `\n[[toggle]]\n${fields({ id, name, name_it: nameIt, default: defaults[id], text, text_it: textIt })}`;
  for (const x of m.toggles || []) if (!TOGGLES.some(([id]) => id === x.id)) man += `\n[[toggle]]\n${fields({ id: x.id, name: x.name, name_it: x.name_it, default: !!x.default, text: x.text, text_it: x.text_it, off: x.off, on: x.on })}`;
  files['package.toml'] = man;
  // params.toml
  const td = Math.max(1, Math.min(365, Math.round(Number(S.turn_days) || DEFAULTS.turn_days)));
  files['params.toml'] = `# ${m.meta.name}: numbers the Dungeon Master may change (menu › Presets and switches).\n${fields({
    turn_days: td, start_coin: Math.max(0, Number(S.start_coin) || 0), tile_cost: Math.max(0, Number(S.tile_cost) || 0), village_cost: Math.max(0, Number(S.village_cost) || 0), dig_cost_per_cell: Math.max(0, Number(S.dig_cost) || 0),
    ...(crew ? Object.fromEntries(Object.keys(CREW_NUMBERS).map((k) => [k, Math.max(0, Number(m.crew.numbers?.[k] ?? CREW_NUMBERS[k]) || 0)])) : {}),
  })}`;
  // book.toml: the bastion system and the facilities.
  // Empty sections are written as `key = []` at the top (TOML puts keys after a table header in it).
  const empty = [['category', m.categories], ['size', m.sizes], ['level', m.levels], ['order_kind', m.orderKinds], ['facility', m.facilities], ['defender', m.defenders], ['event_table', m.tables]].filter(([, l]) => !l.length);
  let cat = `${HEADER(m)}${empty.length ? `\n${empty.map(([k]) => `${k} = []`).join('\n')}\n` : ''}\n[system]\n${fields({ name: m.meta.name, name_it: m.meta.name_it || undefined, space_unit: S.space_unit || undefined, start_level: Math.round(Number(S.start_level) || 0), source: m.meta.source || undefined, space_squares: Number(S.space_squares) > 0 ? Number(S.space_squares) : undefined, room_fit: ['warn', 'off'].includes(S.room_fit) ? S.room_fit : undefined })}`;
  const list = (key, items, body) => items.map((x) => `\n[[${key}]]\n${body(x)}`).join('');
  cat += list('category', m.categories, (c) => fields({ id: c.id, ...words(c), counts: !!c.counts, acquire: c.acquire === 'grant' ? 'grant' : 'build', enlarge: c.enlarge !== false }));
  cat += list('size', m.sizes, (z) => fields({ id: z.id, ...words(z), space: Number(z.space) || 0, build: cost(z.build), enlarge: cost(z.enlarge) }));
  cat += list('level', m.levels.slice().sort((a, b) => a.level - b.level), (l) => fields({ level: Math.round(Number(l.level) || 0), counts: Object.fromEntries(Object.entries(l.counts || {}).filter(([k, v]) => m.categories.some((c) => c.id === k) && v !== '' && v !== null).map(([k, v]) => [k, Math.max(0, Math.round(Number(v) || 0))])) }));
  cat += list('order_kind', m.orderKinds, (k) => fields({ id: k.id, ...words(k) }));
  cat += list('facility', m.facilities, (f) => {
    let s = fields({
      id: f.id, ...words(f), category: f.category || undefined, level: Number(f.level) ? Math.round(Number(f.level)) : undefined, size: f.size || undefined,
      hirelings: Math.max(0, Math.round(Number(f.hirelings) || 0)), notes: f.notes || undefined, source: f.source || undefined,
      where: 'either', seat: ['any'], model: f.model || undefined, build: f.cost ? cost(f.cost) : undefined,
      furnish: f.furnish || undefined, rooms: f.rooms ? [f.rooms] : undefined, start: f.start ? true : undefined,
    });
    if (crew && f.crew) s += `[facility.crew]\n${fields(facilityCrew(f.crew))}`;
    for (const o of f.orders) {
      const kind = m.orderKinds.find((k) => k.id === o.kind);
      s += `  [[facility.order]]\n${fields({ id: o.id, name: o.name || kind?.name || o.kind || o.id, name_it: o.name_it || (!o.name ? kind?.name_it : undefined) || undefined, kind: o.kind || undefined, days: o.days === null || o.days === '' || o.days === undefined ? undefined : Math.max(0, Math.round(Number(o.days) || 0)), repeat: o.repeat ? true : undefined }, '  ')}`;
      for (const x of o.outcomes) {
        s += `    [[facility.order.outcome]]\n${fields({
          id: x.id, ...words(x), give: amountTable(x.give), cost: Number(x.cost) ? { Coin: Number(x.cost) } : undefined,
          days: x.days === null || x.days === '' || x.days === undefined ? undefined : Math.max(0, Math.round(Number(x.days) || 0)),
          roll: String(x.roll || '').trim() || undefined, dc: x.dc === null || x.dc === '' || x.dc === undefined ? undefined : Number(x.dc), fail: amountTable(x.fail),
          defenders: Object.fromEntries((x.defenders || []).filter((d) => d.defender && amountOf(d.amount) !== null).map((d) => [d.defender, amountOf(d.amount)])),
        }, '    ')}`;
      }
    }
    return s;
  });
  cat += list('defender', m.defenders, (d) => fields({ id: d.id, creature: d.creature || 'srd.guard', hire: Math.max(0, Number(d.hire) || 0), recruit: false, ...words(d) }));
  cat += list('event_table', m.tables, (tb) => {
    let s = fields({ id: tb.id, ...words(tb), dice: String(tb.dice || '').trim() || '1d6', when: tb.when || 'turn', order_kind: tb.when === 'order_all' || tb.when === 'order_any' ? tb.order_kind || undefined : undefined, every: tb.when === 'turn' && Number(tb.every) > 1 ? Math.round(Number(tb.every)) : undefined, chance: Number(tb.chance) < 1 && tb.chance !== '' && tb.chance !== null ? Math.max(0, Number(tb.chance)) : undefined });
    for (const r of tb.rows) {
      s += `  [[event_table.row]]\n${fields({
        min: Math.round(Number(r.min) || 0), max: Math.round(Number(r.max) || 0), label: r.label || undefined, label_it: r.label_it || undefined, text: r.text || undefined, text_it: r.text_it || undefined,
        give: amountTable(r.give), take: amountTable(r.take), damage: Number(r.damage) ? Math.round(Number(r.damage)) : undefined, attack: r.attack ? true : undefined,
        attack_dice: r.attack ? amountOf(r.attack_dice) ?? undefined : undefined, defenders_lose: amountOf(r.defenders_lose) ?? undefined, note: r.note || undefined,
      }, '  ')}`;
    }
    return s;
  });
  const A = m.attack;
  cat += `\n[attack_rule]\n${fields({
    method: A.method || 'none', name: A.name || undefined, name_it: A.name_it || undefined, text: A.text || undefined, dice: A.method === 'dice' ? amountOf(A.dice) ?? 0 : undefined, sides: A.method === 'dice' ? Math.round(Number(A.sides) || 6) : undefined,
    lose_on: A.method === 'dice' ? [...new Set((A.lose_on || []).map(Number).filter((x) => x >= 1))] : undefined, undefended_damage: A.method === 'dice' ? Math.max(0, Math.round(Number(A.undefended_damage) || 0)) : undefined,
  })}`;
  if (A.method === 'dice') for (const x of A.modifiers || []) if (x.facility) cat += `  [[attack_rule.modifier]]\n${fields({ facility: x.facility, dice: Math.round(Number(x.dice) || 0), each: x.each ? true : undefined, text: x.text || undefined }, '  ')}`;
  if (A.method === 'sum') for (const x of A.foes || []) if (x.creature && amountOf(x.count) !== null) cat += `  [[attack_rule.foe]]\n${fields({ creature: x.creature, count: amountOf(x.count) }, '  ')}`;
  files['book.toml'] = cat;
  if (crew) files['crew.toml'] = crewToml(m);
  // book.gbx: every facility and order is a GlassBox unit; these rules count them, day by day.
  let gbx = `# ${m.meta.name}: GlassBox rules for the facilities' units (written by the editor).\n# A facility at work counts a day of its order's kind (log Order.<kind>), which a world host may read.\n`;
  for (const f of m.facilities) {
    gbx += `\nunitRule ${f.id}-stands\n    appliesTo Book.${f.id}${f.orders.map((o) => ` Book.${f.id}.${o.id}`).join('')}\n    log Facilities 1\nend\n`;
    for (const o of f.orders) gbx += `\nunitRule ${f.id}-${o.id}\n    appliesTo Book.${f.id}.${o.id}\n    log Order.${o.kind || 'other'} 1\nend\n`;
  }
  files['book.gbx'] = gbx;
  if (sumAttack) files['attacks.bst'] = sumScript(m);
  for (const [name, text] of Object.entries(m.extraFiles || {})) files[name] = text;
  return { dir: `rules/${m.meta.id}`, files };
}

/** OpenBastion's own sum (raiders' SRD XP against the defence), for a book that picks it. */
function sumScript(m) {
  const foes = (m.attack.foes || []).filter((x) => x.creature && amountOf(x.count) !== null);
  return `# ${m.meta.name}: the attack, fought out with OpenBastion's own sum (RULES-FORMAT.md).
attack book-raid
    label ${m.attack.name || 'An attack'}
${m.attack.name_it ? `    label.it ${m.attack.name_it}\n` : ''}    from wilds
${(foes.length ? foes : [{ creature: 'srd.bandit', count: 0 }]).map((x) => `    foe ${x.creature} ${amountOf(x.count)}`).join('\n')}
end

outcome routed
    label Routed
    label.it Messi in fuga
    ratio atLeast 1.5
end

outcome held
    label Held
    label.it Respinti
    ratio atLeast 1
end

outcome breached
    label Breached
    label.it Breccia
    ratio atLeast 0.6
    do damage any 1
    do defenders lose 1
end

outcome sacked
    label Sacked
    label.it Saccheggiato
    ratio atLeast 0
    do damage any 2
    do defenders lose half
    do plunder 0.3
end
`;
}

// ---------------------------------------------------------------------------------------------
// Reading a package back

const own = (x, keys) => Object.fromEntries(keys.map((k) => [k, x[k] ?? '']));
const listOf = (tbl) => Object.entries(tbl || {}).map(([res, amount]) => ({ good: resGood(res), amount: String(amount) }));
const costBack = (c) => ({ coin: c?.Coin ?? 0, days: c?.days ?? 0, ...(c?.['Crew.Upgrade'] ? { boxes: c['Crew.Upgrade'] } : {}) });

/**
 * A model from a package's files ({ 'package.toml': ..., 'book.toml': ..., ... }). Throws an Error
 * if the package has no bastion system to edit. Files the editor does not write are kept.
 */
export function fromPackage(files) {
  if (!files['package.toml']) throw new Error('No package.toml');
  const params = {};
  if (files['params.toml']) for (const [k, v] of Object.entries(parseToml(files['params.toml'], 'params.toml').value)) params[k] = String(v);
  const man = parseToml(substitute(params, 'package.toml', files['package.toml']), 'package.toml').value;
  const catName = (man.catalogues || []).find((f) => {
    try { return !!parseToml(substitute(params, f, files[f] || ''), f).value.system; } catch { return false; }
  });
  if (!catName) throw new Error('This package has no bastion system ([system] in a catalogue): the editor edits packages it wrote, or written the same way.');
  const cat = parseToml(substitute(params, catName, files[catName]), catName).value;
  const m = blankModel();
  m.meta = { id: man.id, name: man.name, name_it: man.name_it || '', version: man.version || '1.0.0', source: man.source || cat.system.source || '', text: man.text || '', ...(man.attribution ? { attribution: man.attribution } : {}) };
  // A crew ([crew] in a catalogue), and the package's own presets and switches.
  const crewName = (man.catalogues || []).find((f) => { try { return !!parseToml(substitute(params, f, files[f] || ''), f).value.crew; } catch { return false; } });
  if (crewName) m.crew = crewBack(parseToml(substitute(params, crewName, files[crewName]), crewName).value.crew);
  m.presets = (man.preset || []).filter((x) => x.id !== 'standard').map((x) => ({ id: x.id, name: x.name, name_it: x.name_it || '', text: x.text || '', text_it: x.text_it || '', params: { ...(x.params || {}) }, toggles: { ...(x.toggles || {}) } }));
  m.toggles = (man.toggle || []).filter((x) => !TOGGLES.some(([id]) => id === x.id)).map((x) => ({ ...x }));
  if (man.engine?.room_cost_per_square !== undefined) m.settings.room_cost = Number(man.engine.room_cost_per_square);
  if (man.engine?.room_days_per_square !== undefined) m.settings.room_days = Number(man.engine.room_days_per_square);
  const toggles = Object.fromEntries((man.toggle || []).map((t) => [t.id, t.default]));
  m.settings = {
    turn_days: Number(man.engine?.turn_days ?? params.turn_days ?? DEFAULTS.turn_days),
    start_coin: Number(man.engine?.start?.Coin ?? 0),
    start_level: cat.system.start_level ?? 1,
    tile_cost: Number(man.engine?.tile_cost ?? DEFAULTS.tile_cost),
    village_cost: Number(man.engine?.village_cost ?? DEFAULTS.village_cost),
    dig_cost: Number(man.engine?.dig_cost_per_cell ?? DEFAULTS.dig_cost),
    space_unit: cat.system.space_unit || '',
    ...(cat.system.space_squares ? { space_squares: cat.system.space_squares } : {}),
    ...(cat.system.room_fit ? { room_fit: cat.system.room_fit } : {}),
    use: { gates: toggles.gates !== false, events: toggles.events !== false, attacks: toggles.attacks !== false },
    ...(m.settings.room_cost !== undefined ? { room_cost: m.settings.room_cost } : {}),
    ...(m.settings.room_days !== undefined ? { room_days: m.settings.room_days } : {}),
  };
  m.goods = (man.resource || []).filter((r) => r.id.startsWith('Book.')).map((r) => ({ id: r.id.slice(5), name: r.name || r.id, name_it: r.name_it || '', unit: r.unit || '', value: r.value ?? 0 }));
  m.categories = (cat.category || []).map((c) => ({ ...own(c, ['id', 'name', 'name_it', 'text']), counts: !!c.counts, acquire: c.acquire || 'build', enlarge: c.enlarge !== false }));
  m.sizes = (cat.size || []).map((z) => ({ ...own(z, ['id', 'name', 'name_it', 'text']), space: z.space ?? 0, build: costBack(z.build), enlarge: costBack(z.enlarge) }));
  m.levels = (cat.level || []).map((l) => ({ level: l.level, counts: { ...(l.counts || {}) } }));
  m.orderKinds = (cat.order_kind || []).map((k) => own(k, ['id', 'name', 'name_it']));
  m.facilities = (cat.facility || []).map((f) => ({
    ...own(f, ['id', 'name', 'name_it', 'text', 'notes', 'source']), category: f.category || '', level: f.level ?? 0, size: f.size || '', hirelings: f.hirelings ?? 0,
    cost: f.build ? costBack(f.build) : null, ...(f.model ? { model: f.model } : {}),
    ...(f.furnish ? { furnish: f.furnish } : {}), ...(f.rooms?.length ? { rooms: f.rooms[0] } : {}),
    ...(f.start ? { start: true } : {}), ...(f.crew ? { crew: facilityCrewBack(f.crew) } : {}),
    orders: (f.order || []).map((o) => {
      const kind = (cat.order_kind || []).find((k) => k.id === o.kind);
      const named = !(kind && o.name === kind.name);
      return {
        id: o.id, kind: o.kind || '', name: named ? o.name || '' : '', name_it: named ? o.name_it || '' : '', days: o.days ?? null, repeat: !!o.repeat,
        outcomes: (o.outcome || []).map((x) => ({
          ...own(x, ['id', 'name', 'name_it', 'text']), give: listOf(x.give), cost: x.cost?.Coin ?? 0, days: x.days ?? null, roll: x.roll ?? '', dc: x.dc ?? null, fail: listOf(x.fail),
          defenders: Object.entries(x.defenders || {}).map(([defender, amount]) => ({ defender, amount: String(amount) })),
        })),
      };
    }),
  }));
  m.defenders = (cat.defender || []).map((d) => ({ ...own(d, ['id', 'name', 'name_it']), creature: d.creature, hire: d.hire ?? 0 }));
  m.tables = (cat.event_table || []).map((tb) => ({
    ...own(tb, ['id', 'name', 'name_it']), dice: String(tb.dice), when: tb.when || 'turn', order_kind: tb.order_kind || '', every: tb.every ?? 1, chance: tb.chance ?? 1,
    rows: (tb.row || []).map((r) => ({
      min: r.min, max: r.max, label: r.label || '', label_it: r.label_it || '', text: r.text || '', text_it: r.text_it || '', give: listOf(r.give), take: listOf(r.take), damage: r.damage ?? 0, attack: !!r.attack,
      attack_dice: r.attack_dice !== undefined ? String(r.attack_dice) : '', defenders_lose: r.defenders_lose !== undefined ? String(r.defenders_lose) : '', note: r.note || '',
    })),
  }));
  const A = cat.attack_rule || { method: 'none' };
  m.attack = {
    method: A.method || 'none', name: A.name || '', name_it: A.name_it || '', dice: A.dice !== undefined ? String(A.dice) : '', sides: A.sides ?? 6, lose_on: A.lose_on || [], undefended_damage: A.undefended_damage ?? 0,
    modifiers: (A.modifier || []).map((x) => ({ facility: x.facility, dice: x.dice, each: !!x.each })), foes: (A.foe || []).map((x) => ({ creature: x.creature, count: String(x.count) })),
  };
  if (A.text) m.attack.text = A.text;
  const written = new Set(['package.toml', 'params.toml', 'book.gbx', 'attacks.bst', catName, ...(crewName ? [crewName] : [])]);
  for (const [name, text] of Object.entries(files)) if (!written.has(name)) m.extraFiles[name] = text;
  return m;
}

// ---------------------------------------------------------------------------------------------
// Checking

/**
 * Every problem with a model, each { section, index, field, message } (index: the item in the
 * section's list). First the model's own checks, then the package it makes is loaded and
 * compiled with the setting package, as the game will: schema, GlassBox and the system's checks.
 */
export function checkModel(model, { setting = [], schema = null } = {}) {
  const out = [];
  const add = (section, index, field, message, warn = false) => out.push({ section, index, field, message, warn });
  const m = model;
  if (!String(m.meta.name || '').trim()) add('settings', null, 'name', 'needs a name');
  if (m.meta.id && !/^[a-z][a-z0-9-]*$/.test(m.meta.id)) add('settings', null, 'id', 'the id must be lower-case letters, digits and dashes, starting with a letter');
  const named = (section, list, what) => list.forEach((x, i) => { if (!String(x.name || '').trim()) add(section, i, 'name', `${what} ${i + 1} has no name`); });
  named('categories', m.categories, 'Category');
  named('sizes', m.sizes, 'Size');
  named('orders', m.orderKinds, 'Order kind');
  named('goods', m.goods, 'Good');
  named('facilities', m.facilities, 'Facility');
  named('events', m.tables, 'Table');
  named('attacks', m.defenders, 'Defender');
  const dupes = (section, list, what) => {
    const seen = new Map();
    list.forEach((x, i) => {
      const k = String(x.name || '').trim().toLowerCase();
      if (!k) return;
      if (seen.has(k)) add(section, i, 'name', `${what} “${x.name}” twice (also number ${seen.get(k) + 1})`, true);
      else seen.set(k, i);
    });
  };
  dupes('facilities', m.facilities, 'Facility');
  dupes('categories', m.categories, 'Category');
  dupes('sizes', m.sizes, 'Size');
  const goods = new Set(['Coin', ...m.goods.map((g) => g.id).filter(Boolean)]);
  const amount = (section, i, field, v, what) => { if (String(v ?? '').trim() !== '' && !parseAmount(String(v).trim())) add(section, i, field, `${what}: “${v}” is not a number or dice (like 3, 2d6 or 1d4+1)`); };
  const goodsList = (section, i, field, list, what) => (list || []).forEach((x) => {
    if (!x.good) add(section, i, field, `${what}: choose a good`);
    else if (!goods.has(x.good)) add(section, i, field, `${what}: there is no good “${x.good}” (add it under Goods)`);
    amount(section, i, field, x.amount, what);
    if (String(x.amount ?? '').trim() === '') add(section, i, field, `${what}: how many?`);
  });
  m.levels.forEach((l, i) => { if (!(Number(l.level) >= 0)) add('levels', i, 'level', `row ${i + 1}: the level must be a number`); });
  const levels = m.levels.map((l) => Number(l.level));
  levels.forEach((l, i) => { if (levels.indexOf(l) !== i) add('levels', i, 'level', `level ${l} has two rows`); });
  const kinds = new Set(m.orderKinds.map((k) => k.id).filter(Boolean));
  m.facilities.forEach((f, i) => {
    const what = f.name || `Facility ${i + 1}`;
    if (m.categories.length && !f.category) add('facilities', i, 'category', `${what}: choose a category`, true);
    if (f.size && !m.sizes.some((z) => z.id === f.size)) add('facilities', i, 'size', `${what}: its size no longer exists`);
    if (f.category && !m.categories.some((c) => c.id === f.category)) add('facilities', i, 'category', `${what}: its category no longer exists`);
    f.orders.forEach((o, j) => {
      const ow = `${what}, order ${j + 1}`;
      if (kinds.size && !o.kind) add('facilities', i, 'orders', `${ow}: choose an order kind`);
      if (o.kind && kinds.size && !kinds.has(o.kind)) add('facilities', i, 'orders', `${ow}: the order kind “${o.kind}” no longer exists`);
      if (!kinds.size && !o.name) add('facilities', i, 'orders', `${ow}: give it a name (or declare order kinds)`);
      o.outcomes.forEach((x, k) => {
        const xw = `${ow}, outcome ${k + 1}`;
        if (!String(x.name || '').trim()) add('facilities', i, 'orders', `${xw}: give it a name`);
        goodsList('facilities', i, 'orders', x.give, `${xw}, makes`);
        goodsList('facilities', i, 'orders', x.fail, `${xw}, on a failed check`);
        if (String(x.roll || '').trim() && !/^(\d+|\d+d\d+([+-]\d+)?)$/.test(String(x.roll).trim())) add('facilities', i, 'orders', `${xw}: the check “${x.roll}” is not dice (like 1d20)`);
        if (String(x.roll || '').trim() && (x.dc === null || x.dc === '')) add('facilities', i, 'orders', `${xw}: a check needs the number to reach`);
      });
    });
  });
  m.tables.forEach((tb, i) => {
    const what = tb.name || `Table ${i + 1}`;
    const dice = parseAmount(String(tb.dice || '').trim());
    if (!String(tb.dice || '').trim()) add('events', i, 'dice', `${what}: which dice? (like 1d100)`);
    else if (!dice || !/^(\d+|\d+d\d+([+-]\d+)?)$/.test(String(tb.dice).trim())) add('events', i, 'dice', `${what}: “${tb.dice}” is not dice (like 1d100 or 2d6)`);
    if ((tb.when === 'order_all' || tb.when === 'order_any') && !tb.order_kind) add('events', i, 'when', `${what}: which order kind?`);
    if (!tb.rows.length) add('events', i, 'rows', `${what}: no rows yet`, true);
    const rows = tb.rows.map((r, j) => ({ ...r, j })).sort((a, b) => a.min - b.min);
    rows.forEach((r, k) => {
      if (Number(r.min) > Number(r.max)) add('events', i, 'rows', `${what}, row ${r.j + 1}: from ${r.min} to ${r.max}?`);
      if (k && Number(r.min) <= Number(rows[k - 1].max)) add('events', i, 'rows', `${what}: rows ${rows[k - 1].min}–${rows[k - 1].max} and ${r.min}–${r.max} overlap`);
      goodsList('events', i, 'rows', r.give, `${what}, row ${r.j + 1}, gives`);
      goodsList('events', i, 'rows', r.take, `${what}, row ${r.j + 1}, takes`);
      amount('events', i, 'rows', r.defenders_lose, `${what}, row ${r.j + 1}, defenders lost`);
      if (r.attack) amount('events', i, 'rows', r.attack_dice, `${what}, row ${r.j + 1}, attack dice`);
    });
    // Rolls that fall on no row (a warning: maybe on purpose).
    if (dice && !('value' in dice) && rows.length) {
      const lo = dice.n + dice.k;
      const hi = dice.n * dice.d + dice.k;
      const gaps = [];
      for (let v = lo; v <= hi && gaps.length < 3; v++) if (!rows.some((r) => v >= Number(r.min) && v <= Number(r.max))) gaps.push(v);
      if (gaps.length) add('events', i, 'rows', `${what}: a roll of ${gaps.join(', ')}${gaps.length === 3 ? '…' : ''} falls on no row`, true);
    }
  });
  const A = m.attack;
  if (A.method === 'dice') {
    if (!String(A.dice ?? '').trim()) add('attacks', null, 'dice', 'how many dice does an attack roll?');
    amount('attacks', null, 'dice', A.dice, 'Number of dice');
    if (!(Number(A.sides) >= 2)) add('attacks', null, 'sides', 'the dice need at least 2 sides');
    if (!(A.lose_on || []).length) add('attacks', null, 'lose_on', 'no face removes a defender yet', true);
    for (const x of A.lose_on || []) if (Number(x) > Number(A.sides)) add('attacks', null, 'lose_on', `a d${A.sides} never shows ${x}`);
    (A.modifiers || []).forEach((x, i) => { if (!x.facility) add('attacks', i, 'modifiers', `modifier ${i + 1}: choose a facility`); });
  }
  if (A.method === 'sum' && !(A.foes || []).some((x) => x.creature)) add('attacks', null, 'foes', 'the sum needs raiders (creatures from the SRD)');
  if (A.method === 'fitd' && !m.crew) add('attacks', null, 'method', 'a rival’s raid needs a crew (step “Crew”)');
  if (m.crew) {
    const C = m.crew;
    const ids = new Set(C.troubles.map((x) => x.id).filter(Boolean));
    C.entanglements.forEach((e, i) => { for (const o of e.options.filter(Boolean)) if (!ids.has(o)) add('crew', i, 'entanglements', `entanglement row ${i + 1}: there is no trouble “${o}”`); if (!e.options.some(Boolean)) add('crew', i, 'entanglements', `entanglement row ${i + 1}: name a trouble`); });
    C.troubles.forEach((x, i) => { if (!String(x.name || '').trim()) add('crew', i, 'troubles', `trouble ${i + 1} has no name`); if (!x.choices.length) add('crew', i, 'troubles', `${x.name || `trouble ${i + 1}`}: it needs a choice`); });
    named('crew', C.claims, 'Claim');
    named('crew', C.factions, 'Faction');
  }
  // The package itself, as the game will load it.
  if (!out.some((x) => !x.warn)) {
    try {
      const set = loadPackages([...setting, { ...toPackage(model), origin: 'imported' }], schema);
      compileRules(set, {});
    } catch (e) {
      for (const msg of e instanceof RulesError ? e.errors : [e.message]) add(sectionOf(msg), indexOf(msg), null, msg);
    }
  }
  return out;
}

/** The editor's section a loader's message is about (best effort, from its words). */
function sectionOf(msg) {
  if (/\bcrew\b|trouble|entanglement|claim|cohort|faction/.test(msg)) return 'crew';
  if (/facility|order|outcome/.test(msg)) return 'facilities';
  if (/event table|event_table/.test(msg)) return 'events';
  if (/attack|defender|creature/.test(msg)) return 'attacks';
  if (/size/.test(msg)) return 'sizes';
  if (/level/.test(msg)) return 'levels';
  if (/categor/.test(msg)) return 'categories';
  if (/resource/.test(msg)) return 'goods';
  return 'settings';
}
const indexOf = (msg) => { const x = /facility\[(\d+)\]|event_table\[(\d+)\]/.exec(msg); return x ? Number(x[1] ?? x[2]) : null; };

// ---------------------------------------------------------------------------------------------
// Files to share within the group

/** The file a group passes round (.obrules.json): the package, the editor's model, the notice. */
export function rulesFile(model) {
  const pkg = toPackage(model);
  return { format: RULES_FILE_FORMAT, notice: NOTICE, exported: new Date().toISOString(), hash: packageHash(pkg), model: ensureIds(structuredClone(model)), packages: [pkg] };
}

/** Reads a rules file (ours, or a bundle { packages }); returns { packages, model }. */
export function readRulesFile(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('This file is not a rules package.');
  const packages = Array.isArray(obj.packages) ? obj.packages : obj.files ? [obj] : [];
  if (!packages.length || !packages.every((p) => p.files?.['package.toml'])) throw new Error('This file holds no rules package (package.toml).');
  let model = obj.format === RULES_FILE_FORMAT && obj.model ? obj.model : null;
  // The model must still match the files (someone may have edited them by hand): else read the files.
  if (model && packageHash(toPackage(model)) !== packageHash(packages[0])) model = null;
  if (!model) { try { model = fromPackage(packages[0].files); } catch { model = null; } }
  return { packages, model };
}

// ---------------------------------------------------------------------------------------------
// Trying rules out

/**
 * Plays a few turns with a package on a test bastion: one of each facility (the DM's, so no
 * gates), each on its first order and outcome. `ctxFor(settings)` compiles the set. Returns
 * { state, ctx, problems } (problems: commands that failed, in words).
 */
export function trialRun(ctxFor, { turns = 3, seed = 'trial', build = null } = {}) {
  forget();
  const settings = { preset: 'standard', toggles: { costs: false, buildtime: false, party: true }, params: {} };
  const ctx = ctxFor(settings);
  const state = createBastion(ctx, { seed, name: 'Test bastion', preset: 'standard', toggles: settings.toggles, characters: [{ id: 't1', name: 'Tester' }] });
  const problems = [];
  const A = (cmd) => { try { apply(state, ctx, cmd); return true; } catch (e) { if (e instanceof CommandError) { problems.push(`${cmd.op} ${cmd.type || cmd.fid || ''}: ${e.message}`); return false; } throw e; } };
  // A crew holds every claim on its map for the trial, so its rooms that house one can be built.
  if (ctx.crew) for (const c of ctx.crew.claims) A({ op: 'claim', id: c.id });
  const types = build || Object.keys(ctx.cat.facilities);
  for (const type of types) {
    const s = aboveSpots(state.above, { base: 'grass' })[0];
    if (!s) break;
    A({ op: 'lay', kind: { base: 'grass' }, q: s.q, r: s.r, rot: s.rots[0] });
    A({ op: 'build', type, at: `a:${s.q},${s.r}`, owner: null });
  }
  for (const f of Object.values(state.facilities)) {
    const o = Object.values(ctx.cat.facilities[f.type].orders)[0];
    if (o) A({ op: 'order', fid: f.id, order: o.id, option: o.outcomes?.[0]?.id });
  }
  for (const d of Object.keys(ctx.cat.defenders).slice(0, 1)) A({ op: 'recruit', kind: d });
  if (ctx.crew) {
    // A crew: a score each turn, an activity, then downtime ends.
    for (let i = 0; i < turns; i++) {
      A({ op: 'score', coin: 4, exposure: 2 });
      const act = ctx.crew.activities.find((a) => a.kind === 'heat') || ctx.crew.activities[0];
      if (act) A({ op: 'downtime', pc: 't1', act: act.id, dice: 1, track: 'insight', name: 'Trial' });
      A({ op: 'advance', days: ctx.engine.turn_days || 10 });
    }
    forget();
    return { state, ctx, problems };
  }
  A({ op: 'advance', days: turns * (ctx.engine.turn_days || 10) });
  forget();
  return { state, ctx, problems };
}
