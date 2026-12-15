// Writes the rules templates from editor models, so they are exactly what the editor makes:
//   rules/templates/blank/    every section of a bastion system, nothing in it
//   rules/templates/example/  "Example Keep rules": invented content showing every feature
//   rules/templates/forged/   a crew and its lair, Forged in the Dark: Crew and Lair (rules/forged)
//                             without its invented city, for a group to make its own variant
// The first two are original and fictional, neither reproduces any book; the third carries the
// Blades in the Dark SRD's mechanics (CC-BY-3.0) with its attribution. Run:
//   docker run --rm -u $(id -u):$(id -g) -v $PWD:/w -w /w node:22-slim node tools/templates.mjs
import { mkdirSync, writeFileSync, readdirSync, rmSync, readFileSync } from 'node:fs';
import { blankModel, toPackage, ensureIds, fromPackage } from '../js/book.js';

const root = new URL('..', import.meta.url).pathname;

function write(dir, model) {
  const { files } = toPackage(ensureIds(model));
  const path = `${root}rules/templates/${dir}`;
  mkdirSync(path, { recursive: true });
  for (const f of readdirSync(path)) rmSync(`${path}/${f}`);
  for (const [name, text] of Object.entries(files)) writeFileSync(`${path}/${name}`, text);
  console.log(dir, Object.keys(files).join(' '));
}

// ---- The blank template
const blank = blankModel();
blank.meta = { id: 'blank-rules', name: 'Blank bastion rules', name_it: 'Regole del bastione vuote', version: '1.0.0', source: '', text: 'Every section of a bastion system, with nothing in it: fill it in from your own book.' };
write('blank', blank);

// ---- The invented example: "Example Keep rules"
const g = (good, amount) => ({ good, amount: String(amount) });
const ex = blankModel();
ex.meta = {
  id: 'example-keep', name: 'Example Keep rules', name_it: 'Regole della Rocca d’esempio', version: '1.0.0',
  source: 'Invented for OpenBastion’s documentation and tests: not taken from any book.',
  text: 'A small, made-up bastion system that uses every feature of the editor: categories, sizes, a level table, order kinds with outcomes and checks, hirelings, event tables and an attack rule.',
};
ex.settings = { turn_days: 7, start_coin: 300, start_level: 1, tile_cost: 10, village_cost: 25, dig_cost: 2, space_unit: 'flagstones', use: { gates: true, events: true, attacks: true } };
ex.categories = [
  { id: 'common', name: 'Common', name_it: 'Comune', counts: false, acquire: 'build', enlarge: true, text: 'Built with coin and time; any character may have as many as they can pay for.' },
  { id: 'rare', name: 'Rare', name_it: 'Rara', counts: true, acquire: 'grant', enlarge: false, text: 'Granted as characters rise in level; the level table says how many.' },
];
ex.sizes = [
  { id: 'nook', name: 'Nook', name_it: 'Angolo', space: 4, build: { coin: 50, days: 5 }, enlarge: { coin: 0, days: 0 } },
  { id: 'hall', name: 'Hall', name_it: 'Sala', space: 9, build: { coin: 120, days: 10 }, enlarge: { coin: 80, days: 7 } },
  { id: 'wing', name: 'Wing', name_it: 'Ala', space: 16, build: { coin: 250, days: 20 }, enlarge: { coin: 150, days: 14 } },
];
ex.levels = [
  { level: 1, counts: { rare: 0 } },
  { level: 3, counts: { rare: 1 } },
  { level: 6, counts: { rare: 2 } },
  { level: 10, counts: { rare: 3 } },
];
ex.orderKinds = [
  { id: 'craft', name: 'Craft', name_it: 'Fabbrica' },
  { id: 'harvest', name: 'Harvest', name_it: 'Raccogli' },
  { id: 'maintain', name: 'Maintain', name_it: 'Mantieni' },
  { id: 'recruit', name: 'Recruit', name_it: 'Recluta' },
  { id: 'research', name: 'Research', name_it: 'Ricerca' },
  { id: 'trade', name: 'Trade', name_it: 'Commercia' },
];
ex.goods = [
  { id: 'lamp-oil', name: 'Lamp oil', name_it: 'Olio per lanterne', unit: 'flasks', value: 1 },
  { id: 'lantern', name: 'Glass lantern', name_it: 'Lanterna di vetro', unit: 'lanterns', value: 12 },
  { id: 'moss', name: 'Glowmoss', name_it: 'Muschio lucente', unit: 'bundles', value: 2 },
  { id: 'tidings', name: 'Tidings', name_it: 'Notizie', unit: 'notes', value: 0 },
];
ex.defenders = [{ id: 'watcher', name: 'Watcher', name_it: 'Vedetta', creature: 'srd.guard', hire: 15 }];
const out = (o) => ({ id: '', name_it: '', give: [], cost: 0, days: null, roll: '', dc: null, fail: [], defenders: [], text: '', ...o });
ex.facilities = [
  {
    id: 'lantern-loft', name: 'Lantern Loft', name_it: 'Soffitta delle lanterne', category: 'common', level: 0, size: 'nook', hirelings: 1, cost: null,
    text: 'A draughty attic where oil is pressed and lanterns are blown.', notes: 'Example only: an invented facility.', source: 'Example Keep rules, sheet 1',
    orders: [{ id: '', kind: 'craft', name: '', name_it: '', days: null, repeat: false, outcomes: [
      out({ name: 'Lamp oil', name_it: 'Olio per lanterne', give: [g('lamp-oil', 2)], cost: 5 }),
      out({ name: 'Glass lantern', name_it: 'Lanterna di vetro', give: [g('lantern', 1)], cost: 10, roll: '1d20', dc: 8, fail: [g('lamp-oil', 1)], text: 'The glassblower rolls; on a miss only oil is left.' }),
    ] }],
  },
  {
    id: 'moss-cellar', name: 'Moss Cellar', name_it: 'Cantina del muschio', category: 'common', level: 0, size: 'nook', hirelings: 2, cost: null,
    text: 'Damp vaults where glowmoss grows on the walls.', notes: '', source: 'Example Keep rules, sheet 1',
    orders: [
      { id: '', kind: 'harvest', name: '', name_it: '', days: null, repeat: true, outcomes: [out({ name: 'Glowmoss', name_it: 'Muschio lucente', give: [g('moss', '1d4+1')] })] },
      { id: '', kind: 'trade', name: 'Sell at the fair', name_it: 'Vendi alla fiera', days: 3, repeat: false, outcomes: [out({ name: 'A stall at the fair', name_it: 'Un banco alla fiera', give: [g('Coin', '2d6')] })] },
      { id: '', kind: 'maintain', name: '', name_it: '', days: null, repeat: false, outcomes: [] },
    ],
  },
  {
    id: 'pigeon-cote', name: 'Pigeon Cote', name_it: 'Piccionaia', category: 'rare', level: 3, size: 'nook', hirelings: 1, cost: null,
    text: 'Birds that fly to every market town and back.', notes: '', source: 'Example Keep rules, sheet 2',
    orders: [
      { id: '', kind: 'research', name: '', name_it: '', days: 3, repeat: false, outcomes: [out({ name: 'Tidings', name_it: 'Notizie', give: [g('tidings', 1)] })] },
      { id: '', kind: 'recruit', name: '', name_it: '', days: null, repeat: false, outcomes: [out({ name: 'Call a watcher', name_it: 'Chiama una vedetta', cost: 20, defenders: [{ defender: 'watcher', amount: '1' }] })] },
      { id: '', kind: 'maintain', name: '', name_it: '', days: null, repeat: false, outcomes: [] },
    ],
  },
  {
    id: 'bell-tower', name: 'Bell Tower', name_it: 'Torre campanaria', category: 'rare', level: 6, size: 'hall', hirelings: 2, cost: null,
    text: 'Its bell warns the keep: an attack rolls one die fewer.', notes: '', source: 'Example Keep rules, sheet 2',
    orders: [{ id: '', kind: 'maintain', name: 'Ring the hours', name_it: 'Suona le ore', days: null, repeat: true, outcomes: [] }],
  },
];
const row = (min, max, label, labelIt, more = {}) => ({ min, max, label, label_it: labelIt, text: '', text_it: '', give: [], take: [], damage: 0, attack: false, attack_dice: '', defenders_lose: '', note: '', ...more });
ex.tables = [
  {
    id: 'keep-happenings', name: 'Keep happenings', name_it: 'Fatti della rocca', dice: '1d20', when: 'turn', order_kind: '', every: 1, chance: 1,
    rows: [
      row(1, 10, 'All quiet', 'Tutto tranquillo'),
      row(11, 14, 'A peddler stops by', 'Passa un venditore ambulante', { text: 'He pays well for a night’s lodging.', give: [g('Coin', '1d6*5')] }),
      row(15, 17, 'The roof leaks', 'Il tetto perde', { damage: 1 }),
      row(18, 19, 'A wandering musician', 'Un musico girovago', { give: [g('tidings', 1)] }),
      row(20, 20, 'Raiders!', 'Predoni!', { attack: true, attack_dice: '1d4+2' }),
    ],
  },
  {
    id: 'spring-cleaning', name: 'Spring cleaning', name_it: 'Pulizie di primavera', dice: '1d6', when: 'order_all', order_kind: 'maintain', every: 1, chance: 1,
    rows: [
      row(1, 2, 'A forgotten purse', 'Una borsa dimenticata', { give: [g('Coin', '3d6')] }),
      row(3, 6, 'Only dust', 'Solo polvere'),
    ],
  },
];
ex.attack = {
  method: 'dice', name: 'Raiders at the gate', name_it: 'Predoni alla porta', dice: '4', sides: 6, lose_on: [1], undefended_damage: 1,
  modifiers: [{ facility: 'bell-tower', dice: -1, each: false }], foes: [],
};
write('example', ex);

// ---- Forged in the Dark: Crew and Lair, less the city we invented for it (factions, districts)
const files = {};
for (const f of readdirSync(`${root}rules/forged`)) if (/\.(toml|gbx)$/.test(f)) files[f] = readFileSync(`${root}rules/forged/${f}`, 'utf8');
const fitd = fromPackage(files);
fitd.meta = {
  ...fitd.meta, id: 'our-crew-rules', name: 'Our crew rules (Forged in the Dark)', name_it: 'Le regole della nostra banda (Forged in the Dark)', version: '1.0.0',
  text: 'A crew and its lair, Forged in the Dark: the SRD’s mechanics and lair upgrades, ready for your own crew types, claims, factions and city (or a ship and its systems).',
  source: 'The Blades in the Dark SRD (https://bladesinthedark.com, CC-BY-3.0), in OpenBastion’s words: add your own book’s.',
};
fitd.crew.factions = [];
fitd.crew.districts = [];
fitd.crew.name = 'Our crew';
fitd.crew.name_it = 'La nostra banda';
write('forged', fitd);
