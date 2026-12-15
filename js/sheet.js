// The printable bastion sheet: one page (the two maps, facilities, staff, stores, defenders and
// defence, what waits) and the turn log after it. A pure function of the bastion, so the tests
// render it too; style.css's print rules lay it out for paper, in black and white.
import { t, tr, num, getLang } from './i18n.js';
import { lineText, resName, facName, defenderName, charName, sizeName } from './text.js';
import { abovePlan, belowPlan, storeyPlan, storeysOf, storeyName, planBounds } from './plan.js';
import { rectCells } from './blueprint.js';
import { defenseOf, areaOf, staffAt, staffRoom, facDef, seasonOf, turnDays, housing, storageCap, sizeOf, levelOf } from './engine.js';
import { crewSheet, crewWhen } from './crewui.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const L = (en, it) => (getLang() === 'it' ? it : en);

/** The sheet's HTML. `images`: { above, below } data URLs of the two maps (optional). */
export function sheetHTML(state, ctx, { images = {}, turns = 12 } = {}) {
  const facs = Object.values(state.facilities).sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  const def = defenseOf(state, ctx, 'wilds');
  const deep = defenseOf(state, ctx, 'deep');
  // The stores the bastion has (coin and food always).
  const stores = Object.values(ctx.cat.resources).filter((r) => r.scope === 'global' && !r.id.includes('Switch') && !r.id.startsWith('Labour') && ((state.stores[r.id] || 0) >= 0.05 || r.id === 'Coin' || r.id === 'Bastion.Food'));
  const people = Object.values(state.staff);
  const wages = people.reduce((a, s) => a + (s.role === 'skilled' ? Number(ctx.params.srd_wage_skilled || 0) : Number(ctx.params.srd_wage_untrained || 0)), 0);
  const byKind = {};
  for (const d of Object.values(state.defenders)) byKind[d.kind] = (byKind[d.kind] || 0) + 1;
  const original = ctx.packages.every((p) => p.origin === 'shipped');
  // Rules shipped with the game besides OpenBastion's own (rules/forged): named on the sheet.
  const alt = ctx.packages.find((p) => p.kind === 'bastion' && p.id !== 'openbastion' && p.origin === 'shipped') || null;
  const own = ctx.packages.filter((p) => p.private);
  const sys = ctx.sys;
  const rows = (list) => list.join('');
  // Plans drawn in black and white (js/plan.js); a picture may be given instead.
  const map = (src, svg, label, cls) => `<figure class="sh-map ${cls}">${src ? `<img src="${src}" alt="${esc(label)}">` : svg ? `<div class="sh-plan">${svg}</div>` : `<div class="sh-noimg">${esc(label)}</div>`}<figcaption>${esc(label)}</figcaption></figure>`;
  let plans = { above: null, below: null };
  if (state.site !== 'building') try { plans = { above: abovePlan(state, ctx), below: belowPlan(state, ctx) }; } catch { /* a picture-less sheet */ }
  const status = (f) => (f.status === 'building' || f.status === 'repairing' ? t(`status_${f.status}`, { n: f.left }) : t(`status_${f.status}`));
  const log = state.log.slice(-turns).reverse();
  return `<article class="sheet" lang="${getLang()}">
  <section class="sh-page">
    <header class="sh-head">
      <div>
        <h1>${esc(state.name)}</h1>
        <p>${esc([state.location.place, state.location.world].filter(Boolean).join(', ') || (ctx.crew ? L('A crew’s lair', 'Il covo di una banda') : L('A bastion', 'Un bastione')))} · ${ctx.crew ? esc(crewWhen(state)) : `${t('day', { n: state.day })} · ${t('turn', { n: state.turn })} · ${t(`season_${seasonOf(state, ctx)}`)} · ${t('nextTurn', { n: (Math.floor(state.day / turnDays(state, ctx)) + 1) * turnDays(state, ctx) })}`}</p>
        <p>${L('Party', 'Gruppo')}: ${esc(state.characters.map((c) => c.name + (c.player ? ` (${c.player})` : '')).join(', ') || '—')} · ${L('Preset', 'Preimpostazione')}: ${esc(tr(ctx.cat.presets.find((p) => p.id === state.settings.preset)) || state.settings.preset)}</p>
      </div>
      ${ctx.crew ? `<div class="sh-score"><b>${['0', 'I', 'II', 'III', 'IV', 'V', 'VI'][state.stores['Crew.Tier'] || 0]}</b><span>${L('Tier', 'Rango')}</span></div>` : `<div class="sh-score"><b>${num(state.stores['Bastion.Renown'] || 0)}</b><span>${t('renown')}</span></div>`}
    </header>
    ${state.site === 'building' ? buildingMaps(state, ctx, images, map) : `<div class="sh-maps">${map(images.above, plans.above, t('above'), 'above')}${map(images.below, plans.below, t('below'), 'below')}</div>`}
    <div class="sh-cols">
      <section>
        <h2>${ctx.crew ? L('Rooms of the lair', 'Stanze del covo') : L('Facilities', 'Strutture')} (${facs.length})</h2>
        ${sys ? bookTable(state, ctx, facs, status) : `<table class="sh-table"><thead><tr><th>${L('Facility', 'Struttura')}</th><th>${t('size')}</th><th>${t('order')}</th><th>${t('staff')}</th><th>${t('status')}</th></tr></thead><tbody>
        ${rows(facs.map((f) => {
          const d = facDef(ctx, f);
          const room = staffRoom(state, ctx, f);
          const at = staffAt(state, f.id);
          const st = ['skilled', 'untrained'].filter((r) => room[r]).map((r) => `${at.filter((s) => s.role === r).length}/${room[r]} ${t(r)}`).join(', ') || '—';
          return `<tr><td>${esc(tr(d))}${f.owner ? ` <small>(${esc(charName(state, f.owner))})</small>` : ''}<br><small>${f.at[0].startsWith('r:') ? esc(roomWhere(state, f)) : f.view === 'above' ? t('above') : t('below')}</small></td><td>${areaOf(state, f)}</td><td>${esc(f.order ? tr(d.orders[f.order]) : '—')}</td><td>${st}</td><td>${esc(status(f))}</td></tr>`;
        }))}
        </tbody></table>`}
        ${sys && state.characters.length && !ctx.crew ? `<p><small>${esc(state.characters.map((c) => `${c.name}: ${L('level', 'livello')} ${levelOf(state, ctx, c.id)}`).join(' · '))}</small></p>` : ''}
        ${ctx.crew ? crewSheet(state, ctx) : `<h2>${L('Hirelings', 'Salariati')}</h2>
        ${sys ? `<p>${facs.filter((f) => f.status !== 'building').reduce((a, f) => a + (facDef(ctx, f).hirelings || 0), 0)} ${L('(those that come with the facilities)', '(quelli che arrivano con le strutture)')}</p>` : `<p>${L('Skilled', 'Qualificati')} ${people.filter((s) => s.role === 'skilled').length} · ${L('untrained', 'non qualificati')} ${people.filter((s) => s.role === 'untrained').length} · ${L('without a post', 'senza posto')} ${people.filter((s) => !s.at).length} · ${L('pay', 'paga')} ${num(wages)} ${t('gp')}/${L('day', 'giorno')}</p>`}`}
      </section>
      ${ctx.crew ? '' : `<section>
        <h2>${L('Stores', 'Scorte')}</h2>
        <table class="sh-table sh-stores"><tbody>
        ${rows(stores.map((r) => `<tr><td>${esc(resName(ctx, r.id))}</td><td class="n">${num(state.stores[r.id] || 0)}</td><td><small>${esc(r.id === 'Coin' ? t('gp') : r.unit || '')}</small></td></tr>`))}
        </tbody></table>
        ${sys ? '' : `<p><small>${L('Goods kept', 'Merci conservabili')}: ${num(storageCap(state, ctx))} ${L('of each', 'per tipo')}</small></p>`}
        <h2>${t('defenders')} (${Object.keys(state.defenders).length}${housing(state, ctx) === Infinity ? '' : `/${housing(state, ctx)}`})</h2>
        <table class="sh-table"><tbody>
        ${rows(Object.entries(byKind).map(([k, n]) => { const c = ctx.cat.creatures[ctx.cat.defenders[k].creature]; return `<tr><td>${n} × ${esc(defenderName(ctx, k))}</td><td><small>CR ${esc(c?.cr)}, ${c?.xp} XP</small></td></tr>`; })) || `<tr><td>—</td></tr>`}
        </tbody></table>
        ${sys ? bookAttackLine(ctx) : `<p class="sh-def">${t('defenceSum', { n: num(def.total) })} ${L('above ground', 'in superficie')}, ${num(deep.total)} ${L('below', 'sottoterra')}:<br><small>${esc(def.parts.map((p) => `${p.what === 'defenders' ? defenderName(ctx, p.kind) : p.what === 'facility' ? facName(ctx, p.type) : L('villagers', 'abitanti')} ${num(p.n)}`).join(' + ') || '0')}${def.factors.length ? ` (${def.factors.map((f) => `${f.what} ×${num(f.k, 2)}`).join(', ')})` : ''}</small></p>`}
        ${state.pending.length || state.foretold ? `<h2>${L('Waiting', 'In sospeso')}</h2><ul>${state.pending.map((p) => `<li>${esc(L('A choice', 'Una scelta'))}: ${esc(p.options.map((id) => tr(ctx.script.decisions.find((d) => d.id === id), 'label')).join(' / '))}</li>`).join('')}${state.foretold ? `<li>${esc(t('foretold', { what: tr(state.foretold, 'label') }))}</li>` : ''}</ul>` : ''}
      </section>`}
    </div>
    <footer class="sh-foot">
      ${own.length ? `<p class="sh-own"><b>${L('Rules: your group’s own (private).', 'Regole: del vostro gruppo (private).')}</b> ${esc(L(own[0].notice || '', own[0].notice_it || own[0].notice || ''))}</p>` : ''}
      <p>${original && alt ? L(`Rules: ${esc(tr(alt))}, shipped with OpenBastion.`, `Regole: ${esc(tr(alt))}, fornite con OpenBastion.`) : original ? L('Rules: the original OpenBastion rules (GlassBox packages written for this game).', 'Regole: le regole originali di OpenBastion (pacchetti GlassBox scritti per questo gioco).') : L('Rules: the group’s own rules package, loaded by the group and its own responsibility.', 'Regole: un pacchetto di regole del gruppo, caricato dal gruppo e sotto la sua responsabilità.')} ${esc(ctx.packages.map((p) => `${tr(p)} ${p.version}`).join(' + '))}.</p>
      ${ctx.attribution.map((a) => `<p class="sh-attr">${esc(a)}</p>`).join('')}
    </footer>
  </section>
  <section class="sh-page sh-log">
    <h2>${t('log')} — ${esc(state.name)}</h2>
    ${log.length ? log.map((e) => `<div class="sh-turn"><h3>${e.staged ? L('Staged by the DM', 'Organizzato dal Master') : ctx.crew ? L(`Downtime ${e.turn + 1}`, `Pausa ${e.turn + 1}`) : t('turnN', { n: e.turn + 1 })}${ctx.crew ? '' : ` · ${t('dayN', { n: e.day })} · ${t(`season_${e.season}`)}`}</h3>
      ${(e.actions || []).length ? `<p class="sh-acts">${esc((e.actions || []).map((l) => lineText(l, state, ctx)).filter(Boolean).join(' '))}</p>` : ''}
      <ul>${e.lines.map((l) => `<li>${esc(lineText(l, state, ctx))}</li>`).join('')}</ul>
      ${Object.keys(e.stores || {}).length ? `<p class="sh-delta">${esc(Object.entries(e.stores).filter(([k]) => !k.includes('Switch')).map(([k, v]) => `${resName(ctx, k)} ${v > 0 ? '+' : ''}${num(v)}`).join(' · '))}</p>` : ''}</div>`).join('') : `<p>${t('noLog')}</p>`}
  </section>
</article>`;
}

/** One building: a plan of every storey (a picture of the building first, if one is given). */
function buildingMaps(state, ctx, images, map) {
  const L2 = (en, it) => (getLang() === 'it' ? it : en);
  const storeys = storeysOf(state.plan);
  let plans = [];
  try { const bounds = planBounds(state.plan); plans = storeys.map((s) => ({ s, svg: storeyPlan(state, ctx, s, { bounds }) })); } catch { /* a picture-less sheet */ }
  const style = { stone: L2('stone keep', 'mastio di pietra'), timber: L2('timber hall', 'sala di legno'), dwarven: L2('dwarven hold', 'rocca nanica'), elven: L2('elven spire', 'guglia elfica'), desert: L2('desert fort', 'forte del deserto') }[state.plan.style] || state.plan.style;
  return `<p class="sh-site">${L2('One building', 'Un solo edificio')}: ${esc(style)} · ${L2('one square is 5 feet', 'un quadretto è 5 piedi')}</p>
    <div class="sh-maps sh-storeys">${images.building ? map(images.building, null, L2('The building', 'L’edificio'), 'building') : ''}${plans.map((p) => map(null, p.svg, storeyName(p.s, getLang()), `storey s${p.s + 1}`)).join('')}</div>`;
}

/** Where a facility of one building is: its room and storey. */
function roomWhere(state, f) {
  const r = state.plan?.rooms[Number(f.at[0].slice(2))];
  if (!r) return '';
  const n = rectCells(r.rects).length;
  return `${r.name ? `${r.name}, ` : ''}${storeyName(r.s, getLang()).toLowerCase()} · ${n} ${getLang() === 'it' ? 'quadretti' : 'sq'}`;
}

/** The facilities of a bastion system: category and level, size, order and its work, hirelings. */
function bookTable(state, ctx, facs, status) {
  const L = (en, it) => (getLang() === 'it' ? it : en);
  const unit = tr(ctx.sys, 'space_unit') || '';
  return `<table class="sh-table"><thead><tr><th>${L('Facility', 'Struttura')}</th><th>${L('Category', 'Categoria')}</th><th>${t('size')}</th><th>${t('order')}</th><th>${L('Hirelings', 'Salariati')}</th><th>${t('status')}</th></tr></thead><tbody>
  ${facs.map((f) => {
    const d = facDef(ctx, f);
    const z = sizeOf(ctx, f);
    const o = f.order && d.orders[f.order];
    const x = o && f.task?.option ? o.outcomes?.find((y) => y.id === f.task.option) : null;
    const cat = ctx.sys.categories[d.category];
    return `<tr><td>${esc(tr(d))}${f.owner ? ` <small>(${esc(charName(state, f.owner))})</small>` : ''}${d.source ? `<br><small>${esc(d.source)}</small>` : ''}</td>
      <td>${esc(cat ? tr(cat) : '—')}${d.level ? ` <small>${L('lv', 'liv')} ${d.level}</small>` : ''}</td>
      <td>${z ? `${esc(sizeName(ctx, z.id))}${z.space ? ` <small>${z.space} ${esc(unit)}</small>` : ''}` : '—'}</td>
      <td>${o ? `${esc(tr(o))}${x ? ` <small>(${esc(tr(x))})</small>` : ''}${f.task ? ` <small>${L(`${f.task.left} days left`, `mancano ${f.task.left} giorni`)}</small>` : ''}` : '—'}<br><small>${esc(Object.values(d.orders).map((y) => tr(y)).join(', '))}</small></td>
      <td>${d.hirelings || 0}</td><td>${esc(status(f))}</td></tr>`;
  }).join('')}
  </tbody></table>`;
}

/** A bastion system's attack rule, in a line. */
function bookAttackLine(ctx) {
  const L = (en, it) => (getLang() === 'it' ? it : en);
  const A = ctx.sys.attack;
  if (!A || A.method === 'none') return `<p class="sh-def">${L('No attacks in these rules.', 'Nessun attacco in queste regole.')}</p>`;
  if (A.method === 'sum') return `<p class="sh-def">${L('Attacks: OpenBastion’s sum (raiders’ threat against the defence).', 'Attacchi: la somma di OpenBastion (minaccia dei predoni contro la difesa).')}</p>`;
  const mods = A.modifiers.map((m) => `${tr(ctx.cat.facilities[m.facility])} ${m.dice > 0 ? '+' : ''}${m.dice}`).join(', ');
  return `<p class="sh-def">${esc(tr(A) || L('An attack', 'Un attacco'))}: ${esc(A.count.text || A.count.value)} d${A.sides}${mods ? ` (${esc(mods)})` : ''}; ${L('each', 'ogni')} ${A.lose_on.join(L(' or ', ' o '))} ${L('takes a defender', 'toglie un difensore')}${A.undefended_damage ? `; ${L('with none', 'senza difensori')}: ${A.undefended_damage} ${L('damaged', 'danneggiate')}` : ''}.</p>`;
}
