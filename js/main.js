// OpenBastion in the browser: the two views, the bars, the step guide, the dock (build,
// facilities, time, log, party), the facility card, the dialogs, saving, printing and online
// play. The rules and the engine (js/package.js, js/engine.js) never touch the page.
import { Views, placePoint } from './views.js';
import { readShipped, loadPackages, compileRules, RulesError, togglesOf } from './package.js';
import {
  createBastion, apply, CommandError, DM, landPreview, facDef, areaOf, staffAt, staffRoom, canBuild, enlargeSpots, defenseOf, housing,
  recruitable, seasonOf, turnDays, tileCost, digCost, facilityAt, gateOf, storageCap, mapAt, creatureOf, threatOf, fingerprint,
} from './engine.js';
import { aboveState, belowState, aboveSpots, belowSpots, tileWords, aKey, bKey, forget } from './places.js';
import { PALETTE, PALETTE_GROUPS, tileName } from './dorf/tiles.js';
import { SANDBOX_KINDS } from './delve/rules.js';
import { PIECES, ROOMS } from './delve/pieces.js';
import * as Dorf from './dorf/rules.js';
import { t, tr, num, setLang, getLang, LANGS } from './i18n.js';
import { lineText, resName, facName, defenderName, charName } from './text.js';
import { sheetHTML } from './sheet.js';
import { toSave, fromSave, storeSave, listSaves, loadStored } from './saves.js';
import { Party } from './party.js';
import { Realtime, randomToken } from './realtime.js';
import { keepForOffline } from './install.js';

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
let CUSTOM = []; // imported packages: [{ dir, files }]
let SET = null;
let state = null;
const ctxCache = new Map();
const ui = {
  tab: 'build', view: 'above', style: 'dungeon', guide: store.get('openbastion.guide') !== 'off',
  mode: { above: { t: 'select' }, below: { t: 'select' } },
  card: null, hover: null, selected: null, rot: 0, optIdx: 0, touch: false, me: DM,
};
let party = null;
let room = null;

// ---------------------------------------------------------------------------------------------
// Rules

const readText = async (p) => { const r = await fetch(p); if (!r.ok) throw new Error(`${p}: ${r.status}`); return r.text(); };

function makeSet(custom) {
  return loadPackages([...SHIPPED, ...custom.map((p) => ({ ...p, origin: 'imported' }))], SCHEMA);
}

function ctx() {
  const k = JSON.stringify([SET.hash, state.settings.preset, state.settings.toggles, state.settings.params]);
  if (!ctxCache.has(k)) ctxCache.set(k, compileRules(SET, state.settings));
  return ctxCache.get(k);
}
const ctxFor = (s) => {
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
  views.sync(state, ctx());
  if (cmd?.op === 'advance' || state.log.length !== lastTurns) {
    const fresh = state.log.slice(lastTurns);
    lastTurns = state.log.length;
    for (const e of fresh) {
      const attack = e.lines.find((l) => l.t === 'attack');
      const ev = e.lines.find((l) => l.t === 'event');
      if (attack) toast(`${tr(attack, 'label')}: ${tr(attack, 'outcomeLabel')}`, attack.ratio >= 1 ? '' : 'bad', 6000);
      else if (ev) toast(tr(ev, 'label'), '', 5000);
    }
    if (fresh.length && cmd?.op === 'advance') { ui.tab = 'log'; }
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
  $('bWhen').textContent = `${t('day', { n: state.day })} · ${t('turn', { n: state.turn + 1 })} · ${t(`season_${seasonOf(state, c)}`)} · ${t('nextTurn', { n: (Math.floor(state.day / td) + 1) * td })}`;
}

const CHIPS = [
  ['Coin', 'coin'], ['Bastion.Food'], ['Bastion.Timber'], ['Bastion.Stone'], ['Bastion.Iron'], ['Bastion.Recruits'],
];
function renderStores() {
  const c = ctx();
  const chip = (label, value, title, cls = '') => `<button class="chip ${cls}" title="${esc(title)}" data-tip="${esc(title)}"><span class="lbl">${esc(label)}</span><b>${esc(value)}</b></button>`;
  const out = [];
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
  b.innerHTML = ui.view === 'above' ? `<span class="arr">▼</span> ${esc(t('goBelow'))}` : `<span class="arr">▲</span> ${esc(t('goAbove'))}`;
  b.title = ui.view === 'above' ? t('stairs') : t('stairsUp');
  document.body.dataset.view = ui.view;
}

// The step guide: where a new bastion is, and the one thing to do next.
function steps() {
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

function renderGuide() {
  const g = $('guide');
  if (!ui.guide) { g.innerHTML = `<button class="guide-min" id="bGuideShow">${esc(t('guideShow'))}</button>`; $('bGuideShow').onclick = () => { ui.guide = true; store.set('openbastion.guide', 'on'); render(); }; return; }
  const list = steps();
  const next = list.find((s) => !s.done);
  const body = next
    ? `<div class="g-phase">${esc(t(`phase${next.phase}`))}</div><p>${esc(t(`phase${next.phase}Text`))}</p>
       <ol class="g-steps">${list.map((s) => `<li class="${s.done ? 'done' : s === next ? 'now' : ''}">${s.done ? '✓ ' : ''}${esc(t(`steps.${s.id}`))}</li>`).join('')}</ol>
       <button class="go" id="bGuideGo">${esc(t('steps.' + next.id))} →</button>`
    : `<div class="g-phase">${esc(t('phase6'))}</div><ul class="g-advice">${advice().map((a) => `<li>${esc(a)}</li>`).join('')}</ul>`;
  g.innerHTML = `<div class="g-goal">${esc(t('goal'))}</div><div class="g-head"><span>${esc(t('guide'))}</span></div><button class="mini g-hide" id="bGuideHide" aria-label="${esc(t('guideHide'))}" title="${esc(t('guideHide'))}">–</button>${body}`;
  $('bGuideHide').onclick = () => { ui.guide = false; store.set('openbastion.guide', 'off'); render(); };
  if (next) $('bGuideGo').onclick = () => { next.go(); render(); };
}

const TABS = [['build', 'tabBuild', '⚒'], ['facilities', 'tabFacilities', '⌂'], ['time', 'tabTime', '⏳'], ['log', 'tabLog', '☰'], ['party', 'tabParty', '⚑']];
function renderTabs() {
  $('tabs').innerHTML = TABS.map(([id, key, icon]) => `<button role="tab" class="tab ${ui.tab === id ? 'on' : ''}" data-tab="${id}" aria-selected="${ui.tab === id}"><span class="ti">${icon}</span><span>${esc(t(key))}</span>${id === 'time' && state.pending.length ? `<i class="badge">${state.pending.length}</i>` : ''}</button>`).join('');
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
  const status = f.status === 'ready' ? (f.order ? tr(d.orders[f.order]) : t('noOrder')) : t(`status_${f.status}`, { n: f.left });
  return `<button class="fac-row ${f.status}" data-open="${f.id}"><b>${esc(tr(d))}</b><span>${esc(f.view === 'above' ? t('above') : t('below'))}${f.owner ? ` · ${esc(charName(state, f.owner))}` : ''}</span><span class="st">${esc(status)}</span>${staff ? `<span class="pp">${esc(t('staff'))} ${staff}</span>` : ''}</button>`;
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
  return `<p class="small legend">${esc(t('legend'))}</p><div class="list">${facs.map(facLine).join('')}</div>
    ${loose.length ? `<p class="warn">${loose.length} ${getLang() === 'it' ? 'salariati senza posto: aprilo da una struttura con spazio.' : 'hirelings without a post: give them one from a facility with room.'}</p>` : ''}
    <h3>${esc(t('defenders'))} <small>${esc(t('housing', { n: Object.keys(state.defenders).length, m: housing(state, c) }))} · ${esc(t('recruits'))} ${num(state.stores['Bastion.Recruits'] || 0, 0)}</small></h3>
    <div class="defs">${defRows}</div>
    <p class="small">${esc(t('defenceSum', { n: num(def.total) }))}: ${esc(def.parts.map((p) => `${p.what === 'defenders' ? defenderName(c, p.kind) : p.what === 'facility' ? facName(c, p.type) : getLang() === 'it' ? 'abitanti' : 'villagers'} ${num(p.n)}`).join(' + '))}</p>
    <h3>${getLang() === 'it' ? 'Produzione da prendere (prezzi SRD)' : 'Made in the bastion (SRD prices)'}</h3>${items}
    <h3>${getLang() === 'it' ? 'Scorte' : 'Stores'}</h3><div class="stores-all">${Object.values(c.cat.resources).filter((r) => r.scope === 'global' && !r.stock && !r.id.includes('Switch') && !r.id.startsWith('Labour')).map((r) => `<span title="${esc(tr(r, 'text'))}">${esc(resName(c, r.id))} <b>${num(state.stores[r.id] || 0)}</b></span>`).join('')}</div>
    <p class="small">${getLang() === 'it' ? 'Le merci oltre' : 'Goods beyond'} ${num(storageCap(state, c))} ${getLang() === 'it' ? 'per tipo vanno a male (i magazzini ne tengono di più).' : 'of a kind spoil (storerooms keep more).'}</p>`;
}

// ---- Time

function panelTime() {
  const c = ctx();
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
    <h3>${esc(t('defenceTitle'))}: ${num(def.total)}</h3>
    <p class="small">${esc(def.parts.map((p) => `${p.what === 'defenders' ? defenderName(c, p.kind) : p.what === 'facility' ? facName(c, p.type) : getLang() === 'it' ? 'abitanti' : 'villagers'} ${num(p.n)}`).join(' + '))}${def.factors.length ? ` (${esc(def.factors.map((f) => `${f.what} ×${num(f.k, 2)}`).join(', '))})` : ''}</p>
    <p class="small">${getLang() === 'it' ? 'Un attacco somma la minaccia dei predoni (PE SRD ÷ 25). Difesa ÷ attacco, dopo un d6 di sorte: 1,5 messi in fuga, 1 respinti, 0,6 breccia, meno saccheggio.' : 'An attack adds up its raiders\' threat (SRD XP ÷ 25). Defence ÷ attack, after a d6 of fortune: 1.5 routed, 1 held, 0.6 breached, less sacked.'}</p>
    ${dm ? `<h3>${getLang() === 'it' ? 'Strumenti del Master' : 'Dungeon Master'}</h3><div class="advance">
      <button id="bEvent">${esc(t('stageEvent'))}</button>
      <select id="sAttack"><option value="">${esc(t('stageAttack'))}…</option>${attacks.map((a) => `<option value="${a.id}">${esc(tr(a, 'label'))}</option>`).join('')}</select>
      <button id="bLore" ${(state.stores['Bastion.Lore'] || 0) >= 10 && !state.foretold ? '' : 'disabled'}>${getLang() === 'it' ? 'Studia il futuro (10 sapere)' : 'Study what is coming (10 lore)'}</button>
    </div>` : ''}`;
}

// ---- Log

function panelLog() {
  const c = ctx();
  if (!state.log.length && !(state.journal || []).length) return `<p>${esc(t('noLog'))}</p>`;
  const now = (state.journal || []).length ? `<div class="turn-entry now"><h4>${getLang() === 'it' ? 'Questo turno finora' : 'This turn so far'}</h4><ul>${state.journal.map((l) => `<li>${esc(lineText(l, state, c))}</li>`).join('')}</ul></div>` : '';
  const entries = state.log.slice().reverse().map((e) => {
    const deltas = Object.entries(e.stores || {}).filter(([k, v]) => Math.abs(v) >= 0.05 && !k.includes('Switch'));
    return `<div class="turn-entry"><h4>${esc(e.staged ? (getLang() === 'it' ? 'Organizzato dal Master' : 'Staged by the DM') : t('turnN', { n: e.turn + 1 }))} · ${esc(t('dayN', { n: e.day }))} · ${esc(t(`season_${e.season}`))}</h4>
      <ul>${e.lines.map((l) => `<li class="l-${l.t}">${esc(lineText(l, state, c))}</li>`).join('')}</ul>
      ${deltas.length ? `<p class="deltas">${deltas.map(([k, v]) => `<span class="${v < 0 ? 'neg' : 'pos'}">${esc(resName(c, k))} ${v > 0 ? '+' : ''}${num(v)}</span>`).join(' ')}</p>` : ''}
      ${(e.actions || []).length ? `<details><summary>${esc(t('actions'))}</summary><ul>${e.actions.map((l) => `<li>${esc(lineText(l, state, c))}</li>`).join('')}</ul></details>` : ''}
      ${Object.keys(e.ledger || {}).length ? `<details><summary>${esc(t('ledger'))}</summary><ul>${Object.entries(e.ledger).map(([rule, v]) => `<li>${esc(ruleLabel(rule))}: ${Object.entries(v).map(([r, n]) => `${esc(resName(c, r))} ${n > 0 ? '+' : ''}${num(n)}`).join(', ')}</li>`).join('')}</ul></details>` : ''}
    </div>`;
  }).join('');
  return now + entries;
}

function ruleLabel(rule) {
  const c = ctx();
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
  const who = `<label>${esc(t('playAs'))} <select id="sMe" ${party && !party.isDM ? 'disabled' : ''}><option value="dm">${esc(t('dm'))}</option>${chars.map((x) => `<option value="${x.id}" ${ui.me === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`;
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
    <div class="chars">${chars.map((x) => `<div class="char"><b>${esc(x.name)}</b>${x.player ? ` <small>(${esc(x.player)})</small>` : ''} <small>${Object.values(state.facilities).filter((f) => f.owner === x.id).map((f) => facName(c, f.type)).join(', ')}</small>${isDM() ? `<button data-unchar="${x.id}" aria-label="remove">✕</button>` : ''}</div>`).join('') || '<p class="small">—</p>'}</div>
    ${isDM() ? `<div class="advance"><input id="iChar" placeholder="${getLang() === 'it' ? 'Nome del personaggio' : 'Character name'}" maxlength="40"><button id="bAddChar">+</button></div>` : ''}
    <h3>${getLang() === 'it' ? 'Versa oro nel tesoro' : 'Pay gold into the treasury'}</h3>
    <div class="advance"><input id="iDeposit" type="number" min="1" value="100" inputmode="numeric"><button id="bDeposit">${esc(t('gp'))} →</button></div>
    <h3>${esc(t('party'))}: online</h3>${online}`;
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
  if (f) body = facilityCard(f);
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

function placeTitle(key) {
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
      ${d.start && f.view === 'above' ? `<button data-go="below">▼ ${esc(t('goBelow'))}</button>` : ''}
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
  p.querySelectorAll('[data-lay]').forEach((b) => { b.onclick = () => { const k = JSON.parse(b.dataset.lay); for (const x of Object.keys(k)) if (k[x] === undefined || k[x] === null) delete k[x]; setMode('above', { t: 'lay', kind: k }); render(); }; });
  p.querySelectorAll('[data-dig]').forEach((b) => { b.onclick = () => { setMode('below', { t: 'dig', kind: b.dataset.dig }); render(); }; });
  p.querySelectorAll('[data-style]').forEach((b) => { b.onclick = () => { ui.style = b.dataset.style; if (ui.mode.below.t === 'dig') setMode('below', { ...ui.mode.below }); render(); }; });
  p.querySelectorAll('[data-rot]').forEach((b) => { b.onclick = () => rotate(Number(b.dataset.rot)); });
  if ($('bPlace')) $('bPlace').onclick = () => placeSelected();
  if ($('bStopLay')) $('bStopLay').onclick = () => { setMode(ui.view, { t: 'select' }); render(); };
  p.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => openFacility(b.dataset.open); });
  p.querySelectorAll('[data-recruit]').forEach((b) => { b.onclick = () => act({ op: 'recruit', kind: b.dataset.recruit }); });
  p.querySelectorAll('[data-release]').forEach((b) => { b.onclick = () => { const d = Object.values(state.defenders).filter((x) => x.kind === b.dataset.release).pop(); if (d) act({ op: 'release', did: d.id }); }; });
  p.querySelectorAll('[data-take]').forEach((s) => { s.onchange = () => { if (s.value) act({ op: 'take', item: s.value, qty: 1 }); }; });
  p.querySelectorAll('[data-days]').forEach((b) => { b.onclick = () => act({ op: 'advance', days: Number(b.dataset.days) }); });
  if ($('bDays')) $('bDays').onclick = () => act({ op: 'advance', days: Number($('iDays').value) });
  p.querySelectorAll('[data-answer]').forEach((b) => { b.onclick = () => act({ op: 'answer', pid: b.dataset.answer, decision: b.dataset.decision }); });
  if ($('bEvent')) $('bEvent').onclick = () => act({ op: 'event' });
  if ($('sAttack')) $('sAttack').onchange = (e) => { if (e.target.value) act({ op: 'raid', id: e.target.value }); };
  if ($('bLore')) $('bLore').onclick = () => act({ op: 'research', what: 'foretell' });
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
}

function wireCard() {
  const el = $('card');
  $('bCardClose').onclick = () => { ui.card = null; render(); };
  el.querySelectorAll('[data-build]').forEach((b) => { b.onclick = async () => { const owner = isDM() ? null : ui.me; if (await act({ op: 'build', type: b.dataset.build, at: ui.card, ...(owner ? {} : {}) })) tally('build'); }; });
  const f = ui.card && facilityAt(state, ui.card);
  el.querySelectorAll('[data-hire]').forEach((b) => { b.onclick = () => act({ op: 'hire', fid: f.id, role: b.dataset.hire }); });
  el.querySelectorAll('[data-assign]').forEach((b) => { b.onclick = () => act({ op: 'assign', sid: b.dataset.assign, fid: f.id }); });
  el.querySelectorAll('[data-dismiss]').forEach((b) => { b.onclick = () => act({ op: 'dismiss', sid: b.dataset.dismiss }); });
  el.querySelectorAll('input[name=ord]').forEach((r) => { r.onchange = () => act({ op: 'order', fid: f.id, order: r.value || null }); });
  el.querySelectorAll('[data-owner]').forEach((s) => { s.onchange = () => act({ op: 'give', fid: f.id, owner: s.value || null }); });
  el.querySelectorAll('[data-enlarge]').forEach((b) => { b.onclick = () => { setMode(f.view, { t: 'enlarge', fid: f.id }); ui.card = null; render(); toast(t('enlargeHint')); }; });
  el.querySelectorAll('[data-repair]').forEach((b) => { b.onclick = () => act({ op: 'repair', fid: f.id }); });
  el.querySelectorAll('[data-demolish]').forEach((b) => { b.onclick = () => { if (confirm(`${t('demolish')}?`)) { act({ op: 'demolish', fid: f.id }); ui.card = null; } }; });
  el.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => { ui.card = null; switchView('below'); render(); }; });
}

function openFacility(fid) {
  const f = state.facilities[fid];
  if (!f) return;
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
  if (!state) return;
  spots = new Map();
  const m = ui.mode[ui.view];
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
for (const canvas of [$('cAbove'), $('cBelow')]) {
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
      if (!same) { ui.hover = c; refreshGhost(); }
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
  else if (k === 'v') switchView(ui.view === 'above' ? 'below' : 'above');
  else if (k === 'c') views.frame(state, ctx());
  else return;
  e.preventDefault();
});

const framed = { above: true, below: false };
function switchView(which) {
  if (ui.view === which) return;
  ui.view = which;
  ui.hover = null;
  ui.selected = null;
  views.show(which);
  if (!framed[which]) { framed[which] = true; views.frame(state, ctx()); }
  refreshSpots();
  render();
}

// ---------------------------------------------------------------------------------------------
// Labels over facilities, every frame

const labelPool = new Map();
function updateLabels() {
  if (!state) return;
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

function welcome() {
  const saves = listSaves(store.raw);
  const presets = SET ? compileRules(SET, {}).cat.presets : [];
  modal(`<div class="welcome">
    <h2>${esc(t('welcomeTitle'))}</h2>
    <p class="lead">${esc(t('welcome1'))}</p>
    <p>${esc(t('welcome2'))}</p>
    <p class="small">${esc(t('welcome3'))}</p>
    ${saves.length ? `<div class="saves">${saves.slice(0, 4).map((s) => `<button data-continue="${esc(s.id)}">${esc(t('continueSaved', { name: s.name }))} <small>${esc(t('day', { n: s.day }))}</small></button>`).join('')}</div>` : ''}
    <h3>${esc(t('newBastion'))}</h3>
    <label>${esc(t('bastionName'))} <input id="wName" value="${esc(t('defaultName'))}" maxlength="60"></label>
    <label>${esc(t('characters'))} <textarea id="wChars" rows="2" placeholder="Kara&#10;Odo"></textarea></label>
    <fieldset class="presets"><legend>${esc(t('preset'))}</legend>${presets.map((p, i) => `<label class="preset"><input type="radio" name="wPreset" value="${p.id}" ${p.id === 'keep' || (!i && !presets.some((x) => x.id === 'keep')) ? 'checked' : ''}><span><b>${esc(tr(p))}</b><small>${esc(tr(p, 'text'))}</small></span></label>`).join('')}</fieldset>
    <div class="row"><button class="primary big" id="wStart">${esc(t('start'))}</button><span class="lang">${LANGS.map((l) => `<button data-lang="${l}" class="${getLang() === l ? 'on' : ''}">${l.toUpperCase()}</button>`).join('')}</span></div>
  </div>`);
  $('modalBody').querySelectorAll('[data-continue]').forEach((b) => { b.onclick = () => { const s = loadStored(store.raw, b.dataset.continue); if (s) { closeModal(); useSaved(s); } }; });
  $('modalBody').querySelectorAll('[data-lang]').forEach((b) => { b.onclick = () => { setLang(b.dataset.lang); store.set('openbastion.lang', b.dataset.lang); welcome(); }; });
  $('wStart').onclick = () => {
    const name = $('wName').value.trim() || t('defaultName');
    const chars = $('wChars').value.split('\n').map((x) => x.trim()).filter(Boolean).map((n) => ({ name: n }));
    const preset = $('modalBody').querySelector('input[name=wPreset]:checked')?.value || 'keep';
    closeModal();
    newBastion({ name, characters: chars, preset });
  };
}

function newBastion({ name, characters = [], preset = 'keep', seed = String(Math.floor(Math.random() * 1e9)), keep = true }) {
  forget();
  const toggles = characters.length ? { party: true } : {};
  const c = compileRules(SET, { preset, toggles });
  state = createBastion(c, { seed, name, preset, toggles, characters });
  ui.me = DM;
  lastTurns = 0;
  ui.card = null;
  setMode('above', { t: 'select' });
  setMode('below', { t: 'select' });
  switchView('above');
  views.sync(state, ctx(), { animate: false });
  views.frame(state, ctx());
  if (keep) { save(); tally('found'); }
  render();
}

function useSaved({ state: s, packages }) {
  forget();
  if (packages?.length) {
    try { CUSTOM = packages; SET = makeSet(CUSTOM); } catch (e) { toast(e.message, 'bad'); CUSTOM = []; SET = makeSet([]); }
  } else if (CUSTOM.length) { CUSTOM = []; SET = makeSet([]); }
  state = s;
  lastTurns = state.log.length;
  ui.card = null;
  setMode('above', { t: 'select' });
  setMode('below', { t: 'select' });
  views.sync(state, ctx(), { animate: false });
  views.frame(state, ctx());
  save();
  render();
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
    try { const s = fromSave(JSON.parse(await f.text())); closeModal(); useSaved(s); toast(t('done')); } catch (err) { toast(err.message, 'bad', 6000); }
  };
  $('mSettings').onclick = openSettings;
  $('mRules').onclick = openRules;
  $('mLocation').onclick = openLocation;
  $('mHelp').onclick = openHelp;
  $('mAch').onclick = () => { closeModal(); window.openachievements?.toggleList(); };
  $('mAbout').onclick = openAbout;
  $('modalBody').querySelectorAll('[data-lang]').forEach((b) => { b.onclick = () => { setLang(b.dataset.lang); store.set('openbastion.lang', b.dataset.lang); thumbCache.clear(); openMenu(); render(); }; });
}

function download(name, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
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
    <label>${getLang() === 'it' ? 'Giorni per turno' : 'Days in a turn'} <input type="number" id="sTurn" min="1" max="90" value="${turnDays(state, c)}" ${dm ? '' : 'disabled'}></label>
    <fieldset><legend>${getLang() === 'it' ? 'Dintorni (senza un mondo collegato)' : 'Surroundings (with no world attached)'}</legend>
      ${Object.entries(c.engine.surroundings || {}).map(([k, v]) => `<label class="num">${esc(k.replace(/_/g, ' '))} <input type="number" step="0.5" min="0" data-param="${k}" value="${v}" ${dm ? '' : 'disabled'}></label>`).join('')}
    </fieldset>
    <div class="row"><button class="primary" id="sApply" ${dm ? '' : 'disabled'}>${esc(t('ok'))}</button><button id="sCancel">${esc(t('cancel'))}</button></div>`);
  $('sCancel').onclick = closeModal;
  $('sApply').onclick = async () => {
    const preset = $('modalBody').querySelector('input[name=sPreset]:checked')?.value;
    if (preset !== state.settings.preset) await act({ op: 'settings', preset });
    const toggles = {};
    $('modalBody').querySelectorAll('[data-toggle]').forEach((x) => { toggles[x.dataset.toggle] = x.checked; });
    const params = {};
    $('modalBody').querySelectorAll('[data-param]').forEach((x) => { params[x.dataset.param] = Number(x.value); });
    await act({ op: 'settings', toggles, params, turnDays: Number($('sTurn').value) });
    if (toggles.party) ui.tab = 'party';
    closeModal();
    render();
  };
}

function openRules() {
  const c = ctx();
  modal(`<h2>${esc(t('rules'))}</h2>
    <p>${esc(t('rulesNote'))}</p>
    <ul>${c.packages.map((p) => `<li><b>${esc(tr(p))}</b> ${esc(p.version)} · ${esc(p.license)} · ${p.original ? (getLang() === 'it' ? 'originale' : 'original') : p.kind === 'setting' ? 'SRD 5.2.1' : ''} ${p.origin === 'imported' ? `<i>(${getLang() === 'it' ? 'importato' : 'imported'})</i>` : ''}</li>`).join('')}</ul>
    <p class="small">${getLang() === 'it' ? 'Le regole sono pacchetti GlassBox: regole .gbx, eventi .bst, cataloghi e parametri TOML. Il formato è descritto in RULES-FORMAT.md.' : 'Rules are GlassBox packages: .gbx rules, .bst events, TOML catalogues and parameters. RULES-FORMAT.md describes the format.'}</p>
    <h3>${esc(t('importRules'))}</h3>
    <p class="small">${esc(t('importHint'))}</p>
    <div class="row"><button id="rFolder">${getLang() === 'it' ? 'Scegli una cartella' : 'Choose a folder'}</button><button id="rFiles">${getLang() === 'it' ? 'Scegli i file' : 'Choose files'}</button>${CUSTOM.length ? `<button id="rReset">${esc(t('resetRules'))}</button>` : ''}</div>
    <input type="file" id="fRulesDir" webkitdirectory multiple hidden><input type="file" id="fRules" multiple accept=".toml,.gbx,.bst,.json,.txt" hidden>
    <div id="rOut"></div>`, { wide: true });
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
  const out = $('rOut');
  let set;
  try {
    set = makeSet(list);
    compileRules(set, state.settings);
  } catch (e) {
    const errs = e instanceof RulesError ? e.errors : [e.message];
    out.innerHTML = `<div class="errors"><b>${esc(t('rulesErrors'))}</b><ul>${errs.map((x) => `<li><code>${esc(x)}</code></li>`).join('')}</ul></div>`;
    return;
  }
  CUSTOM = list;
  SET = set;
  ctxCache.clear();
  state.rules = { hash: SET.hash, packages: SET.packages.map((p) => ({ id: p.id, version: p.man.version, origin: p.origin })) };
  changed({});
  const name = SET.packages.map((p) => p.man.name).join(' + ');
  out.innerHTML = `<p class="ok">${esc(t('rulesOk', { name }))}</p>`;
  if (list.length) tally('rules');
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

function openHelp() {
  const it = getLang() === 'it';
  modal(`<h2>${esc(t('help'))}</h2><div class="help">
    <p class="lead">${esc(t('welcome1'))}</p>
    <h3>${it ? 'Il ciclo' : 'The loop'}</h3>
    <ol><li>${esc(t('phase1Text'))}</li><li>${esc(t('phase2Text'))}</li><li>${esc(t('phase3Text'))}</li><li>${esc(t('phase4Text'))}</li><li>${esc(t('phase5Text'))}</li></ol>
    <h3>${it ? 'Strutture e ordini' : 'Facilities and orders'}</h3>
    <p>${it ? 'Ogni struttura è un’unità GlassBox: ogni giorno prende risorse e ne dà. Lavora solo se ha salariati e un ordine; alcune hanno bisogno della terra giusta intorno (campi per una fattoria, bosco per una segheria): la scheda della struttura dice se c’è. Per ampliarla costruisci di più: un’altra casella o stanza accanto.' : 'Each facility is a GlassBox unit: every day it takes resources in and gives some out. It works only with hirelings and an order; some need the right land round them (fields for a farm, woods for a lumber camp): its card says whether it is there. To enlarge it, build more: another tile or room next to it.'}</p>
    <h3>${it ? 'Tempo, eventi e attacchi' : 'Time, events and attacks'}</h3>
    <p>${it ? 'Il Master fa passare i giorni (scheda Tempo). Ogni turno (10 giorni, modificabile) arriva forse un evento: visitatori, occasioni, guai, incursioni, presagi. Un attacco è una somma trasparente: minaccia dei predoni contro la difesa, con un d6 di sorte; tutto finisce nel registro.' : 'The Dungeon Master lets days pass (Time tab). Every turn (10 days, or as set) an event may come: visitors, opportunities, trouble, raids, omens. An attack is a plain sum: the raiders\' threat against the defence, with a d6 of fortune; all of it goes in the log.'}</p>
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
      <li>three.js (MIT), openachievements (MIT/Apache-2.0), Cinzel and Fredoka (OFL).</li>
    </ul></div>`, { wide: true });
}

// ---------------------------------------------------------------------------------------------
// Printing

function printSheet() {
  $('print').innerHTML = sheetHTML(state, ctx());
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
    load: (s) => { forget(); state = s; lastTurns = state.log.length; views.sync(state, ctx(), { animate: false }); views.frame(state, ctx()); },
    ctxFor,
    extra: null,
    approve: () => !!ctx().toggles.approve,
    onChange: (x) => { save(); views.sync(state, ctx()); if (x.snap) { lastTurns = state.log.length; } refreshSpots(); render(); },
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
// Buttons and boot

$('bView').onclick = () => switchView(ui.view === 'above' ? 'below' : 'above');
$('bCenter').onclick = () => views.frame(state, ctx());
$('bMenu').onclick = openMenu;
$('bHelp').onclick = openHelp;
$('bAch').onclick = () => window.openachievements?.toggleList();
$('tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) { ui.tab = b.dataset.tab; render(); } });
$('stores').addEventListener('click', (e) => { const b = e.target.closest('[data-tip]'); if (b) toast(b.dataset.tip, '', 5000); });

async function boot() {
  setLang(store.get('openbastion.lang') || (navigator.language || 'en').slice(0, 2));
  $('loadmsg').textContent = t('tagline');
  SCHEMA = await (await fetch('rules/schema/package.schema.json')).json();
  SHIPPED = await readShipped(readText, 'rules');
  SET = makeSet([]);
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
  if (saved) useSaved(saved);
  else newBastion({ name: t('defaultName'), keep: false });
  if (join) {
    ui.tab = 'party';
    render();
    joinRoom(join, null);
  }
  if (!saved && !join) welcome();
  window.__openbastion = {
    get state() { return state; }, get ctx() { return ctx(); }, get ui() { return ui; }, get party() { return party; },
    screenOf: (key) => views.screenOf(key, state), dock: () => $('dock').getBoundingClientRect(),
    act, switchView, setMode, placeAt, tapAt, openFacility, printSheet, views, fingerprint: () => fingerprint(state), render, newBastion, welcome, openMenu, openSettings, openRules, applyRules, importRules, startParty, joinRoom, openRoom, aboveSpots, belowSpots, selectPlace: (key) => { ui.card = key; render(); },
  };
}

boot().catch((err) => {
  console.error(err);
  window.WavedashHook?.ready();
  $('loading').innerHTML = `<div class="title">OpenBastion</div><p>Could not load: ${esc(err.message || err)}</p><p class="small">${esc(err.errors ? err.errors.join(' · ') : '')}</p>`;
});
