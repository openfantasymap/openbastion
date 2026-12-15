// The page's part for a crew's lair (js/crew.js): the Crew tab (the crew's tracks, what to do now,
// each scoundrel's downtime, the entanglements waiting, claims, upgrades and cohorts, factions),
// the dialogs for a score and for a downtime activity, the crew's chips, and the crew's part of
// the printed sheet. js/main.js calls these when the rules have a `[crew]`.
import { tr, num, getLang } from './i18n.js';
import {
  R, LEVELS, XP_TRACKS, OVERINDULGE, pcRead, repNeeded, vaultCap, turf, developCost, activitiesLeft, effective, atWar, scorePreview, claimOpen, claimsHeld, factionOf, claimDef,
} from './crew.js';
import { partText, levelText, trackName, traumaName, harmName, cohortHarm, overName } from './crewtext.js';
import { lineText } from './text.js';

const L = (en, it) => (getLang() === 'it' ? it : en);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const S = (state, id) => state.stores[id] || 0;
const coinWord = (n) => L(n === 1 ? 'coin' : 'coin', n === 1 ? 'moneta' : 'monete');
const TIER = ['0', 'I', 'II', 'III', 'IV', 'V', 'VI'];
export const tierName = (n) => TIER[n] ?? String(n);
const charName = (state, id) => state.characters.find((c) => c.id === id)?.name || id;
const boxes = (n, of, cls = '') => `<span class="crew-boxes ${cls}" aria-label="${n}/${of}">${Array.from({ length: of }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`;

/** The chips over the scene: Tier and hold, rep, heat and wanted level, coin, upgrade boxes. */
export function crewChips(state, ctx) {
  const chip = (label, value, title, cls = '') => `<button class="chip ${cls}" title="${esc(title)}" data-tip="${esc(title)}"><span class="lbl">${esc(label)}</span><b>${esc(value)}</b></button>`;
  const eff = effective(state, ctx);
  const n = ctx.crew.n;
  return [
    chip(L('Tier', 'Rango'), `${tierName(eff.tier)} · ${eff.hold ? L('strong', 'salda') : L('weak', 'debole')}`, L('The crew’s Tier and hold (at war, the hold drops one).', 'Rango e presa della banda (in guerra la presa scende di uno).'), 'gold'),
    chip(L('Rep', 'Reputaz.'), `${num(S(state, R.rep))}/${repNeeded(state, ctx)}`, L(`Rep to grow: ${repNeeded(state, ctx)} (12, less ${turf(state, ctx)} turf).`, `Reputazione per crescere: ${repNeeded(state, ctx)} (12, meno ${turf(state, ctx)} di territorio).`)),
    chip(L('Heat', 'Calore'), `${num(S(state, R.heat))}/${n.heat_track}${S(state, R.wanted) ? ` · ★${S(state, R.wanted)}` : ''}`, L(`Heat ${S(state, R.heat)} of ${n.heat_track}; wanted level ${S(state, R.wanted)} of ${n.wanted_max}.`, `Calore ${S(state, R.heat)} su ${n.heat_track}; livello di ricercati ${S(state, R.wanted)} su ${n.wanted_max}.`), S(state, R.heat) >= 6 || S(state, R.wanted) ? 'warn' : ''),
    chip(L('Coin', 'Monete'), `${num(S(state, 'Coin'), 0)}/${vaultCap(state, ctx)}`, L(`Coin in the lair; it holds ${vaultCap(state, ctx)} (a vault holds more).`, `Monete nel covo; ne tiene ${vaultCap(state, ctx)} (un caveau ne tiene di più).`)),
    chip(L('Upgrades', 'Migliorie'), num(S(state, R.boxes), 0), L('Unspent upgrade boxes: lair rooms, upgrades, cohorts.', 'Caselle di miglioria non spese: stanze del covo, migliorie, coorti.')),
  ].join('');
}

/** The top bar's line: the score, the phase, the turn. */
export function crewWhen(state) {
  const c = state.crew;
  return c.phase === 'downtime' ? L(`Downtime after score ${c.score}`, `Pausa dopo il colpo ${c.score}`) : c.score ? L(`Free play · ${c.score} score${c.score === 1 ? '' : 's'} so far`, `Gioco libero · ${c.score} colp${c.score === 1 ? 'o' : 'i'} finora`) : L('Free play · before the first score', 'Gioco libero · prima del primo colpo');
}

/** The guide's steps for a crew's lair in one building. */
export function crewSteps(state, ctx, go) {
  const rooms = Object.values(state.facilities).filter((f) => !ctx.cat.facilities[f.type]?.start).length;
  return [
    { id: 'rooms', done: rooms >= 1 || state.crew.score > 0, label: L('Spend an upgrade box on a lair room', 'Spendete una casella di miglioria per una stanza del covo'), title: L('1. Set up your lair', '1. Allestite il covo'), text: L('Draw a room on the plan and give it a use: quarters, a vault, a workshop… Each costs an upgrade box; you have a few.', 'Disegnate una stanza sulla pianta e dateLe un uso: alloggi, un caveau, un’officina… Ognuna costa una casella di miglioria; ne avete alcune.'), go: go.rooms },
    { id: 'score', done: state.crew.score >= 1, label: L('After a score: the Crew tab, “A score happened”', 'Dopo un colpo: scheda Banda, “C’è stato un colpo”'), title: L('2. Play a score', '2. Giocate un colpo'), text: L('Play the score at the table. When it ends, the Dungeon Master opens the Crew tab and enters it: rep, coin and heat come, maybe an entanglement.', 'Giocate il colpo al tavolo. Quando finisce, il Master apre la scheda Banda e lo inserisce: arrivano reputazione, monete e calore, forse un intralcio.'), go: go.crew },
    { id: 'downtime', done: state.turn >= 1, label: L('Downtime: two activities each, then “End downtime”', 'Pausa: due attività a testa, poi “Fine della pausa”'), title: L('3. Downtime', '3. La pausa'), text: L('Each scoundrel picks two activities (Crew tab): reduce heat, indulge a vice, recover… The dice are rolled for you. Then the Dungeon Master ends downtime.', 'Ogni canaglia sceglie due attività (scheda Banda): ridurre il calore, sfogare un vizio, curarsi… I dadi si tirano qui. Poi il Master chiude la pausa.'), go: go.crew },
  ];
}

// ---------------------------------------------------------------------------------------------
// The Crew tab

/** The Crew tab's HTML. `dm`: the viewer is the Dungeon Master; `me`: their scoundrel (or 'dm'). */
export function crewPanel(state, ctx, { dm, me }) {
  const crew = state.crew;
  const C = ctx.crew;
  const n = C.n;
  const eff = effective(state, ctx);
  const war = atWar(state, ctx);
  const need = repNeeded(state, ctx);
  const dev = developCost(state, ctx);
  const head = `<div class="crew-head">
      <div><span class="crew-k">${L('Tier', 'Rango')}</span><b>${tierName(eff.tier)}</b> <small>${eff.hold ? L('strong hold', 'presa salda') : L('weak hold', 'presa debole')}${war ? L(' · at war', ' · in guerra') : ''}</small></div>
      <div><span class="crew-k">${L('Rep', 'Reputazione')}</span>${boxes(S(state, R.rep), need)} <small>${num(S(state, R.rep))}/${need}${turf(state, ctx) ? L(` (${turf(state, ctx)} turf)`, ` (${turf(state, ctx)} territorio)`) : ''}</small></div>
      <div><span class="crew-k">${L('Heat', 'Calore')}</span>${boxes(S(state, R.heat), n.heat_track, 'heat')} <small>${num(S(state, R.heat))}/${n.heat_track}</small></div>
      <div><span class="crew-k">${L('Wanted', 'Ricercati')}</span>${boxes(S(state, R.wanted), n.wanted_max, 'wanted')}</div>
      <div><span class="crew-k">${L('Coin', 'Monete')}</span><b>${num(S(state, 'Coin'), 0)}</b> <small>/${vaultCap(state, ctx)} ${L('in the lair', 'nel covo')}</small></div>
      <div><span class="crew-k">${L('Crew xp', 'PE banda')}</span>${boxes(S(state, R.xp), n.crew_xp_track)}</div>
      <div><span class="crew-k">${L('Upgrade boxes', 'Caselle di miglioria')}</span><b>${num(S(state, R.boxes), 0)}</b></div>
    </div>
    ${dev.ok ? `<div class="crew-now"><p>${L(`The rep track is full: the crew can grow to Tier ${tierName(eff.tier + 1)} for ${dev.coin} coin.`, `La reputazione è piena: la banda può salire al Rango ${tierName(eff.tier + 1)} per ${dev.coin} monete.`)}</p><button class="primary" data-crew="develop" ${ctx.toggles.costs !== false && S(state, 'Coin') < dev.coin ? 'disabled' : ''}>${L(`Develop (${dev.coin} coin)`, `Crescere (${dev.coin} monete)`)}</button>${ctx.toggles.costs !== false && S(state, 'Coin') < dev.coin ? `<p class="small">${L('Not enough coin in the lair yet.', 'Non ci sono ancora abbastanza monete nel covo.')}</p>` : ''}</div>` : ''}`;
  const pend = crew.pending.map((p) => pendingCard(state, ctx, p, { dm, me })).join('');
  let now;
  if (crew.phase === 'downtime') {
    const rows = state.characters.map((c) => pcRow(state, ctx, c, { dm, me })).join('') || `<p class="warn">${L('No scoundrels yet: add them in the Party tab.', 'Ancora nessuna canaglia: aggiungetele nella scheda Gruppo.')}</p>`;
    now = `<div class="crew-now on"><h3>${L(`Downtime after score ${crew.score}`, `Pausa dopo il colpo ${crew.score}`)}</h3>
      ${pend ? `<h4>${L('1. Settle what came calling', '1. Sistemate ciò che è arrivato')}</h4>${pend}` : ''}
      <h4>${pend ? L('2. ', '2. ') : L('1. ', '1. ')}${L(`Each scoundrel’s activities (${war ? n.activities_war : n.activities} each; more for ${n.extra_activity} coin or rep)`, `Le attività di ogni canaglia (${war ? n.activities_war : n.activities} a testa; altre per ${n.extra_activity} moneta o reputazione)`)}</h4>
      <div class="crew-pcs">${rows}</div>
      <h4>${pend ? '3. ' : '2. '}${L('Back to free play', 'Si torna al gioco libero')}</h4>
      ${dm ? `<div class="advance"><button class="primary" data-crew="end">${L('End downtime', 'Fine della pausa')}</button></div><p class="small">${L('What is left open takes its default; scoundrels with trauma who did not indulge their vice take stress.', 'Ciò che resta aperto prende la sua scelta predefinita; chi ha traumi e non ha sfogato il vizio prende stress.')}</p>` : `<p class="small">${L('The Dungeon Master ends downtime.', 'Il Master chiude la pausa.')}</p>`}
    </div>`;
  } else {
    now = `<div class="crew-now on"><h3>${L('Free play', 'Gioco libero')}</h3>
      ${pend ? pend : ''}
      <p>${crew.score ? L('Plan and play the next score at the table.', 'Preparate e giocate il prossimo colpo al tavolo.') : L('Play your crew’s first score at the table.', 'Giocate al tavolo il primo colpo della banda.')} ${L('When it is over, the Dungeon Master enters it here: the payoff, the heat, an entanglement; then comes downtime.', 'Quando è finito, il Master lo inserisce qui: il bottino, il calore, un intralcio; poi viene la pausa.')}</p>
      ${dm ? `<div class="advance"><button class="primary big" data-crew="score">${L('A score happened…', 'C’è stato un colpo…')}</button></div>` : `<p class="small">${L('Waiting for the Dungeon Master to enter the score.', 'In attesa che il Master inserisca il colpo.')}</p>`}
    </div>`;
  }
  return `${head}${now}
    <details class="crew-sec" open><summary>${L('Scoundrels', 'Canaglie')} (${state.characters.length})</summary>${scoundrels(state, ctx, { dm, me })}</details>
    <details class="crew-sec"><summary>${L('Claims', 'Rivendicazioni')} (${crew.claims.length})</summary>${claimMap(state, ctx, { dm })}</details>
    <details class="crew-sec"><summary>${L('Upgrades and cohorts', 'Migliorie e coorti')}</summary>${upgrades(state, ctx, { dm })}</details>
    <details class="crew-sec"><summary>${L('Factions', 'Fazioni')}${war ? L(' · at war', ' · in guerra') : ''}</summary>${factions(state, ctx, { dm })}</details>
    ${C.districts.length ? `<details class="crew-sec"><summary>${L('The city (an example: rename it)', 'La città (un esempio: rinominatela)')}</summary><ul class="small">${C.districts.map((d) => `<li><b>${esc(tr(d))}</b>: ${esc(tr(d, 'text'))}</li>`).join('')}</ul><p class="small">${L('These districts and factions are OpenBastion’s own invention, not any book’s: change them to your city’s.', 'Questi quartieri e queste fazioni sono invenzioni di OpenBastion, non di un manuale: cambiateli con quelli della vostra città.')}</p></details>` : ''}`;
}

function pendingCard(state, ctx, p, { dm, me }) {
  const T = ctx.crew.troubles;
  if (p.kind === 'pick') {
    return `<div class="pending crew-pend"><b>${L('Entanglement', 'Intralcio')}: ${p.options.map((o) => esc(tr(T[o]))).join(L(' or ', ' o '))}</b><p>${L(`The dice showed ${p.roll} with heat ${p.heat}. The Dungeon Master taps the one that fits the story; its choices come next.`, `I dadi hanno dato ${p.roll} con calore ${p.heat}. Il Master tocca quello che si adatta alla storia; poi vengono le sue scelte.`)}</p>
      ${p.options.map((o) => `<button data-resolve="${p.id}" data-choice="${o}" ${dm ? '' : 'disabled'}><b>${esc(tr(T[o]))}</b><small>${esc(tr(T[o], 'text'))}</small></button>`).join('')}</div>`;
  }
  if (p.kind === 'overindulge') {
    const mine = dm || me === p.pc;
    return `<div class="pending crew-pend"><b>${L(`${esc(charName(state, p.pc))} overindulged`, `${esc(charName(state, p.pc))} ha ecceduto`)}</b><p>${L('A bad call made under the vice’s influence. Choose one:', 'Una cattiva scelta sotto l’effetto del vizio. Sceglietene una:')}</p>
      ${OVERINDULGE.map((o) => `<button data-resolve="${p.id}" data-choice="${o}" ${mine ? '' : 'disabled'}><b>${esc(overName(o))}</b></button>`).join('')}</div>`;
  }
  const t = T[p.trouble];
  const f = p.faction ? factionOf(state, ctx, p.faction) : null;
  const facSel = t.faction !== 'none' && dm ? `<label class="small">${L('The faction', 'La fazione')} <select data-pendfaction="${p.id}">${state.crew.factions.map((x) => `<option value="${x.id}" ${x.id === p.faction ? 'selected' : ''}>${esc(tr(factionOf(state, ctx, x.id)))} (${L('Tier', 'Rango')} ${tierName(x.tier)}, ${x.status > 0 ? '+' : ''}${x.status})</option>`).join('')}</select></label>` : f ? `<p class="small">${L('The faction', 'La fazione')}: ${esc(tr(f))} (${L('Tier', 'Rango')} ${tierName(f.tier)})</p>` : '';
  const pcSel = t.choices.some((c) => c.effects.harm || c.effects.stress) && dm && state.characters.length ? `<label class="small">${L('Who', 'Chi')} <select data-pendpc="${p.id}"><option value="">${L('the dice pick', 'scelgono i dadi')}</option>${state.characters.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label>` : '';
  return `<div class="pending crew-pend"><b>${esc(tr(t))}</b><p>${esc(tr(t, 'text'))}</p>${facSel}${pcSel}
    ${t.choices.map((c) => `<button data-resolve="${p.id}" data-choice="${c.id}" ${dm ? '' : 'disabled'}><b>${esc(tr({ name: c.label, name_it: c.label_it }))}</b>${c.default ? `<small>${L('(taken if nobody chooses by the end of downtime)', '(scelta se nessuno decide entro la fine della pausa)')}</small>` : ''}</button>`).join('')}
    ${dm ? '' : `<p class="small">${L('The Dungeon Master answers, with the table.', 'Risponde il Master, insieme al tavolo.')}</p>`}</div>`;
}

function pcRow(state, ctx, c, { dm, me }) {
  const pc = pcRead(state, c.id);
  const left = activitiesLeft(state, ctx, c.id);
  const mine = dm || me === c.id;
  const done = state.crew.done.filter((d) => d.pc === c.id);
  const last = done[done.length - 1];
  const act = last && ctx.crew.activities.find((a) => a.id === last.act);
  const canImprove = last && act && ['asset', 'project', 'recover', 'heat'].includes(act.kind) && (last.base + last.bumps < 3 || act.kind === 'asset');
  const cost = canImprove ? (last.base + last.bumps >= 3 ? ctx.crew.n.asset_coin : 1) : 0;
  const state1 = pc.retired ? L('retired', 'ritirata') : pc.lost ? L('lost in their vice', 'persa nel vizio') : left ? L(`${left} activit${left === 1 ? 'y' : 'ies'} left`, `${left} attività rimast${left === 1 ? 'a' : 'e'}`) : L('activities done (more cost 1 coin or rep)', 'attività fatte (altre costano 1 moneta o reputazione)');
  return `<div class="crew-pc"><div><b>${esc(c.name)}</b> <small>${esc(state1)}</small><br><small>${L('stress', 'stress')} ${pc.stress}/${ctx.crew.n.stress_max + (state.crew.upgrades.composed ? 1 : 0)} · ${L('trauma', 'trauma')} ${pc.trauma}${pc.harm.length ? ` · ${L('harm', 'danni')}: ${pc.harm.map((h) => `${esc(h.text || harmName(h.level))} (${h.level})`).join(', ')}` : ''}${pc.indulged ? L(' · vice indulged', ' · vizio sfogato') : ''}</small>
      ${last ? `<p class="small crew-last">${L('Last', 'Ultima')}: ${esc(tr(act))}${last.level ? ` → ${esc(levelText(LEVELS[Math.min(3, last.base + last.bumps)]))}` : ''}</p>` : ''}</div>
      <div class="crew-pc-tools">${mine && !pc.retired && !pc.lost ? `<button class="${left ? 'primary' : ''}" data-crew="activity" data-pc="${c.id}">${left ? L('Choose an activity…', 'Scegli un’attività…') : L('One more…', 'Un’altra…')}</button>` : ''}
      ${mine && canImprove ? `<button data-improve="${last.id}" title="${esc(L('After the roll, coin raises the result one level', 'Dopo il tiro, le monete migliorano il risultato di un livello'))}">${L(`Better result for ${cost} coin`, `Risultato migliore per ${cost} ${cost === 1 ? 'moneta' : 'monete'}`)}</button>` : ''}</div></div>`;
}

function scoundrels(state, ctx, { dm, me }) {
  if (!state.characters.length) return `<p class="small">${L('Add your scoundrels in the Party tab: each gets their own downtime.', 'Aggiungete le canaglie nella scheda Gruppo: ognuna ha la sua pausa.')}</p>`;
  const n = ctx.crew.n;
  return state.characters.map((c) => {
    const pc = pcRead(state, c.id);
    const mine = dm || me === c.id;
    const smax = n.stress_max + (state.crew.upgrades.composed ? 1 : 0);
    const tmax = n.trauma_max + (state.crew.upgrades.hardened ? 1 : 0);
    const needCond = pc.conditions.length < pc.trauma;
    return `<div class="crew-card"><b>${esc(c.name)}</b>${pc.vice ? ` <small>${L('vice', 'vizio')}: ${esc(pc.vice)}</small>` : ''}
      <div class="crew-line"><span class="crew-k">${L('Stress', 'Stress')}</span>${boxes(pc.stress, smax)} ${mine ? `<button class="mini" data-pc="${c.id}" data-stress="-1" aria-label="${esc(L('less stress', 'meno stress'))}">−</button><button class="mini" data-pc="${c.id}" data-stress="1" aria-label="${esc(L('more stress', 'più stress'))}">+</button>` : ''}</div>
      <div class="crew-line"><span class="crew-k">${L('Trauma', 'Trauma')}</span>${boxes(pc.trauma, tmax)} <small>${pc.conditions.map((x) => esc(traumaName(x))).join(', ')}</small>
        ${mine && needCond ? `<select data-condition="${c.id}"><option value="">${L('Choose a condition…', 'Scegli una condizione…')}</option>${ctx.crew.traumas.filter((x) => !pc.conditions.includes(x)).map((x) => `<option value="${x}">${esc(traumaName(x))}</option>`).join('')}</select>` : ''}</div>
      <div class="crew-line"><span class="crew-k">${L('Harm', 'Danni')}</span><small>${pc.harm.map((h, i) => `${esc(h.text || harmName(h.level))} (${h.level})${mine ? ` <button class="mini" data-pc="${c.id}" data-heal="${i}" aria-label="${esc(L('healed', 'guarito'))}">✕</button>` : ''}`).join(' · ') || '—'}</small> <small>${L('healing clock', 'guarigione')} ${pc.healing}/${n.healing_clock}</small>
        ${mine ? `<select data-harm="${c.id}"><option value="">${L('Add harm…', 'Aggiungi danno…')}</option>${[1, 2, 3, 4].map((l) => `<option value="${l}">${L('level', 'livello')} ${l}: ${esc(harmName(l))}</option>`).join('')}</select>` : ''}</div>
      <div class="crew-line"><span class="crew-k">${L('Coin', 'Monete')}</span><small>${pc.coin} ${L('on hand', 'in tasca')} · ${pc.stash} ${L('stashed', 'in riserva')}</small>
        ${mine && pc.coin ? `<button class="mini" data-pc="${c.id}" data-stash="1">${L('Stash 1', 'Metti 1 in riserva')}</button><button class="mini" data-pc="${c.id}" data-give="1">${L('Give 1 to the crew', 'Dai 1 alla banda')}</button>` : ''}</div>
      <div class="crew-line"><span class="crew-k">${L('xp', 'PE')}</span><small>${XP_TRACKS.map((k) => `${esc(trackName(k))} ${pc.xp[k]}`).join(' · ')}</small></div>
      ${pc.retired ? `<p class="warn small">${L('Four traumas: retire this scoundrel (or send them to take the fall).', 'Quattro traumi: ritirate questa canaglia (o mandatela a prendersi la colpa).')}</p>` : ''}
      ${mine ? `<label class="small crew-vice">${L('Vice', 'Vizio')} <input data-vice="${c.id}" maxlength="60" value="${esc(pc.vice)}" placeholder="${esc(L('gambling, faith, a pleasure…', 'gioco, fede, un piacere…'))}"></label>` : ''}
      ${dm ? `<div class="advance"><button class="mini" data-prison="${c.id}">${L('Goes to prison for the crew', 'Va in prigione per la banda')}</button></div>` : ''}
    </div>`;
  }).join('');
}

function claimMap(state, ctx, { dm }) {
  const C = ctx.crew;
  const held = new Set(state.crew.claims);
  const all = claimsHeld(state, ctx);
  const W = Math.max(5, ...C.claims.map((c) => (c.at ? c.at[0] + 1 : 0)));
  const H = Math.max(3, ...C.claims.map((c) => (c.at ? c.at[1] + 1 : 0)));
  const cell = (x, y) => {
    if (x === C.lair_at[0] && y === C.lair_at[1]) return `<div class="crew-claim lair"><b>${L('The lair', 'Il covo')}</b></div>`;
    const c = C.claims.find((k) => k.at && k.at[0] === x && k.at[1] === y);
    if (!c) return '<div class="crew-claim none"></div>';
    const h = held.has(c.id);
    const open = claimOpen(state, ctx, c.id);
    const room = all.find((a) => a.id === c.id)?.room;
    return `<div class="crew-claim ${h ? 'held' : open ? 'open' : ''}" title="${esc(tr(c, 'text'))}"><b>${esc(tr(c))}</b><small>${esc(tr(c, 'text'))}</small>${h && room ? `<small class="ok">${L('run from the lair', 'gestita dal covo')}</small>` : ''}
      ${dm ? `<button class="mini" data-claim="${c.id}" data-lose="${h ? '1' : ''}">${h ? L('Lose it', 'Perdila') : L('Seize it', 'Prendila')}</button>` : ''}</div>`;
  };
  let grid = '';
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) grid += cell(x, y);
  const loose = C.claims.filter((c) => !c.at);
  return `<p class="small">${L('Claims are seized on scores (the score dialog), usually next to the lair or to a claim already held. Turf shortens the rep track; others pay, cool heat or add dice. This map is OpenBastion’s own layout: change it in the rules editor.', 'Le rivendicazioni si prendono con i colpi (la finestra del colpo), di solito accanto al covo o a una già tenuta. Il territorio accorcia la reputazione; le altre pagano, raffreddano il calore o danno dadi. Questa mappa è una disposizione di OpenBastion: cambiatela nell’editor delle regole.')}</p>
    <div class="crew-map" style="grid-template-columns: repeat(${W}, minmax(0, 1fr))">${grid}</div>
    ${loose.length ? `<ul class="small">${loose.map((c) => `<li>${esc(tr(c))}${held.has(c.id) ? ' ✓' : ''}</li>`).join('')}</ul>` : ''}`;
}

function upgrades(state, ctx, { dm }) {
  const C = ctx.crew;
  const have = state.crew.upgrades;
  const boxesLeft = S(state, R.boxes);
  const free = ctx.toggles.costs === false;
  const ups = C.upgrades.map((u) => `<div class="build-opt ${have[u.id] ? '' : ''}"><div><b>${esc(tr(u))}</b> <small>${u.boxes} ${L(u.boxes === 1 ? 'box' : 'boxes', u.boxes === 1 ? 'casella' : 'caselle')}</small><p>${esc(tr(u, 'text'))}</p></div>${have[u.id] ? `<span class="ok">✓</span>` : `<button data-upgrade="${u.id}" ${free || boxesLeft >= u.boxes ? '' : 'disabled'}>${L('Take it', 'Prendila')}</button>`}</div>`).join('');
  const cohorts = state.crew.cohorts.map((k) => `<div class="crew-card"><b>${esc(k.name || (k.kind === 'gang' ? L('A gang', 'Una gang') : L('An expert', 'Un esperto')))}</b> <small>${k.kind === 'gang' ? `${esc(tr(C.cohortTypes.find((x) => x.id === k.type)) || k.type)} · ${L('scale and quality', 'scala e qualità')} ${tierName(effective(state, ctx).tier)}` : `${esc(k.type)} · ${L('quality', 'qualità')} ${tierName(effective(state, ctx).tier + 1)}`} · ${esc(cohortHarm(k.harm))}</small>
      ${dm ? `<select data-cohortharm="${k.id}">${[0, 1, 2, 3, 4].map((h) => `<option value="${h}" ${k.harm === h ? 'selected' : ''}>${esc(cohortHarm(h))}</option>`).join('')}</select>` : ''}
      ${k.harm >= 4 ? `<button class="mini" data-cohortreplace="${k.id}">${L(`Restore (${S(state, R.tier) + C.n.cohort_replace} coin)`, `Ricostituisci (${S(state, R.tier) + C.n.cohort_replace} monete)`)}</button>` : ''}
      <button class="mini danger" data-cohortremove="${k.id}">${L('Let go', 'Congeda')}</button></div>`).join('');
  return `<p class="small">${L(`Lair upgrades are rooms: draw a room on the plan and give it a use (Build tab). ${boxesLeft} upgrade box${boxesLeft === 1 ? '' : 'es'} unspent; a crew advance (a full crew xp track) brings two more.`, `Le migliorie del covo sono stanze: disegnate una stanza sulla pianta e dateLe un uso (scheda Costruisci). ${boxesLeft} casell${boxesLeft === 1 ? 'a' : 'e'} di miglioria non spes${boxesLeft === 1 ? 'a' : 'e'}; un avanzamento della banda (PE della banda pieni) ne porta altre due.`)}</p>
    <h4>${L('Other upgrades', 'Altre migliorie')}</h4><div class="build-list">${ups}</div>
    <h4>${L('Cohorts', 'Coorti')} <small>${L(`${C.n.cohort_boxes} boxes each`, `${C.n.cohort_boxes} caselle l’una`)}</small></h4>${cohorts || `<p class="small">—</p>`}
    <div class="advance crew-newcohort"><select id="crewCohortKind"><option value="gang">${L('A gang', 'Una gang')}</option><option value="expert">${L('An expert', 'Un esperto')}</option></select>
      <select id="crewCohortType">${C.cohortTypes.map((x) => `<option value="${x.id}">${esc(tr(x))}</option>`).join('')}</select>
      <input id="crewCohortName" maxlength="40" placeholder="${esc(L('Name, or an expert’s trade', 'Nome, o il mestiere dell’esperto'))}">
      <button data-crew="cohort" ${free || boxesLeft >= C.n.cohort_boxes ? '' : 'disabled'}>${L('Add a cohort', 'Aggiungi una coorte')}</button></div>`;
}

function factions(state, ctx, { dm }) {
  const fs = state.crew.factions.slice().sort((a, b) => a.status - b.status);
  const st = (n) => ({ '-3': L('war', 'guerra'), '-2': L('hostile', 'ostile'), '-1': L('interfering', 'molesta'), 0: L('neutral', 'neutrale'), 1: L('helpful', 'disponibile'), 2: L('friendly', 'amica'), 3: L('allies', 'alleata') })[n];
  return `<p class="small">${L('Status −3 is war: +1 heat a score, hold drops one, one downtime activity each. A watched faction’s clock ticks every downtime (a fortune roll on its Tier); a hostile one’s raid clock ends in a raid on the lair.', 'Rapporto −3 è guerra: +1 calore a colpo, la presa scende di uno, un’attività di pausa a testa. L’orologio di una fazione osservata avanza a ogni pausa (un tiro di fortuna sul suo Rango); quello d’incursione di una ostile finisce con un’incursione nel covo.')}</p>
    ${fs.map((f) => {
      const v = factionOf(state, ctx, f.id);
      return `<div class="crew-card crew-fac ${f.status <= -3 ? 'war' : ''}"><b>${esc(tr(v))}</b> <small>${L('Tier', 'Rango')} ${tierName(f.tier)} ${f.hold ? 'S' : 'W'} · ${f.status > 0 ? '+' : ''}${f.status} ${esc(st(f.status))}</small>${tr(v, 'text') ? `<br><small>${esc(tr(v, 'text'))}</small>` : ''}
        ${f.clock ? `<div class="crew-line"><span class="crew-k">${esc(f.clock.name || L('Clock', 'Orologio'))}</span>${boxes(f.clock.ticks, f.clock.size, 'clock')} <small>${f.clock.kind === 'raid' ? L('ends in a raid', 'finisce con un’incursione') : f.clock.kind === 'claim' ? L('ends in a claim taken', 'finisce con una rivendicazione presa') : f.clock.kind === 'grow' ? L('ends in a Tier more', 'finisce con un Rango in più') : ''}${f.watch ? '' : L(' (not watched)', ' (non osservata)')}</small></div>` : ''}
        ${dm ? `<div class="advance"><label class="small">${L('Status', 'Rapporto')} <select data-facstatus="${f.id}">${[-3, -2, -1, 0, 1, 2, 3].map((s) => `<option value="${s}" ${s === f.status ? 'selected' : ''}>${s > 0 ? '+' : ''}${s}</option>`).join('')}</select></label>
          <label class="small">${L('Tier', 'Rango')} <select data-factier="${f.id}">${[0, 1, 2, 3, 4, 5, 6].map((s) => `<option value="${s}" ${s === f.tier ? 'selected' : ''}>${tierName(s)}</option>`).join('')}</select></label>
          ${f.clock ? `<label class="small crew-c"><input type="checkbox" data-facwatch="${f.id}" ${f.watch ? 'checked' : ''}> ${L('watched', 'osservata')}</label>` : `<button class="mini" data-facclock="${f.id}">${L('Give it a raid clock', 'Dalle un orologio d’incursione')}</button>`}
          ${ctx.toggles.attacks !== false ? `<button class="mini" data-facraid="${f.id}">${L('Stage a raid', 'Organizza un’incursione')}</button>` : ''}</div>` : ''}</div>`;
    }).join('')}
    ${dm ? `<div class="advance"><input id="crewFacName" maxlength="40" placeholder="${esc(L('A new faction’s name', 'Nome di una nuova fazione'))}"><button data-crew="faction">${L('Add a faction', 'Aggiungi una fazione')}</button></div>` : ''}`;
}

/** Wires the Crew tab's buttons. `api`: { act, state, ctx, openScore, openActivity, me }. */
export function wireCrewPanel(el, api) {
  const { act } = api;
  const q = (sel, fn) => el.querySelectorAll(sel).forEach(fn);
  q('[data-crew]', (b) => {
    b.onclick = () => {
      const k = b.dataset.crew;
      if (k === 'score') api.openScore();
      else if (k === 'activity') api.openActivity(b.dataset.pc);
      else if (k === 'end') {
        const st = api.state();
        const waiting = st.characters.filter((c) => { const p = pcRead(st, c.id); return !p.retired && !p.lost && !p.used; }).map((c) => c.name);
        if ((waiting.length || st.crew.pending.length) && !confirm(L(`${waiting.length ? `${waiting.join(', ')} did no activity yet. ` : ''}${st.crew.pending.length ? 'Something still waits for an answer: it will take its default. ' : ''}End downtime anyway?`, `${waiting.length ? `${waiting.join(', ')} non ha ancora fatto attività. ` : ''}${st.crew.pending.length ? 'Qualcosa attende ancora una risposta: prenderà la scelta predefinita. ' : ''}Chiudere comunque la pausa?`))) return;
        const td = api.turnDays();
        act({ op: 'advance', days: td - (st.day % td) });
      }
      else if (k === 'develop') act({ op: 'develop' });
      else if (k === 'cohort') {
        const kind = el.querySelector('#crewCohortKind').value;
        const name = el.querySelector('#crewCohortName').value.trim();
        act({ op: 'cohort', add: { kind, type: kind === 'gang' ? el.querySelector('#crewCohortType').value : name, name: kind === 'gang' ? name : '' } });
      } else if (k === 'faction') { const n = el.querySelector('#crewFacName').value.trim(); if (n) act({ op: 'faction', add: { name: n, tier: 1, status: 0 } }); }
    };
  });
  q('[data-resolve]', (b) => {
    b.onclick = () => {
      const id = b.dataset.resolve;
      const fac = el.querySelector(`[data-pendfaction="${id}"]`)?.value;
      const pc = el.querySelector(`[data-pendpc="${id}"]`)?.value;
      act({ op: 'resolve', id, choice: b.dataset.choice, ...(fac ? { faction: fac } : {}), ...(pc ? { pc } : {}) });
    };
  });
  q('[data-improve]', (b) => { b.onclick = () => act({ op: 'improve', id: b.dataset.improve }); });
  q('[data-stress]', (b) => { b.onclick = () => act({ op: 'pc', pc: b.dataset.pc, stress: Number(b.dataset.stress) }); });
  q('[data-heal]', (b) => { b.onclick = () => act({ op: 'pc', pc: b.dataset.pc, heal: Number(b.dataset.heal) }); });
  q('[data-stash]', (b) => { b.onclick = () => act({ op: 'pc', pc: b.dataset.pc, stash: 1 }); });
  q('[data-give]', (b) => { b.onclick = () => act({ op: 'pc', pc: b.dataset.pc, give: 1 }); });
  q('[data-harm]', (s) => { s.onchange = () => { if (s.value) { const text = prompt(L('What is the harm? (e.g. “Cracked ribs”)', 'Che danno è? (es. “Costole incrinate”)')) || ''; act({ op: 'pc', pc: s.dataset.harm, harm: { level: Number(s.value), text } }); } }; });
  q('[data-condition]', (s) => { s.onchange = () => { if (s.value) act({ op: 'pc', pc: s.dataset.condition, condition: s.value }); }; });
  q('[data-vice]', (i) => { i.onchange = () => act({ op: 'pc', pc: i.dataset.vice, vice: i.value.trim() }); });
  q('[data-prison]', (b) => { b.onclick = () => { if (confirm(L('They go to prison for the crew: wanted level −1, heat cleared, and a roll for the time inside. Go on?', 'Va in prigione per la banda: livello di ricercati −1, calore azzerato, e un tiro per il tempo dentro. Procedere?'))) act({ op: 'incarcerate', pc: b.dataset.prison }); }; });
  q('[data-claim]', (b) => { b.onclick = () => act({ op: 'claim', id: b.dataset.claim, ...(b.dataset.lose ? { lose: true } : {}) }); });
  q('[data-upgrade]', (b) => { b.onclick = () => act({ op: 'upgrade', id: b.dataset.upgrade }); });
  q('[data-cohortharm]', (s) => { s.onchange = () => act({ op: 'cohort', id: s.dataset.cohortharm, harm: Number(s.value) }); });
  q('[data-cohortreplace]', (b) => { b.onclick = () => act({ op: 'cohort', id: b.dataset.cohortreplace, replace: true }); });
  q('[data-cohortremove]', (b) => { b.onclick = () => { if (confirm(L('Let this cohort go?', 'Congedare questa coorte?'))) act({ op: 'cohort', id: b.dataset.cohortremove, remove: true }); }; });
  q('[data-facstatus]', (s) => { s.onchange = () => act({ op: 'faction', id: s.dataset.facstatus, status: Number(s.value) }); });
  q('[data-factier]', (s) => { s.onchange = () => act({ op: 'faction', id: s.dataset.factier, tier: Number(s.value) }); });
  q('[data-facwatch]', (c) => { c.onchange = () => act({ op: 'faction', id: c.dataset.facwatch, watch: c.checked }); });
  q('[data-facclock]', (b) => { b.onclick = () => act({ op: 'faction', id: b.dataset.facclock, watch: true, clock: { name: L('Raid the crew’s lair', 'Assaltare il covo della banda'), size: 8, kind: 'raid' } }); });
  q('[data-facraid]', (b) => { b.onclick = () => act({ op: 'raid', book: true, faction: b.dataset.facraid }); });
}

// ---------------------------------------------------------------------------------------------
// The score dialog

/** The score dialog's HTML (the Dungeon Master's). */
export function scoreDialog(state, ctx) {
  const eff = effective(state, ctx);
  const C = ctx.crew;
  const tags = [...new Set(C.claims.flatMap((c) => c.tags))];
  const open = C.claims.filter((c) => !state.crew.claims.includes(c.id));
  const down = state.crew.phase === 'downtime';
  return `<h2>${L('A score happened', 'C’è stato un colpo')}</h2>
    <p class="small">${L('Enter how it went: the payoff and the heat are worked out below, and downtime begins.', 'Inserite com’è andato: bottino e calore si calcolano qui sotto, e comincia la pausa.')}${down ? L(' This first ends the downtime still open.', ' Prima si chiude la pausa ancora aperta.') : ''}</p>
    <fieldset class="presets crew-form" id="scOutcome"><legend>${L('How did it end?', 'Com’è finito?')}</legend>
      <label class="preset"><input type="radio" name="scOut" value="success" checked><span><b>${L('Success', 'Riuscito')}</b><small>${L('Rep and coin, and heat.', 'Reputazione e monete, e calore.')}</small></span></label>
      <label class="preset"><input type="radio" name="scOut" value="failure"><span><b>${L('Failed', 'Fallito')}</b><small>${L('No payoff; the heat still comes.', 'Niente bottino; il calore arriva comunque.')}</small></span></label>
      <label class="preset"><input type="radio" name="scOut" value="none"><span><b>${L('No score: just downtime', 'Nessun colpo: solo una pausa')}</b><small>${L('No payoff, no heat, no entanglement.', 'Niente bottino, calore o intralci.')}</small></span></label>
    </fieldset>
    <div class="crew-form" id="scPay">
      <label>${L('The target’s Tier (how powerful it was)', 'Il Rango del bersaglio (quanto era potente)')} <select id="scTier">${[0, 1, 2, 3, 4, 5, 6].map((t) => `<option value="${t}" ${t === eff.tier ? 'selected' : ''}>${L('Tier', 'Rango')} ${tierName(t)}${t === eff.tier ? L(' (the same as the crew)', ' (come la banda)') : ''}</option>`).join('')}</select></label>
      <label class="toggle"><input type="checkbox" id="scQuiet"> ${L('Kept completely quiet (no rep)', 'Rimasto del tutto segreto (niente reputazione)')}</label>
      <label>${L('Coin taken', 'Monete prese')} <select id="scCoin">${[[0, L('none', 'nessuna')], [2, L('2: a minor job', '2: un lavoretto')], [4, L('4: a small job', '4: un piccolo lavoro')], [6, L('6: a standard score', '6: un colpo normale')], [8, L('8: a big score', '8: un grosso colpo')], [10, L('10: a major score', '10: un colpo enorme')], [12, '12'], [16, '16']].map(([v, l]) => `<option value="${v}" ${v === 6 ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      ${tags.length ? `<div class="crew-tags"><span class="small">${L('It was a…', 'È stato…')}</span>${tags.map((t) => `<label class="toggle"><input type="checkbox" data-sctag="${t}"> ${esc(t)}</label>`).join('')}</div>` : ''}
      <label class="toggle"><input type="checkbox" id="scTithe"> ${L(`Pay a tithe to a boss (Tier + ${C.n.tithe} coin)`, `Pagare una decima a un boss (Rango + ${C.n.tithe} monete)`)}</label>
      <label>${L('A claim seized', 'Una rivendicazione presa')} <select id="scClaim"><option value="">${L('none', 'nessuna')}</option>${open.map((c) => `<option value="${c.id}">${esc(tr(c))}${claimOpen(state, ctx, c.id) ? '' : L(' (off the paths)', ' (fuori dai sentieri)')}</option>`).join('')}</select></label>
    </div>
    <div class="crew-form" id="scHeat">
      <label>${L('Exposure', 'Esposizione')} <select id="scExp">${[[0, L('0: smooth and quiet', '0: liscio e silenzioso')], [2, L('2: contained', '2: contenuto')], [4, L('4: loud and chaotic', '4: rumoroso e caotico')], [6, L('6: wild', '6: selvaggio')]].map(([v, l]) => `<option value="${v}" ${v === 2 ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      <label class="toggle"><input type="checkbox" id="scProfile"> ${L('A high-profile or well-connected target (+1)', 'Un bersaglio di spicco o ben introdotto (+1)')}</label>
      <label class="toggle"><input type="checkbox" id="scTurf"> ${L('On hostile turf (+1)', 'In territorio ostile (+1)')}</label>
      <label class="toggle"><input type="checkbox" id="scKill"> ${L('Killing was involved (+2)', 'Ci sono stati morti (+2)')}</label>
      <label>${L('Crew xp marked this session', 'PE della banda segnati in questa sessione')} <select id="scXp">${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((v) => `<option value="${v}">${v}</option>`).join('')}</select></label>
      ${ctx.toggles.entanglements !== false ? `<label class="toggle"><input type="checkbox" id="scEnt" checked> ${L('Roll an entanglement', 'Tirare un intralcio')}</label>` : `<p class="small">${L('Entanglements are switched off.', 'Gli intralci sono spenti.')}</p>`}
    </div>
    <p class="crew-preview" id="scPreview"></p>
    <div class="row"><button class="primary big" id="scGo">${L('Enter the score', 'Inserisci il colpo')}</button><button id="scCancel">${L('Cancel', 'Annulla')}</button></div>`;
}

/** The score dialog's command, from its fields. */
export function scoreCommand(el) {
  const v = (id) => el.querySelector(`#${id}`);
  return {
    op: 'score',
    outcome: el.querySelector('input[name=scOut]:checked')?.value || 'success',
    target_tier: Number(v('scTier').value), quiet: v('scQuiet').checked, coin: Number(v('scCoin').value), tithe: v('scTithe').checked,
    tags: [...el.querySelectorAll('[data-sctag]')].filter((x) => x.checked).map((x) => x.dataset.sctag),
    claim: v('scClaim').value || null, exposure: Number(v('scExp').value), high_profile: v('scProfile').checked, hostile_turf: v('scTurf').checked, killing: v('scKill').checked,
    crew_xp: Number(v('scXp').value), entangle: v('scEnt') ? v('scEnt').checked : false,
  };
}

/** The preview line: what the score will bring, with its parts. */
export function scorePreviewText(state, ctx, cmd) {
  const p = scorePreview(state, ctx, cmd);
  const parts = (list) => list.map((x) => partText(x, ctx)).join(', ');
  if (cmd.outcome === 'none') return L('Downtime begins, with nothing gained or lost.', 'Comincia una pausa, senza guadagni né perdite.');
  return `${cmd.outcome === 'failure' ? L('No payoff. ', 'Niente bottino. ') : L(`Rep +${p.rep} (${parts(p.parts.rep)}); coin +${p.coin} (${parts(p.parts.coin)}). `, `Reputazione +${p.rep} (${parts(p.parts.rep)}); monete +${p.coin} (${parts(p.parts.coin)}). `)}${L(`Heat +${p.heat} (${parts(p.parts.heat) || '0'}): ${S(state, R.heat) + p.heat >= ctx.crew.n.heat_track ? 'the heat track fills: a wanted level!' : `${S(state, R.heat) + p.heat} of ${ctx.crew.n.heat_track}`}.`, `Calore +${p.heat} (${parts(p.parts.heat) || '0'}): ${S(state, R.heat) + p.heat >= ctx.crew.n.heat_track ? 'la traccia si riempie: un livello di ricercati!' : `${S(state, R.heat) + p.heat} su ${ctx.crew.n.heat_track}`}.`)}`;
}

// ---------------------------------------------------------------------------------------------
// The activity dialog

const ACT_HELP = {
  asset: ['Roll the crew’s Tier: the result is the quality of what you get, for about one score.', 'Si tira il Rango della banda: il risultato è la qualità di ciò che ottenete, per circa un colpo.'],
  project: ['Roll an action rating and tick a project’s clock.', 'Si tira un punteggio d’azione e si segna l’orologio di un progetto.'],
  recover: ['A healer rolls and ticks your healing clock; a full clock eases every harm.', 'Chi cura tira e segna il vostro orologio di guarigione; un orologio pieno allevia ogni danno.'],
  heat: ['Roll an action rating: the crew’s heat goes down.', 'Si tira un punteggio d’azione: il calore della banda scende.'],
  train: ['Mark xp on a track (once a track each downtime).', 'Segnate PE su una traccia (una volta per traccia a pausa).'],
  vice: ['Roll your lowest attribute and clear that much stress.', 'Tirate il vostro attributo più basso e togliete altrettanto stress.'],
  cohort: ['A hurt cohort heals one more level.', 'Una coorte ferita guarisce un livello in più.'],
};

/** The activity dialog's HTML for a scoundrel. */
export function activityDialog(state, ctx, pcId) {
  const C = ctx.crew;
  const pc = pcRead(state, pcId);
  const left = activitiesLeft(state, ctx, pcId);
  const projects = Object.values(state.crew.clocks).filter((k) => k.owner === pcId && k.ticks < k.size);
  const hurt = state.crew.cohorts.filter((k) => k.harm > 0 && k.harm < 4);
  const dice = (id, def = 1, label = L('Dice: the scoundrel’s rating in the action they use (0-4)', 'Dadi: il punteggio della canaglia nell’azione che usa (0-4)')) => `<label>${label} <select id="${id}">${[0, 1, 2, 3, 4].map((n) => `<option value="${n}" ${n === def ? 'selected' : ''}>${n}${n === 0 ? L(' (two dice, the lower counts)', ' (due dadi, conta il più basso)') : ''}</option>`).join('')}</select></label>`;
  const opts = C.activities.filter((a) => a.kind !== 'cohort' || hurt.length).map((a, i) => `<label class="preset"><input type="radio" name="acKind" value="${a.id}" ${i ? '' : 'checked'}><span><b>${esc(tr(a))}</b><small>${esc(L(...(ACT_HELP[a.kind] || ['', ''])))}</small></span></label>`).join('');
  return `<h2>${L(`${esc(charName(state, pcId))}: a downtime activity`, `${esc(charName(state, pcId))}: un’attività di pausa`)}</h2>
    <p class="small">${left ? L(`${left} left in this downtime.`, `Ne restano ${left} in questa pausa.`) : L(`The free ones are done: this one costs ${C.n.extra_activity} coin or rep.`, `Quelle gratuite sono finite: questa costa ${C.n.extra_activity} moneta o reputazione.`)} ${L(`Stress ${pc.stress}, trauma ${pc.trauma}.`, `Stress ${pc.stress}, trauma ${pc.trauma}.`)}</p>
    <fieldset class="presets crew-form" id="acKinds"><legend>${L('What do they do?', 'Cosa fa?')}</legend>${opts}</fieldset>
    <div class="crew-form" data-ac="asset">
      <label>${L('What', 'Cosa')} <input id="acAsset" maxlength="60" placeholder="${esc(L('a fast boat, a forger, a safe house…', 'una barca veloce, un falsario, un rifugio…'))}"></label>
      <label>${L('Lowest quality that will do (optional)', 'Qualità minima che basta (facoltativa)')} <select id="acMin"><option value="">—</option>${[0, 1, 2, 3, 4, 5].map((n) => `<option value="${n}">${tierName(n)}</option>`).join('')}</select></label>
      <label class="toggle"><input type="checkbox" id="acRestricted"> ${L(`Restricted (alchemicals, bombs, poisons…): +${C.n.restricted_heat} heat`, `Proibito (alchimie, bombe, veleni…): +${C.n.restricted_heat} calore`)}</label>
      <label class="toggle"><input type="checkbox" id="acAgain"> ${L('The same asset as before (+1 die)', 'La stessa risorsa di prima (+1 dado)')}</label>
      <p class="small">${L(`Dice: the crew’s Tier (${effective(state, ctx).tier}).`, `Dadi: il Rango della banda (${effective(state, ctx).tier}).`)}</p></div>
    <div class="crew-form" data-ac="project" hidden>
      <label>${L('Project', 'Progetto')} <select id="acProject">${projects.map((k) => `<option value="${k.id}">${esc(k.name)} (${k.ticks}/${k.size})</option>`).join('')}<option value="">${L('A new project…', 'Un nuovo progetto…')}</option></select></label>
      <label>${L('A new project’s name', 'Nome del nuovo progetto')} <input id="acName" maxlength="60" placeholder="${esc(L('Learn the old canal locks', 'Imparare le vecchie chiuse'))}"></label>
      <label>${L('Its clock', 'Il suo orologio')} <select id="acSize">${[4, 6, 8, 12, 16].map((n) => `<option value="${n}" ${n === C.n.project_size ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      ${dice('acDiceP')}</div>
    <div class="crew-form" data-ac="recover" hidden>
      <label>${L('Who treats them', 'Chi li cura')} <select id="acHealer"><option value="npc">${L('A healer (their quality)', 'Un guaritore (la sua qualità)')}</option><option value="self">${L('Themselves, with the know-how (2 stress)', 'Da sé, sapendo come (2 stress)')}</option><option value="tough">${L('Tough it out (1 stress, no dice)', 'Stringere i denti (1 stress, nessun dado)')}</option></select></label>
      ${dice('acDiceR', 1, L('Dice (the healer’s quality or rating)', 'Dadi (qualità o punteggio di chi cura)'))}</div>
    <div class="crew-form" data-ac="heat" hidden>${dice('acDiceH')}<p class="small">${L('Say how: a bribe, a favour, laying low…', 'Dite come: una mazzetta, un favore, sparire per un po’…')}</p></div>
    <div class="crew-form" data-ac="train" hidden><label>${L('Track', 'Traccia')} <select id="acTrack">${XP_TRACKS.map((k) => `<option value="${k}" ${pc.trained.includes(k) ? 'disabled' : ''}>${esc(trackName(k))}${pc.trained.includes(k) ? L(' (trained already)', ' (già allenata)') : ''}</option>`).join('')}</select></label></div>
    <div class="crew-form" data-ac="vice" hidden>${dice('acDiceV', 1, L('Dice (your lowest attribute)', 'Dadi (il vostro attributo più basso)'))}<p class="small ${pc.stress ? '' : 'warn'}">${pc.stress ? L(`Stress now: ${pc.stress}. Clearing more than that is overindulging.`, `Stress ora: ${pc.stress}. Toglierne di più è eccedere.`) : L('No stress to clear: indulging now is overindulging, whatever the dice say.', 'Nessuno stress da togliere: sfogarsi ora è eccedere, qualunque cosa dicano i dadi.')}</p></div>
    <div class="crew-form" data-ac="cohort" hidden><label>${L('Cohort', 'Coorte')} <select id="acCohort">${hurt.map((k) => `<option value="${k.id}">${esc(k.name || k.type)} (${esc(cohortHarm(k.harm))})</option>`).join('')}</select></label></div>
    <div class="crew-form" id="acBonus">
      <label class="toggle"><input type="checkbox" id="acHelp"> ${L('A friend or contact helps (+1 die)', 'Aiuta un amico o un contatto (+1 dado)')}</label>
      <label class="toggle"><input type="checkbox" id="acPush"> ${L('Push yourself: +1 die for 2 stress', 'Sforzarsi: +1 dado per 2 stress')}</label>
    </div>
    ${left ? '' : `<fieldset class="presets crew-form"><legend>${L('Pay for it with', 'Pagatela con')}</legend><label class="preset"><input type="radio" name="acPay" value="coin" checked><span><b>${L('1 coin', '1 moneta')}</b></span></label><label class="preset"><input type="radio" name="acPay" value="rep"><span><b>${L('1 rep', '1 reputazione')}</b></span></label></fieldset>`}
    <div class="row"><button class="primary big" id="acGo">${L('Roll', 'Tira')}</button><button id="acCancel">${L('Cancel', 'Annulla')}</button></div>`;
}

/** Shows the fields of the chosen activity only. */
export function activityShow(el, ctx) {
  const id = el.querySelector('input[name=acKind]:checked')?.value;
  const a = ctx.crew.activities.find((x) => x.id === id);
  el.querySelectorAll('[data-ac]').forEach((d) => { d.hidden = d.dataset.ac !== a?.kind; });
  const bonus = el.querySelector('#acBonus');
  if (bonus) bonus.hidden = !a || a.dice === 'none';
}

/** The activity dialog's command. */
export function activityCommand(el, ctx, pcId) {
  const id = el.querySelector('input[name=acKind]:checked')?.value;
  const a = ctx.crew.activities.find((x) => x.id === id);
  const v = (x) => el.querySelector(`#${x}`);
  const cmd = { op: 'downtime', pc: pcId, act: id, help: !!v('acHelp')?.checked, push: !!v('acPush')?.checked };
  const pay = el.querySelector('input[name=acPay]:checked')?.value;
  if (pay) cmd.pay = pay;
  switch (a?.kind) {
    case 'asset': Object.assign(cmd, { asset: v('acAsset').value.trim(), min: v('acMin').value === '' ? null : Number(v('acMin').value), restricted: v('acRestricted').checked, again: v('acAgain').checked }); break;
    case 'project': Object.assign(cmd, { project: v('acProject').value || null, name: v('acName').value.trim() || L('A project', 'Un progetto'), size: Number(v('acSize').value), dice: Number(v('acDiceP').value) }); break;
    case 'recover': Object.assign(cmd, { healer: v('acHealer').value, dice: Number(v('acDiceR').value) }); break;
    case 'heat': cmd.dice = Number(v('acDiceH').value); break;
    case 'train': cmd.track = v('acTrack').value; break;
    case 'vice': cmd.dice = Number(v('acDiceV').value); break;
    case 'cohort': cmd.cohort = v('acCohort')?.value; break;
  }
  return cmd;
}

// ---------------------------------------------------------------------------------------------
// The printed sheet

/** The crew's part of the sheet: tracks, scoundrels, claims, cohorts and upgrades, factions. */
export function crewSheet(state, ctx) {
  const C = ctx.crew;
  const eff = effective(state, ctx);
  const n = C.n;
  const ups = C.upgrades.filter((u) => state.crew.upgrades[u.id]).map((u) => tr(u));
  return `<section class="sh-crew">
    <h2>${L('The crew', 'La banda')}</h2>
    <p>${L('Tier', 'Rango')} <b>${tierName(eff.tier)}</b> (${eff.hold ? L('strong', 'salda') : L('weak', 'debole')}${eff.war ? L(', at war', ', in guerra') : ''}) · ${L('rep', 'reputazione')} ${num(S(state, R.rep))}/${repNeeded(state, ctx)} · ${L('heat', 'calore')} ${num(S(state, R.heat))}/${n.heat_track} · ${L('wanted level', 'livello di ricercati')} ${S(state, R.wanted)}/${n.wanted_max} · ${L('coin', 'monete')} ${num(S(state, 'Coin'), 0)}/${vaultCap(state, ctx)} · ${L('crew xp', 'PE banda')} ${S(state, R.xp)}/${n.crew_xp_track} · ${L('upgrade boxes', 'caselle di miglioria')} ${S(state, R.boxes)} · ${L('scores', 'colpi')} ${state.crew.score}${state.crew.phase === 'downtime' ? L(' (in downtime)', ' (in pausa)') : ''}</p>
    ${state.characters.length ? `<table class="sh-table"><thead><tr><th>${L('Scoundrel', 'Canaglia')}</th><th>${L('Stress', 'Stress')}</th><th>${L('Trauma', 'Trauma')}</th><th>${L('Harm', 'Danni')}</th><th>${L('Coin / stash', 'Monete / riserva')}</th><th>xp</th></tr></thead><tbody>
      ${state.characters.map((c) => { const p = pcRead(state, c.id); return `<tr><td>${esc(c.name)}${p.vice ? `<br><small>${esc(p.vice)}</small>` : ''}</td><td>${p.stress}/${n.stress_max}</td><td>${p.trauma}${p.conditions.length ? ` <small>${esc(p.conditions.map(traumaName).join(', '))}</small>` : ''}</td><td><small>${esc(p.harm.map((h) => `${h.text || harmName(h.level)} (${h.level})`).join(', ') || '—')}</small></td><td>${p.coin} / ${p.stash}</td><td><small>${XP_TRACKS.map((k) => `${trackName(k)[0].toUpperCase()}${p.xp[k]}`).join(' ')}</small></td></tr>`; }).join('')}
    </tbody></table>` : ''}
    <p><b>${L('Claims', 'Rivendicazioni')}</b>: ${esc(state.crew.claims.map((id) => tr(claimDef(ctx, id))).join(', ') || '—')} · <b>${L('Turf', 'Territorio')}</b> ${turf(state, ctx)}</p>
    <p><b>${L('Cohorts', 'Coorti')}</b>: ${esc(state.crew.cohorts.map((k) => `${k.name || k.type} (${k.kind === 'gang' ? L('gang', 'gang') : L('expert', 'esperto')}, ${cohortHarm(k.harm)})`).join(', ') || '—')}${ups.length ? ` · <b>${L('Upgrades', 'Migliorie')}</b>: ${esc(ups.join(', '))}` : ''}</p>
    <p><b>${L('Factions', 'Fazioni')}</b>: ${esc(state.crew.factions.map((f) => `${tr(factionOf(state, ctx, f.id))} ${tierName(f.tier)} ${f.status > 0 ? '+' : ''}${f.status}${f.clock ? ` [${f.clock.ticks}/${f.clock.size}]` : ''}`).join(' · '))}</p>
  </section>`;
}

/** The newest crew lines worth a toast after a command. */
export function crewToasts(lines, state, ctx) {
  return lines.filter((l) => ['crewActivity', 'crewImprove', 'crewAttack', 'crewWanted', 'crewTier', 'crewTrauma', 'crewAdvance', 'crewWithdrawal', 'crewPrison'].includes(l.t)).map((l) => ({ text: lineText(l, state, ctx), bad: l.t === 'crewWanted' || l.t === 'crewTrauma' || (l.t === 'crewAttack' && (l.outcome === 'breached' || l.outcome === 'sacked')) || (l.t === 'crewActivity' && l.level === 'poor') }));
}
