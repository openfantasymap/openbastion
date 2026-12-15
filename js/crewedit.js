// The rules editor's "Crew" step (js/editor.js) for a crew and its lair, the Forged in the Dark
// way: the crew's numbers, its downtime activities, the claim map, the other upgrades and gang
// types, the troubles that can come calling and the entanglement table, factions and districts;
// and a lair room's own crew part in the facility form. The model is js/book.js's (`model.crew`).
import {
  blankCrew, blankClaim, blankUpgrade, blankCohortType, blankTrouble, blankChoice, blankEntanglement, blankFaction, blankDistrict, blankFacilityCrew,
} from './book.js';
import { NUMBERS, ACTIVITY_KINDS, EFFECT_KEYS, FACTION_PICKS, XP_TRACKS } from './crew.js';
import { getLang } from './i18n.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const L = (en, it) => (getLang() === 'it' ? it : en);

/** The step's words, merged into the editor's own (W.en, W.it). */
export function crewWords(W) {
  W.en.steps.crew = 'Crew (Forged in the Dark)';
  W.it.steps.crew = 'Banda (Forged in the Dark)';
  W.en.helps.crew = 'A crew and its lair, the Forged in the Dark way: a turn is a downtime between scores. Set the numbers (the SRD’s are filled in), the downtime activities and what each result level does, the claim map round the lair, the upgrades that are not rooms (rooms are facilities, costed in upgrade boxes), gang types, the troubles that come after a score with their choices, the entanglement table (a column of heat, a row of the roll, one or two troubles), factions and the city’s districts.';
  W.it.helps.crew = 'Una banda e il suo covo, alla Forged in the Dark: un turno è una pausa tra due colpi. Impostate i numeri (quelli dello SRD sono già inseriti), le attività di pausa e cosa fa ogni livello di risultato, la mappa delle rivendicazioni intorno al covo, le migliorie che non sono stanze (le stanze sono strutture, in caselle di miglioria), i tipi di gang, i guai che arrivano dopo un colpo con le loro scelte, la tabella degli intralci (una colonna di calore, una riga del tiro, uno o due guai), le fazioni e i quartieri della città.';
}

/** New items for the step's lists (the editor's act_add). */
export const CREW_ADD = {
  claim: blankClaim, upgrade: blankUpgrade, cohortType: blankCohortType, trouble: blankTrouble, choice: blankChoice, entanglement: blankEntanglement,
  faction: blankFaction, district: blankDistrict, pair: () => ({ key: '', value: '' }), activity: () => ({ id: '', kind: 'project', name: '', name_it: '', text: '', text_it: '', dice: 'action', ladder: [1, 2, 3, 5] }),
};
export { blankCrew, blankFacilityCrew };

const NUM_WORDS = {
  start_tier: ['Starting Tier', 'Rango iniziale'], start_hold: ['Starting hold (1 strong)', 'Presa iniziale (1 salda)'], start_upgrades: ['Upgrade boxes to start', 'Caselle di miglioria iniziali'],
  rep_track: ['Rep track', 'Traccia della reputazione'], turf_max: ['Most turf', 'Territorio massimo'], rep_min: ['Least rep needed', 'Reputazione minima richiesta'], tier_cost: ['Coin a Tier (× new Tier)', 'Monete per Rango (× nuovo Rango)'],
  tier_max: ['Highest Tier', 'Rango massimo'], heat_track: ['Heat track', 'Traccia del calore'], wanted_max: ['Highest wanted level', 'Livello di ricercati massimo'], vault_base: ['Coin kept without a vault', 'Monete senza caveau'],
  activities: ['Activities each', 'Attività a testa'], activities_war: ['…at war', '…in guerra'], extra_activity: ['An extra activity (coin or rep)', 'Un’attività in più (monete o reputazione)'], pc_coin_max: ['Coin a scoundrel carries', 'Monete che una canaglia porta'],
  stress_max: ['Stress track', 'Traccia dello stress'], trauma_max: ['Traumas to retire', 'Traumi per ritirarsi'], healing_clock: ['Healing clock', 'Orologio di guarigione'], crew_xp_track: ['Crew xp track', 'Traccia PE della banda'],
  advance_boxes: ['Boxes a crew advance', 'Caselle per avanzamento'], cohort_boxes: ['Boxes a cohort', 'Caselle per coorte'], war_heat: ['Heat a score at war', 'Calore a colpo in guerra'], restricted_heat: ['Heat for restricted goods', 'Calore per merce proibita'],
  asset_coin: ['Coin a Tier beyond critical', 'Monete per Rango oltre il critico'], repair_coin: ['Coin to mend a room', 'Monete per riparare una stanza'], cohort_replace: ['Coin to restore a cohort (+ Tier)', 'Monete per ricostituire una coorte (+ Rango)'],
  project_size: ['A project’s clock', 'L’orologio di un progetto'], tithe: ['A tithe (+ Tier)', 'Una decima (+ Rango)'],
};
const KIND_WORDS = { asset: ['an asset (quality)', 'una risorsa (qualità)'], project: ['a project clock', 'l’orologio di un progetto'], recover: ['the healing clock', 'l’orologio di guarigione'], heat: ['heat down', 'calore giù'], train: ['xp (no roll)', 'PE (nessun tiro)'], vice: ['stress cleared', 'stress tolto'], cohort: ['a cohort heals (no roll)', 'una coorte guarisce (nessun tiro)'] };
const DICE_WORDS = { tier: ['the crew’s Tier', 'il Rango della banda'], action: ['an action rating', 'un punteggio d’azione'], quality: ['a healer’s quality', 'la qualità di chi cura'], lowest: ['the lowest attribute', 'l’attributo più basso'], none: ['no roll', 'nessun tiro'] };
const PICK_WORDS = { none: ['no faction', 'nessuna fazione'], any: ['any faction', 'qualsiasi fazione'], neutral: ['a neutral one (0)', 'una neutrale (0)'], enemy: ['an enemy (−1 or less)', 'una nemica (−1 o meno)'], negative: ['one that dislikes the crew', 'una che non ama la banda'], ally: ['an ally (+3)', 'un’alleata (+3)'] };

/** The step's HTML. `ed`: the editor (its input, select, check_, itemTools, addButton). */
export function crewSection(ed) {
  const m = ed.model;
  if (!m.crew) {
    return `<p>${esc(L('These rules are a bastion, not a crew’s lair.', 'Queste regole sono un bastione, non il covo di una banda.'))}</p>
      <button class="primary" data-act="makeCrew">${esc(L('Make it a crew’s lair (Forged in the Dark)', 'Rendile il covo di una banda (Forged in the Dark)'))}</button>
      <p class="small">${esc(L('Adds the crew’s tracks, the six downtime activities and the SRD’s numbers; your facilities become the lair’s rooms. The Blades in the Dark SRD’s attribution is added.', 'Aggiunge le tracce della banda, le sei attività di pausa e i numeri dello SRD; le vostre strutture diventano le stanze del covo. Si aggiunge l’attribuzione dello SRD di Blades in the Dark.'))}</p>`;
  }
  const C = m.crew;
  const opt = (map) => Object.entries(map).map(([k, [en, it]]) => [k, L(en, it)]);
  const pairs = (path, keys) => {
    const list = ed.get(path) || [];
    return `<div class="ed-pairs" data-list="${path}">${list.map((x, i) => `<span class="ed-item ed-pair"><select data-path="${path}.${i}.key" aria-label="${esc(L('What', 'Cosa'))}"><option value="">—</option>${keys.map((k) => `<option value="${esc(k)}" ${x.key === k ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select><input data-path="${path}.${i}.value" value="${esc(x.value)}" size="9" aria-label="${esc(L('Amount', 'Quantità'))}"><button class="mini danger" data-act="remove" data-path="${path}" data-i="${i}" aria-label="×">✕</button></span>`).join('')}<button class="mini ed-new" data-act="add" data-path="${path}" data-what="pair" aria-label="+">+</button></div>`;
  };
  const actIds = C.activities.map((a) => a.id).filter(Boolean);
  const troubleOpts = [['', '—'], ...C.troubles.map((x) => [x.id, x.name || x.id])];
  const numbers = `<h4>${esc(L('The crew’s numbers', 'I numeri della banda'))}</h4><div class="ed-grid">${Object.keys(NUMBERS).map((k) => ed.input(`crew.numbers.${k}`, { label: L(...(NUM_WORDS[k] || [k, k])), type: 'number', cls: 'short', attrs: 'min="0"' })).join('')}</div>`;
  const acts = `<h4>${esc(L('Downtime activities', 'Attività di pausa'))}</h4><div class="ed-list" data-list="crew.activities">${C.activities.map((a, i) => `<div class="ed-item ed-card">
      <div class="ed-row">${ed.input(`crew.activities.${i}.name`, { label: L('Name', 'Nome') })}${ed.input(`crew.activities.${i}.name_it`, { label: L('Name in Italian', 'Nome in italiano') })}${ed.itemTools('crew.activities', i, C.activities.length)}</div>
      <div class="ed-row">${ed.select(`crew.activities.${i}.kind`, ACTIVITY_KINDS.map((k) => [k, L(...KIND_WORDS[k])]), { label: L('It changes', 'Cambia') })}${ed.select(`crew.activities.${i}.dice`, opt(DICE_WORDS), { label: L('Dice', 'Dadi') })}
        <span class="ed-k">${esc(L('1-3 · 4/5 · 6 · crit', '1-3 · 4/5 · 6 · crit'))}</span>${[0, 1, 2, 3].map((j) => `<input type="number" class="tiny" data-path="crew.activities.${i}.ladder.${j}" data-type="num" value="${esc(a.ladder?.[j] ?? '')}" aria-label="${j}">`).join('')}</div>
      ${ed.input(`crew.activities.${i}.text`, { label: L('What it says', 'Cosa dice'), cls: 'wide' })}</div>`).join('')}</div>${ed.addButton('crew.activities', 'activity', L('+ New activity', '+ Nuova attività'))}`;
  const claims = `<h4>${esc(L('Claims (the map round the lair)', 'Rivendicazioni (la mappa intorno al covo)'))}</h4>
    <div class="ed-row">${ed.input('crew.lair_at.0', { label: L('The lair: column', 'Il covo: colonna'), type: 'number', cls: 'tiny' })}${ed.input('crew.lair_at.1', { label: L('row', 'riga'), type: 'number', cls: 'tiny' })}</div>
    <div class="ed-list" data-list="crew.claims">${C.claims.map((c, i) => `<div class="ed-item ed-card">
      <div class="ed-row">${ed.input(`crew.claims.${i}.name`, { label: L('Name', 'Nome') })}${ed.input(`crew.claims.${i}.name_it`, { label: L('Name in Italian', 'Nome in italiano') })}${ed.input(`crew.claims.${i}.at.0`, { label: L('Column', 'Colonna'), type: 'opt', cls: 'tiny' })}${ed.input(`crew.claims.${i}.at.1`, { label: L('Row', 'Riga'), type: 'opt', cls: 'tiny' })}${ed.itemTools('crew.claims', i, C.claims.length)}</div>
      <div class="ed-checks">${ed.check_(`crew.claims.${i}.turf`, L('Turf (one less rep to grow)', 'Territorio (una reputazione in meno per crescere)'))}${ed.check_(`crew.claims.${i}.income`, L('Income each downtime (Tier dice, less heat)', 'Rendita a ogni pausa (dadi del Rango, meno il calore)'))}${ed.check_(`crew.claims.${i}.venue`, L('Can be run from the lair', 'Si può gestire dal covo'))}</div>
      <div class="ed-row">${ed.input(`crew.claims.${i}.payoff_coin`, { label: L('Coin on a payoff', 'Monete col bottino'), type: 'number', cls: 'short' })}${ed.input(`crew.claims.${i}.tags`, { label: L('…for scores of (words, commas)', '…per colpi di (parole, virgole)'), ph: 'burglary, robbery' })}${ed.input(`crew.claims.${i}.heat`, { label: L('Heat a score', 'Calore a colpo'), type: 'number', cls: 'short' })}${ed.input(`crew.claims.${i}.rep`, { label: L('Rep a score', 'Reputazione a colpo'), type: 'number', cls: 'short' })}</div>
      <div class="ed-row"><span class="ed-k">${esc(L('Dice for activities', 'Dadi per le attività'))}</span>${pairs(`crew.claims.${i}.dice`, actIds)}<span class="ed-k">${esc(L('Scale in a raid', 'Scala in un’incursione'))}</span>${pairs(`crew.claims.${i}.scale`, ['gangs'])}</div>
      ${ed.input(`crew.claims.${i}.text`, { label: L('What it gives', 'Cosa dà'), cls: 'wide' })}</div>`).join('')}</div>${ed.addButton('crew.claims', 'claim', L('+ New claim', '+ Nuova rivendicazione'))}`;
  const ups = `<h4>${esc(L('Upgrades that are not rooms', 'Migliorie che non sono stanze'))}</h4><div class="ed-list" data-list="crew.upgrades">${C.upgrades.map((u, i) => `<div class="ed-item ed-row">${ed.input(`crew.upgrades.${i}.name`, { label: L('Name', 'Nome') })}${ed.input(`crew.upgrades.${i}.boxes`, { label: L('Boxes', 'Caselle'), type: 'number', cls: 'tiny' })}${ed.input(`crew.upgrades.${i}.text`, { label: L('What it does', 'Cosa fa'), cls: 'grow' })}${ed.itemTools('crew.upgrades', i, C.upgrades.length)}</div>`).join('')}</div>${ed.addButton('crew.upgrades', 'upgrade', L('+ New upgrade', '+ Nuova miglioria'))}
    <p class="small">${esc(L('An upgrade with the id “composed” adds a stress box, “hardened” a trauma box.', 'Una miglioria con id “composed” aggiunge una casella di stress, “hardened” una di trauma.'))}</p>
    <h4>${esc(L('Gang types', 'Tipi di gang'))}</h4><div class="ed-list" data-list="crew.cohortTypes">${C.cohortTypes.map((x, i) => `<div class="ed-item ed-row">${ed.input(`crew.cohortTypes.${i}.name`, { label: L('Name', 'Nome') })}${ed.input(`crew.cohortTypes.${i}.text`, { label: L('Who they are', 'Chi sono'), cls: 'grow' })}${ed.itemTools('crew.cohortTypes', i, C.cohortTypes.length)}</div>`).join('')}</div>${ed.addButton('crew.cohortTypes', 'cohortType', L('+ New gang type', '+ Nuovo tipo di gang'))}`;
  const troubles = `<h4>${esc(L('Troubles (entanglements)', 'Guai (intralci)'))}</h4><div class="ed-list" data-list="crew.troubles">${C.troubles.map((x, i) => `<div class="ed-item ed-card">
      <div class="ed-row">${ed.input(`crew.troubles.${i}.name`, { label: L('Name', 'Nome') })}${ed.input(`crew.troubles.${i}.name_it`, { label: L('Name in Italian', 'Nome in italiano') })}${ed.select(`crew.troubles.${i}.faction`, opt(PICK_WORDS), { label: L('It falls on', 'Ricade su') })}${ed.check_(`crew.troubles.${i}.none`, L('Avoided with no such faction', 'Evitato se non c’è una fazione così'))}${ed.itemTools('crew.troubles', i, C.troubles.length)}</div>
      ${ed.input(`crew.troubles.${i}.text`, { label: L('What happens', 'Cosa succede'), cls: 'wide' })}
      <div class="ed-list" data-list="crew.troubles.${i}.choices">${x.choices.map((c, j) => {
        const P = `crew.troubles.${i}.choices.${j}`;
        return `<div class="ed-item ed-out"><div class="ed-row">${ed.input(`${P}.label`, { label: `${L('Choice', 'Scelta')} ${j + 1}`, cls: 'grow' })}${ed.check_(`${P}.default`, L('Taken if nobody chooses', 'Scelta se nessuno decide'))}${ed.input(`${P}.fortune`, { label: L('Fortune roll (dice)', 'Tiro di fortuna (dadi)'), type: 'opt', cls: 'tiny' })}${ed.itemTools(`crew.troubles.${i}.choices`, j, x.choices.length)}</div>
          <div class="ed-row"><span class="ed-k">${esc(L('It does', 'Fa'))}</span>${pairs(`${P}.effects`, EFFECT_KEYS)}</div>
          ${c.fortune !== null && c.fortune !== '' && c.fortune !== undefined ? `<div class="ed-row"><span class="ed-k">1-3</span>${pairs(`${P}.poor`, EFFECT_KEYS)}<span class="ed-k">4/5</span>${pairs(`${P}.partial`, EFFECT_KEYS)}<span class="ed-k">6</span>${pairs(`${P}.full`, EFFECT_KEYS)}</div>` : ''}</div>`;
      }).join('')}</div>${ed.addButton(`crew.troubles.${i}.choices`, 'choice', L('+ New choice', '+ Nuova scelta'))}</div>`).join('')}</div>${ed.addButton('crew.troubles', 'trouble', L('+ New trouble', '+ Nuovo guaio'))}
    <p class="small">${esc(L('Amounts may be sums of tier (the faction’s), crew_tier, wanted and heat, like -(wanted+3). Notes are words for the log.', 'Le quantità possono essere somme di tier (della fazione), crew_tier, wanted e heat, come -(wanted+3). Le note sono parole per il registro.'))}</p>`;
  const table = `<h4>${esc(L('The entanglement table', 'La tabella degli intralci'))}</h4><div class="ed-scroll"><table class="ed-table"><thead><tr><th>${esc(L('Heat from', 'Calore da'))}</th><th>${esc(L('to', 'a'))}</th><th>${esc(L('Roll from', 'Tiro da'))}</th><th>${esc(L('to', 'a'))}</th><th>${esc(L('Trouble', 'Guaio'))}</th><th>${esc(L('or', 'o'))}</th><th></th></tr></thead>
    <tbody data-list="crew.entanglements">${C.entanglements.map((e, i) => `<tr class="ed-item">${[['heat', 0], ['heat', 1], ['roll', 0], ['roll', 1]].map(([k, j]) => `<td><input type="number" class="tiny" data-path="crew.entanglements.${i}.${k}.${j}" data-type="num" value="${esc(e[k][j])}" aria-label="${k}"></td>`).join('')}
      ${[0, 1].map((j) => `<td><select data-path="crew.entanglements.${i}.options.${j}">${troubleOpts.map(([v, t]) => `<option value="${esc(v)}" ${e.options[j] === v ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></td>`).join('')}<td>${ed.itemTools('crew.entanglements', i, C.entanglements.length)}</td></tr>`).join('')}</tbody></table></div>${ed.addButton('crew.entanglements', 'entanglement', L('+ New row', '+ Nuova riga'))}
    <p class="small">${esc(L('Dice: the wanted level (none: two, keep the lower). Every heat and every roll needs exactly one row.', 'Dadi: il livello di ricercati (zero: due, tenete il più basso). Ogni calore e ogni tiro vogliono esattamente una riga.'))}</p>`;
  const facs = `<h4>${esc(L('Factions', 'Fazioni'))}</h4><div class="ed-list" data-list="crew.factions">${C.factions.map((f, i) => `<div class="ed-item ed-card"><div class="ed-row">${ed.input(`crew.factions.${i}.name`, { label: L('Name', 'Nome') })}${ed.input(`crew.factions.${i}.tier`, { label: L('Tier', 'Rango'), type: 'number', cls: 'tiny' })}${ed.select(`crew.factions.${i}.hold`, [[1, L('strong', 'salda')], [0, L('weak', 'debole')]], { label: L('Hold', 'Presa'), type: 'num' })}${ed.input(`crew.factions.${i}.status`, { label: L('Status (−3 to +3)', 'Rapporto (da −3 a +3)'), type: 'number', cls: 'tiny' })}${ed.itemTools('crew.factions', i, C.factions.length)}</div>
      ${ed.input(`crew.factions.${i}.text`, { label: L('Who they are', 'Chi sono'), cls: 'wide' })}
      ${f.clock ? `<div class="ed-row">${ed.input(`crew.factions.${i}.clock.name`, { label: L('Its clock', 'Il suo orologio') })}${ed.input(`crew.factions.${i}.clock.size`, { label: L('Segments', 'Spicchi'), type: 'number', cls: 'tiny' })}${ed.select(`crew.factions.${i}.clock.kind`, [['raid', L('ends in a raid', 'finisce con un’incursione')], ['claim', L('takes a claim', 'prende una rivendicazione')], ['grow', L('a Tier more', 'un Rango in più')], ['other', L('something else', 'altro')]], { label: L('When full', 'Quando è pieno') })}<button class="mini" data-act="crewClock" data-i="${i}">${esc(L('No clock', 'Niente orologio'))}</button></div>` : `<button class="mini" data-act="crewClock" data-i="${i}">${esc(L('+ A clock', '+ Un orologio'))}</button>`}</div>`).join('')}</div>${ed.addButton('crew.factions', 'faction', L('+ New faction', '+ Nuova fazione'))}
    <h4>${esc(L('Districts of the city', 'Quartieri della città'))}</h4><div class="ed-list" data-list="crew.districts">${C.districts.map((d, i) => `<div class="ed-item ed-row">${ed.input(`crew.districts.${i}.name`, { label: L('Name', 'Nome') })}${ed.input(`crew.districts.${i}.text`, { label: L('What it is', 'Cos’è'), cls: 'grow' })}${ed.itemTools('crew.districts', i, C.districts.length)}</div>`).join('')}</div>${ed.addButton('crew.districts', 'district', L('+ New district', '+ Nuovo quartiere'))}`;
  return `<div class="ed-grid">${ed.input('crew.name', { label: L('The crew’s rules, in a word', 'Le regole della banda, in breve') })}${ed.input('crew.text', { label: L('What they are', 'Cosa sono'), cls: 'wide' })}</div>
    ${numbers}${acts}${claims}${ups}${troubles}${table}${facs}
    <p><button class="danger mini" data-act="dropCrew">${esc(L('Make it a plain bastion again', 'Torna a un bastione semplice'))}</button></p>`;
}

/** The crew part of a facility's form (vault, defence, quarters, a hidden way in, training, a claim it houses). */
export function crewFacilityFields(ed, P) {
  const m = ed.model;
  const f = ed.get(P);
  if (!m.crew) return '';
  if (!f.crew) return `<p><button class="mini" data-act="facilityCrew" data-path="${P}">${esc(L('+ What it does for the crew', '+ Cosa fa per la banda'))}</button></p>`;
  const C = `${P}.crew`;
  return `<h4>${esc(L('For the crew', 'Per la banda'))}</h4><div class="ed-grid">
    ${ed.input(`${C}.vault`, { label: L('Coin it keeps, by size (e.g. 8, 16)', 'Monete che tiene, per dimensione (es. 8, 16)') })}
    ${ed.input(`${C}.secure`, { label: L('Defence dice, by size (e.g. 1, 2)', 'Dadi di difesa, per dimensione (es. 1, 2)') })}
    ${ed.input(`${C}.quarters`, { label: L('Dice: the crew at home', 'Dadi: la banda in casa'), type: 'number', cls: 'short' })}
    ${ed.input(`${C}.hidden`, { label: L('Dice the raiders lose', 'Dadi che perdono i predoni'), type: 'number', cls: 'short' })}
    ${ed.select(`${C}.train`, [['', '—'], ...XP_TRACKS.map((k) => [k, k])], { label: L('Training room for', 'Stanza d’allenamento per') })}
    ${ed.select(`${C}.claim`, [['', '—'], ...m.crew.claims.map((c) => [c.id, c.name || c.id])], { label: L('Houses the claim', 'Ospita la rivendicazione') })}
  </div>`;
}

export { FACTION_PICKS };
