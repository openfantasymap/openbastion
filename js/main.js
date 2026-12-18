// OpenBastion in the browser: the two views, the bars, the step guide, the dock (build,
// facilities, time, log, party), the facility card, the dialogs, saving, printing and online
// play. The rules and the engine (js/package.js, js/engine.js) never touch the page.
import { Views, placePoint } from './views.js';
import { readShipped, readAlternatives, loadPackages, compileRules, RulesError, togglesOf, packageId, packageHash } from './package.js';
import * as CrewUI from './crewui.js';
import { crewLedgerLabel as CrewTextLabel } from './crewtext.js';
import {
  createBastion, apply, CommandError, DM, landPreview, facDef, areaOf, staffAt, staffRoom, canBuild, enlargeSpots, defenseOf, housing,
  recruitable, seasonOf, turnDays, tileCost, digCost, facilityAt, gateOf, storageCap, mapAt, creatureOf, threatOf, fingerprint,
  rulesRecord, sizeOf, nextSize, levelOf, allowance, roomFit, roomOf, roomCost, roomDays, squaresNeeded, fitMode,
} from './engine.js';
import * as BP from './blueprint.js';
import { BuildingView, STYLE } from './building/view.js';
import { PlanEditor } from './building/editor.js';
import { importDwellings, exportDwellings } from './building/dwellings.js';
import { toFoundryScene, exportableStoreys, FOUNDRY_EXPORT } from './foundry.js';
import { sceneCode, sceneFile, sceneFileName, sceneSummary } from './ofm-scene.js';
import { storeyName } from './plan.js';
import { Library } from './library.js';
import { openEditor } from './editor.js';
import { blankModel, fromPackage, readRulesFile, toPackage, NOTICE } from './book.js';
import { aboveState, belowState, aboveSpots, belowSpots, tileWords, aKey, bKey, forget } from './places.js';
import { PALETTE, PALETTE_GROUPS, tileName } from './dorf/tiles.js';
import { SANDBOX_KINDS } from './delve/rules.js';
import { PIECES, ROOMS } from './delve/pieces.js';
import * as Dorf from './dorf/rules.js';
import { t, tr, num, setLang, getLang, LANGS } from './i18n.js';
import { lineText, resName, facName, defenderName, charName, sizeName } from './text.js';
import { sheetHTML } from './sheet.js';
import { toSave, fromSave, storeSave, listSaves, loadStored, bindRules } from './saves.js';
import { Party } from './party.js';
import { Realtime, randomToken } from './realtime.js';
import { TabulaBastion, deviceKeys, tabulaPartyParam, MODEL as TABULA_MODEL, MODELS as TABULA_MODELS } from './tabula.js';
import { createSignIn, CLIENT_ID, describe as describeToken } from './oidc.js';
import { LiliensternHTTP, createParty as tabulaCreate, takeSeat as tabulaSeat, invite as tabulaInvite } from '../vendor/tabula/lilienstern.js';
import { detectFormat } from '../vendor/tabula/projection.js';
import { keepForOffline } from './install.js';
import { loadWithRetry } from './retry.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  raw: (() => { try { return localStorage; } catch { return { getItem: () => null, setItem() {}, removeItem() {} }; } })(),
};
const params = new URLSearchParams(location.search);
const SERVER = params.get('server') || 'wss://lilienstern.fantasymaps.org/rt';

const views = new Views($('cAbove'), $('cBelow'));
let SCHEMA = null;
let SHIPPED = [];
let ALT = []; // rules shipped as alternatives to OpenBastion's own (rules/forged): [{ dir, files, origin: 'shipped' }]
let CUSTOM = []; // imported packages: [{ dir, files, room? }] (room: the DM's rules, sent to this player's room: read-only)
let LIB = null; // the group's rules library (IndexedDB, js/library.js), if this browser has one
let SET = null;
let state = null;
const ctxCache = new Map();
const ui = {
  tab: 'build', view: 'above', style: 'dungeon', guide: store.get('openbastion.guide') !== 'off',
  mode: { above: { t: 'select' }, below: { t: 'select' } },
  card: null, hover: null, selected: null, rot: 0, optIdx: 0, touch: false, me: DM,
  // One building: the editor's tool and storey, the 3D view's options, and the undo of plan changes.
  site: { tool: 'select', storey: 0, cut: 'all', night: false, furniture: true, undo: [], hint: '', bad: false },
};
let party = null;
let room = null;

// ---------------------------------------------------------------------------------------------
// Rules

// The rules' files: retried like the models (retry.js), but a file still missing stops the game.
const readText = (p) => loadWithRetry(p, async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.text(); }, () => { throw new Error(`${p}: could not be loaded`); });

/** A shipped alternative's name, from its manifest. */
const altName = (a) => { try { const m = compileRules(makeSet([a]), {}).packages.find((p) => p.id === packageId(a)); return tr(m) || packageId(a); } catch { return packageId(a); } };
/** A shipped alternative's package, if `p` is one (same id and files). */
const altOf = (p) => ALT.find((a) => packageId(a) === packageId(p) && packageHash(a) === packageHash(p)) || null;
function makeSet(custom) {
  return loadPackages([...SHIPPED, ...custom.map((p) => ({ ...p, origin: altOf(p) ? 'shipped' : 'imported' }))], SCHEMA);
}
const L = (en, it) => (getLang() === 'it' ? it : en);
/** The group's own (private) package the bastion runs, if any. */
const ownRules = () => ctx().packages.find((p) => p.private) || null;
/** What travels with the room's snaps: the DM's own rules, for the players of that room only. */
const rulesExtra = () => (CUSTOM.length ? { rules: { packages: CUSTOM.map((p) => ({ dir: p.dir, files: p.files })), private: true } } : null);

function ctx() {
  const k = JSON.stringify([SET.hash, state.settings.preset, state.settings.toggles, state.settings.params]);
  if (!ctxCache.has(k)) ctxCache.set(k, compileRules(SET, state.settings));
  return ctxCache.get(k);
}
/**
 * At a Tabula table, the rules the bastion's attach names (OpenBastion's own, or a shipped
 * alternative such as Crew and Lair) become this page's, so a player's OpenBastion builds the
 * same bastion as the master's.
 */
function useTableRules(rules) {
  if (!rules?.packages || CUSTOM.some((p) => !altOf(p))) return;
  const alts = ALT.filter((a) => rules.packages.some((p) => p.origin === 'shipped' && p.id === packageId(a)));
  if (alts.map(packageId).join(',') === CUSTOM.map(packageId).join(',')) return;
  CUSTOM = alts.map((p) => ({ dir: p.dir, files: p.files }));
  SET = makeSet(CUSTOM);
  ctxCache.clear();
}
const ctxFor = (s, rules = null) => {
  if (rules) useTableRules(rules);
  const k = JSON.stringify([SET.hash, s.settings.preset, s.settings.toggles, s.settings.params]);
  if (!ctxCache.has(k)) ctxCache.set(k, compileRules(SET, s.settings));
  return ctxCache.get(k);
};

const me = () => (ui.me === 'watch' ? DM : ui.me);
const isDM = () => ui.me === DM;
const partyOn = () => !!ctx().toggles.party || !!party;

// ---------------------------------------------------------------------------------------------
// Acting on the bastion

async function act(cmd) {
  const c = { ...cmd, by: cmd.by || me() };
  if (tab) {
    // At a Tabula table: the master's commands go to the party log, a player's are proposed.
    const pending = tab.request(c).then((r) => {
      if (r && r.ok === false) toast(r.why || t('refuse'), 'bad', 5000);
      return r;
    }).catch((err) => { toast(err.message, 'bad', 6000); return { ok: false }; });
    if (!tab.isMaster) { const r = await Promise.race([pending, new Promise((res) => setTimeout(() => res(null), 400))]); if (!r) toast(L('Sent to the master', 'Inviato al Master')); return r?.ok !== false; }
    return (await pending)?.ok !== false;
  }
  if (party) {
    const r = await party.request(c);
    if (r && r.ok === false) { toast(r.why || t('refuse'), 'bad'); return false; }
    if (!party.isDM) toast(t('done'));
    return true;
  }
  try {
    const { lines } = apply(state, ctx(), c);
    changed({ cmd: c, lines });
    return true;
  } catch (e) {
    if (e instanceof CommandError) { toast(explain(e), 'bad'); return false; }
    throw e;
  }
}

function explain(e) {
  if (e.code === 'cost' && e.args?.res) return t('notEnoughOf', { what: resName(ctx(), e.args.res), need: num(e.args.need), have: num(e.args.have) });
  return e.message;
}

let lastTurns = 0;
function changed({ cmd, lines } = {}) {
  save();
  syncViews();
  // A crew's rolls and news, as they happen.
  if (ctx().crew && lines?.length) for (const x of CrewUI.crewToasts([...lines, ...(cmd?.op === 'advance' ? state.log[state.log.length - 1]?.lines || [] : [])], state, ctx()).slice(-1)) toast(x.text, x.bad ? 'bad' : '', 5000);
  if (cmd?.op === 'advance' || state.log.length !== lastTurns) {
    const fresh = state.log.slice(lastTurns);
    lastTurns = state.log.length;
    for (const e of fresh) {
      const attack = e.lines.find((l) => l.t === 'attack');
      const raid = e.lines.find((l) => l.t === 'crewAttack');
      if (raid && cmd?.op === 'advance') toast(lineText(raid, state, ctx()), ['breached', 'sacked'].includes(raid.outcome) ? 'bad' : '', 8000);
      const ev = e.lines.find((l) => l.t === 'event');
      if (attack) toast(`${tr(attack, 'label')}: ${tr(attack, 'outcomeLabel')}`, attack.ratio >= 1 ? '' : 'bad', 6000);
      else if (ev) toast(tr(ev, 'label'), '', 5000);
    }
    // (A crew's lair stays on the Crew tab: the next step is there.)
    if (fresh.length && cmd?.op === 'advance' && !ctx().crew) { ui.tab = 'log'; }
  }
  refreshSpots();
  render();
  tally();
}

function save() {
  if (!state) return;
  storeSave(store.raw, state, CUSTOM);
  store.set('openbastion.last', state.id);
}

// ---------------------------------------------------------------------------------------------
// Rendering

function render() {
  if (!state) return;
  document.documentElement.lang = getLang();
  renderBar();
  renderStores();
  renderGuide();
  renderTabs();
  renderPanel();
  renderCard();
  renderViewSwitch();
}

function renderBar() {
  const c = ctx();
  const td = turnDays(state, c);
  $('bName').textContent = state.name;
  $('bWhen').textContent = c.crew ? CrewUI.crewWhen(state) : `${t('day', { n: state.day })} · ${t('turn', { n: state.turn + 1 })} · ${t(`season_${seasonOf(state, c)}`)} · ${t('nextTurn', { n: (Math.floor(state.day / td) + 1) * td })}`;
}

const CHIPS = [
  ['Coin', 'coin'], ['Bastion.Food'], ['Bastion.Timber'], ['Bastion.Stone'], ['Bastion.Iron'], ['Bastion.Recruits'],
];
function renderStores() {
  const c = ctx();
  const chip = (label, value, title, cls = '') => `<button class="chip ${cls}" title="${esc(title)}" data-tip="${esc(title)}"><span class="lbl">${esc(label)}</span><b>${esc(value)}</b></button>`;
  const out = [];
  if (c.crew) { $('stores').innerHTML = CrewUI.crewChips(state, c); return; }
  if (c.sys) {
    // A bastion system's stores: coin, then the book's goods.
    const goods = Object.values(c.cat.resources).filter((r) => r.scope === 'global' && r.id.startsWith('Book.'));
    out.push(chip(t('coin'), `${num(state.stores.Coin || 0, 0)} ${t('gp')}`, tr(c.cat.resources.Coin, 'text') || t('coin'), (state.stores.Coin || 0) < 30 ? 'warn' : ''));
    for (const r of goods) out.push(chip(tr(r), num(state.stores[r.id] || 0), `${tr(r)}${r.unit ? ` (${r.unit})` : ''}`));
    const hire = Object.values(state.facilities).reduce((a, f) => a + (f.status !== 'building' ? facDef(c, f).hirelings || 0 : 0), 0);
    out.push(chip(t('staff'), hire, L('Hirelings: those who come with each facility (your rules say how many).', 'Salariati: quelli che arrivano con ogni struttura (le vostre regole dicono quanti).')));
    out.push(chip(t('defenders'), Object.keys(state.defenders).length, L('Defenders: an attack may take some of them.', 'Difensori: un attacco può portarne via alcuni.')));
    out.push(chip(L('Rules', 'Regole'), L('your own', 'vostre'), L('Your group’s own rules (private): menu › Rules.', 'Regole del vostro gruppo (private): menu › Regole.'), 'gold'));
    $('stores').innerHTML = out.join('');
    return;
  }
  for (const [id] of CHIPS) {
    const r = c.cat.resources[id];
    out.push(chip(id === 'Bastion.Recruits' ? t('recruitsChip') : resName(c, id), `${num(state.stores[id] || 0, 0)}${id === 'Coin' ? ` ${t('gp')}` : ''}`, tr(r, 'text') || resName(c, id), id === 'Coin' && (state.stores.Coin || 0) < 30 ? 'warn' : ''));
  }
  const nStaff = Object.keys(state.staff).length;
  out.push(chip(t('staff'), nStaff, getLang() === 'it' ? 'Salariati: ogni giorno prendono la paga e una razione e lavorano dove sono assegnati.' : 'Hirelings: every day they take their pay and a ration, and work where they are posted.'));
  const dsum = defenseOf(state, c);
  const parts = dsum.parts.map((p) => `${p.what === 'defenders' ? `${p.count} × ${defenderName(c, p.kind)}` : p.what === 'facility' ? facName(c, p.type) : getLang() === 'it' ? `${p.tiles} caselle di villaggio` : `${p.tiles} village tiles`} ${num(p.n)}`).join(' + ');
  out.push(chip(t('defence'), num(dsum.total, 0), `${getLang() === 'it' ? 'Difesa' : 'Defence'} = ${parts || '0'}`));
  out.push(chip(t('renown'), num(state.stores['Bastion.Renown'] || 0, 0), tr(c.cat.resources['Bastion.Renown'], 'text'), 'gold'));
  $('stores').innerHTML = out.join('');
}

function renderViewSwitch() {
  const b = $('bView');
  if (isBuilding()) {
    b.innerHTML = ui.view === 'plan' ? `<span class="arr">◆</span> ${esc(L('See it in 3D', 'Vedilo in 3D'))}` : `<span class="arr">▦</span> ${esc(L('The plan', 'La pianta'))}`;
    b.title = ui.view === 'plan' ? L('The building rising from the plan', 'L’edificio che sorge dalla pianta') : L('Back to the blueprint', 'Torna alla pianta');
    document.body.dataset.view = ui.view;
    renderSiteBar();
    return;
  }
  $('siteBar').hidden = true;
  b.innerHTML = ui.view === 'above' ? `<span class="arr">▼</span> ${esc(t('goBelow'))}` : `<span class="arr">▲</span> ${esc(t('goAbove'))}`;
  b.title = ui.view === 'above' ? t('stairs') : t('stairsUp');
  document.body.dataset.view = ui.view;
}

// The step guide: where a new bastion is, and the one thing to do next.
function steps() {
  if (ctx().crew && isBuilding()) return CrewUI.crewSteps(state, ctx(), { rooms: () => { showSite('plan'); ui.tab = 'build'; }, crew: () => { ui.tab = 'time'; } });
  if (isBuilding()) return buildingSteps();
  if (ctx().sys) {
    // A bastion system: land to build on, a facility from the book, an order, a turn.
    const facs = Object.values(state.facilities);
    return [
      { id: 'lay1', phase: 1, done: state.above.moves.length >= 1 || state.below.moves.length >= 1, go: () => { switchView('above'); ui.tab = 'build'; setMode('above', { t: 'lay', kind: { base: 'grass' } }); toast(t('laying')); } },
      { id: 'build1', phase: 2, done: facs.length >= 1, go: () => { switchView('above'); setMode('above', { t: 'select' }); toast(t('tapTile')); } },
      { id: 'order1', phase: 4, done: facs.some((f) => f.order) || state.turn >= 1, go: () => { ui.tab = 'facilities'; } },
      { id: 'advance', phase: 5, done: state.turn >= 1, go: () => { ui.tab = 'time'; } },
    ];
  }
  const above = Object.values(state.facilities).filter((f) => f.view === 'above' && f.type !== 'keep');
  const below = Object.values(state.facilities).filter((f) => f.view === 'below');
  return [
    { id: 'lay3', phase: 1, done: state.above.moves.length >= 3, go: () => { switchView('above'); ui.tab = 'build'; setMode('above', { t: 'lay', kind: { base: 'grass', feature: 'field' } }); toast(t('laying')); } },
    { id: 'build1', phase: 2, done: above.length >= 1, go: () => { switchView('above'); setMode('above', { t: 'select' }); toast(t('tapTile')); } },
    { id: 'dig2', phase: 3, done: state.below.moves.length >= 2, go: () => { switchView('below'); ui.tab = 'build'; setMode('below', { t: 'dig', kind: 'corridor' }); toast(t('laying')); } },
    { id: 'buildBelow', phase: 3, done: below.length >= 1, go: () => { switchView('below'); setMode('below', { t: 'select' }); toast(t('tapRoom')); } },
    { id: 'hire', phase: 4, done: Object.keys(state.staff).length >= 1 && Object.values(state.facilities).some((f) => f.order), go: () => { ui.tab = 'facilities'; } },
    { id: 'advance', phase: 5, done: state.turn >= 1, go: () => { ui.tab = 'time'; } },
  ];
}

function advice() {
  const c = ctx();
  const out = [];
  if (c.crew) {
    if (state.crew.pending.length) out.push(L('Something waits for an answer (Crew tab).', 'Qualcosa attende una risposta (scheda Banda).'));
    if (state.crew.phase === 'downtime') out.push(L('Downtime: each scoundrel picks their activities (Crew tab); then the Dungeon Master ends it.', 'Pausa: ogni canaglia sceglie le sue attività (scheda Banda); poi il Master la chiude.'));
    else out.push(L('Play a score at the table; afterwards, the Crew tab: “A score happened”.', 'Giocate un colpo al tavolo; dopo, scheda Banda: “C’è stato un colpo”.'));
    if ((state.stores['Crew.Upgrade'] || 0) >= 1) out.push(L('Upgrade boxes to spend: a lair room (draw it, give it a use) or the Crew tab.', 'Caselle di miglioria da spendere: una stanza del covo (disegnala, dalle un uso) o la scheda Banda.'));
    const damaged = Object.values(state.facilities).filter((f) => f.status === 'damaged');
    if (damaged.length) out.push(L(`The ${facName(c, damaged[0].type)} is damaged: repair it (1 coin).`, `${facName(c, damaged[0].type)} è danneggiata: riparala (1 moneta).`));
    return out;
  }
  if (c.sys) {
    const idle = Object.values(state.facilities).filter((f) => f.status === 'ready' && Object.keys(facDef(c, f).orders).length && !f.order);
    if (idle.length) out.push(L(`The ${facName(c, idle[0].type)} has no order.`, `${facName(c, idle[0].type)} non ha un ordine.`));
    const damaged = Object.values(state.facilities).filter((f) => f.status === 'damaged');
    if (damaged.length) out.push(L(`The ${facName(c, damaged[0].type)} is damaged: repair it.`, `${facName(c, damaged[0].type)} è danneggiata: riparala.`));
    if (!out.length) out.push(L('Give orders, let turns pass, roll on your tables (Time tab).', 'Date ordini, lasciate passare i turni, tirate sulle vostre tabelle (scheda Tempo).'));
    return out;
  }
  if (state.pending.length) out.push(getLang() === 'it' ? `Una scelta attende risposta (scheda Tempo).` : 'A choice waits for an answer (Time tab).');
  const idle = Object.values(state.facilities).filter((f) => f.status === 'ready' && Object.keys(facDef(c, f).orders).length && !f.order);
  if (idle.length) out.push(getLang() === 'it' ? `${facName(c, idle[0].type)} non ha un ordine.` : `The ${facName(c, idle[0].type)} has no order.`);
  const damaged = Object.values(state.facilities).filter((f) => f.status === 'damaged');
  if (damaged.length) out.push(getLang() === 'it' ? `${facName(c, damaged[0].type)} è danneggiata: riparala.` : `The ${facName(c, damaged[0].type)} is damaged: repair it.`);
  const people = Object.keys(state.staff).length + Object.keys(state.defenders).length;
  if (people && (state.stores['Bastion.Food'] || 0) < people * 5) out.push(getLang() === 'it' ? 'Il cibo sta finendo: una fattoria, un lago o una fungaia.' : 'Food is running low: a farm, a fishpond or a mushroom grove.');
  if ((state.stores.Coin || 0) < 50) out.push(getLang() === 'it' ? 'Le monete scarseggiano: un mercato vende le eccedenze; il gruppo può versare oro (scheda Gruppo).' : 'Coin is short: a market sells surplus; the party can pay in gold (Party tab).');
  if (!out.length) out.push(t('phase6Text'));
  return out;
}

const goalText = () => (ctx().crew ? L('Goal: grow your crew from Tier 0 between scores, keep the heat off it, and keep your scoundrels out of prison and in one piece.', 'Obiettivo: fate crescere la banda dal Rango 0 tra un colpo e l’altro, tenetele lontano il calore, e tenete le canaglie fuori di prigione e tutte intere.') : t('goal'));
function renderGuide() {
  const g = $('guide');
  if (!ui.guide) { g.innerHTML = `<button class="guide-min" id="bGuideShow">${esc(t('guideShow'))}</button>`; $('bGuideShow').onclick = () => { ui.guide = true; store.set('openbastion.guide', 'on'); render(); }; return; }
  const list = steps();
  const next = list.find((s) => !s.done);
  const body = next
    ? `<div class="g-phase">${esc(t(`phase${next.phase}`))}</div><p>${esc(t(`phase${next.phase}Text`))}</p>
       <ol class="g-steps">${list.map((s) => `<li class="${s.done ? 'done' : s === next ? 'now' : ''}">${s.done ? '✓ ' : ''}${esc(t(`steps.${s.id}`))}</li>`).join('')}</ol>
       <button class="go" id="bGuideGo">${esc(t('steps.' + next.id))} →</button>`
    : `<div class="g-phase">${esc(ctx().crew ? L('Run your crew', 'Guidate la banda') : t('phase6'))}</div><ul class="g-advice">${advice().map((a) => `<li>${esc(a)}</li>`).join('')}</ul>`;
  if (isBuilding() && next) {
    g.innerHTML = `<div class="g-goal">${esc(goalText())}</div><div class="g-head"><span>${esc(t('guide'))}</span></div><button class="mini g-hide" id="bGuideHide" aria-label="${esc(t('guideHide'))}" title="${esc(t('guideHide'))}">–</button>
      <div class="g-phase">${esc(next.title)}</div><p>${esc(next.text)}</p>
      <ol class="g-steps">${list.map((s) => `<li class="${s.done ? 'done' : s === next ? 'now' : ''}">${s.done ? '✓ ' : ''}${esc(s.label)}</li>`).join('')}</ol>
      <button class="go" id="bGuideGo">${esc(next.label)} →</button>`;
    $('bGuideHide').onclick = () => { ui.guide = false; store.set('openbastion.guide', 'off'); render(); };
    $('bGuideGo').onclick = () => { next.go(); render(); };
    return;
  }
  g.innerHTML = `<div class="g-goal">${esc(goalText())}</div><div class="g-head"><span>${esc(t('guide'))}</span></div><button class="mini g-hide" id="bGuideHide" aria-label="${esc(t('guideHide'))}" title="${esc(t('guideHide'))}">–</button>${body}`;
  $('bGuideHide').onclick = () => { ui.guide = false; store.set('openbastion.guide', 'off'); render(); };
  if (next) $('bGuideGo').onclick = () => { next.go(); render(); };
}

const TABS = [['build', 'tabBuild', '⚒'], ['facilities', 'tabFacilities', '⌂'], ['time', 'tabTime', '⏳'], ['log', 'tabLog', '☰'], ['party', 'tabParty', '⚑']];
function renderTabs() {
  // A crew's lair: the Time tab is the Crew tab (scores and downtime).
  const crew = !!ctx().crew;
  const waiting = state.pending.length + (crew ? state.crew.pending.length : 0);
  $('tabs').innerHTML = TABS.map(([id, key, icon]) => `<button role="tab" class="tab ${ui.tab === id ? 'on' : ''}" data-tab="${id}" aria-selected="${ui.tab === id}"><span class="ti">${crew && id === 'time' ? '⚔' : icon}</span><span>${esc(crew && id === 'time' ? L('Crew', 'Banda') : t(key))}</span>${id === 'time' && waiting ? `<i class="badge">${waiting}</i>` : ''}</button>`).join('');
}

function renderPanel() {
  const p = $('panel');
  const f = { build: panelBuild, facilities: panelFacilities, time: panelTime, log: panelLog, party: panelParty }[ui.tab];
  p.innerHTML = f();
  p.dataset.tab = ui.tab;
  wirePanel();
}

// ---- Build

const FEATURE_IT = { forest: 'Bosco', field: 'Campi', village: 'Villaggio', meadow: 'Prato', mountain: 'Montagna', ruins: 'Rovine', hills: 'Colline', marsh: 'Palude', pasture: 'Pascolo' };
function tileLabel(k) {
  if (getLang() !== 'it') return tileName(k);
  if (k.mix) return `Villaggio e ${k.mix === 'forest' ? 'bosco' : 'campi'} (${k.split})`;
  if (k.feature) return FEATURE_IT[k.feature] || k.feature;
  const n = tileName(k);
  return n.replace('Grass', 'Erba').replace('Road', 'Strada').replace('River', 'Fiume').replace('Coast, sea on', 'Costa, mare su').replace('sides', 'lati').replace('side', 'lato').replace('Open sea', 'Mare aperto').replace('Sea, an island', 'Mare, un’isola').replace('Sea, a reef', 'Mare, uno scoglio').replace('Sea, a shipwreck', 'Mare, un relitto').replace('Ford', 'Guado').replace('Bridge', 'Ponte').replace('straight', 'dritto').replace('sharp bend', 'curva stretta').replace('bend', 'curva').replace('end', 'fine').replace('ways', 'vie').replace('winding', 'sinuoso');
}
const PIECE_IT = { corridor: 'Corridoio', corner: 'Angolo', junction: 'Incrocio a T', crossing: 'Incrocio', deadend: 'Vicolo cieco' };
const PIECE_EN = { corridor: 'Corridor', corner: 'Corner', junction: 'Junction', crossing: 'Crossing', deadend: 'Dead end' };
function pieceLabel(kind) {
  const room = PIECES[kind].room;
  if (!room) return (getLang() === 'it' ? PIECE_IT : PIECE_EN)[kind] || kind;
  const p = PIECES[kind];
  const size = p.cells ? `${p.w}×${p.h} L` : `${p.w}×${p.h}`;
  return `${ROOMS[room].name} ${size}`;
}
const kindKey = (k) => [k.base, k.feature || '', k.mix || '', k.split || ''].join('|');

const thumbCache = new Map();
function thumb(which, key, draw) {
  if (thumbCache.has(key)) return thumbCache.get(key);
  const c = document.createElement('canvas');
  c.width = 96; c.height = 96;
  try { draw(c); } catch { /* no picture */ }
  const url = c.toDataURL();
  thumbCache.set(key, url);
  return url;
}

function panelBuild() {
  if (isBuilding()) return ui.view === 'plan' ? panelPlan() : panelHouse();
  const c = ctx();
  if (ui.view === 'above') {
    const cur = ui.mode.above.t === 'lay' ? kindKey(ui.mode.above.kind) : '';
    const groups = PALETTE_GROUPS.map((g) => {
      const items = PALETTE.filter((k) => k.group === g && !(g === 'land' && k.mix && k.split === 2));
      return `<div class="pal-group"><h4>${esc(t(`${g}Group`))}</h4><div class="pal">${items.map((k) => {
        const key = kindKey(k);
        const img = thumb('above', `a|${key}`, (cv) => views.above.thumbs.draw(cv, { ...k, v: 7 }, 0));
        return `<button class="pal-item ${cur === key ? 'on' : ''}" data-lay="${esc(JSON.stringify({ base: k.base, feature: k.feature, mix: k.mix, split: k.split }))}"><img src="${img}" alt=""><span>${esc(tileLabel(k))}</span><small>${num(tileCost(c, k))} ${t('gp')}</small></button>`;
      }).join('')}</div></div>`;
    }).join('');
    return `<div class="hint">${esc(ui.mode.above.t === 'lay' ? t(ui.touch ? 'layingHintTouch' : 'layingHint') : t('pickHint'))}</div>${layControls('above')}${groups}`;
  }
  const cur = ui.mode.below.t === 'dig' ? ui.mode.below.kind : '';
  const kinds = SANDBOX_KINDS;
  const corridors = kinds.filter((k) => !PIECES[k].room);
  const plain = kinds.filter((k) => ['small', 'small_b', 'cornerroom', 'wide', 'wide_b', 'large', 'large_b'].includes(k));
  const special = kinds.filter((k) => PIECES[k].room && !plain.includes(k) && !['ossuary', 'pit', 'coffins', 'warren', 'gallery'].includes(k));
  const item = (k) => {
    const style = PIECES[k].style || ui.style;
    const img = thumb('below', `b|${k}|${style}`, (cv) => views.below.thumbs.draw(cv, { kind: k, style, v: 7 }, 0));
    const fits = Object.values(c.cat.facilities).filter((f) => f.where !== 'above' && f.seat.includes(k)).map((f) => tr(f));
    return `<button class="pal-item ${cur === k ? 'on' : ''}" data-dig="${k}"><img src="${img}" alt=""><span>${esc(pieceLabel(k))}</span><small>${esc(t('digCost', { n: num(digCost(c, k)) }))}${fits.length ? `<br>${esc(t('thenBuild', { what: fits.slice(0, 2).join(', ') }))}` : ''}</small></button>`;
  };
  return `<div class="hint">${esc(ui.mode.below.t === 'dig' ? t(ui.touch ? 'layingHintTouch' : 'layingHint') : t('pickHintBelow'))}</div>${layControls('below')}
    <div class="seg"><button class="${ui.style === 'dungeon' ? 'on' : ''}" data-style="dungeon">${esc(t('stone'))}</button><button class="${ui.style === 'cave' ? 'on' : ''}" data-style="cave">${esc(t('cave'))}</button></div>
    <div class="pal-group"><h4>${esc(t('corridors'))}</h4><div class="pal">${corridors.map(item).join('')}</div></div>
    <div class="pal-group"><h4>${esc(t('rooms'))}</h4><div class="pal">${plain.map(item).join('')}</div></div>
    <div class="pal-group"><h4>${esc(t('special'))}</h4><div class="pal">${special.map(item).join('')}</div></div>`;
}

function layControls(which) {
  const m = ui.mode[which];
  if (m.t !== 'lay' && m.t !== 'dig' && m.t !== 'enlarge') return '';
  return `<div class="laybar"><button data-rot="-1" aria-label="${esc(t('rotate'))}">⟲</button><button data-rot="1" aria-label="${esc(t('rotate'))}">⟳</button>
    <button class="primary" id="bPlace" ${ui.selected ? '' : 'disabled'} title="${esc(t('placeHint'))}">${esc(t('place'))}</button>${ui.selected ? '' : `<span class="small">${esc(t('placeHint'))}</span>`}<button id="bStopLay">${esc(t('done'))}</button></div>`;
}

// ---- Facilities

function facLine(f) {
  const c = ctx();
  const d = facDef(c, f);
  const room = staffRoom(state, c, f);
  const at = staffAt(state, f.id);
  const staff = ['skilled', 'untrained'].filter((r) => room[r]).map((r) => `${at.filter((s) => s.role === r).length}/${room[r]}`).join(' + ');
  let status = f.status === 'ready' ? (f.order ? tr(d.orders[f.order]) : t('noOrder')) : t(`status_${f.status}`, { n: f.left });
  if (c.sys && f.status === 'ready' && f.task) status += ` · ${L(`${f.task.left} days left`, `mancano ${f.task.left} giorni`)}`;
  if (c.sys) {
    const z = sizeOf(c, f);
    const cat = c.sys.categories[d.category];
    return `<button class="fac-row ${f.status}" data-open="${f.id}"><b>${esc(tr(d))}</b><span>${esc([cat ? tr(cat) : '', z ? sizeName(c, z.id) : '', f.owner ? charName(state, f.owner) : '', f.at[0].startsWith('r:') ? roomWhereText(f) : ''].filter(Boolean).join(' · '))}</span><span class="st">${esc(status)}</span>${d.hirelings ? `<span class="pp">${esc(t('staff'))} ${d.hirelings}</span>` : ''}</button>`;
  }
  return `<button class="fac-row ${f.status}" data-open="${f.id}"><b>${esc(tr(d))}</b><span>${esc(f.at[0].startsWith('r:') ? roomWhereText(f) : f.view === 'above' ? t('above') : t('below'))}${f.owner ? ` · ${esc(charName(state, f.owner))}` : ''}</span><span class="st">${esc(status)}</span>${staff ? `<span class="pp">${esc(t('staff'))} ${staff}</span>` : ''}</button>`;
}

function panelFacilities() {
  const c = ctx();
  const facs = Object.values(state.facilities).sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  const kinds = Object.keys(c.cat.defenders);
  const byKind = {};
  for (const d of Object.values(state.defenders)) byKind[d.kind] = (byKind[d.kind] || 0) + 1;
  const def = defenseOf(state, c);
  const defRows = kinds.map((k) => {
    const d = c.cat.defenders[k];
    const cr = c.cat.creatures[d.creature];
    const ok = recruitable(state, c, k);
    return `<div class="def-row"><span><b>${esc(defenderName(c, k))}</b> <small>CR ${esc(cr.cr)} · ${num(threatOf(c, cr))} ${esc(t('defence').toLowerCase())}</small><br><small>${esc(tr(d, 'text'))}</small></span><span class="n">${byKind[k] || 0}</span>
      <button data-recruit="${k}" ${ok.ok ? '' : 'disabled'} title="${esc(ok.ok ? '' : ok.why)}">+</button>${byKind[k] ? `<button data-release="${k}">−</button>` : ''}</div>`;
  }).join('');
  const stocks = Object.values(c.cat.resources).filter((r) => r.stock);
  const items = stocks.map((r) => {
    const v = state.stores[r.id] || 0;
    const list = Object.values(c.cat.items).filter((i) => r.stock.includes(i.kind));
    const can = list.filter((i) => v + 1e-9 >= (r.unit === 'gp' ? i.price : 1));
    return `<div class="stock"><b>${esc(tr(r))}</b> ${num(v)} ${esc(r.unit === 'gp' ? t('gp') : '')}${can.length ? `<select data-take="${r.id}"><option value="">${getLang() === 'it' ? 'Prendi…' : 'Take…'}</option>${can.map((i) => `<option value="${i.id}">${esc(tr(i))} (${num(i.price)} ${t('gp')})</option>`).join('')}</select>` : ''}</div>`;
  }).join('');
  const loose = Object.values(state.staff).filter((s) => !s.at);
  if (c.crew) return `<p class="small legend">${esc(L('Your lair’s rooms. Tap one to open it; draw more on the plan (Build tab). Cohorts, upgrades and claims are in the Crew tab.', 'Le stanze del covo. Toccane una per aprirla; disegnane altre sulla pianta (scheda Costruisci). Coorti, migliorie e rivendicazioni sono nella scheda Banda.'))}</p><div class="list">${facs.map(facLine).join('')}</div>`;
  return `<p class="small legend">${esc(t('legend'))}</p><div class="list">${facs.map(facLine).join('')}</div>
    ${loose.length ? `<p class="warn">${loose.length} ${getLang() === 'it' ? 'salariati senza posto: aprilo da una struttura con spazio.' : 'hirelings without a post: give them one from a facility with room.'}</p>` : ''}
    <h3>${esc(t('defenders'))} <small>${c.sys ? `${Object.keys(state.defenders).length}` : `${esc(t('housing', { n: Object.keys(state.defenders).length, m: housing(state, c) }))} · ${esc(t('recruits'))} ${num(state.stores['Bastion.Recruits'] || 0, 0)}`}</small></h3>
    <div class="defs">${defRows}</div>
    ${c.sys ? '' : `<p class="small">${esc(t('defenceSum', { n: num(def.total) }))}: ${esc(def.parts.map((p) => `${p.what === 'defenders' ? defenderName(c, p.kind) : p.what === 'facility' ? facName(c, p.type) : getLang() === 'it' ? 'abitanti' : 'villagers'} ${num(p.n)}`).join(' + '))}</p>`}
    ${items ? `<h3>${getLang() === 'it' ? 'Produzione da prendere (prezzi SRD)' : 'Made in the bastion (SRD prices)'}</h3>${items}` : ''}
    <h3>${getLang() === 'it' ? 'Scorte' : 'Stores'}</h3><div class="stores-all">${Object.values(c.cat.resources).filter((r) => r.scope === 'global' && !r.stock && !r.id.includes('Switch') && !r.id.startsWith('Labour')).map((r) => `<span title="${esc(tr(r, 'text'))}">${esc(resName(c, r.id))} <b>${num(state.stores[r.id] || 0)}</b></span>`).join('')}</div>
    ${c.sys ? '' : `<p class="small">${getLang() === 'it' ? 'Le merci oltre' : 'Goods beyond'} ${num(storageCap(state, c))} ${getLang() === 'it' ? 'per tipo vanno a male (i magazzini ne tengono di più).' : 'of a kind spoil (storerooms keep more).'}</p>`}`;
}

// ---- Time

function panelTime() {
  const c = ctx();
  if (c.crew) return CrewUI.crewPanel(state, c, { dm: isDM(), me: me() });
  const td = turnDays(state, c);
  const left = td - (state.day % td);
  const def = defenseOf(state, c);
  const pend = state.pending.map((p) => {
    const evt = c.script.events.find((e) => e.id === p.event);
    const opts = p.options.map((id) => c.script.decisions.find((d) => d.id === id)).filter(Boolean);
    return `<div class="pending"><b>${esc(tr(evt, 'label'))}</b><p>${esc(tr(evt, 'text'))}</p>${opts.map((d) => `<button data-answer="${p.id}" data-decision="${d.id}"><b>${esc(tr(d, 'label'))}</b>${tr(d, 'text') ? `<small>${esc(tr(d, 'text'))}</small>` : ''}</button>`).join('')}</div>`;
  }).join('');
  const dm = isDM();
  const attacks = c.script.attacks;
  return `${pend ? `<h3>${esc(t('pending'))}</h3>${pend}` : ''}
    ${state.foretold ? `<p class="omen">${esc(t('foretold', { what: tr(state.foretold, 'label') }))}</p>` : ''}
    <h3>${esc(t('advance'))}</h3>
    ${dm ? `<div class="advance">
      <button data-days="1">${esc(t('advanceN', { n: 1 }))}</button>
      <button data-days="7">${esc(t('advanceN', { n: 7 }))}</button>
      <button class="primary" data-days="${left}">${esc(t('advanceTurn'))} (+${left})</button>
      <label class="custom">${esc(t('customDays'))} <input id="iDays" type="number" min="1" max="3650" value="${td}" inputmode="numeric"><button id="bDays">OK</button></label>
    </div>
    <p class="small">${getLang() === 'it' ? `Un turno dura ${td} giorni. Alla fine di ogni turno: paghe e scorte, un evento (forse), il registro.` : `A turn is ${td} days. At the end of each: stores, maybe an event, the log.`}</p>` : `<p>${esc(t('dmOnly'))}</p>`}
    ${c.sys ? bookTimeTools(c, dm) : `<h3>${esc(t('defenceTitle'))}: ${num(def.total)}</h3>
    <p class="small">${esc(def.parts.map((p) => `${p.what === 'defenders' ? defenderName(c, p.kind) : p.what === 'facility' ? facName(c, p.type) : getLang() === 'it' ? 'abitanti' : 'villagers'} ${num(p.n)}`).join(' + '))}${def.factors.length ? ` (${esc(def.factors.map((f) => `${f.what} ×${num(f.k, 2)}`).join(', '))})` : ''}</p>
    <p class="small">${getLang() === 'it' ? 'Un attacco somma la minaccia dei predoni (PE SRD ÷ 25). Difesa ÷ attacco, dopo un d6 di sorte: 1,5 messi in fuga, 1 respinti, 0,6 breccia, meno saccheggio.' : 'An attack adds up its raiders\' threat (SRD XP ÷ 25). Defence ÷ attack, after a d6 of fortune: 1.5 routed, 1 held, 0.6 breached, less sacked.'}</p>`}
    ${dm && !c.sys ? `<h3>${getLang() === 'it' ? 'Strumenti del Master' : 'Dungeon Master'}</h3><div class="advance">
      <button id="bEvent">${esc(t('stageEvent'))}</button>
      <select id="sAttack"><option value="">${esc(t('stageAttack'))}…</option>${attacks.map((a) => `<option value="${a.id}">${esc(tr(a, 'label'))}</option>`).join('')}</select>
      <button id="bLore" ${(state.stores['Bastion.Lore'] || 0) >= 10 && !state.foretold ? '' : 'disabled'}>${getLang() === 'it' ? 'Studia il futuro (10 sapere)' : 'Study what is coming (10 lore)'}</button>
    </div>` : ''}`;
}

/** The Time tab's tools for a bastion system: its tables (roll one by hand) and its attack rule. */
function bookTimeTools(c, dm) {
  const A = c.sys.attack;
  const when = (tb) => (tb.when === 'manual' ? L('by hand', 'a mano') : tb.when === 'turn' ? (tb.every > 1 ? L(`every ${tb.every} turns`, `ogni ${tb.every} turni`) : L('every turn', 'ogni turno')) : `${tb.when === 'order_all' ? L('when every facility that can is given', 'quando a ogni struttura che può è dato') : L('when a facility is given', 'quando a una struttura è dato')} “${tr(c.sys.orderKinds.find((k) => k.id === tb.order_kind)) || tb.order_kind}”`);
  const attackText = !A || A.method === 'none' ? L('These rules have no attacks.', 'Queste regole non hanno attacchi.')
    : A.method === 'sum' ? L('An attack: OpenBastion’s sum, raiders’ threat against the defence.', 'Un attacco: la somma di OpenBastion, minaccia dei predoni contro la difesa.')
      : L(`An attack rolls ${A.count.text || A.count.value} d${A.sides}${A.modifiers.length ? ' (facilities change it)' : ''}; each ${A.lose_on.join(' or ')} takes a defender${A.undefended_damage ? `; with none, ${A.undefended_damage} facilit${A.undefended_damage > 1 ? 'ies are' : 'y is'} damaged` : ''}.`, `Un attacco tira ${A.count.text || A.count.value} d${A.sides}${A.modifiers.length ? ' (le strutture lo cambiano)' : ''}; ogni ${A.lose_on.join(' o ')} toglie un difensore${A.undefended_damage ? `; senza difensori, ${A.undefended_damage} struttur${A.undefended_damage > 1 ? 'e danneggiate' : 'a danneggiata'}` : ''}.`);
  return `<h3>${L('Event tables', 'Tabelle degli eventi')}</h3>
    ${c.sys.tables.length ? `<ul class="small">${c.sys.tables.map((tb) => `<li><b>${esc(tr(tb))}</b> ${esc(tb.diceText)} · ${esc(when(tb))}${c.toggles.events ? '' : L(' (events are switched off)', ' (eventi spenti)')}</li>`).join('')}</ul>` : `<p class="small">${L('No event tables.', 'Nessuna tabella.')}</p>`}
    <h3>${L('Attacks', 'Attacchi')}</h3><p class="small">${esc(attackText)} ${L('Defenders', 'Difensori')}: ${Object.keys(state.defenders).length}.</p>
    ${dm ? `<h3>${L('Dungeon Master', 'Strumenti del Master')}</h3><div class="advance">
      ${c.sys.tables.length ? `<select id="sTable"><option value="">${L('Roll on a table…', 'Tira su una tabella…')}</option>${c.sys.tables.map((tb) => `<option value="${esc(tb.id)}">${esc(tr(tb))} (${esc(tb.diceText)})</option>`).join('')}</select>` : ''}
      ${A && A.method !== 'none' ? `<button id="bBookAttack">${esc(t('stageAttack'))}</button>` : ''}
    </div>` : ''}`;
}

// ---- Log

function panelLog() {
  const c = ctx();
  if (!state.log.length && !(state.journal || []).length) return `<p>${esc(t('noLog'))}</p>`;
  const now = (state.journal || []).length ? `<div class="turn-entry now"><h4>${c.crew ? L('Since the last downtime ended', 'Dalla fine dell’ultima pausa') : getLang() === 'it' ? 'Questo turno finora' : 'This turn so far'}</h4><ul>${state.journal.map((l) => `<li>${esc(lineText(l, state, c))}</li>`).join('')}</ul></div>` : '';
  const entries = state.log.slice().reverse().map((e) => {
    const deltas = Object.entries(e.stores || {}).filter(([k, v]) => Math.abs(v) >= 0.05 && !k.includes('Switch'));
    const head = c.crew ? (e.staged ? L('Staged by the DM', 'Organizzato dal Master') : L(`Downtime ${e.turn + 1}`, `Pausa ${e.turn + 1}`)) : `${e.staged ? (getLang() === 'it' ? 'Organizzato dal Master' : 'Staged by the DM') : t('turnN', { n: e.turn + 1 })} · ${t('dayN', { n: e.day })} · ${t(`season_${e.season}`)}`;
    return `<div class="turn-entry"><h4>${esc(head)}</h4>
      <ul>${e.lines.map((l) => `<li class="l-${l.t}">${esc(lineText(l, state, c))}</li>`).join('')}</ul>
      ${deltas.length ? `<p class="deltas">${deltas.map(([k, v]) => `<span class="${v < 0 ? 'neg' : 'pos'}">${esc(resName(c, k))} ${v > 0 ? '+' : ''}${num(v)}</span>`).join(' ')}</p>` : ''}
      ${(e.actions || []).length ? `<details ${c.crew ? 'open' : ''}><summary>${esc(c.crew ? L('The score and the downtime', 'Il colpo e la pausa') : t('actions'))}</summary><ul>${e.actions.map((l) => `<li>${esc(lineText(l, state, c))}</li>`).join('')}</ul></details>` : ''}
      ${Object.keys(e.ledger || {}).length ? `<details><summary>${esc(t('ledger'))}</summary><ul>${Object.entries(e.ledger).map(([rule, v]) => `<li>${esc(ruleLabel(rule))}: ${Object.entries(v).map(([r, n]) => `${esc(resName(c, r))} ${n > 0 ? '+' : ''}${num(n)}`).join(', ')}</li>`).join('')}</ul></details>` : ''}
    </div>`;
  }).join('');
  return now + entries;
}

function ruleLabel(rule) {
  const c = ctx();
  if (rule.startsWith('crew:')) return CrewTextLabel(rule, c);
  const r = c.gb.unitRules.find((x) => x.name === rule);
  if (!r) return rule;
  const u = c.gb.units[r.units[0]];
  const fac = Object.values(c.cat.facilities).find((f) => f.unit === u.id || Object.values(f.orders).some((o) => o.unit === u.id));
  if (fac) return `${tr(fac)} (${rule})`;
  if (u.id.startsWith('Srd.hireling')) return getLang() === 'it' ? `Salariati (${rule})` : `Hirelings (${rule})`;
  if (u.id.includes('.land.')) return getLang() === 'it' ? `Terre (${rule})` : `Land (${rule})`;
  if (u.id.includes('.defender.')) return getLang() === 'it' ? `Difensori (${rule})` : `Defenders (${rule})`;
  return rule;
}

// ---- Party

function panelParty() {
  const c = ctx();
  const chars = state.characters;
  const who = `<label>${esc(t('playAs'))} <select id="sMe" ${(party && !party.isDM) || (tab && !tab.isMaster) ? 'disabled' : ''}><option value="dm">${esc(t('dm'))}</option>${chars.map((x) => `<option value="${x.id}" ${ui.me === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`;
  const online = room
    ? `<div class="online"><b>${esc(t('online', { code: room.code }))}</b> · ${esc(party.isDM ? t('dm') : party.character ? charName(state, party.character) : getLang() === 'it' ? 'osservi' : 'watching')}
        ${!party.isDM && !party.character ? `<div class="advance"><button class="primary" id="bPick">${esc(t('playAs'))}…</button></div>` : ''}
        <div class="advance"><button id="bInvite">${esc(t('invite'))}</button><button id="bLeaveRoom">${esc(t('leave'))}</button>${party.isDM ? '' : `<button id="bOffer">${esc(t('offerCopy'))}</button>`}</div>
        ${party.isDM ? `<p class="small">${getLang() === 'it' ? 'Giocatori' : 'Players'}: ${esc([...party.seats.values()].map((s) => `${s.name} (${charName(state, s.character)})`).join(', ') || '—')}</p>` : ''}
        ${party.held.length ? `<h4>${esc(t('held'))}</h4>${party.held.map((h) => `<div class="held"><span>${esc(h.name)}: ${esc(h.cmd.op)} ${esc(h.cmd.type || h.cmd.order || h.cmd.kind || '')}</span><button data-held="${h.nonce}" data-yes="1">${esc(t('approve'))}</button><button data-held="${h.nonce}" data-yes="">${esc(t('refuse'))}</button></div>`).join('')}` : ''}
        ${party.offers.length ? `<h4>${getLang() === 'it' ? 'Copie offerte' : 'Copies offered'}</h4>${party.offers.map((o, i) => `<div class="held"><span>${getLang() === 'it' ? 'giorno' : 'day'} ${o.state.day}</span><button data-adopt="${i}">${esc(t('adopt'))}</button></div>`).join('')}` : ''}</div>`
    : `<div class="online"><p class="small">${getLang() === 'it' ? 'Online, ogni giocatore vede lo stesso bastione e dà ordini alle sue strutture; il Master fa passare il tempo e decide. La stanza dura un giorno: il bastione vive nei salvataggi, e il Master può riaprire una stanza dal suo.' : 'Online, every player sees the same bastion and orders their own facilities; the DM lets time pass and has the last word. A room lasts a day: the bastion lives in the saves, and the DM can open a room again from theirs.'}</p>
        <div class="advance"><button class="primary" id="bOpenRoom">${esc(t('openRoom'))}</button></div>
        <div class="advance"><input id="iCode" placeholder="${esc(t('roomCode'))}" maxlength="8" autocapitalize="characters"><button id="bJoinRoom">${esc(t('joinRoom'))}</button></div>
        ${chars.length ? '' : `<p class="small">${getLang() === 'it' ? 'Aggiungi i personaggi qui sotto: ognuno avrà le sue strutture.' : 'Add the characters below: each will have their own facilities.'}</p>`}</div>`;
  return `${who}
    <h3>${getLang() === 'it' ? 'Personaggi' : 'Characters'}</h3>
    <div class="chars">${chars.map((x) => `<div class="char"><b>${esc(x.name)}</b>${x.player ? ` <small>(${esc(x.player)})</small>` : ''}${c.sys ? ` <label class="lvl">${L('level', 'livello')} <input type="number" min="0" max="30" value="${levelOf(state, c, x.id)}" data-level="${x.id}" ${isDM() ? '' : 'disabled'} inputmode="numeric"></label>` : ''} <small>${Object.values(state.facilities).filter((f) => f.owner === x.id).map((f) => facName(c, f.type)).join(', ')}</small>${isDM() ? `<button data-unchar="${x.id}" aria-label="remove">✕</button>` : ''}</div>`).join('') || '<p class="small">—</p>'}</div>
    ${isDM() ? `<div class="advance"><input id="iChar" placeholder="${getLang() === 'it' ? 'Nome del personaggio' : 'Character name'}" maxlength="40"><button id="bAddChar">+</button></div>` : ''}
    ${c.crew ? `<p class="small">${L('Each scoundrel’s stress, trauma, harm, coin and stash are in the Crew tab.', 'Stress, traumi, danni, monete e riserva di ogni canaglia sono nella scheda Banda.')}</p>` : `<h3>${getLang() === 'it' ? 'Versa oro nel tesoro' : 'Pay gold into the treasury'}</h3>
    <div class="advance"><input id="iDeposit" type="number" min="1" value="100" inputmode="numeric"><button id="bDeposit">${esc(t('gp'))} →</button></div>`}
    ${tab ? '' : `<h3>${esc(t('party'))}: online</h3>${online}`}
    ${panelTabula()}`;
}

// ---- Facility card

function renderCard() {
  const el = $('card');
  if (!ui.card) { el.hidden = true; el.innerHTML = ''; return; }
  const c = ctx();
  const key = ui.card;
  const f = facilityAt(state, key);
  el.hidden = false;
  let body = '';
  const title = placeTitle(key);
  if (key.startsWith('r:')) {
    const room = roomOf(state, key);
    if (!room) { ui.card = null; el.hidden = true; return; }
    body = roomCard(room, f);
  } else if (f) body = c.sys ? bookFacilityCard(f) : facilityCard(f);
  else if (c.sys) body = bookBuildList(key);
  else {
    const opts = Object.values(c.cat.facilities).filter((d) => (key.startsWith('a:') ? d.where !== 'below' : d.where !== 'above'));
    const rows = opts.map((d) => ({ d, ok: canBuild(state, c, d.id, key), land: d.needs ? landPreview(state, c, d.needs, key) * 2 > 0.4 : true })).filter((x) => x.ok.ok || x.ok.why === 'requires' || x.ok.why === 'unique');
    // What can stand here and has its land first, then what lacks its land, then what cannot be built yet.
    const rank = (x) => (x.ok.ok ? (x.land ? 0 : 1) : 2);
    rows.sort((a, b) => rank(a) - rank(b));
    body = rows.length ? `<div class="build-list">${rows.map(({ d, ok }) => {
      const cost = Object.entries(d.build).filter(([k]) => k !== 'days').map(([k, v]) => `${num(v)} ${k === 'Coin' ? t('gp') : resName(c, k).toLowerCase()}`).join(', ');
      const need = d.needs ? needLine(d, key) : '';
      const short = c.toggles.costs ? Object.entries(d.build).filter(([k, v]) => k !== 'days' && (state.stores[k] || 0) + 1e-9 < v).map(([k]) => resName(c, k)) : [];
      return `<div class="build-opt ${ok.ok ? '' : 'no'}"><div><b>${esc(tr(d))}</b> <small>${esc(cost)} · ${esc(t('days', { n: ctx().toggles.buildtime ? d.build.days : 0 }))}</small><p>${esc(tr(d, 'text'))}</p>${need}${ok.ok ? '' : `<p class="why">${esc(t(`why_${ok.why}`, { what: ok.requires ? facName(c, ok.requires) : '' }))}</p>`}${ok.ok && short.length ? `<p class="why">${esc(t('notEnough', { what: short.join(', ') }))}</p>` : ''}</div>${ok.ok ? `<button class="primary" data-build="${d.id}" ${short.length ? 'disabled' : ''}>${esc(t('buildHere'))}</button>` : ''}</div>`;
    }).join('')}</div>` : `<p>${esc(t('nothingFits'))}</p>`;
  }
  el.innerHTML = `<div class="card-head"><h3>${esc(title)}</h3><button class="close" id="bCardClose" aria-label="${esc(t('close'))}">✕</button></div><div class="card-body">${body}</div>`;
  wireCard();
}

/** What can be built here from a bastion system: who it is for, and the gates of each. */
function bookBuildList(key) {
  const c = ctx();
  const dm = isDM();
  const owner = dm ? ui.buildFor || null : ui.me;
  const unit = tr(c.sys, 'space_unit');
  const opts = Object.values(c.cat.facilities).filter((d) => (key.startsWith('a:') ? d.where !== 'below' : d.where !== 'above'));
  const rows = opts.map((d) => ({ d, ok: canBuild(state, c, d.id, key, owner) })).filter((x) => x.ok.ok || ['level', 'count', 'requires', 'unique'].includes(x.ok.why));
  rows.sort((a, b) => (a.ok.ok ? 0 : 1) - (b.ok.ok ? 0 : 1));
  const forWho = dm && state.characters.length ? `<label class="owner">${L('Build for', 'Costruisci per')} <select id="sBuildFor"><option value="">${esc(t('nobody'))}</option>${state.characters.map((x) => `<option value="${x.id}" ${ui.buildFor === x.id ? 'selected' : ''}>${esc(x.name)} (${L('level', 'livello')} ${levelOf(state, c, x.id)})</option>`).join('')}</select></label><p class="small">${L('Level gates apply to a character’s facilities; the bastion’s own are the DM’s call.', 'I livelli richiesti valgono per le strutture di un personaggio; quelle del bastione le decide il Master.')}</p>` : '';
  const why = (ok, d) => (ok.why === 'level' ? L(`Needs level ${ok.need} (this character is ${ok.level}).`, `Richiede il livello ${ok.need} (il personaggio è al ${ok.level}).`)
    : ok.why === 'count' ? L(`At level ${ok.level}: ${ok.may} of the ${tr(c.sys.categories[ok.category]) || ok.category} kind, and there ${ok.have === 1 ? 'is' : 'are'} ${ok.have}.`, `Al livello ${ok.level}: ${ok.may} di categoria ${tr(c.sys.categories[ok.category]) || ok.category}, e ce ne sono ${ok.have}.`)
      : t(`why_${ok.why}`, { what: ok.requires ? facName(c, ok.requires) : '' }));
  const list = rows.map(({ d, ok }) => {
    const z = c.sys.sizes.find((x) => x.id === d.size);
    const cat = c.sys.categories[d.category];
    const cost = Object.entries(d.build).filter(([k]) => k !== 'days').map(([k, v]) => `${num(v)} ${k === 'Coin' ? t('gp') : resName(c, k).toLowerCase()}`).join(', ') || L('free', 'gratis');
    const short = c.toggles.costs ? Object.entries(d.build).filter(([k, v]) => k !== 'days' && (state.stores[k] || 0) + 1e-9 < v).map(([k]) => resName(c, k)) : [];
    const facts = [cat ? tr(cat) : '', d.level ? L(`level ${d.level}+`, `livello ${d.level}+`) : '', z ? `${sizeName(c, z.id)}${z.space ? ` (${z.space} ${unit})` : ''}` : '', d.hirelings ? `${d.hirelings} ${t('staff').toLowerCase()}` : ''].filter(Boolean).join(' · ');
    return `<div class="build-opt ${ok.ok ? '' : 'no'}"><div><b>${esc(tr(d))}</b> <small>${esc(cost)} · ${esc(t('days', { n: c.toggles.buildtime ? d.build.days || 0 : 0 }))}</small><p class="small">${esc(facts)}</p>${tr(d, 'text') ? `<p>${esc(tr(d, 'text'))}</p>` : ''}${Object.keys(d.orders).length ? `<p class="small">${t('order')}: ${esc(Object.values(d.orders).map((o) => tr(o)).join(', '))}</p>` : ''}${ok.ok ? '' : `<p class="why">${esc(why(ok, d))}</p>`}${ok.ok && short.length ? `<p class="why">${esc(t('notEnough', { what: short.join(', ') }))}</p>` : ''}</div>${ok.ok ? `<button class="primary" data-build="${d.id}" ${short.length ? 'disabled' : ''}>${esc(t('buildHere'))}</button>` : ''}</div>`;
  }).join('');
  return `${forWho}${list ? `<div class="build-list">${list}</div>` : `<p>${esc(Object.keys(c.cat.facilities).length ? t('nothingFits') : L('Your rules have no facilities yet: menu › Rules › Your own rules.', 'Le vostre regole non hanno ancora strutture: menu › Regole › Le vostre regole.'))}</p>`}`;
}

/** A facility of a bastion system: its category, size, hirelings, orders and their outcomes. */
function bookFacilityCard(f) {
  const c = ctx();
  const d = facDef(c, f);
  const mine = isDM() || !f.owner || f.owner === ui.me;
  const z = sizeOf(c, f);
  const next = nextSize(c, f);
  const cat = c.sys.categories[d.category];
  const unit = tr(c.sys, 'space_unit');
  const status = t(`status_${f.status}`, { n: f.left });
  const owners = state.characters.length && isDM() ? `<label class="owner">${esc(t('owner'))} <select data-owner="${f.id}"><option value="">${esc(t('nobody'))}</option>${state.characters.map((x) => `<option value="${x.id}" ${f.owner === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>` : f.owner ? `<p class="small">${esc(t('owner'))}: ${esc(charName(state, f.owner))}</p>` : '';
  const amounts = (tbl) => Object.entries(tbl || {}).map(([r, a]) => `${a.text || num(a.value)} ${r === 'Coin' ? t('gp') : resName(c, r).toLowerCase()}`).join(', ');
  const orders = Object.values(d.orders).map((o) => {
    const on = f.order === o.id;
    const kind = c.sys.orderKinds.find((k) => k.id === o.kind);
    const outs = o.outcomes || [];
    const sel = on && f.task?.option ? f.task.option : outs[0]?.id;
    const days = (x) => x?.days ?? o.days ?? turnDays(state, c);
    const describe = (x) => [x.gives && Object.keys(x.gives).length ? `→ ${amounts(x.gives)}` : '', x.costs?.Coin ? `${num(x.costs.Coin)} ${t('gp')}` : '', t('days', { n: days(x) }), x.rollDice ? L(`check ${x.roll} ≥ ${x.dc}${Object.keys(x.fails).length ? `, else ${amounts(x.fails)}` : ''}`, `prova ${x.roll} ≥ ${x.dc}${Object.keys(x.fails).length ? `, se no ${amounts(x.fails)}` : ''}`) : '', Object.keys(x.defenders || {}).length ? `+ ${Object.entries(x.defenders).map(([k, a]) => `${a.text || num(a.value)} ${defenderName(c, k)}`).join(', ')}` : ''].filter(Boolean).join(' · ');
    return `<div class="order ${on ? 'on' : ''}"><div><b>${esc(tr(o))}</b>${kind && tr(kind) !== tr(o) ? ` <small>(${esc(tr(kind))})</small>` : ''}${o.repeat ? ` <small>${L('starts again when done', 'ricomincia quando finisce')}</small>` : ''}
      ${on && f.task ? `<p class="small ok">${L(`At work: ${f.task.left} days left.`, `Al lavoro: mancano ${f.task.left} giorni.`)}</p>` : ''}
      ${outs.length ? `<select data-option="${o.id}" ${mine ? '' : 'disabled'} aria-label="${esc(L('Outcome', 'Esito'))}">${outs.map((x) => `<option value="${esc(x.id)}" ${x.id === sel ? 'selected' : ''}>${esc(tr(x))} · ${esc(describe(x))}</option>`).join('')}</select>` : `<p class="small">${esc(t('days', { n: days(null) }))}</p>`}</div>
      ${mine && f.status === 'ready' ? `<button class="${on ? '' : 'primary'}" data-bookorder="${o.id}">${on ? L('Again', 'Di nuovo') : L('Give this order', 'Dai l’ordine')}</button>` : ''}</div>`;
  }).join('');
  const mods = (c.sys.attack?.modifiers || []).filter((m) => m.facility === f.type);
  const enlargeCost = next ? Object.entries(next.enlarge).filter(([k]) => k !== 'days').map(([k, v]) => `${num(v)} ${k === 'Coin' ? t('gp') : resName(c, k).toLowerCase()}`).join(', ') : '';
  return `<p class="fac-sub"><b>${esc(tr(d))}</b> · ${esc(status)}${cat ? ` · ${esc(tr(cat))}` : ''}${z ? ` · ${esc(t('size'))}: ${esc(sizeName(c, z.id))}${z.space ? ` (${z.space} ${esc(unit)})` : ''}` : ''}${d.hirelings ? ` · ${esc(t('staff'))}: ${d.hirelings}` : ''}${d.level ? ` · ${L('level', 'livello')} ${d.level}+` : ''}</p>
    ${tr(d, 'text') ? `<p>${esc(tr(d, 'text'))}</p>` : ''}
    ${d.notes ? `<p class="small">${esc(d.notes)}</p>` : ''}${d.source ? `<p class="small">${L('Source', 'Fonte')}: ${esc(d.source)}</p>` : ''}
    ${owners}
    ${orders ? `<h4>${esc(t('order'))}</h4><div class="orders book">${orders}</div>${f.order && mine ? `<button data-bookorder="">${esc(t('noOrder'))}</button>` : ''}` : ''}
    ${mods.length ? `<p class="small">${L('In an attack', 'In un attacco')}: ${esc(mods.map((m) => `${m.dice > 0 ? '+' : ''}${m.dice} ${L('dice', 'dadi')}`).join(', '))}</p>` : ''}
    <div class="card-actions">
      ${f.pending ? `<span class="small">${L('Enlarging', 'Ampliamento')}: ${f.pending.left} ${L('days', 'giorni')}</span>` : ''}
      ${mine && f.status === 'ready' && !f.pending && next && cat?.enlarge !== false ? `<button data-bookenlarge="${f.id}">${esc(t('enlarge'))}: ${esc(sizeName(c, next.id))} <small>${esc(enlargeCost)}${next.enlarge.days ? ` · ${esc(t('days', { n: next.enlarge.days }))}` : ''}</small></button>` : ''}
      ${mine && f.status === 'damaged' ? `<button class="primary" data-repair="${f.id}">${esc(t('repair'))}</button>` : ''}
      ${mine ? `<button class="danger" data-demolish="${f.id}">${esc(t('demolish'))}</button>` : ''}
    </div>`;
}

function placeTitle(key) {
  if (key.startsWith('r:')) {
    const room = roomOf(state, key);
    return room ? `${roomName(room)} · ${storeyName(room.s, getLang())}` : key;
  }
  if (key.startsWith('a:')) {
    const [q, r] = key.slice(2).split(',').map(Number);
    const tile = aboveState(state.above).tiles[Dorf.key(q, r)];
    return tile ? `${tileLabel(tile)}${key === gateOf(state) ? ` · ${t('stairs')}` : ''}` : key;
  }
  const p = belowState(state.below).pieces[Number(key.slice(2))];
  if (!p) return key;
  return p.kind === 'stairs' ? t('stairsUp') : pieceLabel(p.kind);
}

function needLine(d, key) {
  const c = ctx();
  const m = c.cat.maps[d.needs];
  // What the land round it gives each day; the rules work where twice that is above 0.4.
  const v = landPreview(state, c, d.needs, key);
  const ok = v * 2 > 0.4;
  return `<p class="need ${ok ? 'ok' : 'low'}">${esc(t(ok ? 'needsOk' : 'needsLow', { map: tr(m), v: num(v, 2) }))}</p>`;
}

function facilityCard(f) {
  const c = ctx();
  const d = facDef(c, f);
  const room = staffRoom(state, c, f);
  const at = staffAt(state, f.id);
  const mine = isDM() || !f.owner || f.owner === ui.me;
  const status = t(`status_${f.status}`, { n: f.left });
  const roles = ['skilled', 'untrained'].filter((r) => room[r]);
  const loose = Object.values(state.staff).filter((s) => !s.at);
  const staffRows = roles.map((r) => {
    const have = at.filter((s) => s.role === r);
    const looseR = loose.filter((s) => s.role === r);
    return `<div class="staff-row"><span>${esc(t('staffLine', { have: have.length, room: room[r], role: t(r) }))}</span>
      ${mine && have.length < room[r] ? `<button data-hire="${r}" ${(state.stores['Bastion.Recruits'] || 0) >= 1 ? '' : 'disabled'} title="${esc(t('recruits'))}: ${num(state.stores['Bastion.Recruits'] || 0, 0)}">${esc(t('hire'))} +</button>` : ''}
      ${mine && have.length < room[r] && looseR.length ? `<button data-assign="${looseR[0].id}">${getLang() === 'it' ? 'Assegna' : 'Post'} (${looseR.length})</button>` : ''}
      ${mine && have.length ? `<button data-dismiss="${have[have.length - 1].id}">−</button>` : ''}</div>`;
  }).join('');
  const orders = Object.values(d.orders);
  const orderRows = orders.length ? `<div class="orders">${[{ id: '', name: t('noOrder'), text: '' }, ...orders].map((o) => `<label class="order ${f.order === (o.id || null) || (!f.order && !o.id) ? 'on' : ''}"><input type="radio" name="ord" value="${o.id}" ${(f.order || '') === o.id ? 'checked' : ''} ${mine ? '' : 'disabled'}><span><b>${esc(o.id ? tr(o) : o.name)}</b>${o.id ? `<small>${esc(tr(o, 'text'))} · ${esc(t(o.staff))}</small>` : ''}</span></label>`).join('')}</div>` : '';
  const housed = Object.values(state.defenders).filter((x) => x.at === f.id);
  const owners = state.characters.length && isDM() ? `<label class="owner">${esc(t('owner'))} <select data-owner="${f.id}"><option value="">${esc(t('nobody'))}</option>${state.characters.map((x) => `<option value="${x.id}" ${f.owner === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>` : f.owner ? `<p class="small">${esc(t('owner'))}: ${esc(charName(state, f.owner))}</p>` : '';
  const repairCost = Object.entries(d.build).filter(([k]) => k !== 'days').map(([k, v]) => `${num(v * (c.engine.repair_share ?? 0.25))} ${k === 'Coin' ? t('gp') : resName(c, k).toLowerCase()}`).join(', ');
  const enlargeCost = Object.entries(d.enlarge || d.build).filter(([k]) => k !== 'days').map(([k, v]) => `${num(v)} ${k === 'Coin' ? t('gp') : resName(c, k).toLowerCase()}`).join(', ');
  return `<p class="fac-sub"><b>${esc(tr(d))}</b> · ${esc(status)} · ${esc(t('size'))}: ${esc(t('area', { n: areaOf(state, f) }))}${d.defense ? ` · ${esc(t('defenseLine', { n: d.defense * areaOf(state, f) }))}` : ''}${d.houses ? ` · ${esc(t('houses', { n: d.houses * areaOf(state, f) }))}` : ''}</p>
    <p>${esc(tr(d, 'text'))}</p>
    ${d.needs ? needLine(d, f.at[0]) : ''}
    ${owners}
    ${staffRows ? `<h4>${esc(t('staff'))}</h4>${staffRows}<p class="small">${getLang() === 'it' ? `Ogni assunzione richiede una recluta (ne hai ${num(state.stores['Bastion.Recruits'] || 0, 0)}). Paga SRD: qualificato 2 mo/giorno, non qualificato 2 ma/giorno, più una razione.` : `Each hire takes a recruit (you have ${num(state.stores['Bastion.Recruits'] || 0, 0)}). SRD pay: skilled 2 gp a day, untrained 2 sp a day, and a ration.`}</p>` : ''}
    ${orderRows ? `<h4>${esc(t('order'))}</h4>${orderRows}` : ''}
    ${housed.length ? `<h4>${esc(t('defenders'))}</h4><p>${esc(housed.map((x) => defenderName(c, x.kind)).join(', '))}</p>` : ''}
    <div class="card-actions">
      ${d.start && f.view === 'above' && !isBuilding() ? `<button data-go="below">▼ ${esc(t('goBelow'))}</button>` : ''}
      ${mine && f.status === 'ready' && !f.pending ? `<button data-enlarge="${f.id}">${esc(t('enlarge'))} <small>${esc(enlargeCost)}</small></button>` : ''}
      ${f.pending ? `<span class="small">${getLang() === 'it' ? 'Ampliamento' : 'Enlarging'}: ${f.pending.left} ${getLang() === 'it' ? 'giorni' : 'days'}</span>` : ''}
      ${mine && f.status === 'damaged' ? `<button class="primary" data-repair="${f.id}">${esc(t('repair'))} <small>${esc(repairCost)}</small></button>` : ''}
      ${mine && !d.start ? `<button class="danger" data-demolish="${f.id}">${esc(t('demolish'))}</button>` : ''}
    </div>`;
}

// ---------------------------------------------------------------------------------------------
// Wiring the panels

function wirePanel() {
  const p = $('panel');
  if (isBuilding()) wireSitePanel(p);
  if (ctx().crew && ui.tab === 'time') CrewUI.wireCrewPanel(p, { act, state: () => state, turnDays: () => turnDays(state, ctx()), openScore: openScoreDialog, openActivity: openActivityDialog });
  p.querySelectorAll('[data-lay]').forEach((b) => { b.onclick = () => { const k = JSON.parse(b.dataset.lay); for (const x of Object.keys(k)) if (k[x] === undefined || k[x] === null) delete k[x]; setMode('above', { t: 'lay', kind: k }); render(); }; });
  p.querySelectorAll('[data-dig]').forEach((b) => { b.onclick = () => { setMode('below', { t: 'dig', kind: b.dataset.dig }); render(); }; });
  p.querySelectorAll('[data-style]').forEach((b) => { b.onclick = () => { ui.style = b.dataset.style; if (ui.mode.below.t === 'dig') setMode('below', { ...ui.mode.below }); render(); }; });
  p.querySelectorAll('[data-rot]').forEach((b) => { b.onclick = () => rotate(Number(b.dataset.rot)); });
  if ($('bPlace')) $('bPlace').onclick = () => placeSelected();
  if ($('bStopLay')) $('bStopLay').onclick = () => { setMode(ui.view, { t: 'select' }); render(); };
  p.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => openFacility(b.dataset.open); });
  p.querySelectorAll('[data-recruit]').forEach((b) => { b.onclick = () => act({ op: 'recruit', kind: b.dataset.recruit }); });
  p.querySelectorAll('[data-release]').forEach((b) => { b.onclick = () => { const d = Object.values(state.defenders).filter((x) => x.kind === b.dataset.release).pop(); if (d) act({ op: 'release', did: d.id }); }; });
  p.querySelectorAll('[data-take]').forEach((s) => { s.onchange = () => { if (!s.value) return; if (tab?.isMaster) pickRecipient(s.value); else act({ op: 'take', item: s.value, qty: 1 }); }; });
  p.querySelectorAll('[data-days]').forEach((b) => { b.onclick = () => act({ op: 'advance', days: Number(b.dataset.days) }); });
  if ($('bDays')) $('bDays').onclick = () => act({ op: 'advance', days: Number($('iDays').value) });
  p.querySelectorAll('[data-answer]').forEach((b) => { b.onclick = () => act({ op: 'answer', pid: b.dataset.answer, decision: b.dataset.decision }); });
  if ($('bEvent')) $('bEvent').onclick = () => act({ op: 'event' });
  if ($('sAttack')) $('sAttack').onchange = (e) => { if (e.target.value) act({ op: 'raid', id: e.target.value }); };
  if ($('bLore')) $('bLore').onclick = () => act({ op: 'research', what: 'foretell' });
  if ($('sTable')) $('sTable').onchange = (e) => { if (e.target.value) act({ op: 'roll', table: e.target.value }); };
  if ($('bBookAttack')) $('bBookAttack').onclick = () => act({ op: 'raid', book: true });
  p.querySelectorAll('[data-level]').forEach((x) => { x.onchange = () => act({ op: 'character', level: { id: x.dataset.level, level: Number(x.value) } }); });
  if ($('sMe')) $('sMe').onchange = (e) => { ui.me = e.target.value; render(); };
  if ($('bAddChar')) $('bAddChar').onclick = () => { const n = $('iChar').value.trim(); if (n) act({ op: 'character', add: { name: n } }); };
  p.querySelectorAll('[data-unchar]').forEach((b) => { b.onclick = () => act({ op: 'character', remove: b.dataset.unchar }); });
  if ($('bDeposit')) $('bDeposit').onclick = () => { const n = Number($('iDeposit').value); if (n > 0) act({ op: 'deposit', amount: n }); };
  if ($('bOpenRoom')) $('bOpenRoom').onclick = () => openRoom();
  if ($('bJoinRoom')) $('bJoinRoom').onclick = () => joinRoom($('iCode').value, null);
  if ($('bInvite')) $('bInvite').onclick = () => copy(`${location.origin}${location.pathname}?join=${room.code}`);
  if ($('bLeaveRoom')) $('bLeaveRoom').onclick = () => leaveRoom();
  if ($('bPick')) $('bPick').onclick = () => pickCharacter();
  if ($('bOffer')) $('bOffer').onclick = () => party.offer().then(() => toast(t('done')));
  p.querySelectorAll('[data-held]').forEach((b) => { b.onclick = () => { party.decide(b.dataset.held, !!b.dataset.yes); render(); }; });
  p.querySelectorAll('[data-adopt]').forEach((b) => { b.onclick = () => party.adopt(Number(b.dataset.adopt)); });
  wireTabula(p);
}

function wireCard() {
  const el = $('card');
  $('bCardClose').onclick = () => { ui.card = null; render(); };
  el.querySelectorAll('[data-build]').forEach((b) => { b.onclick = async () => { const owner = isDM() && ctx().sys ? { owner: ui.buildFor || null } : {}; if (await act({ op: 'build', type: b.dataset.build, at: ui.card, ...owner })) tally('build'); }; });
  if ($('sBuildFor')) $('sBuildFor').onchange = (e) => { ui.buildFor = e.target.value || null; renderCard(); };
  const f = ui.card && facilityAt(state, ui.card);
  el.querySelectorAll('[data-bookorder]').forEach((b) => { b.onclick = () => { const o = b.dataset.bookorder; const sel = el.querySelector(`select[data-option="${o}"]`); act({ op: 'order', fid: f.id, order: o || null, ...(sel ? { option: sel.value } : {}) }); }; });
  el.querySelectorAll('[data-bookenlarge]').forEach((b) => {
    b.onclick = () => {
      if (!isBuilding()) { act({ op: 'enlarge', fid: f.id }); return; }
      // A room that already holds the next size takes it as it is; else it is drawn bigger.
      const r = roomOf(state, f.at[0]);
      const next = nextSize(ctx(), f);
      if (r && next && BP.areaOfRoom(r) >= squaresNeeded(ctx(), facDef(ctx(), f), next.id)) act({ op: 'enlarge', fid: f.id, rects: r.rects });
      else enlargeOnPlan(f);
    };
  });
  el.querySelectorAll('[data-hire]').forEach((b) => { b.onclick = () => act({ op: 'hire', fid: f.id, role: b.dataset.hire }); });
  el.querySelectorAll('[data-assign]').forEach((b) => { b.onclick = () => act({ op: 'assign', sid: b.dataset.assign, fid: f.id }); });
  el.querySelectorAll('[data-dismiss]').forEach((b) => { b.onclick = () => act({ op: 'dismiss', sid: b.dataset.dismiss }); });
  el.querySelectorAll('input[name=ord]').forEach((r) => { r.onchange = () => act({ op: 'order', fid: f.id, order: r.value || null }); });
  el.querySelectorAll('[data-owner]').forEach((s) => { s.onchange = () => act({ op: 'give', fid: f.id, owner: s.value || null }); });
  el.querySelectorAll('[data-enlarge]').forEach((b) => { b.onclick = () => { if (isBuilding()) { enlargeOnPlan(f); return; } setMode(f.view, { t: 'enlarge', fid: f.id }); ui.card = null; render(); toast(t('enlargeHint')); }; });
  wireRoomCard(el, f);
  el.querySelectorAll('[data-repair]').forEach((b) => { b.onclick = () => act({ op: 'repair', fid: f.id }); });
  el.querySelectorAll('[data-demolish]').forEach((b) => { b.onclick = () => { if (confirm(`${t('demolish')}?`)) { act({ op: 'demolish', fid: f.id }); ui.card = null; } }; });
  el.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => { ui.card = null; switchView(isBuilding() ? 'plan' : 'below'); render(); }; });
}

function openFacility(fid) {
  const f = state.facilities[fid];
  if (!f) return;
  if (isBuilding()) { openRoomCard(f.at[0]); return; }
  if (f.view !== ui.view) switchView(f.view);
  ui.card = f.at[0];
  views.focus(f.at[0], state);
  render();
}

// ---------------------------------------------------------------------------------------------
// Laying tiles, digging pieces, choosing places

let spots = new Map(); // above: 'q,r' -> rots; below: 'x,y' -> options

function setMode(which, m) {
  ui.mode[which] = m;
  ui.selected = null;
  ui.optIdx = 0;
  if (m.t !== 'select') ui.card = null;
  refreshSpots();
}

function refreshSpots() {
  if (!state || isBuilding()) return;
  spots = new Map();
  const m = ui.mode[ui.view];
  // Leaving a one-building bastion for a countryside one: the page still shows the plan or the
  // house until enterSite() turns it to the land, and they have no spots.
  if (!m) return;
  if (ui.view === 'above') {
    if (m.t === 'lay') for (const s of aboveSpots(state.above, m.kind)) spots.set(`${s.q},${s.r}`, s.rots);
    if (m.t === 'enlarge') {
      const f = state.facilities[m.fid];
      if (f) for (const k of enlargeSpots(state, ctx(), f)) spots.set(k.slice(2), [0]);
    }
    const list = [...spots.keys()].map((k) => { const [q, r] = k.split(',').map(Number); return { q, r }; });
    views.above.setSpots(list, ui.selected);
  } else {
    if (m.t === 'dig') for (const s of belowSpots(state.below, m.kind, PIECES[m.kind].style || ui.style)) spots.set(`${s.x},${s.y}`, s.options);
    if (m.t === 'enlarge') {
      const f = state.facilities[m.fid];
      const bs = belowState(state.below);
      if (f) for (const k of enlargeSpots(state, ctx(), f)) { const p = bs.pieces[Number(k.slice(2))]; spots.set(`${p.x},${p.y}`, [{ key: k }]); }
    }
    views.below.setSpots([...spots.keys()].map((k) => { const [x, y] = k.split(',').map(Number); return { x, y }; }), ui.selected);
  }
  refreshGhost();
}

function refreshGhost() {
  if (isBuilding()) return;
  const m = ui.mode[ui.view];
  const c = ui.touch ? ui.selected : ui.hover;
  if (ui.view === 'above') {
    if (m.t !== 'lay' || !c) { views.above.setGhost(null); $('tip').hidden = true; return; }
    const rots = spots.get(`${c.q},${c.r}`);
    if (!rots) { views.above.setGhost(null); $('tip').hidden = true; return; }
    const rot = rots.includes(ui.rot) ? ui.rot : rots[0];
    views.above.setGhost({ ...m.kind, v: 7 }, c.q, c.r, rot, true);
    tip(`${tileLabel(m.kind)} · ${num(tileCost(ctx(), m.kind))} ${t('gp')}`);
  } else {
    if (m.t !== 'dig' || !c) { views.below.setGhost(null, null); $('tip').hidden = true; return; }
    const opts = spots.get(`${c.x},${c.y}`);
    if (!opts) { views.below.setGhost(null, null); $('tip').hidden = true; return; }
    const o = opts[((ui.optIdx % opts.length) + opts.length) % opts.length];
    views.below.setGhost({ kind: m.kind, style: PIECES[m.kind].style || ui.style, v: 7 }, o);
    tip(`${pieceLabel(m.kind)} · ${num(digCost(ctx(), m.kind))} ${t('gp')}${opts.length > 1 ? ` · ${(ui.optIdx % opts.length + opts.length) % opts.length + 1}/${opts.length}` : ''}`);
  }
}

function tip(text) { const el = $('tip'); el.textContent = text; el.hidden = false; }

function rotate(dir) {
  if (ui.view === 'above') {
    const c = ui.touch ? ui.selected : ui.hover;
    const rots = c && spots.get(`${c.q},${c.r}`);
    if (rots?.length) { const i = Math.max(0, rots.indexOf(ui.rot)); ui.rot = rots[(i + dir + rots.length) % rots.length]; } else ui.rot = (ui.rot + dir + 6) % 6;
  } else ui.optIdx += dir;
  refreshGhost();
}

async function placeAt(cell) {
  const m = ui.mode[ui.view];
  if (ui.view === 'above') {
    if (m.t === 'enlarge') { if (spots.has(`${cell.q},${cell.r}`)) { await act({ op: 'enlarge', fid: m.fid, at: aKey(cell.q, cell.r) }); setMode('above', { t: 'select' }); render(); } return; }
    const rots = spots.get(`${cell.q},${cell.r}`);
    if (!rots) return;
    const rot = rots.includes(ui.rot) ? ui.rot : rots[0];
    ui.selected = null;
    await act({ op: 'lay', kind: m.kind, q: cell.q, r: cell.r, rot });
  } else {
    const opts = spots.get(`${cell.x},${cell.y}`);
    if (!opts) return;
    if (m.t === 'enlarge') { await act({ op: 'enlarge', fid: m.fid, at: opts[0].key }); setMode('below', { t: 'select' }); render(); return; }
    const o = opts[((ui.optIdx % opts.length) + opts.length) % opts.length];
    ui.selected = null;
    await act({ op: 'dig', kind: m.kind, style: PIECES[m.kind].style || ui.style, x: o.x, y: o.y, rot: o.rot });
  }
}
const placeSelected = () => { if (ui.selected) placeAt(ui.selected); };

function tapAt(x, y) {
  if (isBuilding()) {
    const r = bview && bview.roomAtScreen(state.plan, x, y);
    ui.card = r ? BP.roomKey(r.id) : null;
    render();
    return;
  }
  const m = ui.mode[ui.view];
  const cell = views.view.cellAt(x, y);
  if (!cell) return;
  if (m.t === 'lay' || m.t === 'dig' || m.t === 'enlarge') {
    const k = ui.view === 'above' ? `${cell.q},${cell.r}` : `${cell.x},${cell.y}`;
    if (!spots.has(k)) {
      // Not a place it fits: say so (Done goes back to opening what is built).
      toast(t('notHere'));
      return;
    }
    if (!ui.touch || m.t === 'enlarge') { placeAt(cell); return; }
    const same = ui.selected && (ui.view === 'above' ? ui.selected.q === cell.q && ui.selected.r === cell.r : ui.selected.x === cell.x && ui.selected.y === cell.y);
    if (same) { placeAt(cell); return; }
    ui.selected = cell;
    refreshSpots();
    renderPanel();
    return;
  }
  selectPlace(cell);
}

function selectPlace(cell) {
  let key = null;
  if (ui.view === 'above') {
    if (aboveState(state.above).tiles[Dorf.key(cell.q, cell.r)]) key = aKey(cell.q, cell.r);
  } else {
    const bs = belowState(state.below);
    const id = bs.cells[`${cell.x},${cell.y}`];
    if (id) key = bKey(id);
  }
  ui.card = key;
  render();
}

// ---------------------------------------------------------------------------------------------
// Pointer input: drag to pan, right drag or two fingers to turn, wheel or pinch to zoom.

const pointers = new Map();
let ghostUntil = 0;
document.addEventListener('click', (e) => {
  if (performance.now() < ghostUntil && !e.target.closest('canvas')) { e.stopPropagation(); e.preventDefault(); }
}, true);
let drag = null;
let pinch = null;
for (const canvas of [$('cAbove'), $('cBelow'), $('cBuilding')]) {
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    ui.touch = e.pointerType === 'touch';
    document.body.classList.toggle('touch', ui.touch);
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const v = views.view;
    v.camGoal = null;
    if (pointers.size === 1) drag = { button: e.button, x0: e.clientX, y0: e.clientY, moved: false, ground: v.groundAt(e.clientX, e.clientY), yaw0: v.cam.yaw, pitch0: v.cam.pitch };
    else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y), a0: Math.atan2(b.y - a.y, b.x - a.x), dist0: v.cam.dist, yaw0: v.cam.yaw, ground: v.groundAt((a.x + b.x) / 2, (a.y + b.y) / 2) };
      if (drag) drag.moved = true;
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    const v = views.view;
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      v.cam.dist = pinch.dist0 * (pinch.d0 / Math.max(Math.hypot(a.x - b.x, a.y - b.y), 1));
      v.cam.yaw = pinch.yaw0 - (Math.atan2(b.y - a.y, b.x - a.x) - pinch.a0);
      v.updateCamera();
      panTo(pinch.ground, (a.x + b.x) / 2, (a.y + b.y) / 2);
      return;
    }
    if (drag) {
      const dx = e.clientX - drag.x0;
      const dy = e.clientY - drag.y0;
      if (!drag.moved && Math.hypot(dx, dy) > (ui.touch ? 10 : 5)) drag.moved = true;
      if (drag.moved) {
        if (drag.button === 2 || drag.button === 1) { v.cam.yaw = drag.yaw0 - dx * 0.008; v.cam.pitch = drag.pitch0 + dy * 0.005; v.updateCamera(); } else panTo(drag.ground, e.clientX, e.clientY);
      }
    }
    if (!ui.touch) {
      const c = v.cellAt(e.clientX, e.clientY);
      const same = c && ui.hover && (ui.view === 'above' ? c.q === ui.hover.q && c.r === ui.hover.r : c.x === ui.hover.x && c.y === ui.hover.y);
      if (!same && !isBuilding()) { ui.hover = c; refreshGhost(); }
    }
  });
  const end = (e) => {
    if (!pointers.has(e.pointerId)) return;
    const wasTap = drag && !drag.moved && pointers.size === 1;
    pointers.delete(e.pointerId);
    if (wasTap && e.type === 'pointerup') {
      // A touch is followed by a click where the finger was: swallow it if the tap opened something there.
      if (e.pointerType === 'touch') ghostUntil = performance.now() + 450;
      if (drag.button === 2) rotate(1);
      else if (drag.button === 0) tapAt(e.clientX, e.clientY);
    }
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 1) { const [p] = [...pointers.values()]; drag = { button: 0, x0: p.x, y0: p.y, moved: true, ground: views.view.groundAt(p.x, p.y), yaw0: views.view.cam.yaw, pitch0: views.view.cam.pitch }; } else if (!pointers.size) drag = null;
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); views.view.camGoal = null; views.view.cam.dist *= Math.exp(e.deltaY * 0.0012); }, { passive: false });
}
function panTo(ground, x, y) {
  const v = views.view;
  if (!ground) return;
  const p = v.groundAt(x, y);
  if (!p) return;
  v.cam.target.x += ground.x - p.x;
  v.cam.target.z += ground.z - p.z;
  v.updateCamera();
}

window.addEventListener('keydown', (e) => {
  if (e.target.closest?.('input,textarea,select')) return;
  const k = e.key.toLowerCase();
  if (k === 'escape') { if (!$('modal').hidden) closeModal(); else if (ui.card) ui.card = null; else setMode(ui.view, { t: 'select' }); render(); return; }
  if (!$('modal').hidden) return;
  if (k === 'r') rotate(e.shiftKey ? -1 : 1);
  else if (k === 'v') switchView(isBuilding() ? (ui.view === 'plan' ? 'house' : 'plan') : ui.view === 'above' ? 'below' : 'above');
  else if (isBuilding() && (e.ctrlKey || e.metaKey) && k === 'z') planUndo();
  else if (k === 'c') frameView();
  else return;
  e.preventDefault();
});

const framed = { above: true, below: false };
function switchView(which) {
  if (isBuilding()) { showSite(which === 'house' || which === 'below' ? 'house' : 'plan'); return; }
  if (ui.view === which) return;
  ui.view = which;
  ui.hover = null;
  ui.selected = null;
  views.show(which);
  if (!framed[which]) { framed[which] = true; frameView(); }
  refreshSpots();
  render();
}

// ---------------------------------------------------------------------------------------------
// Labels over facilities, every frame

const labelPool = new Map();
function updateLabels() {
  if (!state) return;
  if (isBuilding()) { buildingLabels(); return; }
  const c = ctx();
  const seen = new Set();
  const facs = Object.values(state.facilities);
  for (const f of facs) {
    if (f.view !== ui.view) continue;
    const p = views.screenOf(f.at[0], state, ui.view === 'above' ? 1.1 : 1.6);
    if (!p) continue;
    seen.add(f.id);
    let el = labelPool.get(f.id);
    if (!el) { el = document.createElement('button'); el.className = 'flabel'; el.onclick = () => openFacility(f.id); $('labels').append(el); labelPool.set(f.id, el); }
    const icon = f.status === 'building' || f.status === 'repairing' ? '⚒ ' : f.status === 'damaged' ? '✖ ' : f.order ? '● ' : '○ ';
    const text = `${icon}${facName(c, f.type)}`;
    if (el.textContent !== text) el.textContent = text;
    el.className = `flabel ${f.status}${ui.card && f.at.includes(ui.card) ? ' sel' : ''}`;
    el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -100%)`;
  }
  // The stairs, in both views.
  const stairsKey = ui.view === 'above' ? gateOf(state) : bKey(belowState(state.below).entrance || 1);
  const sp = views.screenOf(stairsKey, state, ui.view === 'above' ? 0.2 : 0.4);
  let st = labelPool.get('stairs');
  if (!st) { st = document.createElement('button'); st.className = 'flabel stairs'; st.onclick = () => switchView(ui.view === 'above' ? 'below' : 'above'); $('labels').append(st); labelPool.set('stairs', st); }
  if (sp) { seen.add('stairs'); st.textContent = ui.view === 'above' ? `▼ ${t('stairs')}` : `▲ ${t('stairsUp')}`; st.style.transform = `translate(${Math.round(sp.x)}px, ${Math.round(sp.y)}px) translate(-50%, 0)`; }
  for (const [k, el] of labelPool) el.hidden = !seen.has(k);
}

// ---------------------------------------------------------------------------------------------
// Toasts and dialogs

function toast(text, cls = '', ms = 3200) {
  // The same notice twice: one toast, counted.
  const same = [...$('toasts').children].find((x) => x.dataset.text === text);
  if (same) {
    same.dataset.n = String(Number(same.dataset.n || 1) + 1);
    same.textContent = `${text} ×${same.dataset.n}`;
    clearTimeout(same.timer);
    same.timer = setTimeout(() => same.remove(), ms);
    return;
  }
  const el = document.createElement('div');
  el.dataset.text = text;
  el.className = `toast ${cls}`;
  el.textContent = text;
  $('toasts').append(el);
  el.timer = setTimeout(() => el.remove(), ms);
}

function modal(html, { wide = false, onClose = null } = {}) {
  $('modalBody').innerHTML = html;
  $('modal').hidden = false;
  $('modal').querySelector('.dialog').classList.toggle('wide', wide);
  modal.onClose = onClose;
}
function closeModal() { $('modal').hidden = true; $('modalBody').innerHTML = ''; modal.onClose?.(); modal.onClose = null; }
$('bModalClose').onclick = closeModal;
$('modal').addEventListener('click', (e) => { if (e.target === $('modal')) closeModal(); });

async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast(t('copied')); } catch { prompt('', text); }
}

async function welcome() {
  const saves = listSaves(store.raw);
  const lib = LIB ? await LIB.list().catch(() => []) : [];
  const presets = compileRules(makeSet([]), {}).cat.presets;
  modal(`<div class="welcome">
    <h2>${esc(t('welcomeTitle'))}</h2>
    <p class="lead">${esc(t('welcome1'))}</p>
    <p>${esc(t('welcome2'))}</p>
    <p class="small">${esc(t('welcome3'))}</p>
    ${saves.length ? `<div class="saves">${saves.slice(0, 4).map((s) => `<button data-continue="${esc(s.id)}">${esc(t('continueSaved', { name: s.name }))} <small>${esc(t('day', { n: s.day }))}</small></button>`).join('')}</div>` : ''}
    <h3>${esc(t('newBastion'))}</h3>
    <label>${esc(t('bastionName'))} <input id="wName" value="${esc(t('defaultName'))}" maxlength="60"></label>
    <label id="wCharsLabel">${esc(t('characters'))} <textarea id="wChars" rows="2" placeholder="Kara&#10;Odo"></textarea></label>
    <label>${L('Rules', 'Regole')} <select id="wRules"><option value="">${L('OpenBastion’s original rules', 'Le regole originali di OpenBastion')}</option>${ALT.map((a) => `<option value="alt:${esc(packageId(a))}" ${params.get('rules') === packageId(a) ? 'selected' : ''}>${esc(altName(a))}</option>`).join('')}${lib.map((e) => `<option value="${esc(e.id)}">${esc(e.name)} ${L('(your own, private)', '(vostre, private)')}</option>`).join('')}</select></label>
    <p class="small" id="wRulesWhy"></p>
    ${lib.length ? '' : `<p class="small">${L('Own the book? Type its bastion rules in for your group: menu › Rules › Your own rules.', 'Avete il manuale? Inserite le sue regole del bastione per il vostro gruppo: menu › Regole › Le vostre regole.')}</p>`}
    <fieldset class="presets site" id="wSite"><legend>${L('Where it stands', 'Dove sorge')}</legend>
      <label class="preset"><input type="radio" name="wSite" value="countryside" ${siteWanted() === 'building' ? '' : 'checked'}><span><b>${L('Countryside and cellars', 'Campagna e sotterranei')}</b><small>${L('Hex land round a keep above, rooms dug below.', 'Terre esagonali intorno a un mastio, stanze scavate sotto.')}</small></span></label>
      <label class="preset"><input type="radio" name="wSite" value="building" ${siteWanted() === 'building' ? 'checked' : ''}><span><b>${L('One building', 'Un solo edificio')}</b><small>${L('Draw a keep room by room on a blueprint, storey by storey; it rises in 3D, furnished by use.', 'Disegna un mastio stanza per stanza su una pianta, piano per piano; sorge in 3D, arredato secondo l’uso.')}</small></span></label>
    </fieldset>
    <fieldset class="presets" id="wPresets"><legend>${esc(t('preset'))}</legend>${presets.map((p, i) => `<label class="preset"><input type="radio" name="wPreset" value="${p.id}" ${p.id === 'keep' || (!i && !presets.some((x) => x.id === 'keep')) ? 'checked' : ''}><span><b>${esc(tr(p))}</b><small>${esc(tr(p, 'text'))}</small></span></label>`).join('')}</fieldset>
    <div class="row"><button class="primary big" id="wStart">${esc(t('start'))}</button><span class="lang">${LANGS.map((l) => `<button data-lang="${l}" class="${getLang() === l ? 'on' : ''}">${l.toUpperCase()}</button>`).join('')}</span></div>
  </div>`);
  $('modalBody').querySelectorAll('[data-continue]').forEach((b) => { b.onclick = () => { const s = loadStored(store.raw, b.dataset.continue); if (s) { closeModal(); useSaved(s); } }; });
  $('modalBody').querySelectorAll('[data-lang]').forEach((b) => { b.onclick = () => { setLang(b.dataset.lang); store.set('openbastion.lang', b.dataset.lang); welcome(); }; });
  // The rules chosen: OpenBastion's (its presets), a shipped alternative (its own presets, and
  // its site: Crew and Lair is one building), or the group's own.
  const presetsOf = (v) => (v.startsWith('alt:') ? compileRules(makeSet([ALT.find((a) => `alt:${packageId(a)}` === v)]), {}).cat.presets : v ? [] : presets);
  const showRules = () => {
    const v = $('wRules').value;
    const alt = v.startsWith('alt:') ? ALT.find((a) => `alt:${packageId(a)}` === v) : null;
    const ps = presetsOf(v);
    $('wPresets').hidden = !ps.length;
    $('wPresets').innerHTML = `<legend>${esc(alt ? L('How to play', 'Come giocare') : t('preset'))}</legend>${ps.map((p, i) => `<label class="preset"><input type="radio" name="wPreset" value="${p.id}" ${p.id === 'keep' || (!i && !ps.some((x) => x.id === 'keep')) ? 'checked' : ''}><span><b>${esc(tr(p))}</b><small>${esc(tr(p, 'text'))}</small></span></label>`).join('')}`;
    $('wRulesWhy').textContent = alt ? L('For a crew of scoundrels: after each score, enter the payoff and the heat, then everyone picks their downtime activities. Compatible with Blades in the Dark.', 'Per una banda di canaglie: dopo ogni colpo inserite bottino e calore, poi ognuno sceglie le sue attività di pausa. Compatibile con Blades in the Dark.') : v ? L('Your group’s own rules.', 'Le regole del vostro gruppo.') : L('A D&D party’s stronghold, run between adventures.', 'La roccaforte di un gruppo di D&D, gestita tra un’avventura e l’altra.');
    $('wCharsLabel').firstChild.textContent = alt ? `${L('Scoundrels (one a line)', 'Canaglie (una per riga)')} ` : `${t('characters')} `;
    if (alt) { const b = $('modalBody').querySelector('input[name=wSite][value=building]'); if (b) b.checked = true; if (!$('wName').dataset.typed) $('wName').value = L('The Lamp Room', 'La Stanza delle Lampade'); }
  };
  $('wName').oninput = () => { $('wName').dataset.typed = '1'; };
  $('wRules').onchange = showRules;
  showRules();
  $('wStart').onclick = async () => {
    const name = $('wName').value.trim() || t('defaultName');
    const chars = $('wChars').value.split('\n').map((x) => x.trim()).filter(Boolean).map((n) => ({ name: n }));
    const choice = $('wRules').value;
    const altPkg = choice.startsWith('alt:') ? ALT.find((a) => `alt:${packageId(a)}` === choice) : null;
    const own = altPkg ? '' : choice;
    const preset = own ? 'standard' : $('modalBody').querySelector('input[name=wPreset]:checked')?.value || 'keep';
    let rules = altPkg ? [altPkg] : [];
    if (own) {
      const e = await LIB.get(own);
      rules = e.packages;
      try { makeSet(rules); } catch (err) { toast(err.errors ? err.errors[0] : err.message, 'bad', 7000); return; }
    }
    const site = $('modalBody').querySelector('input[name=wSite]:checked')?.value || 'countryside';
    closeModal();
    newBastion({ name, characters: chars, preset, rules, site });
  };
}

// ---- A crew's dialogs (js/crewui.js): a score, a downtime activity

function openScoreDialog() {
  modal(`<div id="crewScoreDlg">${CrewUI.scoreDialog(state, ctx())}</div>`);
  const el = $('crewScoreDlg');
  const upd = () => {
    const cmd = CrewUI.scoreCommand(el);
    $('scPay').hidden = cmd.outcome !== 'success';
    $('scHeat').hidden = cmd.outcome === 'none';
    $('scPreview').textContent = CrewUI.scorePreviewText(state, ctx(), cmd);
  };
  el.addEventListener('input', upd);
  el.addEventListener('change', upd);
  upd();
  $('scCancel').onclick = () => closeModal();
  $('scGo').onclick = async () => { const cmd = CrewUI.scoreCommand(el); closeModal(); if (await act(cmd)) { ui.tab = 'time'; render(); } };
}

function openActivityDialog(pcId) {
  modal(`<div id="crewActDlg">${CrewUI.activityDialog(state, ctx(), pcId)}</div>`);
  const el = $('crewActDlg');
  const upd = () => CrewUI.activityShow(el, ctx());
  el.querySelectorAll('input[name=acKind]').forEach((r) => { r.onchange = upd; });
  upd();
  $('acCancel').onclick = () => closeModal();
  $('acGo').onclick = async () => { const cmd = CrewUI.activityCommand(el, ctx(), pcId); closeModal(); await act(cmd); };
}

function newBastion({ name, characters = [], preset = 'keep', seed = String(Math.floor(Math.random() * 1e9)), keep = true, rules = [], site = 'countryside', style = 'stone' }) {
  forget();
  // The rules the DM picked: OpenBastion's, or the group's own package.
  CUSTOM = rules.map((p) => ({ dir: p.dir, files: p.files }));
  SET = makeSet(CUSTOM);
  ctxCache.clear();
  if (CUSTOM.length && !compileRules(SET, {}).cat.presets.some((p) => p.id === preset)) preset = compileRules(SET, {}).cat.presets[0]?.id || preset;
  const toggles = characters.length ? { party: true } : {};
  const c = compileRules(SET, { preset, toggles });
  state = createBastion(c, { seed, name, preset, toggles, characters, ...(site === 'building' ? { site, style } : {}) });
  ui.me = DM;
  lastTurns = 0;
  ui.card = null;
  ui.site.undo = [];
  setMode('above', { t: 'select' });
  setMode('below', { t: 'select' });
  enterSite();
  syncViews({ animate: false });
  frameView();
  if (keep) { save(); tally('found'); }
  render();
}

/**
 * Opens a saved bastion with the rules it was played with. A group's own package is found by id
 * and hash in the save, in this browser's library, or in a file the player chooses; without it
 * the save is not opened (never with other rules). Returns true if it opened.
 */
async function useSaved({ state: s, packages }, extra = []) {
  const lib = LIB ? await LIB.packages().catch(() => []) : [];
  const bound = bindRules(s, [...extra, ...(packages || []), ...lib]);
  const { missing } = bound;
  // Rules shipped as an alternative (rules/forged) come from the game, as OpenBastion's own do.
  const alts = ALT.filter((a) => (s.rules?.packages || []).some((p) => p.origin === 'shipped' && p.id === packageId(a)));
  const found = [...alts, ...bound.packages];
  if (missing.length) { askForRules({ state: s, packages }, missing); return false; }
  let set;
  try { set = makeSet(found); } catch (e) { askForRules({ state: s, packages }, rulesNeededOf(s), e.errors || [e.message]); return false; }
  forget();
  CUSTOM = found.map((p) => ({ ...p, room: (packages || []).find((q) => q.files === p.files)?.room || false }));
  SET = set;
  ctxCache.clear();
  state = s;
  lastTurns = state.log.length;
  ui.card = null;
  ui.site.undo = [];
  setMode('above', { t: 'select' });
  setMode('below', { t: 'select' });
  enterSite();
  syncViews({ animate: false });
  frameView();
  save();
  render();
  return true;
}

const rulesNeededOf = (s) => (s.rules?.packages || []).filter((p) => p.origin && p.origin !== 'shipped');

/** A save whose own rules are not here: ask for their file (or go back); never open it with others. */
function askForRules(saved, missing, errors = []) {
  modal(`<h2>${L('This bastion needs its own rules', 'Questo bastione richiede le sue regole')}</h2>
    <p>${L(`“${esc(saved.state.name)}” was played with your group’s own rules package, which is not in this browser:`, `“${esc(saved.state.name)}” è stato giocato con un pacchetto di regole del vostro gruppo, che non è in questo browser:`)}</p>
    <ul>${missing.map((m) => `<li><b>${esc(m.name || m.id)}</b> <small>(${esc(m.id)}${m.hash ? ` · ${esc(m.hash)}` : ''})</small></li>`).join('')}</ul>
    ${errors.length ? `<div class="errors"><ul>${errors.map((x) => `<li><code>${esc(x)}</code></li>`).join('')}</ul></div>` : ''}
    <p class="small">${L('Choose its package file (.obrules.json), or a save that carries it. It will not be opened with other rules.', 'Scegliete il file del pacchetto (.obrules.json), o un salvataggio che lo contiene. Non verrà aperto con altre regole.')}</p>
    <div class="row"><button class="primary" id="aChoose">${L('Choose the file', 'Scegli il file')}</button><button id="aBack">${L('Back', 'Indietro')}</button></div>
    <input type="file" id="aFile" accept=".json,application/json" hidden>`, { onClose: () => { if (!state) welcome(); } });
  $('aChoose').onclick = () => $('aFile').click();
  $('aBack').onclick = () => closeModal();
  $('aFile').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const obj = JSON.parse(await f.text());
      const pk = obj.format === 'openbastion-save/1' ? fromSave(obj).packages : readRulesFile(obj).packages;
      const { missing: still } = bindRules(saved.state, pk);
      if (still.length) { toast(L('That is not the package this bastion needs (another id or version).', 'Non è il pacchetto che serve a questo bastione (altro id o versione).'), 'bad', 7000); return; }
      // Keep it in the library too, so next time it is found.
      for (const p of pk) await rememberPackage(p, 'import').catch(() => {});
      closeModal();
      await useSaved(saved, pk);
    } catch (err) { toast(err.message, 'bad', 7000); }
  };
}

/** Puts a package into the library (as an entry the editor can open, if it has a bastion system). */
async function rememberPackage(p, why = 'import') {
  if (!LIB) return null;
  let model = null;
  try { model = fromPackage(p.files); } catch { /* a package the editor does not edit */ }
  const id = `pkg-${packageId(p)}-${packageHash(p)}`;
  const existing = (await LIB.list()).find((e) => e.hash === packageHash(p));
  if (existing) return existing.id;
  await LIB.put({ id, name: model?.meta.name || packageId(p), model, packages: [{ dir: p.dir, files: p.files }], hash: packageHash(p), origin: 'import' }, why);
  return id;
}

function openMenu() {
  modal(`<h2>${esc(t('menu'))}</h2><div class="menu">
    <button id="mNew">${esc(t('newGame'))}</button>
    <button id="mPrint">${esc(t('printSheet'))}</button>
    <button id="mExport">${esc(t('exportSave'))}</button>
    <button id="mImport">${esc(t('importSave'))}</button>
    <button id="mSettings">${esc(t('settings'))}</button>
    <button id="mRules">${esc(t('rules'))}</button>
    <button id="mLocation">${esc(t('location'))}</button>
    <button id="mTabula">${L('Party: connect to a Tabula table', 'Gruppo: collegati a un tavolo Tabula')}</button>
    ${isBuilding() ? `<button id="mDwIn">${L('Import a Dwellings plan', 'Importa una pianta di Dwellings')}</button><button id="mDwOut">${L('Export the plan for Dwellings', 'Esporta la pianta per Dwellings')}</button>` : ''}
    ${isBuilding() && foundryOn() ? `<button id="mFoundry">${L('Export to Foundry…', 'Esporta per Foundry…')}</button>` : ''}
    <button id="mHelp">${esc(t('help'))}</button>
    <button id="mAch">${esc(t('achievements'))}</button>
    <button id="mAbout">${esc(t('about'))}</button>
    <div class="lang">${esc(t('language'))}: ${LANGS.map((l) => `<button data-lang="${l}" class="${getLang() === l ? 'on' : ''}">${l.toUpperCase()}</button>`).join('')}</div>
  </div><input type="file" id="fSave" accept=".json,application/json" hidden>`);
  $('mNew').onclick = () => { closeModal(); welcome(); };
  $('mPrint').onclick = () => { closeModal(); printSheet(); };
  $('mExport').onclick = () => { download(`${state.name.replace(/[^\w-]+/g, '_')}-day${state.day}.bastion.json`, JSON.stringify(toSave(state, CUSTOM), null, 1)); };
  $('mImport').onclick = () => $('fSave').click();
  $('fSave').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try { const s = fromSave(JSON.parse(await f.text())); closeModal(); if (await useSaved(s)) toast(t('done')); } catch (err) { toast(err.message, 'bad', 6000); }
  };
  $('mSettings').onclick = openSettings;
  if ($('mDwIn')) $('mDwIn').onclick = openDwellings;
  if ($('mFoundry')) $('mFoundry').onclick = () => openFoundry();
  if ($('mDwOut')) $('mDwOut').onclick = () => { download(`${state.name.replace(/[^\w-]+/g, '_')}.dwellings.json`, JSON.stringify(exportDwellings(state.plan, (r) => roomName(r)), null, 1)); toast(L('Exported in the format of watabou’s Dwellings', 'Esportata nel formato di Dwellings di watabou')); };
  $('mRules').onclick = openRules;
  $('mLocation').onclick = openLocation;
  $('mTabula').onclick = openTabula;
  $('mHelp').onclick = () => openHelp(isBuilding() ? 'helpSite' : null);
  $('mAch').onclick = () => { closeModal(); window.openachievements?.toggleList(); };
  $('mAbout').onclick = openAbout;
  $('modalBody').querySelectorAll('[data-lang]').forEach((b) => { b.onclick = () => { setLang(b.dataset.lang); store.set('openbastion.lang', b.dataset.lang); thumbCache.clear(); openMenu(); render(); }; });
}

function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function openSettings() {
  const c = ctx();
  const tog = togglesOf(SET, state.settings);
  const dm = isDM();
  modal(`<h2>${esc(t('settings'))}</h2>
    ${dm ? '' : `<p class="warn">${esc(t('dmOnly'))}</p>`}
    <fieldset class="presets"><legend>${esc(t('preset'))}</legend>${c.cat.presets.map((p) => `<label class="preset"><input type="radio" name="sPreset" value="${p.id}" ${state.settings.preset === p.id ? 'checked' : ''} ${dm ? '' : 'disabled'}><span><b>${esc(tr(p))}</b><small>${esc(tr(p, 'text'))}</small></span></label>`).join('')}</fieldset>
    <fieldset class="toggles"><legend>${getLang() === 'it' ? 'Interruttori' : 'Switches'}</legend>${c.cat.toggles.map((x) => `<label class="toggle"><input type="checkbox" data-toggle="${x.id}" ${tog[x.id] ? 'checked' : ''} ${dm ? '' : 'disabled'}><span><b>${esc(tr(x))}</b><small>${esc(tr(x, 'text'))}</small></span></label>`).join('')}</fieldset>
    ${isBuilding() ? `<label>${L('Rooms too small for their use', 'Stanze troppo piccole per il loro uso')} <select id="sFit" ${dm ? '' : 'disabled'}><option value="">${L(`As the rules say (${fitWord(c.sys ? c.sys.room_fit : c.engine.room_fit)})`, `Come dicono le regole (${fitWord(c.sys ? c.sys.room_fit : c.engine.room_fit)})`)}</option>${['refuse', 'warn', 'off'].map((x) => `<option value="${x}" ${state.settings.fit === x ? 'selected' : ''}>${esc(fitWord(x))}</option>`).join('')}</select></label>` : ''}
    <label>${getLang() === 'it' ? 'Giorni per turno' : 'Days in a turn'} <input type="number" id="sTurn" min="1" max="90" value="${turnDays(state, c)}" ${dm ? '' : 'disabled'}></label>
    <div class="advance"><button id="sTurn7" ${dm ? '' : 'disabled'}>${L('7 days', '7 giorni')}</button><button id="sTurnRules" ${dm ? '' : 'disabled'}>${L(`The rules’ own (${c.engine.turn_days || 10})`, `Quello delle regole (${c.engine.turn_days || 10})`)}</button></div>
    ${Object.keys(c.engine.surroundings || {}).length ? `<fieldset><legend>${getLang() === 'it' ? 'Dintorni (senza un mondo collegato)' : 'Surroundings (with no world attached)'}</legend>
      ${Object.entries(c.engine.surroundings || {}).map(([k, v]) => `<label class="num">${esc(k.replace(/_/g, ' '))} <input type="number" step="0.5" min="0" data-param="${k}" value="${v}" ${dm ? '' : 'disabled'}></label>`).join('')}
    </fieldset>` : ''}
    <div class="row"><button class="primary" id="sApply" ${dm ? '' : 'disabled'}>${esc(t('ok'))}</button><button id="sCancel">${esc(t('cancel'))}</button></div>`);
  $('sCancel').onclick = closeModal;
  $('sTurn7').onclick = () => { $('sTurn').value = 7; };
  $('sTurnRules').onclick = () => { $('sTurn').value = c.engine.turn_days || 10; };
  $('sApply').onclick = async () => {
    const preset = $('modalBody').querySelector('input[name=sPreset]:checked')?.value;
    if (preset !== state.settings.preset) await act({ op: 'settings', preset });
    const toggles = {};
    $('modalBody').querySelectorAll('[data-toggle]').forEach((x) => { toggles[x.dataset.toggle] = x.checked; });
    const params = {};
    $('modalBody').querySelectorAll('[data-param]').forEach((x) => { params[x.dataset.param] = Number(x.value); });
    await act({ op: 'settings', toggles, params, turnDays: Number($('sTurn').value), ...($('sFit') ? { fit: $('sFit').value || null } : {}) });
    if (toggles.party) ui.tab = 'party';
    closeModal();
    render();
  };
}

async function openRules() {
  const c = ctx();
  const lib = LIB ? await LIB.list().catch(() => []) : [];
  const gone = LIB ? await LIB.deleted().catch(() => []) : [];
  const room = CUSTOM.find((p) => p.room);
  const dm = isDM() && !(party && !party.isDM);
  modal(`<h2>${esc(t('rules'))}</h2>
    <p>${esc(t('rulesNote'))}</p>
    <section class="own-rules">
      <h3>${L('Your own rules: bring your own book', 'Le vostre regole: portate il vostro manuale')}</h3>
      <p class="small">${L('Own a book with bastion rules? Type them in for your group with the rules editor, and play with them here. The game supports the shape of such rules (categories, level gates, sizes, orders and their outcomes, hirelings, event tables, attacks); the content is yours to enter.', 'Avete un manuale con regole per il bastione? Inseritele per il vostro gruppo con l’editor delle regole, e giocateci qui. Il gioco supporta la forma di queste regole (categorie, livelli richiesti, dimensioni, ordini ed esiti, salariati, tabelle degli eventi, attacchi); il contenuto lo inserite voi.')}</p>
      <p class="own-note">🔒 ${esc(NOTICE[getLang()] || NOTICE.en)}</p>
      ${room ? `<p><b>${L('This room’s rules', 'Le regole di questa stanza')}:</b> ${esc(c.packages.find((p) => p.room)?.name || '')} <small>${L('(from the Dungeon Master: read only)', '(dal Master: sola lettura)')}</small> <button id="rRoomView">${L('Read them', 'Leggile')}</button></p>` : ''}
      ${lib.length ? `<ul class="lib">${lib.map((e) => `<li><b>${esc(e.name)}</b> <small>${esc(new Date(e.updated).toLocaleString(getLang() === 'it' ? 'it-IT' : 'en-GB'))}${state.rules.packages.some((p) => p.hash === e.hash) ? L(' · in use', ' · in uso') : ''}</small>
        <span><button data-edit="${esc(e.id)}">${L('Edit', 'Modifica')}</button>${dm ? `<button data-use="${esc(e.id)}">${L('Use…', 'Usa…')}</button>` : ''}<button data-del="${esc(e.id)}" class="danger" aria-label="${L('Delete', 'Elimina')}">✕</button></span></li>`).join('')}</ul>` : `<p class="small">${L('No rules of your own yet.', 'Ancora nessuna regola vostra.')}</p>`}
      <div class="row"><button class="primary" id="rNew">${L('Create new (blank)', 'Crea nuove (vuote)')}</button><button id="rExample">${L('Start from the invented example', 'Parti dall’esempio inventato')}</button><button id="rForged" title="${esc(L('A crew and its lair: the Blades in the Dark SRD’s mechanics, for your own crew types, claims, factions and city', 'Una banda e il suo covo: le meccaniche dello SRD di Blades in the Dark, per i vostri tipi di banda, rivendicazioni, fazioni e città'))}">${L('Start from the Forged in the Dark template', 'Parti dal modello Forged in the Dark')}</button><button id="rImportOwn">${L('Import a package file', 'Importa un file del pacchetto')}</button></div>
      ${gone.length ? `<details><summary class="small">${L('Deleted (kept as backups)', 'Eliminate (tenute come copie)')}</summary><ul>${gone.map((g) => `<li>${esc(g.name)} <button data-undel="${g.key}">${L('Restore', 'Ripristina')}</button></li>`).join('')}</ul></details>` : ''}
      ${LIB ? '' : `<p class="warn">${L('This browser keeps no IndexedDB: export your rules to a file to keep them.', 'Questo browser non ha IndexedDB: esportate le regole in un file per conservarle.')}</p>`}
      <input type="file" id="fOwn" accept=".json,application/json" hidden>
    </section>
    <ul>${c.packages.map((p) => `<li><b>${esc(tr(p))}</b> ${esc(p.version)} · ${esc(p.license)} · ${p.original ? (getLang() === 'it' ? 'originale' : 'original') : p.kind === 'setting' ? 'SRD 5.2.1' : ''} ${p.origin === 'imported' ? `<i>(${getLang() === 'it' ? 'importato' : 'imported'})</i>` : ''}</li>`).join('')}</ul>
    <p class="small">${getLang() === 'it' ? 'Le regole sono pacchetti GlassBox: regole .gbx, eventi .bst, cataloghi e parametri TOML. Il formato è descritto in RULES-FORMAT.md.' : 'Rules are GlassBox packages: .gbx rules, .bst events, TOML catalogues and parameters. RULES-FORMAT.md describes the format.'}</p>
    <h3>${esc(t('importRules'))}</h3>
    <p class="small">${esc(t('importHint'))}</p>
    <div class="row"><button id="rFolder">${getLang() === 'it' ? 'Scegli una cartella' : 'Choose a folder'}</button><button id="rFiles">${getLang() === 'it' ? 'Scegli i file' : 'Choose files'}</button>${CUSTOM.length ? `<button id="rReset">${esc(t('resetRules'))}</button>` : ''}</div>
    <input type="file" id="fRulesDir" webkitdirectory multiple hidden><input type="file" id="fRules" multiple accept=".toml,.gbx,.bst,.json,.txt" hidden>
    <div id="rOut"></div>`, { wide: true });
  const body = $('modalBody');
  $('rNew').onclick = () => editRules(null, blankModel());
  $('rExample').onclick = async () => {
    try {
      const files = {};
      for (const f of ['package.toml', 'params.toml', 'book.toml', 'book.gbx']) files[f] = await readText(`rules/templates/example/${f}`);
      const m = fromPackage(files);
      m.meta.id = 'my-example-keep';
      editRules(null, m);
    } catch (e) { toast(e.message, 'bad'); }
  };
  $('rForged').onclick = async () => {
    try {
      const files = {};
      for (const f of ['package.toml', 'params.toml', 'book.toml', 'crew.toml', 'book.gbx']) files[f] = await readText(`rules/templates/forged/${f}`);
      editRules(null, fromPackage(files));
    } catch (e) { toast(e.message, 'bad'); }
  };
  $('rImportOwn').onclick = () => $('fOwn').click();
  $('fOwn').onchange = async (e) => { const f = e.target.files[0]; if (f) { await importOwnFile(f); openRules(); } };
  if ($('rRoomView')) $('rRoomView').onclick = () => { const p = CUSTOM.find((x) => x.room); try { editRules(null, fromPackage(p.files), { readOnly: true }); } catch (err) { toast(err.message, 'bad'); } };
  body.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = async () => { const e = await LIB.get(b.dataset.edit); if (!e.model) { toast(L('This package was not written with the editor: edit its files by hand.', 'Questo pacchetto non è stato scritto con l’editor: modificatene i file a mano.'), 'bad', 6000); return; } editRules(e.id, e.model); }; });
  body.querySelectorAll('[data-use]').forEach((b) => { b.onclick = async () => { const e = await LIB.get(b.dataset.use); chooseUse(e.packages, e.name); }; });
  body.querySelectorAll('[data-del]').forEach((b) => { b.onclick = async () => { if (!confirm(L('Delete these rules from this browser? A backup is kept.', 'Eliminare queste regole da questo browser? Ne resta una copia.'))) return; await LIB.remove(b.dataset.del); openRules(); }; });
  body.querySelectorAll('[data-undel]').forEach((b) => { b.onclick = async () => { await LIB.restore(Number(b.dataset.undel)); openRules(); }; });
  $('rFolder').onclick = () => $('fRulesDir').click();
  $('rFiles').onclick = () => $('fRules').click();
  if ($('rReset')) $('rReset').onclick = () => applyRules([]);
  for (const id of ['fRulesDir', 'fRules']) $(id).onchange = (e) => importRules([...e.target.files]);
}

/** Reads chosen files into packages: grouped by folder, or a bundle .json { packages: [{ dir, files }] }. */
async function importRules(files) {
  const out = $('rOut');
  try {
    const pkgs = new Map();
    for (const f of files) {
      const text = await f.text();
      if (f.name.endsWith('.json')) {
        const b = JSON.parse(text);
        for (const p of b.packages || [b]) pkgs.set(p.dir || 'bundle', { dir: p.dir || 'bundle', files: p.files });
        continue;
      }
      const path = f.webkitRelativePath || f.name;
      const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : 'imported';
      const p = pkgs.get(dir) || { dir, files: {} };
      p.files[path.slice(path.lastIndexOf('/') + 1)] = text;
      pkgs.set(dir, p);
    }
    const list = [...pkgs.values()].filter((p) => p.files['package.toml']);
    if (!list.length) throw new RulesError([getLang() === 'it' ? 'Nessun package.toml tra i file scelti.' : 'No package.toml among the chosen files.']);
    applyRules(list);
  } catch (e) {
    const errs = e instanceof RulesError ? e.errors : [e.message];
    out.innerHTML = `<div class="errors"><b>${esc(t('rulesErrors'))}</b><ul>${errs.map((x) => `<li><code>${esc(x)}</code></li>`).join('')}</ul></div>`;
  }
}

function applyRules(list) {
  const out = $('rOut') || { set innerHTML(h) { /* no dialog open */ } };
  let set;
  let c;
  try {
    set = makeSet(list);
    c = compileRules(set, state.settings);
    // The bastion's facilities and defenders must exist in the new rules.
    const missing = [...new Set([...Object.values(state.facilities).map((f) => f.type).filter((x) => !c.cat.facilities[x]), ...Object.values(state.defenders).map((d) => d.kind).filter((x) => !c.cat.defenders[x])])];
    if (missing.length) throw new RulesError([L(`This bastion has ${missing.join(', ')}, which these rules do not: found a new bastion with them instead.`, `Questo bastione ha ${missing.join(', ')}, che queste regole non hanno: fondate invece un nuovo bastione.`)]);
  } catch (e) {
    const errs = e instanceof RulesError ? e.errors : [e.message];
    out.innerHTML = `<div class="errors"><b>${esc(t('rulesErrors'))}</b><ul>${errs.map((x) => `<li><code>${esc(x)}</code></li>`).join('')}</ul></div>`;
    if (!$('rOut')) toast(errs[0], 'bad', 7000);
    return false;
  }
  CUSTOM = list.map((p) => ({ dir: p.dir, files: p.files }));
  SET = set;
  ctxCache.clear();
  if (!c.cat.presets.some((p) => p.id === state.settings.preset) && c.cat.presets[0]) state.settings.preset = c.cat.presets[0].id;
  state.rules = rulesRecord(compileRules(SET, state.settings));
  changed({});
  // In an online room the players get the new rules with a fresh copy of the bastion.
  if (party?.isDM) { party.extra = rulesExtra(); party.sendSnap('snap'); }
  const name = SET.packages.map((p) => p.man.name).join(' + ');
  out.innerHTML = `<p class="ok">${esc(t('rulesOk', { name }))}</p>`;
  if (list.length) tally('rules');
  return true;
}

/** The DM picked a package: a new bastion with it, or this one (if its facilities fit). */
function chooseUse(packages, name) {
  modal(`<h2>${esc(name)}</h2><p class="own-note">🔒 ${esc(NOTICE[getLang()] || NOTICE.en)}</p>
    <div class="saves"><button class="primary" id="uNew">${L('Found a new bastion with these rules', 'Fonda un nuovo bastione con queste regole')}</button><button id="uHere">${L('Use them for this bastion', 'Usale per questo bastione')}</button></div><div id="rOut"></div>
    <div class="row"><button id="uBack">${L('Back', 'Indietro')}</button></div>`);
  $('uNew').onclick = () => { closeModal(); welcomeWith(packages, name); };
  $('uHere').onclick = () => { if (applyRules(packages)) { closeModal(); toast(t('rulesOk', { name })); } };
  $('uBack').onclick = () => openRules();
}

/** The welcome dialog, with these rules already chosen. */
async function welcomeWith(packages, name) {
  if (LIB) await rememberPackage(packages[0], 'import').catch(() => {});
  await welcome();
  const sel = $('wRules');
  if (!sel) return;
  const lib = await LIB?.list() || [];
  const hit = lib.find((e) => e.hash === packageHash(packages[0]));
  if (hit) { sel.value = hit.id; $('wPresets').hidden = true; }
}

/** Opens the rules editor (on a library entry, or a new model). */
function editRules(libId, model, { readOnly = false } = {}) {
  closeModal();
  openEditor({
    library: readOnly ? null : LIB,
    shipped: SHIPPED,
    schema: SCHEMA,
    state: () => state,
    isDM: () => isDM() && !(party && !party.isDM),
    toast,
    download,
    onLang: (l) => { store.set('openbastion.lang', l); thumbCache.clear(); render(); },
    afterTrial: () => { if (state) syncViews({ animate: false }); },
    useRules: (packages, { newBastion: fresh, name }) => {
      if (fresh) { welcomeWith(packages, name); return true; }
      return applyRules(packages);
    },
    importInto: async (file, ed) => {
      const id = await importOwnFile(file);
      if (!id) return;
      const e = await LIB.get(id);
      if (e?.model) { ed.libId = e.id; ed.model = e.model; ed.check(); ed.render(); }
    },
    onClose: () => { render(); },
  }, { id: libId, model, readOnly });
}

/** Reads a package file into the library; returns the entry's id. */
async function importOwnFile(file) {
  try {
    const { packages, model } = readRulesFile(JSON.parse(await file.text()));
    makeSet(packages);
    const pkg = packages[0];
    if (!LIB) { toast(L('No IndexedDB here: the package can be used, not kept.', 'Niente IndexedDB qui: il pacchetto si può usare, non conservare.'), 'bad'); return null; }
    const id = `lib-${Date.now().toString(36)}`;
    const name = model?.meta.name || packageId(pkg);
    await LIB.put({ id, name, model, packages: [{ dir: pkg.dir, files: pkg.files }], hash: packageHash(pkg), origin: 'import' }, 'import');
    toast(L(`Imported: ${name}`, `Importato: ${name}`));
    return id;
  } catch (e) {
    toast(e.errors ? e.errors.slice(0, 3).join(' · ') : e.message, 'bad', 8000);
    return null;
  }
}

function openLocation() {
  const l = state.location;
  modal(`<h2>${esc(t('location'))}</h2>
    <p class="small">${getLang() === 'it' ? 'Il bastione è un luogo GlassBox: può stare in un mondo più grande (un mondo OpenFantasyMap, un luogo di Lilienstern) con cui scambia pericolo, domanda, popolazione e fama attraverso le sue porte. Senza un mondo collegato usa i dintorni incorporati.' : 'The bastion is a GlassBox place: it can stand in a bigger world (an OpenFantasyMap world, a Lilienstern place) and trade danger, demand, people and renown with it through its ports. With no world attached it uses its built-in surroundings.'}</p>
    <label>${getLang() === 'it' ? 'Mondo' : 'World'} <input id="lWorld" value="${esc(l.world)}" placeholder="ofm:planetos"></label>
    <label>${getLang() === 'it' ? 'Luogo' : 'Place'} <input id="lPlace" value="${esc(l.place)}" placeholder="Westwatch-by-the-Bridge"></label>
    <label>${getLang() === 'it' ? 'Longitudine, latitudine' : 'Longitude, latitude'} <input id="lLonLat" value="${l.lon ?? ''}${l.lon != null ? ', ' : ''}${l.lat ?? ''}" placeholder="-117.68, 76.36"></label>
    <div class="row"><button class="primary" id="lOk" ${isDM() ? '' : 'disabled'}>${esc(t('ok'))}</button><button id="lCancel">${esc(t('cancel'))}</button></div>`);
  $('lCancel').onclick = closeModal;
  $('lOk').onclick = () => {
    const [lon, lat] = $('lLonLat').value.split(',').map((x) => (x.trim() ? Number(x) : null));
    act({ op: 'location', world: $('lWorld').value, place: $('lPlace').value, lon: Number.isFinite(lon) ? lon : null, lat: Number.isFinite(lat) ? lat : null });
    closeModal();
  };
}

function openHelp(anchor = null) {
  const it = getLang() === 'it';
  if (anchor) setTimeout(() => document.getElementById(anchor)?.scrollIntoView({ block: 'start' }), 30);
  modal(`<h2>${esc(t('help'))}</h2><div class="help">
    <p class="lead">${esc(t('welcome1'))}</p>
    <h3>${it ? 'Il ciclo' : 'The loop'}</h3>
    <ol><li>${esc(t('phase1Text'))}</li><li>${esc(t('phase2Text'))}</li><li>${esc(t('phase3Text'))}</li><li>${esc(t('phase4Text'))}</li><li>${esc(t('phase5Text'))}</li></ol>
    <h3>${it ? 'Strutture e ordini' : 'Facilities and orders'}</h3>
    <p>${it ? 'Ogni struttura è un’unità GlassBox: ogni giorno prende risorse e ne dà. Lavora solo se ha salariati e un ordine; alcune hanno bisogno della terra giusta intorno (campi per una fattoria, bosco per una segheria): la scheda della struttura dice se c’è. Per ampliarla costruisci di più: un’altra casella o stanza accanto.' : 'Each facility is a GlassBox unit: every day it takes resources in and gives some out. It works only with hirelings and an order; some need the right land round them (fields for a farm, woods for a lumber camp): its card says whether it is there. To enlarge it, build more: another tile or room next to it.'}</p>
    <h3>${it ? 'Tempo, eventi e attacchi' : 'Time, events and attacks'}</h3>
    <p>${it ? 'Il Master fa passare i giorni (scheda Tempo). Ogni turno (10 giorni, modificabile) arriva forse un evento: visitatori, occasioni, guai, incursioni, presagi. Un attacco è una somma trasparente: minaccia dei predoni contro la difesa, con un d6 di sorte; tutto finisce nel registro.' : 'The Dungeon Master lets days pass (Time tab). Every turn (10 days, or as set) an event may come: visitors, opportunities, trouble, raids, omens. An attack is a plain sum: the raiders\' threat against the defence, with a d6 of fortune; all of it goes in the log.'}</p>
    ${helpBuilding()}
    <h3 id="helpBook">${it ? 'Porta il tuo manuale: le regole del vostro gruppo' : 'Bring your own book: your group’s own rules'}</h3>
    <p>${it ? 'Se il vostro gruppo possiede un manuale con regole per il bastione, potete giocare con quelle: menu › Regole › Le vostre regole › Crea nuove. L’editor ha un passo per ogni parte: manuale e impostazioni (anche la durata del turno: 7 giorni o i 10 di OpenBastion), categorie, dimensioni, la tabella dei livelli, i tipi di ordine, i beni, le strutture (una scheda ciascuna: categoria, livello, dimensione, salariati, ordini con i loro esiti, note e pagina), le tabelle degli eventi e la regola degli attacchi. Il “?” di ogni passo spiega i campi. I problemi compaiono mentre scrivete; “Prova” gioca qualche turno su un bastione di prova.' : 'If your group owns a book with bastion rules, you can play with those: menu › Rules › Your own rules › Create new. The editor has a step for each part: book and settings (the turn length too: 7 days, or OpenBastion’s 10), categories, sizes, the level table, order kinds, goods, facilities (one form each: category, level, size, hirelings, orders with their outcomes, notes and page), event tables and the attack rule. Each step’s “?” explains its fields. Problems show as you type; “Try it” plays a few turns on a test bastion.'}</p>
    <p>${it ? 'Privacy: ciò che inserite è del vostro gruppo, dal vostro manuale, per uso privato. Resta in questo browser (con copie di sicurezza automatiche); il file del pacchetto si condivide solo nel gruppo, e non va pubblicato. In una stanza online le regole del Master vanno ai giocatori di quella stanza, in sola lettura. Un salvataggio ricorda le sue regole: se mancano, il gioco le chiede invece di usarne altre.' : 'Privacy: what you type is your group’s own, from your own book, for private use. It stays in this browser (with automatic backups); the package file is shared only within the group, and must not be published. In an online room the DM’s rules go to that room’s players, read only. A save remembers its rules: if they are missing, the game asks for them instead of using others.'}</p>
    <h3>${it ? 'Comandi' : 'Controls'}</h3>
    <p>${it ? 'Trascina per spostare la vista, tasto destro o due dita per ruotarla, rotella o pizzico per lo zoom. Tocca una casella o stanza per aprirla. R ruota il pezzo, V cambia vista, C centra, Esc chiude.' : 'Drag to move the view, right drag or two fingers to turn it, wheel or pinch to zoom. Tap a tile or room to open it. R turns the piece, V switches views, C centres, Esc closes.'}</p>
    <div class="install-slot" data-note="${it ? 'Si gioca anche offline' : 'Plays offline too'}"></div>
  </div>`, { wide: true });
}

function openAbout() {
  const c = ctx();
  const it = getLang() === 'it';
  modal(`<h2>${esc(t('about'))}</h2><div class="help">
    <p>${it ? 'OpenBastion unisce la sabbiera di OpenDorf (sopra) e quella di OpenDelve (sotto) in un solo bastione, governato da regole GlassBox.' : 'OpenBastion joins OpenDorf\'s sandbox (above) and OpenDelve\'s (below) into one bastion, run by GlassBox rules.'}</p>
    <p><b>${esc(t('rulesNote'))}</b></p>
    <h3>${esc(t('attribution'))}</h3>${c.attribution.map((a) => `<p class="attr">${esc(a)}</p>`).join('')}
    <h3>${it ? 'Crediti' : 'Credits'}</h3>
    <ul>
      <li>${it ? 'Codice' : 'Code'}: GPL-3.0-or-later, Marco Montanari. ${it ? 'Parti copiate da' : 'Parts copied from'} OpenDorf, OpenDelve, OpenStrata (GlassBox), Lilienstern (${it ? 'stanze in tempo reale' : 'realtime rooms'}).</li>
      <li>${it ? 'Modelli 3D' : '3D models'}: KayKit Medieval Hexagon Pack, KayKit Dungeon Pack, KayKit Resource Bits (Kay Lousberg, CC0); Kenney Modular Dungeon, Modular Cave, Mini Dungeon, Graveyard, Nature, Hexagon, Pirate, Survival, Train and Tower Defense kits (CC0); Quaternius Ultimate Modular Ruins (CC0).</li>
      <li>${it ? 'Un solo edificio: la lettura e scrittura delle piante di <a href="https://watabou.itch.io/dwellings" target="_blank" rel="noopener">Dwellings</a> di watabou (Procgen Arcana) e gli arredi per uso vengono da OpenInn; arredi KayKit Dungeon Pack (anche EXTRA) e RPG Tools Bits (Kay Lousberg, CC0).' : 'One building: reading and writing the plans of watabou’s <a href="https://watabou.itch.io/dwellings" target="_blank" rel="noopener">Dwellings</a> (Procgen Arcana), and furnishing by use, come from OpenInn; furniture from the KayKit Dungeon Pack (EXTRA too) and RPG Tools Bits (Kay Lousberg, CC0).'}</li>
      <li>three.js (MIT), openachievements (MIT/Apache-2.0), Cinzel and Fredoka (OFL).</li>
    </ul></div>`, { wide: true });
}

// ---------------------------------------------------------------------------------------------
// Printing

function printSheet() {
  const images = {};
  if (isBuilding() && bview) { bview.sync(state, ctx()); images.building = bview.snapshot(); }
  $('print').innerHTML = sheetHTML(state, ctx(), { images });
  $('print').setAttribute('aria-hidden', 'false');
  tally('print');
  setTimeout(() => { window.print(); }, 150);
}
window.addEventListener('afterprint', () => { $('print').setAttribute('aria-hidden', 'true'); });

// ---------------------------------------------------------------------------------------------
// Online

function token() {
  let tk = store.get('openbastion.token');
  if (!tk) { tk = randomToken(); store.set('openbastion.token', tk); }
  return tk;
}

async function startParty(role, code, character) {
  const rt = new Realtime(SERVER, { game: 'openbastion', token: token(), name: role === 'dm' ? 'DM' : (state.characters.find((c) => c.id === character)?.name || 'Player'), keep: 20000, cap: 12 });
  let w;
  try { w = await rt.join(code || ''); } catch (e) {
    toast(e.code === 'net' ? t('cannotReach') : `${e.code || ''} ${e.message}`, 'bad', 7000);
    return;
  }
  party = new Party({
    rt, role, character, name: rt.name,
    getState: () => state,
    load: (s, x) => {
      // The DM's rules come with the bastion: a group's own package is the room's, read-only here.
      try {
        const rules = x?.rules?.packages || [];
        const set = makeSet(rules.map((p) => ({ ...p, room: true })));
        CUSTOM = rules.map((p) => ({ dir: p.dir, files: p.files, room: true }));
        SET = set;
        ctxCache.clear();
      } catch (e) { toast(e.errors ? e.errors[0] : e.message, 'bad', 8000); return; }
      forget(); state = s; lastTurns = state.log.length; enterSite(); syncViews({ animate: false }); frameView();
    },
    ctxFor,
    extra: role === 'dm' ? rulesExtra() : null,
    approve: () => !!ctx().toggles.approve,
    onChange: (x) => { save(); syncViews(); if (x.snap) { lastTurns = state.log.length; } refreshSpots(); render(); },
    onNotice: (n) => {
      if (n.t === 'resync') toast(getLang() === 'it' ? 'Risincronizzazione col Master…' : 'Catching up with the DM…');
      if (n.t === 'waiting') toast(t('held'));
      if (n.t === 'held' || n.t === 'seat' || n.t === 'offer') render();
      if (n.t === 'synced') {
        toast(getLang() === 'it' ? 'Sincronizzato' : 'In step with the DM');
        if (!party.isDM && !party.character) pickCharacter();
      }
    },
  });
  room = { code: w.room, rt };
  ui.me = role === 'dm' ? DM : character || 'watch';
  if (role === 'dm') await party.open(); else if (character) party.hello();
  tally('online');
  ui.tab = 'party';
  render();
}
const openRoom = () => startParty('dm', '');
function joinRoom(code, character = null) {
  const c = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!c) return;
  startParty('player', c, character || null);
}

/** A player who joined a room says which character of the DM's bastion they play. */
function pickCharacter() {
  const chars = state.characters;
  modal(`<h2>${esc(t('playAs'))}</h2>
    <p>${getLang() === 'it' ? `Sei nella stanza del bastione ${esc(state.name)}. Chi interpreti? Darai ordini alle strutture del tuo personaggio; il Master fa passare il tempo.` : `You are in the room of ${esc(state.name)}. Who do you play? You will order your character's facilities; the Dungeon Master lets time pass.`}</p>
    <div class="saves">${chars.map((x) => `<button data-play="${x.id}"><b>${esc(x.name)}</b> ${x.player ? `<small>(${esc(x.player)})</small>` : ''}</button>`).join('') || `<p class="small">${getLang() === 'it' ? 'Il Master non ha ancora aggiunto personaggi: chiediglielo (scheda Gruppo).' : 'The DM has not added any characters yet: ask them to (Party tab).'}</p>`}</div>
    <p class="small">${getLang() === 'it' ? 'Chiudi per guardare soltanto.' : 'Close to just watch.'}</p>`);
  $('modalBody').querySelectorAll('[data-play]').forEach((b) => { b.onclick = () => { party.character = b.dataset.play; ui.me = b.dataset.play; party.hello(); closeModal(); render(); }; });
}
function leaveRoom() {
  try { room?.rt.leave(); } catch { /* gone */ }
  party?.close();
  party = null;
  room = null;
  ui.me = DM;
  render();
}

// ---------------------------------------------------------------------------------------------
// Tabula: the bastion at a table (js/tabula.js). The party's log lives on a Lilienstern server;
// the bastion is a holding of the party, the replay of the log, the same in every OpenBastion at
// the table. An additional mode: the online rooms above work as before.

const TABULA_SERVER = 'https://lilienstern.fantasymaps.org';
const signIn = createSignIn({ clientId: params.get('oidc_client') || CLIENT_ID, callbackUrl: new URL('oidc-callback.html', location.href).href });
let tab = null;
let tabModel = null;
const tabUi = { notes: [], invite: null, busy: false };
const tabulaShown = () => store.get('openbastion.tabula.show') !== 'off';
const tabSwitch = (k) => store.get(`openbastion.tabula.${k}`) !== 'off';
const tabServer = () => params.get('tabula') || store.get('openbastion.tabula.server') || TABULA_SERVER;
const sheetKey = (pid) => `openbastion.tabula.sheet.${pid}`;

/** A table's system model: dnd-5.2 (a bastion), or blades (a crew's lair, the Crew and Lair rules). */
async function tabulaModel(id = TABULA_MODEL) {
  tabModel ||= {};
  tabModel[id] ||= JSON.parse(await readText(`vendor/tabula/models/${id}/model.json`));
  return tabModel[id];
}

/** Joins table `pid` on server `url` with the signed-in user's token. */
async function startTabula({ url = tabServer(), pid }) {
  if (!signIn.token) throw new Error(L('Sign in first', 'Prima accedi'));
  const http = new LiliensternHTTP({ url, token: () => signIn.token });
  const me = await http.raw('GET', '/me');
  if (me.status !== 200) throw new Error(me.body?.why || `${me.status}`);
  const party = await http.raw('GET', `/parties/${encodeURIComponent(pid)}`);
  if (party.status !== 200) throw new Error(party.body?.why || `${party.status}`);
  if (!TABULA_MODELS.includes(party.body.model)) throw new Error(L(`This table plays ${party.body.model}: a bastion is a holding of a fifth-edition (dnd-5.2) table, a crew's lair of a Blades in the Dark (blades) one`, `Questo tavolo gioca a ${party.body.model}: un bastione è un possedimento di un tavolo di quinta edizione (dnd-5.2), un covo di uno di Blades in the Dark (blades)`));
  const model = await tabulaModel(party.body.model);
  const user = me.body.user;
  const keys = await deviceKeys(store, user);
  let sheets = null;
  try { const k = JSON.parse(store.get(sheetKey(pid)) || 'null'); if (k) sheets = { [k.cid]: { format: k.format, rev: k.rev, data: k.data } }; } catch { /* none kept */ }
  if (room) leaveRoom();
  stopTabula();
  const b = new TabulaBastion({
    table: { url, token: () => signIn.token, pid, model, packages: {}, keys, sheets, peerToken: token(), name: user, onLog: (e) => console.warn(e) },
    model, ctxFor,
    onState: (s) => { forget(); state = s; lastTurns = state.log.length; enterSite(); syncViews({ animate: false }); frameView(); save(); render(); },
    onChange: (x) => changed(x),
    onNotice: tabulaNotice,
    opts: { autoAccept: () => !(state && ctx().toggles.approve), autoPatches: () => tabSwitch('patches'), reports: () => tabSwitch('reports') },
  });
  tab = b;
  try { await b.connect(); } catch (err) { tab = null; throw err; }
  store.set('openbastion.tabula.server', url);
  store.set('openbastion.tabula.last', pid);
  ui.me = b.isMaster ? DM : (b.character?.id || 'watch');
  ui.tab = 'party';
  tally('online');
  refreshNotes();
  render();
  return b;
}

function stopTabula() {
  if (!tab) return;
  tab.close();
  tab = null;
  tabUi.invite = null;
  tabUi.notes = [];
  ui.me = DM;
  render();
}

function tabulaNotice(n) {
  if (!tab?.live) return;
  if (n.t === 'report' && !n.ok) toast(L('This bastion differs from the master\'s report: the rules may differ', 'Questo bastione non corrisponde al rapporto del Master: forse le regole sono diverse'), 'bad', 7000);
  if (n.t === 'rules') toast(L('The master\'s bastion runs other rules than yours', 'Il bastione del Master usa regole diverse dalle tue'), 'bad', 7000);
  if (n.t === 'refused' && tab.isMaster) toast(n.why, 'bad');
  if (n.t === 'error') toast(n.message, 'bad', 6000);
  if (n.t === 'handout') refreshNotes();
  if (ui.tab === 'party') render();
}

async function refreshNotes() {
  if (!tab) return;
  try { tabUi.notes = await tab.readHandouts(); } catch { /* later */ }
  if (ui.tab === 'party') render();
}

/** (Master) Whom a good from the stocks goes to: a character at the table. */
function pickRecipient(item) {
  const seats = tab.st.seats.filter((s) => s.character);
  modal(`<h2>${L('Send it to…', 'Mandalo a…')}</h2>
    <p class="small">${L('It leaves the stocks for the character, and reaches their sheet when their player\'s device holds it.', 'Esce dalle scorte verso il personaggio e arriva sulla sua scheda quando il dispositivo del giocatore la tiene.')}</p>
    <div class="saves">${seats.map((s) => `<button data-to="${esc(s.character.id)}"><b>${esc(s.character.name || s.character.id)}</b> <small>(${esc(s.user)})</small></button>`).join('') || `<p class="small">${L('Nobody sits at the table yet.', 'Al tavolo non siede ancora nessuno.')}</p>`}</div>
    <div class="row"><button id="tPickCancel">${esc(t('cancel'))}</button></div>`);
  $('tPickCancel').onclick = closeModal;
  $('modalBody').querySelectorAll('[data-to]').forEach((x) => { x.onclick = () => { closeModal(); act({ op: 'take', item, qty: 1, to: x.dataset.to }); }; });
}

function panelTabula() {
  if (!tab) {
    if (!tabulaShown()) return '';
    return `<h3>Tabula</h3><p class="small">${L('Bring the bastion to your group\'s Tabula table: the master\'s time runs its turns, players order their facilities from their own devices, and goods reach the characters\' sheets.', 'Porta il bastione al tavolo Tabula del gruppo: il tempo del Master ne fa girare i turni, i giocatori danno ordini dai loro dispositivi e le merci arrivano sulle schede dei personaggi.')}</p>
      <div class="advance"><button id="bTabula">${L('Connect to a Tabula table', 'Collegati a un tavolo Tabula')}</button></div>`;
  }
  const st = tab.st;
  const now = st.calendar?.now || { t: {} };
  const you = tab.isMaster ? L('you are the master', 'sei il Master') : tab.character ? L(`you play ${tab.character.name || tab.character.id} (seat ${tab.seat})`, `giochi ${tab.character.name || tab.character.id} (posto ${tab.seat})`) : L('you watch', 'guardi');
  const seats = st.seats.map((s) => `<div class="char"><b>${esc(s.character?.name || s.character?.id || '—')}</b> <small>${esc(s.user)} · ${esc(s.seat)}</small></div>`).join('') || '<p class="small">—</p>';
  const proj = tab.projection();
  const sheet = tab.role === 'player' ? `<h4>${L('Your character\'s sheet', 'La scheda del tuo personaggio')}</h4>
    ${proj ? `<p class="small tab-sheet"><b>${esc(proj.name)}</b>${proj.currencies ? ` · ${esc(Object.entries(proj.currencies).filter(([, v]) => v).map(([k, v]) => `${v} ${k}`).join(', '))}` : ''}</p>
      <div class="list tab-inv">${(proj.inventory || []).map((i) => `<div class="stock">${esc(i.name)} <b>×${num(i.qty)}</b></div>`).join('')}</div>` : `<p class="small">${L('Load your character\'s sheet (a Foundry or Roll20 export) and what the bastion sends you is written on it.', 'Carica la scheda del tuo personaggio (un export di Foundry o Roll20) e ciò che il bastione ti manda vi viene scritto.')}</p>`}
    <div class="advance"><label class="file">${L('Load a sheet', 'Carica una scheda')} <input type="file" id="fTabSheet" accept=".json,application/json"></label></div>` : '';
  const held = tab.isMaster ? tab.held() : [];
  const master = tab.isMaster ? `
    ${tab.holding ? '' : `<div class="advance"><button class="primary" id="bTabAttach">${L('Bring a new bastion to this table', 'Porta un nuovo bastione a questo tavolo')}</button></div><p class="small">${L('It starts with this bastion\'s preset and switches, and the table\'s characters.', 'Parte con la preimpostazione e gli interruttori di questo bastione, e i personaggi del tavolo.')}</p>`}
    <div class="advance"><button id="bTabInvite">${L('Invite a player', 'Invita un giocatore')}</button></div>
    ${tabUi.invite ? `<p class="small">${L('Give this code to the player (it works once):', 'Dai questo codice al giocatore (vale una volta):')} <code id="tabInviteCode">${esc(tabUi.invite)}</code> <button id="bTabCopy">${L('Copy', 'Copia')}</button></p>` : ''}
    ${held.length ? `<h4>${esc(t('held'))}</h4>${held.map((h) => `<div class="held"><span>${esc(st.seats.find((x) => x.seat === h.from.seat)?.character?.name || h.from.user)}: ${esc(h.body.order.op)} ${esc(h.body.order.type || h.body.order.order || '')}</span><button data-tabheld="${esc(h.id)}" data-yes="1">${esc(t('approve'))}</button><button data-tabheld="${esc(h.id)}" data-yes="">${esc(t('refuse'))}</button></div>`).join('')}` : ''}
    <h4>${L('A sealed note', 'Un biglietto sigillato')}</h4>
    <div class="advance"><select id="tNoteSeat">${st.seats.map((s) => `<option value="${esc(s.seat)}">${esc(s.character?.name || s.seat)}</option>`).join('')}</select><input id="tNoteTitle" maxlength="200" placeholder="${L('Title', 'Titolo')}"></div>
    <textarea id="tNoteText" rows="2" maxlength="4000" placeholder="${L('Only that player (and you) can read it', 'Solo quel giocatore (e tu) può leggerlo')}"></textarea>
    <div class="advance"><button id="bTabNote" ${st.seats.length ? '' : 'disabled'}>${L('Seal and send', 'Sigilla e manda')}</button></div>
    <label class="toggle"><input type="checkbox" data-tabsw="patches" ${tabSwitch('patches') ? 'checked' : ''}><span><b>${L('Accept the sheet patches after my transfers', 'Accetta le modifiche alle schede dopo i miei trasferimenti')}</b></span></label>
    <label class="toggle"><input type="checkbox" data-tabsw="reports" ${tabSwitch('reports') ? 'checked' : ''}><span><b>${L('Report the bastion after each advance', 'Fai rapporto del bastione dopo ogni avanzamento')}</b></span></label>
    <p class="small">${L('Players\' orders are accepted at once unless the bastion\'s "approve" switch is on (Settings).', 'Gli ordini dei giocatori sono accettati subito, a meno che l\'interruttore "approva" del bastione sia acceso (Impostazioni).')}</p>` : '';
  const notes = tabUi.notes.length ? `<h4>${L('Handouts', 'Documenti')}</h4>${tabUi.notes.map((n) => `<div class="tab-note"><b>${esc(n.title)}</b>${n.sealed ? ' 🔒' : ''}<br>${n.text !== undefined ? `<span>${esc(n.text)}</span>` : `<small>${L('sealed for someone else', 'sigillato per qualcun altro')}</small>`}</div>`).join('')}` : '';
  return `<h3>Tabula: ${esc(st.party.name || tab.table.pid)}</h3>
    <div class="online"><p class="small"><b>${esc(you)}</b> · ${L('table time', 'tempo del tavolo')}: ${esc(Object.entries(now.t || {}).map(([k, v]) => `${k} ${v}`).join(', ') || '—')}${now.phase ? ` (${esc(now.phase)})` : ''} · ${L('log', 'registro')} ${st.rev}${tab.table.offline ? ` · ${L('offline', 'non in linea')}` : ''}</p>
    ${tab.holding ? '' : tab.isMaster ? '' : `<p class="small">${L('The master has not brought a bastion to this table yet.', 'Il Master non ha ancora portato un bastione a questo tavolo.')}</p>`}
    <h4>${L('At the table', 'Al tavolo')}</h4><div class="chars">${seats}</div>
    ${master}${sheet}${notes}
    <div class="advance"><button id="bTabLeave">${L('Leave the table', 'Lascia il tavolo')}</button></div></div>`;
}

function wireTabula(p) {
  if ($('bTabula')) $('bTabula').onclick = openTabula;
  if (!tab) return;
  if ($('bTabLeave')) $('bTabLeave').onclick = () => { stopTabula(); toast(L('You left the table: the bastion stays in your saves', 'Hai lasciato il tavolo: il bastione resta nei tuoi salvataggi')); };
  if ($('bTabAttach')) $('bTabAttach').onclick = async () => {
    try {
      const fresh = createBastion(ctx(), { seed: String(Math.floor(Math.random() * 1e9)), name: state.name, preset: state.settings.preset, toggles: state.settings.toggles, params: state.settings.params, turnDays: state.settings.turnDays, ...(state.site === 'building' ? { site: 'building', style: state.plan?.style } : {}) });
      await tab.attach(fresh, ctx());
    } catch (err) { toast(err.message, 'bad', 6000); }
  };
  if ($('bTabInvite')) $('bTabInvite').onclick = async () => {
    try { tabUi.invite = (await tabulaInvite({ url: tab.table.http.url, token: () => signIn.token, pid: tab.table.pid })).invite; render(); } catch (err) { toast(err.message, 'bad'); }
  };
  if ($('bTabCopy')) $('bTabCopy').onclick = () => copy(tabUi.invite);
  p.querySelectorAll('[data-tabheld]').forEach((b) => { b.onclick = () => tab.decide(b.dataset.tabheld, !!b.dataset.yes).catch((err) => toast(err.message, 'bad')); });
  p.querySelectorAll('[data-tabsw]').forEach((x) => { x.onchange = () => store.set(`openbastion.tabula.${x.dataset.tabsw}`, x.checked ? 'on' : 'off'); });
  if ($('bTabNote')) $('bTabNote').onclick = async () => {
    const text = $('tNoteText').value.trim();
    if (!text) return;
    try { await tab.sealNote($('tNoteSeat').value, $('tNoteTitle').value.trim() || L('A note', 'Un biglietto'), text); toast(L('Sealed and sent', 'Sigillato e mandato')); refreshNotes(); } catch (err) { toast(err.message, 'bad', 6000); }
  };
  if ($('fTabSheet')) $('fTabSheet').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try { await loadSheet(JSON.parse(await f.text())); } catch (err) { toast(err.message, 'bad', 6000); }
  };
}

/** A player's own character sheet, kept on this device: the table is told its format, and the log is folded again with it. */
async function loadSheet(data) {
  const model = await tabulaModel();
  const fmt = detectFormat(model, data);
  if (!fmt) throw new Error(L('Not a sheet OpenBastion can read (a Foundry dnd5e actor or a Roll20 5th Edition character)', 'Non è una scheda che OpenBastion sa leggere (un attore Foundry dnd5e o un personaggio Roll20 di quinta edizione)'));
  const c = tab.character;
  const http = new LiliensternHTTP({ url: tab.table.http.url, token: () => signIn.token });
  const r = await http.raw('PUT', `/parties/${tab.table.pid}/seats/${tab.seat}`, { character: { id: c.id, format: fmt.id, rev: c.rev || 0, name: String(data.name || c.name || c.id).slice(0, 300) } });
  if (r.status !== 200) throw new Error(r.body?.why || `${r.status}`);
  const rev = r.body.entry.body.seats.find((x) => x.seat === tab.seat).character.rev;
  store.set(sheetKey(tab.table.pid), JSON.stringify({ cid: c.id, format: fmt.id, rev, data }));
  const pid = tab.table.pid;
  await startTabula({ url: tab.table.http.url, pid });
  toast(L('The sheet is loaded', 'Scheda caricata'));
}

/** Menu › Party › Connect to a Tabula table. */
function openTabula() {
  const tok = signIn.token;
  const who = tok ? describeToken(tok) : null;
  const err = (m) => { const el = $('tErr'); if (el) { el.textContent = m; el.hidden = !m; } };
  const busy = async (fn) => {
    if (tabUi.busy) return;
    tabUi.busy = true;
    err('');
    try { await fn(); } catch (e) { err(e.message || String(e)); } finally { tabUi.busy = false; }
  };
  modal(`<h2>${L('A Tabula table', 'Un tavolo Tabula')}</h2>
    <p class="small">${L('Tabula is a shared table for your group\'s apps: one log of the party, kept on a Lilienstern server. Here the bastion becomes a holding of the party: the master\'s time runs its turns, players order their own facilities, goods go to the characters.', 'Tabula è un tavolo condiviso per le app del gruppo: un registro del gruppo, tenuto su un server Lilienstern. Qui il bastione diventa un possedimento del gruppo: il tempo del Master ne fa girare i turni, i giocatori danno ordini alle loro strutture, le merci vanno ai personaggi.')}</p>
    ${tab ? `<p><b>${L('Connected to', 'Collegato a')} ${esc(tab.st.party.name || tab.table.pid)}</b></p><div class="row"><button id="tLeave">${L('Leave the table', 'Lascia il tavolo')}</button><button id="tClose">${esc(t('cancel'))}</button></div>` : `
    <label>${L('Server', 'Server')} <input id="tServer" value="${esc(tabServer())}" spellcheck="false"></label>
    <fieldset><legend>${L('Who you are', 'Chi sei')}</legend>
      <p class="small" id="tWho">${who ? `${L('Signed in as', 'Accesso come')} <b>${esc(who.user)}</b>${who.unsigned ? ` <span class="warn">(${L('an unsigned test token', 'un token di prova non firmato')})</span>` : ''}` : L('Not signed in.', 'Non hai fatto l\'accesso.')}</p>
      <div class="advance"><button id="tSignIn" ${signIn.configured ? '' : 'disabled'}>${L('Sign in with fantasymaps.org', 'Accedi con fantasymaps.org')}</button>${who ? `<button id="tSignOut">${L('Sign out', 'Esci')}</button>` : ''}</div>
      ${signIn.configured ? '' : `<p class="small">${L('Sign-in is not set up for this page yet: paste a token from your group\'s identity provider.', 'L\'accesso non è ancora configurato per questa pagina: incolla un token del fornitore di identità del gruppo.')}</p>`}
      <details ${signIn.configured ? '' : 'open'}><summary>${L('Paste a token', 'Incolla un token')}</summary>
        <textarea id="tToken" rows="2" spellcheck="false" placeholder="eyJ…"></textarea>
        <div class="advance"><button id="tUseToken">${L('Use this token', 'Usa questo token')}</button></div></details>
    </fieldset>
    <fieldset ${who ? '' : 'disabled'}><legend>${L('The table', 'Il tavolo')}</legend>
      <div class="advance"><input id="tName" maxlength="120" placeholder="${L('A new table\'s name', 'Nome di un nuovo tavolo')}"><button id="tCreate">${L('Create a table (you are its master)', 'Crea un tavolo (ne sei il Master)')}</button></div>
      <div class="advance"><input id="tPid" maxlength="64" placeholder="${L('A table you sit at (its id)', 'Un tavolo a cui siedi (il suo id)')}" value="${esc(store.get('openbastion.tabula.last') || '')}" spellcheck="false"><button id="tOpen">${L('Open it', 'Aprilo')}</button></div>
      <div class="advance"><input id="tInvite" maxlength="140" placeholder="${L('An invitation code', 'Un codice d\'invito')}" spellcheck="false"><input id="tChar" maxlength="60" placeholder="${L('Your character\'s name', 'Nome del tuo personaggio')}"></div>
      <div class="advance"><label class="file">${L('Its sheet (optional)', 'La sua scheda (facoltativa)')} <input type="file" id="tSheet" accept=".json,application/json"></label><button id="tJoin">${L('Take the seat', 'Prendi il posto')}</button></div>
    </fieldset>
    <p class="warn" id="tErr" hidden></p>
    <label class="toggle"><input type="checkbox" id="tShow" ${tabulaShown() ? 'checked' : ''}><span><b>${L('Show Tabula in the Party tab', 'Mostra Tabula nella scheda Gruppo')}</b></span></label>
    <div class="row"><button id="tClose">${esc(t('cancel'))}</button></div>`}`);
  $('tClose').onclick = closeModal;
  if (tab) { $('tLeave').onclick = () => { closeModal(); stopTabula(); }; return; }
  const url = () => $('tServer').value.trim().replace(/\/+$/, '') || TABULA_SERVER;
  $('tShow').onchange = (e) => { store.set('openbastion.tabula.show', e.target.checked ? 'on' : 'off'); render(); };
  $('tSignIn').onclick = () => busy(async () => { await signIn.signIn(); openTabula(); });
  if ($('tSignOut')) $('tSignOut').onclick = () => { signIn.signOut(); openTabula(); };
  $('tUseToken').onclick = () => {
    const v = $('tToken').value.trim();
    const d = describeToken(v);
    if (!d || !d.user) { err(L('That is not a token', 'Questo non è un token')); return; }
    if (!d.valid) { err(L('That token has expired', 'Quel token è scaduto')); return; }
    signIn.token = v;
    openTabula();
  };
  const join = (pid) => startTabula({ url: url(), pid }).then(() => { closeModal(); toast(L('At the table', 'Al tavolo')); });
  $('tCreate').onclick = () => busy(async () => {
    const name = $('tName').value.trim() || state.name;
    // A crew's lair (the Crew and Lair rules) sits at a Blades in the Dark table; a bastion at a fifth-edition one.
    const p = await tabulaCreate({ url: url(), token: () => signIn.token, name, ...(ctx().crew ? { model: 'blades', ruleset: 'bitd' } : { model: TABULA_MODEL, ruleset: 'dnd5e' }) });
    await join(p.id);
  });
  $('tOpen').onclick = () => busy(async () => { const pid = $('tPid').value.trim(); if (pid) await join(pid); });
  $('tJoin').onclick = () => busy(async () => {
    const code = $('tInvite').value.trim();
    if (!code.includes('~')) throw new Error(L('An invitation code looks like table~secret', 'Un codice d\'invito ha la forma tavolo~segreto'));
    const pid = code.split('~')[0];
    let data = null;
    let format = 'openbastion:character';
    const f = $('tSheet').files[0];
    if (f) {
      data = JSON.parse(await f.text());
      const fmt = detectFormat(await tabulaModel(), data);
      if (!fmt) throw new Error(L('Not a sheet OpenBastion can read', 'Non è una scheda che OpenBastion sa leggere'));
      format = fmt.id;
    }
    const name = ($('tChar').value.trim() || data?.name || L('My character', 'Il mio personaggio')).slice(0, 60);
    const cid = `c-${Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => (b % 36).toString(36)).join('')}`;
    await tabulaSeat({ url: url(), token: () => signIn.token, invite: code, character: { id: cid, format, rev: 0, name } });
    if (data) store.set(sheetKey(pid), JSON.stringify({ cid, format, rev: 0, data }));
    await join(pid);
  });
}

// ---------------------------------------------------------------------------------------------
// Achievements

function tally(what) {
  const oa = window.openachievements;
  if (!oa || !state) return;
  try {
    const facs = Object.values(state.facilities).filter((f) => f.status === 'ready');
    oa.set('facilities_built', facs.length - 1);
    oa.set('turns_passed', state.turn);
    oa.set('best_renown', Math.floor(state.stores['Bastion.Renown'] || 0));
    oa.set('pieces_dug', state.below.moves.length);
    const fights = state.log.flatMap((e) => e.lines).filter((l) => l.t === 'attack' && l.ratio >= 1).length;
    oa.set('attacks_repelled', fights);
    if (facs.some((f) => f.type === 'vault')) oa.unlock('VAULT');
    if (facs.some((f) => f.type === 'hall' && f.order === 'feast')) oa.unlock('FEAST');
    if (facs.some((f) => f.type === 'walls')) oa.unlock('WALLS');
    if (what === 'print') oa.unlock('SHEET');
    if (what === 'online') oa.unlock('TOGETHER');
    if (what === 'rules') oa.unlock('HOUSE_RULES');
    if (what === 'found') oa.unlock('FOUNDED');
  } catch { /* achievements are a nicety */ }
}


// ---------------------------------------------------------------------------------------------
// One building: the blueprint editor (a 2D canvas), the 3D building, the room card

let editor = null;
let bview = null;
const isBuilding = () => state?.site === 'building';
const siteWanted = () => (params.get('site') === 'building' ? 'building' : 'countryside');
const fitWord = (x) => ({ refuse: L('refuse', 'rifiuta'), warn: L('warn only', 'solo avviso'), off: L('do not check', 'non controllare') }[x || 'refuse'] || x);
const KIND_WORDS = () => ({ room: L('Room', 'Stanza'), tower: L('Tower', 'Torre'), yard: L('Yard', 'Cortile') });
const STYLE_NAMES = () => ({ stone: L('Stone keep', 'Mastio di pietra'), timber: L('Timber hall', 'Sala di legno'), dwarven: L('Dwarven hold', 'Rocca nanica'), elven: L('Elven spire', 'Guglia elfica'), desert: L('Desert fort', 'Forte del deserto') });

// ---- Export to Foundry: one storey as a Foundry VTT scene (js/foundry.js). Can be switched off
// (FOUNDRY_EXPORT in js/foundry.js, or ?foundry=off).
const foundryOn = () => FOUNDRY_EXPORT && params.get('foundry') !== 'off';

async function openFoundry(storey = null) {
  const storeys = exportableStoreys(state.plan);
  if (!storeys.length) { toast(L('Draw a room first.', 'Disegna prima una stanza.'), 'bad'); return; }
  const s = storey ?? (storeys.includes(0) ? 0 : storeys[0]);
  let scene;
  try {
    scene = toFoundryScene(state, {
      storey: s, ctx: ctx(), furnishing: bview?.furnishing, nameOf: (r) => roomName(r),
      storeyName: (n) => storeyName(n, getLang()), title: state.name, link: location.origin + location.pathname + '?site=building',
    });
  } catch (err) { toast(err.message, 'bad'); return; }
  const n = sceneSummary(scene);
  modal(`<h2>${L('Export to Foundry', 'Esporta per Foundry')}</h2>
    <p>${L('Play a storey of the building on a virtual tabletop: walls, doors, windows and lamplight come with it, a square is 5 feet.', 'Gioca un piano dell’edificio su un tavolo virtuale: muri, porte, finestre e lumi vengono con lui, un quadretto è 5 piedi.')}</p>
    <div class="lang">${L('Storey', 'Piano')}: ${storeys.map((k) => `<button data-storey="${k}" class="${k === s ? 'on' : ''}">${esc(storeyName(k, getLang()))}</button>`).join('')}</div>
    <p class="hint">${esc(`${n.size} ${L('squares', 'quadretti')} · ${n.walls} ${L('walls', 'muri')} · ${n.doors} ${L('doors', 'porte')} · ${n.lights} ${L('lights', 'luci')}`)}</p>
    <div class="menu">
      <button id="fdFile">${L('Download the scene file (with the 3D view from above)', 'Scarica il file della scena (con la vista 3D dall’alto)')}</button>
      <button id="fdCode">${L('Copy the scene code', 'Copia il codice della scena')}</button>
    </div>
    <textarea id="fdText" class="scene-code" rows="3" readonly aria-label="${L('Scene code', 'Codice della scena')}">…</textarea>
    <p class="hint">${L('In Foundry VTT, with the <b>FantasyMaps Map Canvas</b> module (2.1 or later): Create Scene → <i>From one of our games</i>, then drop the file or paste the code. The file carries the storey as the 3D view draws it; the code is shorter and gets a drawn plan.', 'In Foundry VTT, con il modulo <b>FantasyMaps Map Canvas</b> (2.1 o successivo): Crea scena → <i>Da uno dei nostri giochi</i>, poi trascina il file o incolla il codice. Il file porta il piano come lo disegna la vista 3D; il codice è più corto e ha una pianta disegnata.')}</p>`);
  for (const b of document.querySelectorAll('[data-storey]')) b.onclick = () => openFoundry(Number(b.dataset.storey));
  const code = await sceneCode(scene);
  if ($('fdText')) $('fdText').value = code;
  $('fdCode').onclick = () => copy(code);
  $('fdFile').onclick = async () => {
    $('fdFile').disabled = true;
    let picture = null;
    try {
      const [x0, y0] = scene.origin;
      picture = await bview?.snapshotTopDown(state, ctx(), s, x0, y0, scene.size[0], scene.size[1], 100);
    } catch (err) { console.warn('top-down picture', err); }
    download(sceneFileName(scene), sceneFile(scene, picture));
    if ($('fdFile')) $('fdFile').disabled = false;
  };
}

/** A room's name: its own, else its facility's, else "Room 3". */
function roomName(r) {
  if (r.name) return r.name;
  const f = facilityAt(state, BP.roomKey(r.id));
  return f ? facName(ctx(), f.type) : BP.roomLabel(r, KIND_WORDS());
}
function roomWhereText(f) {
  const r = roomOf(state, f.at[0]);
  return r ? `${r.name ? `${r.name}, ` : ''}${storeyName(r.s, getLang()).toLowerCase()} · ${BP.areaOfRoom(r)} ${L('sq', 'q.')}` : '';
}

function editorWords() {
  return {
    sq: L('squares', 'quadretti'), total: L('in all', 'in tutto'), scale: L('20 ft (4 squares)', '20 piedi (4 quadretti)'),
    dragToDraw: L('Drag across the grid to draw it (one square is 5 feet).', 'Trascina sulla griglia per disegnarla (un quadretto è 5 piedi).'),
    problems: {
      overlap: L('It overlaps {room}.', 'Si sovrappone a {room}.'), float: L('Nothing below to stand on: draw upper rooms over walled rooms of the storey below.', 'Niente sotto su cui poggiare: disegna le stanze di sopra su stanze murate del piano sotto.'),
      small: L('Too small: at least {n} squares.', 'Troppo piccola: almeno {n} quadretti.'), apart: L('Its parts must touch.', 'Le sue parti devono toccarsi.'), grid: L('It goes off the plan.', 'Esce dalla pianta.'),
      yardUp: L('A yard is open ground: draw it on the ground floor.', 'Un cortile è all’aperto: disegnalo al pianterreno.'), carries: L('A room above rests on it.', 'Una stanza sopra poggia su questa.'),
      noSel: L('Select a room first, then draw the part to add.', 'Seleziona prima una stanza, poi disegna la parte da aggiungere.'), other: L('Not there.', 'Non lì.'),
    },
    openings: {
      inside: L('That is inside a room: tap on a wall.', 'Quello è dentro una stanza: tocca un muro.'), nowall: L('There is no wall there.', 'Lì non c’è un muro.'),
      outdoorUp: L('A door out is on the ground floor; up here, a window.', 'Una porta verso fuori va al pianterreno; quassù, una finestra.'), outside: L('An arch joins two rooms.', 'Un arco unisce due stanze.'),
      cellarWindow: L('No windows below ground.', 'Niente finestre sottoterra.'), yardWindow: L('A window goes in a room’s wall.', 'Una finestra va nel muro di una stanza.'),
      innerWindow: L('A window looks outside or onto a yard.', 'Una finestra guarda fuori o su un cortile.'), gateUp: L('A gate is on the ground floor.', 'Un portone va al pianterreno.'), gateInside: L('A gate leads outside: tap an outer wall.', 'Un portone porta fuori: tocca un muro esterno.'),
    },
    stairs: { noRoomAbove: L('Stairs lead up into a room: draw one on the storey above first.', 'Le scale salgono in una stanza: disegnane prima una al piano di sopra.'), noRoomBelow: L('Stairs start in a walled room.', 'Le scale partono da una stanza murata.'), storey: L('No storey above.', 'Nessun piano sopra.') },
  };
}

/** Creates the editor and the 3D view the first time a one-building bastion is shown. */
function ensureSite() {
  if (!editor) {
    editor = new PlanEditor($('cPlan'), {
      getState: () => state,
      onCommand: (cmd) => planAct(cmd),
      onSelect: (id) => { ui.card = id ? BP.roomKey(id) : null; renderCard(); renderPanel(); },
      onHint: (text, bad) => { ui.site.hint = text; ui.site.bad = !!bad; const h = $('planHint'); if (h) { h.textContent = text; h.classList.toggle('bad', !!bad); } },
      words: editorWords(),
      label: (r, f) => [roomName(r), f ? `${BP.areaOfRoom(r)} ${L('sq', 'q.')} · ${t(`status_${f.status}`, { n: f.left })}`.replace(/ · $/, '') : `${BP.areaOfRoom(r)} ${L('sq', 'q.')}${!r.built ? ` · ${L('plan', 'pianta')}` : ''}`],
      insets: () => ({ top: $('stores').getBoundingClientRect().bottom, bottom: $('dock').getBoundingClientRect().height }),
    });
  }
  if (!bview) {
    bview = new BuildingView($('cBuilding'));
    bview.onFrame = () => updateLabels();
    const ready = bview.load();
    bview.start();
    ready.then(() => { if (isBuilding()) { syncViews(); if (ui.view === 'house') bview.frame(state.plan); } });
    bview.setInsets = (top, bottom) => { bview.shiftGoal = (top - bottom) / 2; };
    views.building = bview;
    if (views.insets) { bview.setInsets(views.insets.top, views.insets.bottom); bview.shift = bview.shiftGoal; bview.applyShift(); }
  }
}

/** Shows a one-building bastion (or the two countryside views) after a bastion is opened. */
function enterSite() {
  if (isBuilding()) {
    ensureSite();
    editor.words = editorWords();
    editor.sel = null;
    editor.storey = 0;
    ui.site.storey = 0;
    ui.view = '';
    showSite('plan');
    setTimeout(() => editor.fit(), 0);
    return;
  }
  for (const id of ['cPlan', 'cBuilding']) $(id).hidden = true;
  $('siteBar').hidden = true;
  ui.view = 'above';
  views.active = 'above';
  views.show('above');
  framed.above = true; framed.below = false;
}

function showSite(which) {
  ensureSite();
  const was = ui.view;
  ui.view = which;
  $('cAbove').hidden = true; $('cBelow').hidden = true;
  $('cPlan').hidden = which !== 'plan';
  $('cBuilding').hidden = which !== 'house';
  views.active = which === 'house' ? 'building' : 'plan';
  if (which === 'house') {
    bview.resize();
    bview.setOptions({ storey: ui.site.cut, night: ui.site.night, furniture: ui.site.furniture });
    bview.sync(state, ctx());
    if (was !== 'house') bview.frame(state.plan);
  } else { editor.resize(); editor.redraw(); }
  render();
}

function syncViews(opts = {}) {
  if (isBuilding()) {
    if (bview) bview.sync(state, ctx());
    if (editor) editor.redraw();
    return;
  }
  views.sync(state, ctx(), opts);
}
function frameView() {
  if (isBuilding()) { if (ui.view === 'plan') editor?.fit(); else bview?.frame(state.plan); return; }
  views.frame(state, ctx());
}

function setSiteOpt(o) {
  Object.assign(ui.site, o);
  if (bview) { bview.setOptions({ storey: ui.site.cut, night: ui.site.night, furniture: ui.site.furniture }); bview.sync(state, ctx()); }
  if (o.cut !== undefined && bview) bview.frame(state.plan);
  render();
}

/** The storeys to choose from: the cellar, the ground and every floor drawn, and one more up. */
function storeyChoices() {
  const have = [...new Set(Object.values(state.plan.rooms).map((r) => r.s))];
  const top = Math.min(3, Math.max(0, ...have) + 1);
  return BP.STOREYS.filter((s) => s >= -1 && s <= top);
}

function renderSiteBar() {
  const bar = $('siteBar');
  bar.hidden = false;
  const cur = ui.view === 'plan' ? String(ui.site.storey) : String(ui.site.cut);
  const short = (s) => ({ '-1': L('Cellar', 'Cantina'), 0: L('Ground', 'Terra'), 1: L('1st', '1°'), 2: L('2nd', '2°'), 3: L('3rd', '3°') }[s]);
  const opts = ui.view === 'plan' ? storeyChoices().map((s) => [String(s), short(s)]) : [['all', L('Whole', 'Intero')], ...storeyChoices().filter((s) => Object.values(state.plan.rooms).some((r) => r.s === s)).map((s) => [String(s), short(s)])];
  bar.innerHTML = `<span class="sb-lbl">${ui.view === 'plan' ? L('Storey', 'Piano') : L('Look inside', 'Guarda dentro')}</span>${opts.map(([v, l]) => `<button data-sbar="${v}" class="${cur === v ? 'on' : ''}" aria-pressed="${cur === v}">${esc(l)}</button>`).join('')}`;
  bar.querySelectorAll('[data-sbar]').forEach((b) => {
    b.onclick = () => {
      if (ui.view === 'plan') { ui.site.storey = Number(b.dataset.sbar); editor.setStorey(ui.site.storey); ui.card = null; render(); } else setSiteOpt({ cut: b.dataset.sbar === 'all' ? 'all' : Number(b.dataset.sbar) });
    };
  });
}

const TOOLS = () => [
  ['select', '☝', L('Select', 'Seleziona'), L('Tap a room to open it; drag it to move it; drag its handles to resize it.', 'Tocca una stanza per aprirla; trascinala per spostarla; trascina le maniglie per ridimensionarla.')],
  ['room', '▭', L('Room', 'Stanza'), L('Drag across the grid to draw a room.', 'Trascina sulla griglia per disegnare una stanza.')],
  ['add', '⊞', L('Add a part', 'Aggiungi parte'), L('Select a room, then drag a rectangle touching it: an L-shape.', 'Seleziona una stanza, poi trascina un rettangolo che la tocca: una L.')],
  ['tower', '♜', L('Tower', 'Torre'), L('Drag to draw a tower (2×2 or more); stack towers storey on storey.', 'Trascina per disegnare una torre (almeno 2×2); impila torri piano su piano.')],
  ['yard', '▒', L('Yard', 'Cortile'), L('Drag to draw an open yard on the ground: walls rise where it meets the outside.', 'Trascina per disegnare un cortile al pianterreno: le mura sorgono dove dà sull’esterno.')],
  ['door', '🚪', L('Door', 'Porta'), L('Tap a wall between two rooms, or an outer wall on the ground floor.', 'Tocca un muro tra due stanze, o un muro esterno al pianterreno.')],
  ['window', '⊟', L('Window', 'Finestra'), L('Tap an outer wall.', 'Tocca un muro esterno.')],
  ['arch', '⌒', L('Arch', 'Arco'), L('Tap a wall between two rooms: an opening with no door.', 'Tocca un muro tra due stanze: un’apertura senza porta.')],
  ['gate', '⛩', L('Gate', 'Portone'), L('Tap a yard’s outer wall: the way in.', 'Tocca il muro esterno di un cortile: l’ingresso.')],
  ['stairs', '⇅', L('Stairs', 'Scale'), L('Tap a square of a room with a room drawn above it: stairs up.', 'Tocca un quadretto di una stanza con una stanza disegnata sopra: scale in su.')],
  ['erase', '⌫', L('Erase', 'Cancella'), L('Tap a door, window, stairs or a room to take it away.', 'Tocca una porta, finestra, scale o una stanza per toglierla.')],
];

function panelPlan() {
  const tools = TOOLS();
  const cur = tools.find((x) => x[0] === ui.site.tool) || tools[0];
  const hint = ui.site.hint || cur[3];
  return `<div class="plan-head"><span class="small">${esc(L(`Blueprint · ${storeyName(ui.site.storey, 'en')} · 1 square = 5 ft`, `Pianta · ${storeyName(ui.site.storey, 'it')} · 1 quadretto = 5 piedi`))}</span>
      <span><button class="mini" id="bPlanUndo" ${ui.site.undo.length ? '' : 'disabled'} title="${esc(L('Undo (Ctrl+Z)', 'Annulla (Ctrl+Z)'))}">↶ ${esc(L('Undo', 'Annulla'))}</button>
      <button class="mini" id="bPlanHelp" aria-label="${esc(L('How the plan works', 'Come funziona la pianta'))}">?</button></span></div>
    <div class="tools" role="toolbar">${tools.map(([id, ic, name]) => `<button class="tool ${ui.site.tool === id ? 'on' : ''}" data-tool="${id}" aria-pressed="${ui.site.tool === id}" title="${esc(name)}"><span class="ti">${ic}</span><span>${esc(name)}</span></button>`).join('')}</div>
    <p class="hint plan-hint ${ui.site.bad ? 'bad' : ''}" id="planHint">${esc(hint)}</p>
    <p class="small">${esc(L('Drawing is planning: it is free. A room is built when you give it a use (tap it), or as a plain room.', 'Disegnare è progettare: è gratis. Una stanza si costruisce quando le dai un uso (toccala), o come stanza semplice.'))}</p>`;
}

function panelHouse() {
  const names = STYLE_NAMES();
  const dm = isDM();
  return `<div class="plan-head"><span class="small">${esc(L('The building, as the plan and the bastion’s state make it', 'L’edificio, come lo fanno la pianta e lo stato del bastione'))}</span><button class="mini" id="bPlanHelp">?</button></div>
    <h4>${esc(L('Style', 'Stile'))}</h4>
    <div class="seg styles">${Object.entries(names).map(([id, n]) => `<button data-style3d="${id}" class="${state.plan.style === id ? 'on' : ''}" ${dm ? '' : 'disabled'}>${esc(n)}</button>`).join('')}</div>
    ${dm ? '' : `<p class="small">${esc(L('The DM chooses the building’s style; a room’s card can give its wing another.', 'Il Master sceglie lo stile dell’edificio; la scheda di una stanza può darne un altro alla sua ala.'))}</p>`}
    <div class="seg"><button id="bNight" class="${ui.site.night ? 'on' : ''}" aria-pressed="${ui.site.night}">☾ ${esc(L('Night', 'Notte'))}</button><button id="bFurn" class="${ui.site.furniture ? 'on' : ''}" aria-pressed="${ui.site.furniture}">🪑 ${esc(L('Furniture', 'Arredi'))}</button></div>
    <p class="small">${esc(L('“Look inside” (top right) cuts the building open at a storey. Drag to move, right drag or two fingers to turn, wheel or pinch to zoom; tap a room to open it.', '“Guarda dentro” (in alto a destra) apre l’edificio a un piano. Trascina per spostare, tasto destro o due dita per ruotare, rotella o pizzico per lo zoom; tocca una stanza per aprirla.'))}</p>`;
}

function wireSitePanel(p) {
  p.querySelectorAll('[data-tool]').forEach((b) => { b.onclick = () => { ui.site.tool = b.dataset.tool; ui.site.hint = ''; ui.site.bad = false; editor.setTool(ui.site.tool); renderPanel(); }; });
  if ($('bPlanUndo')) $('bPlanUndo').onclick = () => planUndo();
  if ($('bPlanHelp')) $('bPlanHelp').onclick = () => openHelp('helpSite');
  p.querySelectorAll('[data-style3d]').forEach((b) => { b.onclick = () => planAct({ op: 'plan', do: 'style', style: b.dataset.style3d }); });
  if ($('bNight')) $('bNight').onclick = () => setSiteOpt({ night: !ui.site.night });
  if ($('bFurn')) $('bFurn').onclick = () => setSiteOpt({ furniture: !ui.site.furniture });
}

/**
 * A change to the plan: applied (or sent to the room), with what undoes it remembered. A room
 * with a facility grows by enlarging it, with its cost shown first.
 */
async function planAct(cmd) {
  if (!state.plan) return false;
  const plan = state.plan;
  let undo = null;
  if (cmd.do === 'room') undo = { find: { s: cmd.s, rects: JSON.stringify(cmd.rects) } };
  else if (cmd.do === 'shape') {
    const r = plan.rooms[cmd.id];
    const f = r && facilityAt(state, BP.roomKey(r.id));
    if (f) { confirmEnlarge(f, cmd.rects); return false; }
    if (r?.built) {
      const n = BP.rectCells(cmd.rects).filter(([x, y]) => !BP.cellsOf(r).some(([a, b]) => a === x && b === y)).length;
      const cost = roomCost(ctx(), r.kind, n);
      if (n && cost && !confirm(L(`This room is built: its ${n} new squares cost ${num(cost)} gp. Go on?`, `Questa stanza è costruita: i suoi ${n} quadretti nuovi costano ${num(cost)} mo. Procedere?`))) return false;
    }
    undo = r ? { op: 'plan', do: 'shape', id: r.id, rects: r.rects } : null;
  } else if (cmd.do === 'remove') {
    const r = plan.rooms[cmd.id];
    if (!r) return false;
    if (facilityAt(state, BP.roomKey(r.id))) { toast(L('A facility stands in it: demolish it first (open it).', 'Vi sorge una struttura: demoliscila prima (aprila).'), 'bad'); return false; }
    if (r.built && !confirm(L(`Take “${roomName(r)}” off the plan? It is built; nothing is paid back.`, `Togliere “${roomName(r)}” dalla pianta? È costruita; non si rimborsa nulla.`))) return false;
    undo = { op: 'plan', do: 'room', s: r.s, kind: r.kind, rects: r.rects, name: r.name };
  } else if (cmd.do === 'open') {
    const e = BP.edgeOf(cmd.x, cmd.y, cmd.d);
    const cur = plan.open.find((o) => o.s === cmd.s && o.x === e.x && o.y === e.y && o.d === e.d);
    undo = { op: 'plan', do: 'open', s: cmd.s, x: e.x, y: e.y, d: e.d, t: cur ? cur.t : null };
  } else if (cmd.do === 'stairs') undo = { op: 'plan', do: 'stairs', s: cmd.s, x: cmd.x, y: cmd.y, on: !cmd.on };
  else if (cmd.do === 'style' && !cmd.id) undo = { op: 'plan', do: 'style', style: plan.style };
  else if (cmd.do === 'style') undo = { op: 'plan', do: 'style', id: cmd.id, style: plan.rooms[cmd.id]?.style || null };
  else if (cmd.do === 'name') undo = { op: 'plan', do: 'name', id: cmd.id, name: plan.rooms[cmd.id]?.name || '' };
  const ok = await act(cmd);
  if (ok && undo) { ui.site.undo.push(undo); if (ui.site.undo.length > 60) ui.site.undo.shift(); }
  if (ok && cmd.do === 'room' && !party) {
    const id = state.plan.next - 1;
    editor.sel = id;
    ui.card = BP.roomKey(id);
    ui.site.hint = L('Drawn. Tap “Give it a use” on its card, or draw the next one.', 'Disegnata. Tocca “Dalle un uso” sulla sua scheda, o disegna la prossima.');
    ui.site.bad = false;
    render();
  }
  if (ok && cmd.do === 'remove') { ui.card = null; editor.sel = null; render(); }
  return ok;
}

async function planUndo() {
  const u = ui.site.undo.pop();
  if (!u) return;
  let cmd = u;
  if (u.find) {
    const r = BP.roomList(state.plan).filter((q) => q.s === u.find.s && JSON.stringify(q.rects) === u.find.rects).pop();
    if (!r) { render(); return; }
    cmd = { op: 'plan', do: 'remove', id: r.id };
    if (facilityAt(state, BP.roomKey(r.id))) { toast(L('A facility stands in it now: that cannot be undone here.', 'Ora vi sorge una struttura: non si può annullare qui.'), 'bad'); render(); return; }
  }
  const ok = await act(cmd);
  if (ok) { if (ui.card && !roomOf(state, ui.card)) ui.card = null; render(); }
}

/** Shows the cost of enlarging a facility's room to a new shape, and does it if asked. */
function confirmEnlarge(f, rects) {
  const trial = structuredClone(state);
  let lines;
  try { lines = apply(trial, ctx(), { op: 'enlarge', fid: f.id, rects, by: me() }).lines; } catch (e) { toast(e instanceof CommandError ? explain(e) : String(e.message || e), 'bad', 5000); return; }
  const spent = Object.entries(state.stores).map(([k, v]) => [k, v - (trial.stores[k] || 0)]).filter(([, v]) => v > 1e-9);
  const l = lines.find((x) => x.t === 'enlarge') || {};
  const n = BP.rectCells(rects).length;
  modal(`<h2>${esc(L('Enlarge', 'Amplia'))}: ${esc(facName(ctx(), f.type))}</h2>
    <p>${esc(L(`Its room grows to ${n} squares.`, `La sua stanza cresce a ${n} quadretti.`))}${l.size ? ` ${esc(L(`It becomes ${sizeName(ctx(), l.size)}.`, `Diventa ${sizeName(ctx(), l.size)}.`))}` : ''}</p>
    <p><b>${esc(L('Cost', 'Costo'))}:</b> ${esc(spent.map(([k, v]) => `${num(v)} ${k === 'Coin' ? t('gp') : resName(ctx(), k).toLowerCase()}`).join(', ') || L('nothing', 'nulla'))} · ${esc(t('days', { n: l.days || 0 }))}</p>
    <div class="row"><button class="primary" id="eGo">${esc(L('Enlarge it', 'Amplia'))}</button><button id="eNo">${esc(t('cancel'))}</button></div>`);
  $('eNo').onclick = closeModal;
  $('eGo').onclick = async () => { closeModal(); if (await act({ op: 'enlarge', fid: f.id, rects })) toast(L('Enlarging: scaffolding goes up.', 'Si amplia: sale l’impalcatura.')); };
}

/** Enlarging from a facility's card: to the plan, the room selected, the way to grow it said. */
function enlargeOnPlan(f) {
  const r = roomOf(state, f.at[0]);
  if (!r) return;
  showSite('plan');
  ui.site.storey = r.s;
  editor.setStorey(r.s);
  editor.select(r.id);
  ui.site.tool = 'select';
  editor.setTool('select');
  ui.card = null;
  ui.site.hint = L('Drag an edge of the room outward, or “Add a part”: the cost shows before anything is built.', 'Trascina un lato della stanza verso l’esterno, o “Aggiungi parte”: il costo appare prima di costruire.');
  ui.site.bad = false;
  ui.tab = 'build';
  render();
  toast(ui.site.hint, '', 5000);
}

function openRoomCard(key) {
  const r = roomOf(state, key);
  if (!r) return;
  ui.card = key;
  if (ui.view === 'plan') { ui.site.storey = r.s; editor.setStorey(r.s); editor.select(r.id); } else if (bview) {
    const p = bview.roomPoint(r);
    bview.camGoal = { target: p.clone().setY(r.s * 2.4), dist: Math.min(bview.cam.dist, 18) };
  }
  render();
}

/** A room's card: what it is, its size, a use for it (with the size check), or its facility. */
function roomCard(room, f) {
  const c = ctx();
  const n = BP.areaOfRoom(room);
  const b = BP.boundsOf(BP.cellsOf(room));
  const kinds = KIND_WORDS();
  const status = room.grow ? L('growing', 'in ampliamento') : room.left ? L(`being built: ${room.left} days`, `in costruzione: ${room.left} giorni`) : room.built || f ? L('built', 'costruita') : L('on the plan only', 'solo sulla pianta');
  const facts = `<p class="fac-sub"><b>${esc(kinds[room.kind])}</b> · ${b.x1 - b.x0}×${b.y1 - b.y0}${room.rects.length > 1 ? ` (${room.rects.length} ${L('parts', 'parti')})` : ''} · <b>${n} ${esc(L('squares', 'quadretti'))}</b> (${n * 25} ${esc(L('sq ft', 'piedi²'))}) · ${esc(status)}</p>`;
  const mine = isDM() || !f || !f.owner || f.owner === ui.me;
  const styleSel = `<label class="owner">${esc(L('Style of this wing', 'Stile di quest’ala'))} <select data-roomstyle="${room.id}" ${mine ? '' : 'disabled'}><option value="">${esc(L('As the building', 'Come l’edificio'))} (${esc(STYLE_NAMES()[state.plan.style])})</option>${Object.entries(STYLE_NAMES()).map(([id, nm]) => `<option value="${id}" ${room.style === id ? 'selected' : ''}>${esc(nm)}</option>`).join('')}</select></label>`;
  const nameRow = `<div class="advance"><input id="iRoomName" maxlength="40" value="${esc(room.name || '')}" placeholder="${esc(L('Name this room', 'Dai un nome alla stanza'))}"><button data-roomname="${room.id}">${esc(L('Rename', 'Rinomina'))}</button></div>`;
  if (f) {
    const d = facDef(c, f);
    const z = c.sys ? sizeOf(c, f) : null;
    const fit = roomFit(state, c, d, room, z?.id || null);
    const fitLine = fitMode(state, c) === 'off' ? '' : `<p class="need ${fit.short ? 'low' : 'ok'}">${esc(fit.short ? L(`Too small: the ${tr(d)} needs ${fit.need} squares, this room has ${fit.have}.`, `Troppo piccola: ${tr(d)} richiede ${fit.need} quadretti, questa stanza ne ha ${fit.have}.`) : L(`Fits: needs ${fit.need} squares, has ${fit.have}.`, `Ci sta: richiede ${fit.need} quadretti, ne ha ${fit.have}.`))}</p>`;
    return `${facts}${fitLine}${c.sys ? bookFacilityCard(f) : facilityCard(f)}<details class="room-more"><summary>${esc(L('The room', 'La stanza'))}</summary>${nameRow}${styleSel}</details>`;
  }
  // No facility yet: what it could be.
  const dm = isDM();
  const owner = c.sys ? (dm ? ui.buildFor || null : ui.me) : (dm ? null : ui.me);
  const opts = Object.values(c.cat.facilities).filter((d) => !d.start);
  const rows = opts.map((d) => {
    const rooms = BP.roomsFor(d, c.sys);
    if (!BP.roomTakes(rooms, room)) return null;
    const ok = canBuild(state, c, d.id, BP.roomKey(room.id), owner);
    const fit = roomFit(state, c, d, room);
    return { d, ok, fit };
  }).filter(Boolean).filter((x) => x.ok.ok || ['fit', 'requires', 'unique', 'level', 'count', 'claim'].includes(x.ok.why));
  rows.sort((a, b) => (a.ok.ok ? 0 : 1) - (b.ok.ok ? 0 : 1) || (a.fit.short ? 1 : 0) - (b.fit.short ? 1 : 0));
  const shell = room.built ? 0 : n;
  const list = rows.map(({ d, ok, fit }) => {
    const cost = { ...d.build };
    if (shell) cost.Coin = (cost.Coin || 0) + roomCost(c, room.kind, shell);
    const costText = Object.entries(cost).filter(([k, v]) => k !== 'days' && v).map(([k, v]) => `${num(v)} ${k === 'Coin' ? (c.crew ? L('coin', 'monete') : t('gp')) : resName(c, k).toLowerCase()}`).join(', ') || L('free', 'gratis');
    const days = Math.max(c.toggles.buildtime ? d.build.days || 0 : 0, shell ? roomDays(c, room.kind, shell) : 0);
    const claimWhy = ok.why === 'claim' ? L(`Needs the claim “${tr(c.crew?.claims.find((x) => x.id === ok.claim))}”: seize it on a score.`, `Richiede la rivendicazione “${tr(c.crew?.claims.find((x) => x.id === ok.claim))}”: prendetela con un colpo.`) : '';
    const short = c.toggles.costs ? Object.entries(cost).filter(([k, v]) => k !== 'days' && (state.stores[k] || 0) + 1e-9 < v).map(([k]) => resName(c, k)) : [];
    const fitText = fitMode(state, c) === 'off' ? '' : fit.short ? L(`needs ${fit.need} squares, this room has ${fit.have}`, `richiede ${fit.need} quadretti, questa stanza ne ha ${fit.have}`) : L(`needs ${fit.need} squares ✓`, `richiede ${fit.need} quadretti ✓`);
    const why = ok.ok ? (fit.short ? L('Allowed with a warning: the DM lets small rooms pass.', 'Permesso con un avviso: il Master lascia passare le stanze piccole.') : '') : claimWhy || ok.why === 'fit' ? L(`Too small: ${fitText}. Make the room bigger (Select, then drag its edges).`, `Troppo piccola: ${fitText}. Ingrandisci la stanza (Seleziona, poi trascina i lati).`) : ok.why === 'level' ? L(`Needs level ${ok.need}.`, `Richiede il livello ${ok.need}.`) : ok.why === 'count' ? L(`At level ${ok.level} a character may have ${ok.may} of these.`, `Al livello ${ok.level} un personaggio può averne ${ok.may}.`) : t(`why_${ok.why}`, { what: ok.requires ? facName(c, ok.requires) : '' });
    return `<div class="build-opt ${ok.ok ? '' : 'no'}"><div><b>${esc(tr(d))}</b> <small>${esc(costText)}${days || !c.crew ? ` · ${esc(t('days', { n: days }))}` : ''}</small>
      ${fitText ? `<p class="fitline ${fit.short ? 'low' : 'ok'}">${esc(fitText)}</p>` : ''}${tr(d, 'text') ? `<p>${esc(tr(d, 'text'))}</p>` : ''}${why ? `<p class="why">${esc(why)}</p>` : ''}${ok.ok && short.length ? `<p class="why">${esc(t('notEnough', { what: short.join(', ') }))}</p>` : ''}</div>
      ${ok.ok ? `<button class="primary" data-build="${d.id}" ${short.length ? 'disabled' : ''}>${esc(L('Give it this use', 'Dalle quest’uso'))}</button>` : ''}</div>`;
  }).join('');
  const forWho = c.sys && dm && state.characters.length ? `<label class="owner">${L('Build for', 'Costruisci per')} <select id="sBuildFor"><option value="">${esc(t('nobody'))}</option>${state.characters.map((x) => `<option value="${x.id}" ${ui.buildFor === x.id ? 'selected' : ''}>${esc(x.name)} (${L('level', 'livello')} ${levelOf(state, c, x.id)})</option>`).join('')}</select></label>` : '';
  const others = opts.filter((d) => !BP.roomTakes(BP.roomsFor(d, c.sys), room) && BP.roomsFor(d, c.sys).length).length;
  const raise = !room.built ? `<button data-raise="${room.id}">${esc(L('Build as a plain room', 'Costruisci come stanza semplice'))} <small>${esc(`${num(roomCost(c, room.kind, n))} ${t('gp')} · ${t('days', { n: roomDays(c, room.kind, n) })}`)}</small></button>` : '';
  return `${facts}<h4>${esc(L('Give it a use', 'Dalle un uso'))}</h4>${forWho}
    ${list ? `<div class="build-list">${list}</div>` : `<p>${esc(L('Nothing your rules have fits this room.', 'Nulla delle vostre regole va in questa stanza.'))}</p>`}
    ${others ? `<p class="small">${esc(L(`${others} more need another kind of room: a tower, a yard or a cellar.`, `Altre ${others} richiedono un altro tipo di stanza: una torre, un cortile o una cantina.`))}</p>` : ''}
    <div class="card-actions">${raise}<button class="danger" data-unplan="${room.id}">${esc(L('Take it off the plan', 'Togli dalla pianta'))}</button></div>
    <details class="room-more"><summary>${esc(L('The room', 'La stanza'))}</summary>${nameRow}${styleSel}</details>`;
}

function wireRoomCard(el) {
  el.querySelectorAll('[data-raise]').forEach((b) => { b.onclick = () => act({ op: 'raise', rid: Number(b.dataset.raise) }); });
  el.querySelectorAll('[data-unplan]').forEach((b) => { b.onclick = () => planAct({ op: 'plan', do: 'remove', id: Number(b.dataset.unplan) }); });
  el.querySelectorAll('[data-roomname]').forEach((b) => { b.onclick = () => planAct({ op: 'plan', do: 'name', id: Number(b.dataset.roomname), name: $('iRoomName').value.trim() }); });
  el.querySelectorAll('[data-roomstyle]').forEach((s) => { s.onchange = () => planAct({ op: 'plan', do: 'style', id: Number(s.dataset.roomstyle), style: s.value || null }); });
}

/**
 * Labels over the rooms with a facility, in the 3D view: only the storey looked into (with a
 * cutaway), and never on top of each other: a label that would cover another moves up, and one
 * that finds no room is left out (its room can still be tapped).
 */
function buildingLabels() {
  const c = ctx();
  const seen = new Set();
  if (ui.view === 'house' && bview) {
    const want = [];
    for (const f of Object.values(state.facilities)) {
      const r = roomOf(state, f.at[0]);
      if (!r) continue;
      if (ui.site.cut !== 'all' && r.s !== ui.site.cut) continue;
      const p = bview.screenOf(bview.roomPoint(r));
      if (!p) continue;
      want.push({ f, r, p });
    }
    // The selected room's first, then the nearer to the camera (lower on screen).
    want.sort((a, b) => (ui.card === b.f.at[0]) - (ui.card === a.f.at[0]) || b.p.y - a.p.y);
    const placed = [];
    for (const { f, p } of want) {
      let el = labelPool.get(f.id);
      if (!el) { el = document.createElement('button'); el.className = 'flabel'; el.onclick = () => openFacility(f.id); $('labels').append(el); labelPool.set(f.id, el); }
      const icon = f.status === 'building' || f.status === 'repairing' ? '⚒ ' : f.status === 'damaged' ? '✖ ' : f.order ? '● ' : '○ ';
      const text = `${icon}${facName(c, f.type)}`;
      if (el.textContent !== text) { el.textContent = text; el.dataset.w = ''; }
      if (!el.dataset.w && !el.hidden) el.dataset.w = String(el.offsetWidth || 0);
      const w = Number(el.dataset.w) || text.length * 7 + 16;
      const h = 24;
      let y = p.y;
      let free = false;
      for (let i = 0; i < 6 && !free; i++) {
        const box = { x0: p.x - w / 2 - 3, x1: p.x + w / 2 + 3, y0: y - h, y1: y };
        free = !placed.some((q) => box.x0 < q.x1 && box.x1 > q.x0 && box.y0 < q.y1 && box.y1 > q.y0);
        if (free) placed.push(box); else y -= h + 2;
      }
      if (!free) continue;
      seen.add(f.id);
      el.className = `flabel ${f.status}${ui.card && f.at.includes(ui.card) ? ' sel' : ''}`;
      el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
    }
  }
  for (const [k, el] of labelPool) el.hidden = !seen.has(k);
}

/** The step guide of one building: draw rooms, give them a use, build up and down, run turns. */
function buildingSteps() {
  const rooms = BP.roomList(state.plan);
  const facs = Object.values(state.facilities).filter((f) => !facDef(ctx(), f)?.start);
  const goPlan = (tool, storey = null) => () => { showSite('plan'); ui.tab = 'build'; if (storey !== null) { ui.site.storey = storey; editor.setStorey(storey); } ui.site.tool = tool; editor.setTool(tool); ui.site.hint = ''; render(); };
  return [
    { id: 'draw', done: rooms.length >= 3, label: L('Draw two more rooms on the plan', 'Disegna altre due stanze sulla pianta'), title: L('1. Draw your rooms', '1. Disegna le stanze'), text: L('Your hall stands on the blueprint. Pick “Room” and drag across the grid beside it: one square is 5 feet. Add a door with “Door” on the wall they share.', 'La sala è sulla pianta. Scegli “Stanza” e trascina sulla griglia accanto: un quadretto è 5 piedi. Aggiungi una porta con “Porta” sul muro in comune.'), go: goPlan('room', 0) },
    { id: 'use', done: facs.length >= 1, label: L('Give a room a use', 'Dai un uso a una stanza'), title: L('2. Give rooms a use', '2. Dai un uso alle stanze'), text: L('Tap a room you drew: its card lists what it can become (a forge, a library, a barracks…), with the squares each needs. “Give it this use” builds it.', 'Tocca una stanza disegnata: la sua scheda elenca cosa può diventare (fucina, biblioteca, caserma…), con i quadretti che servono. “Dalle quest’uso” la costruisce.'), go: goPlan('select') },
    { id: 'up', done: rooms.some((r) => r.s !== 0) && state.plan.stairs.length >= 1, label: L('Build up or down: a storey and stairs', 'Costruisci in alto o in basso: un piano e le scale'), title: L('3. Storeys and stairs', '3. Piani e scale'), text: L('Choose a storey (top right), draw rooms over walled rooms below, then “Stairs” on a square that has a room above it.', 'Scegli un piano (in alto a destra), disegna stanze sopra stanze murate, poi “Scale” su un quadretto con una stanza sopra.'), go: goPlan('room', 1) },
    { id: 'order', done: Object.values(state.facilities).some((f) => f.order) || state.turn >= 1, label: L('Give a facility an order', 'Dai un ordine a una struttura'), title: L('4. Staff and orders', '4. Personale e ordini'), text: L('Open a facility (Facilities tab, or tap its room): hire and give it an order.', 'Apri una struttura (scheda Strutture, o tocca la sua stanza): assumi e dai un ordine.'), go: () => { ui.tab = 'facilities'; } },
    { id: 'advance', done: state.turn >= 1, label: L('Let a turn pass (Time tab)', 'Lascia passare un turno (scheda Tempo)'), title: L('5. Let time pass', '5. Lascia passare il tempo'), text: L('The Dungeon Master advances the days. See it in 3D: scaffolding while rooms are built, damage after a raid.', 'Il Master fa passare i giorni. Guardalo in 3D: impalcature mentre si costruisce, danni dopo un’incursione.'), go: () => { ui.tab = 'time'; } },
  ];
}

function helpBuilding() {
  const it = getLang() === 'it';
  return `<h3 id="helpSite">${it ? 'Un solo edificio' : 'One building'}</h3>
    <p>${it ? 'Un bastione può essere un solo edificio, disegnato su una pianta a quadretti di 5 piedi (alla fondazione: “Un solo edificio”, o il link ?site=building). La pianta è a sinistra, l’edificio in 3D si vede con “Vedilo in 3D”.' : 'A bastion can be one building, drawn on a blueprint of 5-foot squares (when founding: “One building”, or the link ?site=building). The plan is where you draw; “See it in 3D” shows the building rising from it.'}</p>
    <ol>
      <li>${it ? '<b>Disegna le stanze</b>: scheda Costruisci, “Stanza”, e trascina sulla griglia. “Aggiungi parte” fa una L; “Torre” e “Cortile” (all’aperto, con le mura e il portone) sono altri tipi. Seleziona una stanza per spostarla o trascinarne le maniglie; “Annulla” torna indietro.' : '<b>Draw rooms</b>: Build tab, “Room”, and drag across the grid. “Add a part” makes an L; “Tower” and “Yard” (open ground, walled where it meets the outside, with a gate) are other kinds. Select a room to move it or drag its handles; “Undo” steps back.'}</li>
      <li>${it ? '<b>Porte, finestre, scale</b>: tocca un muro con “Porta”, “Finestra”, “Arco” o “Portone”; scegli un piano (in alto a destra) e disegna sopra stanze murate; “Scale” su un quadretto che ha una stanza sopra.' : '<b>Doors, windows, stairs</b>: tap a wall with “Door”, “Window”, “Arch” or “Gate”; choose a storey (top right) and draw over walled rooms below; “Stairs” on a square with a room above it.'}</li>
      <li>${it ? '<b>Dai un uso</b>: tocca una stanza; la sua scheda elenca le strutture delle vostre regole che ci stanno, ognuna con i quadretti che richiede (“richiede 16 quadretti, questa stanza ne ha 12”). Disegnare è gratis; “Dalle quest’uso” costruisce la stanza con la sua struttura, ai costi e nei giorni delle regole. Ampliare una struttura è allargarne la stanza.' : '<b>Give it a use</b>: tap a room; its card lists the facilities of your rules that fit, each with the squares it needs (“needs 16 squares, this room has 12”). Drawing is free; “Give it this use” builds the room with its facility, at the rules’ cost and days. Enlarging a facility is making its room bigger.'}</li>
      <li>${it ? '<b>Fai passare il tempo</b> come sempre (scheda Tempo). In 3D: impalcature mentre si costruisce, muri rotti e macerie dopo un’incursione, finestre accese di notte; “Guarda dentro” apre un piano; lo stile si sceglie sotto Costruisci.' : '<b>Run turns</b> as ever (Time tab). In 3D: scaffolding while rooms are built, broken walls and rubble after a raid, lit windows by night; “Look inside” opens a storey; the style is chosen under Build.'}</li>
    </ol>
    <p class="small">${it ? 'Le piante di <a href="https://watabou.itch.io/dwellings" target="_blank" rel="noopener">Dwellings</a> di watabou (Procgen Arcana) si importano ed esportano dal menu (JSON). Se una stanza troppo piccola viene rifiutata o solo segnalata lo dicono le regole, e il Master può cambiarlo (menu › Impostazioni).' : 'Plans from watabou’s <a href="https://watabou.itch.io/dwellings" target="_blank" rel="noopener">Dwellings</a> (Procgen Arcana) import and export from the menu (JSON). Whether a room too small is refused or only warned about, the rules say; the DM can change it (menu › Settings).'}</p>`;
}

/** Menu › Import a Dwellings plan: a file, what it makes, then the plan replaced (DM, nothing built yet). */
function openDwellings() {
  modal(`<h2>${L('Import a Dwellings plan', 'Importa una pianta di Dwellings')}</h2>
    <p>${L('<a href="https://watabou.itch.io/dwellings" target="_blank" rel="noopener">Dwellings</a> by watabou (part of Procgen Arcana) draws houses floor by floor; its “Export as JSON” file becomes this bastion’s blueprint: each floor a storey, each room a room with its name, doors, windows and stairs. watabou says its plans may be used as you like; credit is appreciated.', '<a href="https://watabou.itch.io/dwellings" target="_blank" rel="noopener">Dwellings</a> di watabou (parte di Procgen Arcana) disegna case piano per piano; il suo file “Export as JSON” diventa la pianta di questo bastione: ogni piano un piano, ogni stanza una stanza col suo nome, porte, finestre e scale. watabou dice che le sue piante si usano liberamente; citarlo è gradito.')}</p>
    <p class="small">${L('It replaces the plan: only the DM can, and only before anything but the keep is built. The keep moves to the largest ground-floor room that fits it.', 'Sostituisce la pianta: solo il Master può farlo, e solo prima di costruire altro oltre al mastio. Il mastio va nella stanza più grande del pianterreno che lo contiene.')}</p>
    <div class="row"><button class="primary" id="dwPick">${L('Choose the JSON file…', 'Scegli il file JSON…')}</button><button id="dwNo">${esc(t('cancel'))}</button></div>
    <input type="file" id="dwFile" accept=".json,application/json" hidden><div id="dwOut"></div>`);
  $('dwNo').onclick = closeModal;
  $('dwPick').onclick = () => $('dwFile').click();
  $('dwFile').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try { importPlan(JSON.parse(await file.text())); } catch (err) { $('dwOut').innerHTML = `<p class="warn">${esc(err.message || err)}</p>`; }
  };
}

/** Reads a Dwellings document and, after showing what it makes, imports it. */
function importPlan(doc) {
  const { plan, warnings } = importDwellings(doc);
  const out = $('dwOut') || (() => { openDwellings(); return $('dwOut'); })();
  const per = {};
  for (const r of plan.rooms) per[r.s] = (per[r.s] || 0) + 1;
  out.innerHTML = `<p>${esc(L('It makes', 'Diventa'))}: ${esc(Object.entries(per).sort((a, b) => a[0] - b[0]).map(([s, k]) => `${storeyName(Number(s), getLang())} ${k}`).join(' · '))}; ${plan.stairs.length} ${esc(L('flights of stairs', 'rampe di scale'))}.</p>
    ${warnings.length ? `<ul class="small">${warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
    <div class="row"><button class="primary" id="dwGo">${esc(L('Use this plan', 'Usa questa pianta'))}</button></div>`;
  $('dwGo').onclick = async () => {
    if (await act({ op: 'plan', do: 'import', plan })) { closeModal(); ui.site.undo = []; editor.fit(); toast(L('Plan imported: tap a room to give it a use.', 'Pianta importata: tocca una stanza per darle un uso.'), '', 5000); }
  };
}

// ---------------------------------------------------------------------------------------------
// Buttons and boot

$('bView').onclick = () => (isBuilding() ? showSite(ui.view === 'plan' ? 'house' : 'plan') : switchView(ui.view === 'above' ? 'below' : 'above'));
$('bCenter').onclick = () => frameView();
$('bMenu').onclick = openMenu;
$('bHelp').onclick = () => openHelp(isBuilding() ? 'helpSite' : null);
$('bAch').onclick = () => window.openachievements?.toggleList();
$('tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) { ui.tab = b.dataset.tab; render(); } });
$('stores').addEventListener('click', (e) => { const b = e.target.closest('[data-tip]'); if (b) toast(b.dataset.tip, '', 5000); });

async function boot() {
  setLang(store.get('openbastion.lang') || (navigator.language || 'en').slice(0, 2));
  $('loadmsg').textContent = t('tagline');
  SCHEMA = JSON.parse(await readText('rules/schema/package.schema.json'));
  SHIPPED = await readShipped(readText, 'rules');
  ALT = await readAlternatives(readText, 'rules');
  SET = makeSet([]);
  LIB = await Library.open().catch(() => null);
  await views.load((k) => { $('loadbar').style.width = `${Math.round(k * 100)}%`; window.WavedashHook?.progress(k); });
  views.above.onFrame = () => updateLabels();
  views.below.onFrame = () => updateLabels();
  $('loading').hidden = true;
  $('hud').hidden = false;
  window.WavedashHook?.ready();
  keepForOffline();
  views.show('above');
  const insets = () => views.setInsets(document.getElementById('stores').getBoundingClientRect().bottom, $('dock').getBoundingClientRect().height);
  insets();
  window.addEventListener('resize', insets);
  views.start();
  const last = store.get('openbastion.last');
  const saved = last && loadStored(store.raw, last);
  const join = params.get('join');
  const opened = saved ? await useSaved(saved) : false;
  if (!saved) newBastion({ name: t('defaultName'), keep: false, site: siteWanted() });
  if (join) {
    ui.tab = 'party';
    render();
    joinRoom(join, null);
  }
  // ?party=<id> (and ?tabula=<server>): a Tabula table to open, as Tabula for Foundry VTT's
  // "Open in OpenBastion" links: at once when signed in, else the table dialog, filled in.
  const tpid = tabulaPartyParam(params);
  if (tpid && !join) {
    ui.tab = 'party';
    store.set('openbastion.tabula.last', tpid);
    if (signIn.token && describeToken(signIn.token)?.valid) startTabula({ pid: tpid }).catch((err) => { toast(err.message, 'bad', 7000); openTabula(); });
    else openTabula();
  }
  // ?site=building asks for a one-building bastion: the welcome offers it (a saved one is kept).
  if ((!saved || (siteWanted() === 'building' && saved.state.site !== 'building')) && !join && !tpid) welcome();
  void opened;
  window.__openbastion = { openFoundry, toFoundryScene,
    get state() { return state; }, get ctx() { return ctx(); }, get ui() { return ui; }, get party() { return party; }, get tabula() { return tab; }, openTabula, startTabula, stopTabula, signIn,
    screenOf: (key) => views.screenOf(key, state), dock: () => $('dock').getBoundingClientRect(),
    act, switchView, setMode, placeAt, tapAt, openFacility, printSheet, views, fingerprint: () => fingerprint(state), render, newBastion, welcome, openMenu, openSettings, openRules, applyRules, importRules, startParty, joinRoom, openRoom, aboveSpots, belowSpots, selectPlace: (key) => { ui.card = key; render(); },
    get library() { return LIB; }, get custom() { return CUSTOM; }, editRules, useSaved, sheet: () => sheetHTML(state, ctx()),
    get editor() { return editor; }, get bview() { return bview; }, showSite, planAct, planUndo, openRoomCard, importPlan, openDwellings, setSiteOpt,
  };
}

boot().catch((err) => {
  console.error(err);
  window.WavedashHook?.ready();
  $('loading').innerHTML = `<div class="title">OpenBastion</div><p>Could not load: ${esc(err.message || err)}</p><p class="small">${esc(err.errors ? err.errors.join(' · ') : '')}</p>`;
});
