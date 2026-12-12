// Balance: runs bastions for many months at each preset with a bot owner, and reports coin, goods,
// events, attacks and losses. The bot plays as a sensible group would: lays land round the keep,
// builds farms, a lumber camp, a quarry, a market, a tavern, storerooms and a vault, staffs them
// as recruits come, hires defenders as the preset calls for, answers questions by their weights,
// repairs what burns, and lets 10 days pass a turn.
//
//   node tools/balance.mjs                     # 8 seeds x 3 presets x 36 turns (one year)
//   node tools/balance.mjs --seeds 20 --turns 72 --preset siege
//   docker run --rm -v $PWD:/w -w /w node:22-slim node tools/balance.mjs
import { shippedSet, ctxFor } from '../tests/helpers.mjs';
import { createBastion, apply, defenseOf, canBuild, staffRoom, staffAt, recruitable, housing, isReady } from '../js/engine.js';
import { compileRules } from '../js/package.js';
import { aboveSpots, belowSpots, aboveState, belowState, forget } from '../js/places.js';
import { average } from '../js/dice.js';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args[i + 1]; };
const SEEDS = Number(opt('seeds', 8));
const TURNS = Number(opt('turns', 36));
const PRESETS = opt('preset', 'hearth,keep,siege').split(',');
const VERBOSE = args.includes('--verbose');

const set = await shippedSet();
const C = ctxFor(set);

// What the bot wants on the land, in order: [tile kind, how many].
const LAND = [
  [{ base: 'grass', feature: 'field' }, 2], [{ base: 'grass', feature: 'meadow' }, 1], [{ base: 'grass', feature: 'forest' }, 1], [{ base: 'grass', feature: 'village' }, 1],
  [{ base: 'grass', feature: 'meadow' }, 2], [{ base: 'grass', feature: 'hills' }, 1], [{ base: 'grass', feature: 'village' }, 2],
  [{ base: 'grass', feature: 'field' }, 2], [{ base: 'grass', feature: 'pasture' }, 1], [{ base: 'grass', feature: 'village' }, 2],
];
// What it builds, in order, with the map its site wants (above) or the room it digs (below).
const PLAN = [
  { type: 'farm', near: 'Bastion.land.Grain' }, { type: 'lumber', near: 'Bastion.land.Wood' }, { type: 'market' },
  { type: 'quarry', near: 'Bastion.land.Rock' }, { type: 'storeroom', room: 'small' }, { type: 'tavern' }, { type: 'barracks', when: (p) => p !== 'hearth' },
  { type: 'farm', near: 'Bastion.land.Grain' }, { type: 'watchtower', when: (p) => p !== 'hearth' }, { type: 'vault', room: 'vault' },
  { type: 'walls', when: (p) => p === 'siege' }, { type: 'woolshed', near: 'Bastion.land.Fleece' }, { type: 'kitchen', room: 'kitchen' },
  { type: 'shrine' },
];
const ORDERS = { farm: 'gather', lumber: 'gather', quarry: 'gather', market: 'sell', tavern: 'serve', barracks: 'drill', watchtower: 'watch', woolshed: 'shear', kitchen: 'cook', shrine: 'services', keep: 'dues' };
const DEFENDERS = { hearth: 0, keep: 2, siege: 6 };

function tryApply(st, cmd) {
  try { apply(st, C(st), cmd); return true; } catch (e) {
    if (args.includes('--why') && ['build', 'lay', 'dig'].includes(cmd.op)) console.log(`  t${st.turn} ${cmd.op} ${cmd.type || ''}: ${e.message}`);
    return false;
  }
}

function layLand(st, budget) {
  const have = {};
  for (const m of st.above.moves) have[m.kind.feature] = (have[m.kind.feature] || 0) + 1;
  const want = {};
  for (const [k, n] of LAND) {
    want[k.feature] = (want[k.feature] || 0) + n;
    if ((have[k.feature] || 0) >= want[k.feature]) continue;
    if ((st.stores.Coin || 0) < budget) return;
    const spots = aboveSpots(st.above, k);
    // Close to the keep first.
    spots.sort((a, b) => (Math.abs(a.q) + Math.abs(a.r) + Math.abs(a.q + a.r)) - (Math.abs(b.q) + Math.abs(b.r) + Math.abs(b.q + b.r)) || a.q - b.q || a.r - b.r);
    if (spots.length) tryApply(st, { op: 'lay', kind: k, q: spots[0].q, r: spots[0].r, rot: spots[0].rots[0] });
    return;
  }
}

// Under siege the walls, the barracks and a watchtower come first.
const SIEGE_FIRST = [{ type: 'barracks' }, { type: 'walls' }, { type: 'watchtower' }];
function build(st, preset) {
  const ctx = C(st);
  const plan = preset === 'siege' ? [...PLAN.slice(0, 1), ...SIEGE_FIRST, ...PLAN.slice(1).filter((p) => !SIEGE_FIRST.some((q) => q.type === p.type))] : PLAN;
  const built = {};
  for (const f of Object.values(st.facilities)) built[f.type] = (built[f.type] || 0) + 1;
  const counted = {};
  for (const p of plan) {
    counted[p.type] = (counted[p.type] || 0) + 1;
    if ((built[p.type] || 0) >= counted[p.type]) continue;
    if (p.when && !p.when(preset)) continue;
    const def = ctx.cat.facilities[p.type];
    if ((st.stores.Coin || 0) < (def.build.Coin || 0) + 40) return;
    if (def.where === 'below') {
      // Dig a corridor out and the room, if it is not there.
      const free = Object.values(belowState(st.below).pieces).find((x) => x.kind === p.room && canBuild(st, ctx, p.type, `b:${x.id}`).ok);
      if (free) { tryApply(st, { op: 'build', type: p.type, at: `b:${free.id}` }); return; }
      const style = 'dungeon';
      for (const kind of [p.room, 'corridor']) {
        const spots = belowSpots(st.below, kind, style);
        if (spots.length && spots[0].options.length) { if (tryApply(st, { op: 'dig', kind, style, ...spots[0].options[0] })) return; }
      }
      return;
    }
    const tiles = Object.values(aboveState(st.above).tiles);
    let best = null;
    let bv = -1;
    for (const t of tiles) {
      const key = `a:${t.q},${t.r}`;
      if (!canBuild(st, ctx, p.type, key).ok) continue;
      let v = p.near ? (st.maps[p.near]?.[key] || 0) : 1;
      if (p.near && v < 0.45) continue;
      // Keep village tiles for what can only stand on a village (market, tavern).
      if (t.feature === 'village' && !['market', 'tavern', 'blacksmith'].includes(p.type)) v -= 0.6;
      if (v > bv) { bv = v; best = key; }
    }
    if (best) tryApply(st, { op: 'build', type: p.type, at: best });
    else if (def.seat.includes('village') && !def.seat.includes('grass')) {
      // Nowhere to stand: lay a village tile for it.
      const k = { base: 'grass', feature: 'village' };
      const spots = aboveSpots(st.above, k).sort((a, b) => (Math.abs(a.q) + Math.abs(a.r) + Math.abs(a.q + a.r)) - (Math.abs(b.q) + Math.abs(b.r) + Math.abs(b.q + b.r)) || a.q - b.q || a.r - b.r);
      if (spots.length) tryApply(st, { op: 'lay', kind: k, q: spots[0].q, r: spots[0].r, rot: spots[0].rots[0] });
    }
    return;
  }
}

function staff(st) {
  const ctx = C(st);
  for (const f of Object.values(st.facilities).sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))) {
    if (!isReady(f)) continue;
    const order = ORDERS[f.type];
    const def = ctx.cat.facilities[f.type];
    if (order && def.orders[order] && f.order !== order) tryApply(st, { op: 'order', fid: f.id, order });
    const room = staffRoom(st, ctx, f);
    const role = def.orders[f.order]?.staff;
    if (!role) continue;
    const have = staffAt(st, f.id).filter((s) => s.role === role).length;
    // Keep a little coin in hand before taking on skilled hands at 20 gp a turn.
    const first = f.type === 'market' || f.type === 'keep';
    if (have < room[role] && (st.stores['Bastion.Recruits'] || 0) >= 1 && (st.stores.Coin || 0) > (first ? 0 : role === 'skilled' ? 150 : 60)) tryApply(st, { op: 'hire', fid: f.id, role });
  }
}

function defend(st, preset) {
  // Defenders once the bastion earns its keep (a market standing), or at once under siege.
  const fed = (st.stores['Bastion.Food'] || 0) > 40;
  const want = fed && (preset === 'siege' || st.turn >= 6) ? DEFENDERS[preset] : 0;
  const ctx = C(st);
  while (Object.keys(st.defenders).length < Math.min(want, housing(st, ctx))) {
    const kind = Object.keys(st.defenders).length >= 4 && recruitable(st, ctx, 'veteran').ok && st.stores.Coin > 400 ? 'veteran' : 'guard';
    if (!recruitable(st, ctx, kind).ok || st.stores.Coin < 100) break;
    if (!tryApply(st, { op: 'recruit', kind })) break;
  }
}

function answerAll(st) {
  const ctx = C(st);
  for (const p of [...st.pending]) {
    const opts = ctx.script.decisions.filter((d) => p.options.includes(d.id));
    let best = null;
    let bw = -Infinity;
    for (const d of opts) {
      let w = 0;
      for (const x of d.weights) w += 'global' in x ? x.k * (st.stores[x.global] || 0) : 'k' in x && !('map' in x) && !('count' in x) ? x.k : 0;
      if (w > bw) { bw = w; best = d; }
    }
    tryApply(st, { op: 'answer', pid: p.id, decision: best?.id });
  }
  for (const f of Object.values(st.facilities)) if (f.status === 'damaged') tryApply(st, { op: 'repair', fid: f.id });
}

function play(preset, seed) {
  forget();
  const ctx0 = compileRules(set, { preset });
  const st = createBastion(ctx0, { seed: `balance-${seed}`, name: 'Bot', preset });
  const R = { preset, seed, events: {}, attacks: 0, outcomes: {}, defendersLost: 0, damaged: 0, staffLeft: 0, spoiled: 0, minCoin: Infinity, coinCurve: [] };
  for (let t = 0; t < TURNS; t++) {
    for (let i = 0; i < 2; i++) layLand(st, st.turn < 8 ? 380 : 250);
    build(st, preset);
    staff(st);
    defend(st, preset);
    answerAll(st);
    tryApply(st, { op: 'advance', days: 10 });
    const e = st.log[st.log.length - 1];
    if (args.includes('--trace') && seed === 1) {
      const led = {};
      for (const [rule, v] of Object.entries(e.ledger || {})) for (const [res, n] of Object.entries(v)) led[`${rule}:${res.replace('Bastion.', '')}`] = Math.round(n);
      const mk = Object.values(st.facilities).find((f) => f.type === 'market');
      const dm = mk ? (st.maps['World.Demand']?.[mk.at[0]] || 0).toFixed(2) : '-';
      console.log(`t${t} demand@market ${dm} gate ${(st.maps['World.Demand']?.['a:0,0'] || 0).toFixed(2)} danger ${(st.maps['World.Danger']?.['a:0,0'] || 0).toFixed(2)} pop ${(st.maps['World.Population']?.['a:0,0'] || 0).toFixed(2)} coin ${Math.round(st.stores.Coin)} food ${Math.round(st.stores['Bastion.Food'])} staff ${Object.keys(st.staff).length} fac ${Object.values(st.facilities).map((f) => f.type + (f.status === 'ready' ? '' : '*') + (f.order ? ':' + f.order : '')).join(',')} | ${JSON.stringify(led)} | ${e.lines.map((l) => l.t + (l.id ? ':' + l.id : '')).join(' ')}`);
    }
    for (const l of e.lines) {
      if (l.t === 'event') R.events[l.table] = (R.events[l.table] || 0) + 1;
      if (l.t === 'attack') { R.attacks++; R.outcomes[l.outcome] = (R.outcomes[l.outcome] || 0) + 1; }
      if (l.t === 'defendersLost') R.defendersLost += l.n;
      if (args.includes('--attacks') && l.t === 'attack') console.log(preset, seed, `t${t}`, l.id, 'A', l.A, 'D', Math.round(l.D), l.outcome, 'defenders', Object.keys(st.defenders).length, e.lines.map((x) => x.t).join(' '));
      if (l.t === 'damaged') R.damaged++;
      if (l.t === 'left') R.staffLeft++;
      if (l.t === 'spoiled') R.spoiled += l.n;
    }
    R.minCoin = Math.min(R.minCoin, st.stores.Coin || 0);
    if (t % 6 === 5) R.coinCurve.push(Math.round(st.stores.Coin || 0));
  }
  R.coin = st.stores.Coin;
  R.food = st.stores['Bastion.Food'];
  R.goods = ['Bastion.Timber', 'Bastion.Stone', 'Bastion.Iron', 'Bastion.Cloth', 'Bastion.Herbs'].reduce((a, k) => a + (st.stores[k] || 0), 0);
  R.renown = st.stores['Bastion.Renown'] || 0;
  R.facilities = Object.values(st.facilities).filter(isReady).length;
  R.staff = Object.keys(st.staff).length;
  R.defenders = Object.keys(st.defenders).length;
  R.defense = defenseOf(st, C(st)).total;
  R.tiles = st.above.moves.length;
  R.rooms = st.below.moves.length;
  if (VERBOSE) console.log(preset, seed, JSON.stringify({ coin: Math.round(R.coin), curve: R.coinCurve, fac: R.facilities, staff: R.staff, def: R.defenders, defense: Math.round(R.defense), outcomes: R.outcomes }));
  return R;
}

const mean = (xs) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
const r1 = (x) => Math.round(x * 10) / 10;
console.log(`OpenBastion balance: ${SEEDS} seeds, ${TURNS} turns of 10 days (${Math.round(TURNS * 10 / 30)} months) per preset\n`);
const rows = [];
for (const preset of PRESETS) {
  const runs = [];
  for (let s = 1; s <= SEEDS; s++) runs.push(play(preset, s));
  const sum = (k) => r1(mean(runs.map((r) => r[k])));
  const tally = (k) => { const o = {}; for (const r of runs) for (const [a, b] of Object.entries(r[k])) o[a] = r1((o[a] || 0) + b / runs.length); return o; };
  const curve = runs[0].coinCurve.map((_, i) => Math.round(mean(runs.map((r) => r.coinCurve[i] || 0))));
  rows.push({ preset, coin: sum('coin'), minCoin: sum('minCoin'), curve, food: sum('food'), goods: sum('goods'), renown: sum('renown'), facilities: sum('facilities'), staff: sum('staff'), defenders: sum('defenders'), defense: sum('defense'), tiles: sum('tiles'), rooms: sum('rooms'), events: tally('events'), attacks: sum('attacks'), outcomes: tally('outcomes'), defendersLost: sum('defendersLost'), damaged: sum('damaged'), staffLeft: sum('staffLeft'), spoiled: sum('spoiled') });
}
for (const r of rows) {
  console.log(`== ${r.preset}`);
  console.log(`  coin at the end ${r.coin} gp (lowest ${r.minCoin}); every 2 months: ${r.curve.join(', ')}`);
  console.log(`  food ${r.food}, other goods ${r.goods}, renown ${r.renown}`);
  console.log(`  ${r.tiles} tiles, ${r.rooms} pieces dug, ${r.facilities} facilities, ${r.staff} hirelings, ${r.defenders} defenders (defence ${r.defense})`);
  console.log(`  events: ${JSON.stringify(r.events)}`);
  console.log(`  attacks ${r.attacks}: ${JSON.stringify(r.outcomes)}`);
  console.log(`  losses: ${r.defendersLost} defenders, ${r.damaged} facilities damaged, ${r.staffLeft} hirelings walked out, ${r.spoiled} goods spoiled`);
}
export { rows };
