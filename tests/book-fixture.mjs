// Invented test content for the bastion system and the rules editor: "Test Facility A/B/C", an
// invented event table and attack rule. Nothing here comes from any book.
import { blankModel, toPackage, ensureIds } from '../js/book.js';
import { loadPackages, compileRules } from '../js/package.js';
import { shippedPackages, schema } from './helpers.mjs';

const g = (good, amount) => ({ good, amount: String(amount) });
const out = (o) => ({ id: '', name_it: '', give: [], cost: 0, days: null, roll: '', dc: null, fail: [], defenders: [], text: '', ...o });
const row = (min, max, label, more = {}) => ({ min, max, label, label_it: '', text: '', text_it: '', give: [], take: [], damage: 0, attack: false, attack_dice: '', defenders_lose: '', note: '', ...more });

export function testModel() {
  const m = blankModel();
  m.meta = { id: 'test-rules', name: 'Test rules', name_it: 'Regole di prova', version: '1.0.0', source: 'Invented for the tests', text: '' };
  m.settings = { turn_days: 7, start_coin: 200, start_level: 1, tile_cost: 0, village_cost: 0, dig_cost: 0, space_unit: 'squares', use: { gates: true, events: true, attacks: true } };
  m.categories = [
    { id: 'plain', name: 'Plain', name_it: '', counts: false, acquire: 'build', enlarge: true, text: '' },
    { id: 'gated', name: 'Gated', name_it: '', counts: true, acquire: 'grant', enlarge: false, text: '' },
  ];
  m.sizes = [
    { id: 'small', name: 'Small', name_it: '', text: '', space: 2, build: { coin: 40, days: 3 }, enlarge: { coin: 0, days: 0 } },
    { id: 'big', name: 'Big', name_it: '', text: '', space: 5, build: { coin: 90, days: 6 }, enlarge: { coin: 30, days: 2 } },
  ];
  m.levels = [{ level: 1, counts: { gated: 0 } }, { level: 4, counts: { gated: 1 } }, { level: 8, counts: { gated: 2 } }];
  m.orderKinds = [{ id: 'make', name: 'Make', name_it: '' }, { id: 'tidy', name: 'Tidy', name_it: '' }, { id: 'call', name: 'Call', name_it: '' }];
  m.goods = [{ id: 'widget', name: 'Widget', name_it: '', unit: 'widgets', value: 3 }, { id: 'gizmo', name: 'Gizmo', name_it: '', unit: '', value: 0 }];
  m.defenders = [{ id: 'sentry', name: 'Sentry', name_it: '', creature: 'srd.guard', hire: 5 }];
  m.facilities = [
    {
      id: 'test-facility-a', name: 'Test Facility A', name_it: '', category: 'plain', level: 0, size: 'small', hirelings: 2, cost: null, text: '', notes: 'a note', source: 'p. 0',
      orders: [
        { id: '', kind: 'make', name: '', name_it: '', days: null, repeat: false, outcomes: [out({ name: 'Widgets', give: [g('widget', 3)], cost: 10 }), out({ name: 'Gizmo by check', give: [g('gizmo', 1)], roll: '1d20', dc: 11, fail: [g('widget', 1)], days: 2 })] },
        { id: '', kind: 'tidy', name: '', name_it: '', days: 1, repeat: false, outcomes: [] },
      ],
    },
    {
      id: 'test-facility-b', name: 'Test Facility B', name_it: '', category: 'gated', level: 4, size: 'small', hirelings: 1, cost: null, text: '', notes: '', source: '',
      orders: [
        { id: '', kind: 'call', name: '', name_it: '', days: 2, repeat: false, outcomes: [out({ name: 'A sentry', defenders: [{ defender: 'sentry', amount: '2' }] })] },
        { id: '', kind: 'tidy', name: '', name_it: '', days: 1, repeat: false, outcomes: [] },
      ],
    },
    {
      id: 'test-facility-c', name: 'Test Facility C', name_it: '', category: 'plain', level: 0, size: 'big', hirelings: 0, cost: { coin: 15, days: 1 }, text: '', notes: '', source: '',
      orders: [{ id: '', kind: 'make', name: 'Make on repeat', name_it: '', days: 1, repeat: true, outcomes: [out({ name: 'One widget', give: [g('widget', 1)], cost: 1 })] }],
    },
  ];
  m.tables = [
    {
      id: 'test-happenings', name: 'Test happenings', name_it: '', dice: '1d10', when: 'turn', order_kind: '', every: 1, chance: 1,
      rows: [row(1, 5, 'Nothing much'), row(6, 8, 'Found coins', { give: [g('Coin', '2d6')] }), row(9, 9, 'A wall cracks', { damage: 1 }), row(10, 10, 'Invented raid', { attack: true, attack_dice: '3' })],
    },
    { id: 'tidy-bonus', name: 'Tidy bonus', name_it: '', dice: '1d4', when: 'order_all', order_kind: 'tidy', every: 1, chance: 1, rows: [row(1, 4, 'Tidy reward', { give: [g('gizmo', 1)] })] },
    { id: 'by-hand', name: 'By hand', name_it: '', dice: '1d6', when: 'manual', order_kind: '', every: 1, chance: 1, rows: [row(1, 6, 'Manual roll', { give: [g('widget', 5)] })] },
  ];
  m.attack = { method: 'dice', name: 'Test raid', name_it: '', dice: '4', sides: 6, lose_on: [1, 2], undefended_damage: 1, modifiers: [{ facility: 'test-facility-c', dice: -1, each: true }], foes: [] };
  return ensureIds(m);
}

/** The test package's set (srd52-lite and the test package), and a compiler for settings. */
export async function testSet(model = testModel()) {
  const pkg = { ...toPackage(model), origin: 'imported' };
  const set = loadPackages([...(await shippedPackages()), pkg], schema);
  const cache = new Map();
  const C = (settingsOrState) => {
    const st = settingsOrState.settings || settingsOrState;
    const k = JSON.stringify([st.preset, st.toggles, st.params]);
    if (!cache.has(k)) cache.set(k, compileRules(set, st));
    return cache.get(k);
  };
  return { set, pkg, C };
}
