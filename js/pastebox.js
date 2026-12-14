// The paste box: "Paste from your own book", in the rules editor. The group copies text from its
// own copy of a book (a PDF, an ebook, a scan's OCR) and pastes it here; js/paste.js reads it on
// this device. Steps: paste → check how it splits → say once what the book's labels mean (the
// "layout", kept as a label profile) → review each draft beside the text it came from → add.
// Nothing is added to the rules until the last step is confirmed, and a whole paste can be undone.
//
// Privacy: nothing pasted is sent anywhere. This file, like js/paste.js, never uses the network;
// the text is read here and kept only in the group's private package, when the group adds it.
// The box is optional: the forms stay, and it can be switched off (Settings, in the editor).
import { PasteSession, EXAMPLES, FACILITY_FIELDS, TABLE_FIELDS, VALUE_KINDS, SHIPPED_PROFILES, allProfiles, exportProfile, importProfile, findNamed, keyOf } from './paste.js';
import { NOTICE } from './book.js';
import { getLang, setLang, LANGS } from './i18n.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const W = {
  en: {
    title: 'Paste from your book', close: 'Close (nothing is added)', closeSure: 'Close the paste box? Nothing of this paste will be added.', lang: 'Language',
    privacy: 'Private: what you paste is read on this device and never sent anywhere. It is kept only in your group’s own rules, and only when you add it at the end.',
    steps: { paste: 'Paste', split: 'Split', labels: 'Labels', review: 'Review', done: 'Add' },
    howTitle: 'How it works', how: ['Open your own copy of the book (PDF or ebook) and copy a facility, many facilities, or a table.', 'Paste it in the box below and press “Read it”. Many at once? Check where each one starts (you can merge or split them).', 'The first time, tell the editor what your book’s labels mean (once: it remembers them as your layout).', 'Check each one beside the text it came from, then add them. Nothing is added before that.'],
    ocrNote: 'Text read from a scan (OCR) may have misread letters and numbers: those fields are marked “?” to check.',
    what: 'What are you pasting?', kinds: { auto: 'Let it guess (facilities or a table)', facilities: 'Facilities', events: 'An event table', levels: 'The level table', sizes: 'Sizes' },
    layout: 'Your book’s layout', autoLayout: 'Recognise it (leave this as it is)', layouts: 'Your layouts…', hideLayouts: 'Hide your layouts',
    ph: 'Paste here the text you copied from your own book…', read: 'Read it →', example: 'Try an invented example', cancel: 'Cancel', nothingYet: 'Nothing is added to your rules until you confirm at the end. Keys: Ctrl+Enter reads it.',
    empty: 'Paste some text first (or try the invented example).',
    splitTitle: 'Found {n} facilities', splitTitle1: 'Found 1 facility', splitHelp: 'Check where each one starts. Merge pieces that belong together, split one in two with ✂ on the line where the second starts, or leave out what is not a facility.',
    dropped: 'Left out as page headers, footers or page numbers: {n} lines', ocrSeen: 'This looks like text read from a scan (OCR): numbers were corrected here and there. Check the fields marked “?”.',
    merge: 'Merge with the one above', leaveOut: 'Leave out', putBack: 'Put back', lines: '{n} lines', showLines: 'Lines (✂ splits here)', splitHere: 'Split here: a new facility starts on this line',
    back: '← Back', next: 'Next →',
    labelsTitle: 'What your book’s labels mean', labelsHelp: 'Say once what each label of your book is. The editor remembers it as your layout and uses it the next time you paste.', labelsHelpNamed: 'Say what each new label of your book is. The editor adds it to your layout “{name}” for the next time.',
    yourLabel: 'Label in your book', example2: 'Example', means: 'It is', knownLabels: 'Labels already known ({n})', none: 'No labels found: the text is read as it is.',
    columnsTitle: 'The table’s columns', columnsHelp: 'Say what each column holds. The editor remembers it for the next table.',
    valuesTitle: 'Words to place', valuesHelp: 'These words are not in your rules yet. Say once what each one is; the editor remembers the answer.', foundAs: 'found as {what}', isA: 'is', named: 'named',
    remember: 'Remember and review →',
    nOfM: '{n} of {m}', toCheck: '{n} to check', accept: 'Accept and next', leaveThis: 'Leave this one out', prev: 'Previous', keys: 'Enter: accept and next · Tab: next field to check (marked “?”) · Esc: close', acceptRest: 'Accept all the rest as they are ({n})',
    fromText: 'From your text', fromTextHelp: 'Click a field to see the line it came from; click a line to go to its field.',
    new: 'new', unsure: 'check this',
    name: 'Name', category: 'Category', level: 'Minimum level', size: 'Size', space: 'Space', hirelings: 'Hirelings', cost: 'Build cost (gp)', days: 'Build days', source: 'Source / page', notes: 'Notes', orders: 'Orders', kind: 'Order kind', orderDays: 'Days', outcome: 'Outcome', makes: 'Makes (e.g. 1d4 Gadgets, 2d6 gp)', ocost: 'Costs (gp)', odays: 'Days', roll: 'Check', dc: 'Reach', addOrder: '+ Order', addOutcome: '+ Outcome', remove: 'Remove',
    tname: 'Table name', dice: 'Dice', from: 'From', to: 'To', whatHappens: 'What happens', more: 'More text', coinPlus: 'Coin +', coinMinus: 'Coin −', attack: 'Attack', rlevel: 'Level', zname: 'Name', bcoin: 'Build gp', bdays: 'Build days', ecoin: 'Enlarge gp', edays: 'Enlarge days',
    doneTitle: 'Ready to add', doneNone: 'Nothing accepted yet: go back to the review, or close.', addThem: 'Add them to my rules', backReview: '← Back to the review', closeNoAdd: 'Close without adding',
    sumFac: '{n} facilities to add', sumUpd: '{n} facilities replaced (same name: their ids stay)', sumTable: 'an event table', sumLevels: '{n} rows of the level table', sumSizes: '{n} sizes', sumCats: '{n} new categories', sumKinds: '{n} new order kinds', sumGoods: '{n} new goods',
    checks: 'Checks on your rules with these added (the same as the editor’s):', checksOk: 'No problems.', checksN: '{n} problems: you can add them and fix them in the forms.', notes2: '{n} notes',
    layoutSaved: 'Your layout “{name}” is remembered for the next paste.',
    yourLayouts: 'Your layouts', noLayouts: 'None yet: the first paste you add makes one.', shipped: 'Generic layouts (shipped, invented):', edit: 'Edit', export: 'Export', del: 'Delete', importL: 'Import a layout file', delSure: 'Delete the layout “{name}”?', words: '{n} words', labelsN: '{n} labels', layoutName: 'Layout name', importedL: 'Layout imported: {name}',
    fields: {
      name: 'Name', category: 'Category', level: 'Minimum level', size: 'Size', hirelings: 'Hirelings', cost: 'Build cost (gp, and days if it says)', days: 'Build days', orders: 'Order kinds it takes (a list)', order: 'An order: the label is its kind, the text what it does', outcome: 'An outcome of an order (makes, costs, days, check)', notes: 'Description (into the notes)', note: 'Prerequisite or other note (kept with its label)', source: 'Source / page', ignore: 'Leave it out',
      range: 'The roll (a range)', label: 'What happens', text: 'More text', space: 'Space', ecost: 'Cost to enlarge', edays: 'Days to enlarge', cat: 'Category', newCat: 'A new category: {name}',
    },
    vkinds: { size: 'a size', category: 'a category', order: 'an order kind', note: 'just a note', ignore: 'nothing: leave it out' },
    noRows: 'No rows found in this text. Go back and check what you pasted, or choose another kind of table.', undone: 'The paste was undone.', newLayout: 'My book’s layout',
  },
  it: {
    title: 'Incolla dal tuo manuale', close: 'Chiudi (non si aggiunge niente)', closeSure: 'Chiudere? Niente di quanto incollato sarà aggiunto.', lang: 'Lingua',
    privacy: 'Privato: ciò che incollate si legge su questo dispositivo e non si manda da nessuna parte. Resta solo nelle regole del vostro gruppo, e solo quando lo aggiungete alla fine.',
    steps: { paste: 'Incolla', split: 'Dividi', labels: 'Etichette', review: 'Controlla', done: 'Aggiungi' },
    howTitle: 'Come funziona', how: ['Aprite la vostra copia del manuale (PDF o ebook) e copiate una struttura, molte strutture, o una tabella.', 'Incollatela nel riquadro qui sotto e premete “Leggi”. Molte insieme? Controllate dove inizia ognuna (potete unirle o dividerle).', 'La prima volta dite all’editor cosa significano le etichette del vostro manuale (una volta sola: le ricorda come il vostro formato).', 'Controllate ognuna accanto al testo da cui viene, poi aggiungetele. Prima non si aggiunge niente.'],
    ocrNote: 'Il testo letto da una scansione (OCR) può avere lettere e numeri letti male: quei campi sono segnati “?” da controllare.',
    what: 'Cosa incollate?', kinds: { auto: 'Lascia indovinare (strutture o tabella)', facilities: 'Strutture', events: 'Una tabella degli eventi', levels: 'La tabella dei livelli', sizes: 'Dimensioni' },
    layout: 'Il formato del vostro manuale', autoLayout: 'Riconoscilo (lasciate così)', layouts: 'I vostri formati…', hideLayouts: 'Nascondi i formati',
    ph: 'Incollate qui il testo copiato dal vostro manuale…', read: 'Leggi →', example: 'Prova un esempio inventato', cancel: 'Annulla', nothingYet: 'Niente si aggiunge alle regole finché non confermate alla fine. Tasti: Ctrl+Invio legge.',
    empty: 'Prima incollate del testo (o provate l’esempio inventato).',
    splitTitle: 'Trovate {n} strutture', splitTitle1: 'Trovata 1 struttura', splitHelp: 'Controllate dove inizia ognuna. Unite i pezzi che vanno insieme, dividetene una in due con ✂ sulla riga dove inizia la seconda, o lasciate fuori ciò che non è una struttura.',
    dropped: 'Lasciate fuori come intestazioni, piè di pagina o numeri di pagina: {n} righe', ocrSeen: 'Sembra testo letto da una scansione (OCR): qua e là si sono corretti dei numeri. Controllate i campi segnati “?”.',
    merge: 'Unisci a quella sopra', leaveOut: 'Lascia fuori', putBack: 'Rimetti', lines: '{n} righe', showLines: 'Righe (✂ divide qui)', splitHere: 'Dividi qui: una nuova struttura inizia su questa riga',
    back: '← Indietro', next: 'Avanti →',
    labelsTitle: 'Cosa significano le etichette del manuale', labelsHelp: 'Dite una volta cos’è ogni etichetta del vostro manuale. L’editor lo ricorda come il vostro formato e lo usa la prossima volta.', labelsHelpNamed: 'Dite cos’è ogni nuova etichetta del vostro manuale. L’editor la aggiunge al vostro formato “{name}” per la prossima volta.',
    yourLabel: 'Etichetta nel manuale', example2: 'Esempio', means: 'È', knownLabels: 'Etichette già note ({n})', none: 'Nessuna etichetta: il testo si legge così com’è.',
    columnsTitle: 'Le colonne della tabella', columnsHelp: 'Dite cosa contiene ogni colonna. L’editor lo ricorda per la prossima tabella.',
    valuesTitle: 'Parole da collocare', valuesHelp: 'Queste parole non sono ancora nelle vostre regole. Dite una volta cos’è ognuna; l’editor ricorda la risposta.', foundAs: 'trovata come {what}', isA: 'è', named: 'col nome',
    remember: 'Ricorda e controlla →',
    nOfM: '{n} di {m}', toCheck: '{n} da controllare', accept: 'Accetta e avanti', leaveThis: 'Lascia fuori questa', prev: 'Precedente', keys: 'Invio: accetta e avanti · Tab: prossimo campo da controllare (segnato “?”) · Esc: chiudi', acceptRest: 'Accetta tutte le altre così come sono ({n})',
    fromText: 'Dal vostro testo', fromTextHelp: 'Cliccate un campo per vedere la riga da cui viene; cliccate una riga per andare al suo campo.',
    new: 'nuovo', unsure: 'da controllare',
    name: 'Nome', category: 'Categoria', level: 'Livello minimo', size: 'Dimensione', space: 'Spazio', hirelings: 'Salariati', cost: 'Costo di costruzione (mo)', days: 'Giorni di costruzione', source: 'Fonte / pagina', notes: 'Note', orders: 'Ordini', kind: 'Tipo di ordine', orderDays: 'Giorni', outcome: 'Esito', makes: 'Produce (es. 1d4 Aggeggi, 2d6 mo)', ocost: 'Costa (mo)', odays: 'Giorni', roll: 'Prova', dc: 'Da raggiungere', addOrder: '+ Ordine', addOutcome: '+ Esito', remove: 'Rimuovi',
    tname: 'Nome della tabella', dice: 'Dadi', from: 'Da', to: 'A', whatHappens: 'Cosa succede', more: 'Altro testo', coinPlus: 'Monete +', coinMinus: 'Monete −', attack: 'Attacco', rlevel: 'Livello', zname: 'Nome', bcoin: 'mo costruire', bdays: 'Giorni costruire', ecoin: 'mo ampliare', edays: 'Giorni ampliare',
    doneTitle: 'Pronto da aggiungere', doneNone: 'Ancora niente accettato: tornate al controllo, o chiudete.', addThem: 'Aggiungile alle mie regole', backReview: '← Torna al controllo', closeNoAdd: 'Chiudi senza aggiungere',
    sumFac: '{n} strutture da aggiungere', sumUpd: '{n} strutture sostituite (stesso nome: l’id resta)', sumTable: 'una tabella degli eventi', sumLevels: '{n} righe della tabella dei livelli', sumSizes: '{n} dimensioni', sumCats: '{n} nuove categorie', sumKinds: '{n} nuovi tipi di ordine', sumGoods: '{n} nuovi beni',
    checks: 'Controlli sulle regole con queste aggiunte (gli stessi dell’editor):', checksOk: 'Nessun problema.', checksN: '{n} problemi: potete aggiungerle e correggerli nei moduli.', notes2: '{n} note',
    layoutSaved: 'Il vostro formato “{name}” è ricordato per la prossima volta.',
    yourLayouts: 'I vostri formati', noLayouts: 'Ancora nessuno: il primo incolla che aggiungete ne crea uno.', shipped: 'Formati generici (inclusi, inventati):', edit: 'Modifica', export: 'Esporta', del: 'Elimina', importL: 'Importa un file di formato', delSure: 'Eliminare il formato “{name}”?', words: '{n} parole', labelsN: '{n} etichette', layoutName: 'Nome del formato', importedL: 'Formato importato: {name}',
    fields: {
      name: 'Nome', category: 'Categoria', level: 'Livello minimo', size: 'Dimensione', hirelings: 'Salariati', cost: 'Costo di costruzione (mo, e giorni se li dice)', days: 'Giorni di costruzione', orders: 'Tipi di ordine che accetta (un elenco)', order: 'Un ordine: l’etichetta è il tipo, il testo cosa fa', outcome: 'Un esito di un ordine (produce, costa, giorni, prova)', notes: 'Descrizione (nelle note)', note: 'Prerequisito o altra nota (con la sua etichetta)', source: 'Fonte / pagina', ignore: 'Lascia fuori',
      range: 'Il tiro (un intervallo)', label: 'Cosa succede', text: 'Altro testo', space: 'Spazio', ecost: 'Costo per ampliare', edays: 'Giorni per ampliare', cat: 'Categoria', newCat: 'Una nuova categoria: {name}',
    },
    vkinds: { size: 'una dimensione', category: 'una categoria', order: 'un tipo di ordine', note: 'solo una nota', ignore: 'niente: lasciala fuori' },
    noRows: 'Nessuna riga trovata in questo testo. Tornate indietro e controllate cosa avete incollato, o scegliete un altro tipo di tabella.', undone: 'L’incolla è stato annullato.', newLayout: 'Il formato del mio manuale',
  },
};

function T(key, vars) {
  let v = W[getLang()] || W.en;
  let e = W.en;
  for (const p of key.split('.')) { v = v?.[p]; e = e?.[p]; }
  const s = v ?? e ?? key;
  return typeof s === 'string' ? s.replace(/\{(\w+)\}/g, (_, k) => (vars && k in vars ? vars[k] : `{${k}}`)) : s;
}
export { T as pasteText };

const PREF = 'openbastion.editor.paste';
/** Whether the editor offers the paste box (a switch in the editor's settings; on by default). */
export function pasteOn() { try { return globalThis.localStorage?.getItem(PREF) !== 'off'; } catch { return true; } }
export function setPasteOn(on) { try { globalThis.localStorage?.setItem(PREF, on ? 'on' : 'off'); } catch { /* private mode: the switch lasts for this visit */ } }

/** Opens the paste box over the editor `ed`, for one of its steps ('facilities', 'events', 'levels', 'sizes'). */
export function openPasteBox(ed, target) {
  const pb = new PasteBox(ed, target);
  pb.mount();
  return pb;
}

const nm = (x) => (getLang() === 'it' && x?.name_it) || x?.name || '';
const amountsText = (list) => (list || []).map((g) => `${g.amount} ${g.good === 'Coin' ? 'gp' : g.good}`).join(', ');
const amountsBack = (text) => String(text || '').split(/[,;]/).map((s) => s.trim()).filter(Boolean).map((s) => {
  const m = /^(\S+)\s+(.+)$/.exec(s);
  if (!m) return { good: 'Coin', amount: s };
  return { good: /^(gp|mo|coin|coins|monete)$/i.test(m[2]) ? 'Coin' : m[2], amount: m[1] };
});

class PasteBox {
  constructor(ed, target) {
    this.ed = ed;
    this.target = target;
    this.kind = target === 'facilities' ? 'auto' : target;
    this.step = 'paste';
    this.text = '';
    this.profileId = 'auto';
    this.own = [...(ed.model.pasteProfiles || [])].map((p) => structuredClone(p));
    this.session = null;
    this.drafts = [];
    this.cur = 0;
    this.marks = new Map();
    this.showLayouts = false;
    this.editing = null;
    this.msg = '';
  }

  // ---- lifecycle

  async mount() {
    const el = document.createElement('div');
    el.id = 'pasteBox';
    el.className = 'pb';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'pbTitle');
    document.body.append(el);
    this.el = el;
    el.addEventListener('click', (e) => this.onClick(e));
    el.addEventListener('input', (e) => this.onInput(e));
    el.addEventListener('change', (e) => this.onInput(e, true));
    el.addEventListener('focusin', (e) => this.onFocus(e));
    this.render();
    setTimeout(() => el.querySelector('#pbText')?.focus(), 0);
    // The layouts kept in this browser (IndexedDB), with those in these rules.
    const lib = this.ed.host.library;
    if (lib?.profiles) {
      try {
        const kept = await lib.profiles();
        for (const p of kept) { const i = this.own.findIndex((x) => x.id === p.id); if (i < 0) this.own.push(p); else if ((p.updated || 0) > (this.own[i].updated || 0)) this.own[i] = p; }
        if (this.step === 'paste' && this.el.isConnected) this.renderKeepText();
      } catch { /* no IndexedDB: the layouts in these rules are enough */ }
    }
  }

  get open() { return !!this.el?.isConnected; }

  close(force = false) {
    if (!force && this.step !== 'paste' && this.marks.size && !confirm(T('closeSure'))) return;
    this.el.remove();
    this.ed.paste = null;
    this.ed.el.querySelector('[data-act="paste"]')?.focus();
  }

  // ---- events

  onKey(e) {
    const tag = e.target?.tagName;
    if (e.key === 'Escape') { e.preventDefault(); this.close(); return; }
    if (this.step === 'paste' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.text = this.el.querySelector('#pbText')?.value || this.text; this.read(); return; }
    if (this.step !== 'review') return;
    if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.isComposing && tag !== 'TEXTAREA' && !(tag === 'BUTTON' && e.target.id !== 'pbAccept')) {
      e.preventDefault();
      this.accept();
      return;
    }
    if (e.key === 'Tab') {
      const stops = [...this.el.querySelectorAll('.pb-form .pb-unsure input, .pb-form .pb-unsure select, .pb-form .pb-unsure textarea, .pb-form tr.pb-unsure input')];
      if (!stops.length) return;
      stops.push(this.el.querySelector('#pbAccept'));
      e.preventDefault();
      const k = stops.indexOf(document.activeElement);
      const n = e.shiftKey ? (k <= 0 ? stops.length - 1 : k - 1) : (k + 1) % stops.length;
      stops[n].focus();
      stops[n].select?.();
    }
  }

  onFocus(e) {
    const src = e.target.closest('[data-src]')?.dataset.src;
    const box = this.el.querySelector('.pb-src');
    if (!box) return;
    box.querySelectorAll('.hl').forEach((x) => x.classList.remove('hl'));
    if (!src) return;
    let firstLine = null;
    for (const i of src.split(',').filter(Boolean)) { const li = box.querySelector(`[data-line="${i}"]`); if (li) { li.classList.add('hl'); firstLine ||= li; } }
    firstLine?.scrollIntoView({ block: 'nearest' });
  }

  onInput(e, isChange = false) {
    const t = e.target;
    if (t.id === 'pbText') { this.text = t.value; return; }
    if (t.id === 'pbProfile') { this.profileId = t.value; return; }
    if (t.id === 'pbProfFile' && isChange) { this.importLayout(t.files[0]); return; }
    if (t.dataset.pbMap && isChange) { this.session.mapLabel(t.dataset.pbMap, t.value); this.renderBody(); return; }
    if (t.dataset.pbQ !== undefined && isChange) { this.answers[t.dataset.pbQ] = { ...this.answers[t.dataset.pbQ], as: t.value }; this.renderBody(); return; }
    if (t.dataset.pbQname !== undefined) { this.answers[t.dataset.pbQname] = { ...this.answers[t.dataset.pbQname], name: t.value }; return; }
    if (t.dataset.pbPname !== undefined) { const p = this.own.find((x) => x.id === t.dataset.pbPname); if (p) { p.name = t.value; if (isChange) this.keepLayout(p); } return; }
    if (t.dataset.pbPlabel !== undefined && isChange) { const p = this.own.find((x) => x.id === this.editing); if (p) { p.labels[t.dataset.pbPlabel] = t.value; this.keepLayout(p); } return; }
    if (t.dataset.f !== undefined) {
      const d = this.drafts[this.cur];
      this.setField(d, t.dataset.f, t.type === 'checkbox' ? t.checked : t.value);
      const box = t.closest('.pb-unsure');
      if (box) { box.classList.remove('pb-unsure'); box.classList.add('pb-seen'); }
    }
  }

  onClick(e) {
    const b = e.target.closest('button,[data-line]');
    if (!b) return;
    const d = b.dataset;
    if (d.line !== undefined && b.tagName !== 'BUTTON') {
      const f = [...this.el.querySelectorAll('.pb-form [data-src]')].find((x) => x.dataset.src.split(',').includes(d.line));
      (f?.matches('input,select,textarea') ? f : f?.querySelector('input,select,textarea'))?.focus();
      return;
    }
    if (d.lang) { setLang(d.lang); this.ed.host.onLang?.(d.lang); this.ed.render(); this.render(); return; }
    const act = d.pb;
    if (!act) return;
    const fn = this[`do_${act}`];
    if (fn) fn.call(this, d, b);
  }

  // ---- actions

  do_close() { this.close(); }
  do_kind({ kind }) { this.kind = kind; this.renderBody(); }
  do_example() {
    const k = this.kind === 'auto' ? 'facilities' : this.kind;
    this.text = EXAMPLES[k];
    const ta = this.el.querySelector('#pbText');
    if (ta) { ta.value = this.text; ta.focus(); }
  }
  do_read() { this.text = this.el.querySelector('#pbText')?.value ?? this.text; this.read(); }
  do_layouts() { this.showLayouts = !this.showLayouts; this.renderBody(); }
  do_go({ to }) { this.goStep(to); }
  do_merge({ i }) { this.session.merge(Number(i)); this.renderBody(); }
  do_skip({ i }) { this.session.toggleSkip(Number(i)); this.renderBody(); }
  do_split({ line }) { this.session.split(Number(line)); this.renderBody(); }
  do_toLabels() { this.enterLabels(); }
  do_remember() { this.enterReview(); }
  do_accept() { this.accept(); }
  do_skipDraft() { this.session.skip(this.drafts[this.cur].i); this.marks.set(this.cur, 'skip'); this.nextDraft(); }
  do_prev() { if (this.cur > 0) { this.cur--; this.renderBody(); this.focusForm(); } }
  do_pick({ k }) { this.cur = Number(k); this.renderBody(); this.focusForm(); }
  do_acceptRest() {
    this.drafts.forEach((d, k) => { if (!this.marks.has(k)) { this.session.accept(d.i, d); this.marks.set(k, 'ok'); } });
    this.goStep('done');
  }
  do_addOrder() { const d = this.drafts[this.cur]; d.orders.push({ verb: '', days: null, outcomes: [{ name: '', give: [], cost: 0, days: null, roll: '', dc: null, unsure: [] }] }); this.renderBody(); }
  do_addOutcome({ o }) { this.drafts[this.cur].orders[Number(o)].outcomes.push({ name: '', give: [], cost: 0, days: null, roll: '', dc: null, unsure: [] }); this.renderBody(); }
  do_rmOrder({ o }) { this.drafts[this.cur].orders.splice(Number(o), 1); this.renderBody(); }
  do_rmOutcome({ o, x }) { this.drafts[this.cur].orders[Number(o)].outcomes.splice(Number(x), 1); this.renderBody(); }
  do_rmRow({ r }) { this.drafts[this.cur].rows.splice(Number(r), 1); this.renderBody(); }
  do_backReview() { this.goStep('review'); }
  do_commit() {
    const r = this.session.commit();
    this.ed.applyPaste(r);
    this.close(true);
  }
  do_pedit({ id }) { this.editing = this.editing === id ? null : id; this.renderBody(); }
  do_pexport({ id }) {
    const p = this.own.find((x) => x.id === id);
    if (p) this.ed.host.download?.(`${keyOf(p.name).replace(/[^a-z0-9]+/g, '-') || 'layout'}.obprofile.json`, JSON.stringify(exportProfile(p), null, 1));
  }
  do_pdel({ id }) {
    const p = this.own.find((x) => x.id === id);
    if (!p || !confirm(T('delSure', { name: p.name }))) return;
    this.own = this.own.filter((x) => x.id !== id);
    this.ed.host.library?.removeProfile?.(id).catch(() => {});
    this.ed.setPasteProfiles(this.own);
    if (this.profileId === id) this.profileId = 'auto';
    this.renderBody();
  }
  do_pdelLabel({ key }) { const p = this.own.find((x) => x.id === this.editing); if (p) { delete p.labels[key]; this.keepLayout(p); this.renderBody(); } }
  do_pdelValue({ key }) { const p = this.own.find((x) => x.id === this.editing); if (p) { delete p.values[key]; this.keepLayout(p); this.renderBody(); } }
  do_pimport() { this.el.querySelector('#pbProfFile')?.click(); }

  async importLayout(file) {
    if (!file) return;
    try {
      const p = importProfile(JSON.parse(await file.text()));
      this.own = [...this.own.filter((x) => x.id !== p.id), p];
      this.keepLayout(p);
      this.msg = T('importedL', { name: p.name });
    } catch (e) { this.msg = e.message; }
    this.renderBody();
  }

  /** A layout edited by hand: kept in IndexedDB and in these rules. */
  keepLayout(p) {
    p.updated = Date.now();
    this.ed.host.library?.putProfile?.(p).catch(() => {});
    this.ed.setPasteProfiles(this.own);
  }

  read() {
    if (!this.text.trim()) { this.msg = T('empty'); this.renderBody(); return; }
    this.msg = '';
    this.session = new PasteSession({ model: this.ed.model, profiles: this.own, layoutName: T('newLayout') });
    this.session.read(this.text, { kind: this.kind, profileId: this.profileId, target: this.target });
    this.marks = new Map();
    this.cur = 0;
    this.answers = {};
    if (this.session.kind === 'facilities') this.goStep('split');
    else this.enterLabels();
  }

  enterLabels() {
    const s = this.session;
    const labs = s.labels();
    this.newKeys = new Set(labs.filter((l) => !l.known).map((l) => l.key));
    // Unknown labels start as their guess (shown, to be changed); questions follow from them.
    if (this.newKeys.size) s.mapAll();
    s.learned = false;
    this.answers = {};
    for (const q of s.questions()) this.answers[q.key] = { as: q.guess, name: q.text };
    if (!this.newKeys.size && !Object.keys(this.answers).length) { this.enterReview(); return; }
    this.goStep('labels');
  }

  enterReview() {
    const s = this.session;
    if (this.step === 'labels') {
      for (const [k, a] of Object.entries(this.answers || {})) s.answer(k, { as: a.as, name: a.name });
      if (this.newKeys?.size) s.learned = true;
    }
    this.drafts = s.drafts();
    this.marks = new Map();
    this.cur = 0;
    this.goStep('review');
  }

  accept() {
    const d = this.drafts[this.cur];
    if (!d) return;
    this.session.accept(d.i, d);
    this.marks.set(this.cur, 'ok');
    this.nextDraft();
  }

  nextDraft() {
    const n = this.drafts.length;
    for (let k = 1; k <= n; k++) { const j = (this.cur + k) % n; if (!this.marks.has(j)) { this.cur = j; this.renderBody(); this.focusForm(); return; } }
    this.goStep('done');
  }

  focusForm() {
    setTimeout(() => {
      const first = this.el.querySelector('.pb-form .pb-unsure input, .pb-form .pb-unsure textarea, .pb-form tr.pb-unsure input') || this.el.querySelector('#pbAccept');
      first?.focus();
      first?.select?.();
    }, 0);
  }

  goStep(step) {
    this.step = step;
    this.render();
    this.el.querySelector('.pb-body')?.scrollTo(0, 0);
    if (step === 'review') this.focusForm();
    else if (step === 'done') setTimeout(() => this.el.querySelector('[data-pb="commit"]')?.focus(), 0);
  }

  // ---- drafts

  setField(d, path, value) {
    const num = (v) => (v === '' ? null : Number(v));
    const p = path.split('.');
    if (d.kind === 'facility') {
      if (p[0] === 'notes') { d.notes = String(value).split('\n'); return; }
      if (p[0] === 'orders') {
        const o = d.orders[Number(p[1])];
        if (p[2] === 'verb') { o.verb = value; return; }
        if (p[2] === 'days') { o.days = num(value); return; }
        const x = o.outcomes[Number(p[3])];
        if (p[4] === 'makes') x.give = amountsBack(value);
        else if (['cost', 'days', 'dc'].includes(p[4])) x[p[4]] = p[4] === 'cost' ? Number(value) || 0 : num(value);
        else x[p[4]] = value;
        return;
      }
      d[p[0]] = ['level', 'hirelings', 'cost', 'days', 'space'].includes(p[0]) ? num(value) : value;
      return;
    }
    if (p[0] === 'rows') {
      const r = d.rows[Number(p[1])];
      if (d.kind === 'events') {
        if (p[2] === 'plus') r.give = value ? [{ good: 'Coin', amount: String(value) }] : [];
        else if (p[2] === 'minus') r.take = value ? [{ good: 'Coin', amount: String(value) }] : [];
        else if (p[2] === 'attack') r.attack = !!value;
        else r[p[2]] = ['min', 'max'].includes(p[2]) ? Number(value) : value;
      } else if (d.kind === 'levels') {
        if (p[2] === 'level') r.level = num(value); else r.counts[p[3]] = Number(value) || 0;
      } else if (p[2] === 'name') r.name = value;
      else if (p[2] === 'space') r.space = Number(value) || 0;
      else r[p[2]][p[3]] = Number(value) || 0;
      return;
    }
    d[p[0]] = value;
  }

  // ---- rendering

  render() {
    const steps = this.session?.kind === 'facilities' || (!this.session && this.kind !== 'events' && this.kind !== 'levels' && this.kind !== 'sizes') ? ['paste', 'split', 'labels', 'review', 'done'] : ['paste', 'labels', 'review', 'done'];
    const at = steps.indexOf(this.step);
    this.el.innerHTML = `
      <header class="pb-top">
        <h2 id="pbTitle">📋 ${esc(T('title'))}</h2>
        <ol class="pb-steps">${steps.map((s, i) => `<li class="${i === at ? 'on' : i < at ? 'past' : ''}" ${i === at ? 'aria-current="step"' : ''}><span class="n">${i < at ? '✓' : i + 1}</span>${esc(T(`steps.${s}`))}</li>`).join('')}</ol>
        <div class="pb-tools"><span class="lang" aria-label="${esc(T('lang'))}">${LANGS.map((l) => `<button data-lang="${l}" class="${getLang() === l ? 'on' : ''}">${l.toUpperCase()}</button>`).join('')}</span><button id="pbClose" class="primary" data-pb="close">✕ ${esc(T('close'))}</button></div>
      </header>
      <p class="pb-private" role="note">🔒 ${esc(T('privacy'))}</p>
      <div class="pb-body"></div>`;
    this.renderBody();
  }

  renderBody() {
    const body = this.el.querySelector('.pb-body');
    if (!body) return;
    body.innerHTML = this[`step_${this.step}`]();
    body.dataset.step = this.step;
  }

  renderKeepText() { this.text = this.el.querySelector('#pbText')?.value ?? this.text; this.renderBody(); }

  nav(back, next, nextLabel = T('next'), extra = '') {
    return `<div class="pb-nav">${back ? `<button data-pb="go" data-to="${back}">${esc(T('back'))}</button>` : '<span></span>'}${extra}${next ? `<button class="primary" data-pb="${next}">${esc(nextLabel)}</button>` : ''}</div>`;
  }

  step_paste() {
    const kinds = this.target === 'facilities' ? ['auto', 'facilities', 'events', 'levels', 'sizes'] : [this.target, 'facilities'];
    const profiles = allProfiles(this.own);
    const how = T('how');
    return `<section class="pb-sec">
      <details class="pb-help" open><summary>${esc(T('howTitle'))}</summary><ol>${how.map((x) => `<li>${esc(x)}</li>`).join('')}</ol><p class="small">${esc(T('ocrNote'))}</p></details>
      <div class="pb-row"><span class="pb-k">${esc(T('what'))}</span><span class="ed-seg pb-kinds">${kinds.map((k) => `<button data-pb="kind" data-kind="${k}" class="${this.kind === k ? 'on' : ''}" aria-pressed="${this.kind === k}">${esc(T(`kinds.${k}`))}</button>`).join('')}</span></div>
      <div class="pb-row"><label class="ed-f pb-layout"><span>${esc(T('layout'))}</span><select id="pbProfile"><option value="auto">${esc(T('autoLayout'))}</option>${profiles.map((p) => `<option value="${esc(p.id)}" ${this.profileId === p.id ? 'selected' : ''}>${esc(nm(p))}</option>`).join('')}</select></label><button class="mini" data-pb="layouts" aria-expanded="${this.showLayouts}">${esc(T(this.showLayouts ? 'hideLayouts' : 'layouts'))}</button></div>
      ${this.showLayouts ? this.layoutsPanel() : ''}
      <textarea id="pbText" class="pb-text" rows="12" spellcheck="false" placeholder="${esc(T('ph'))}" aria-label="${esc(T('ph'))}">${esc(this.text)}</textarea>
      ${this.msg ? `<p class="warn">${esc(this.msg)}</p>` : ''}
      <div class="pb-actions"><button class="primary" data-pb="read">${esc(T('read'))}</button><button data-pb="example">${esc(T('example'))}</button></div>
      <p class="small">${esc(T('nothingYet'))}</p>
    </section>`;
  }

  layoutsPanel() {
    const own = this.own.filter((p) => !p.builtin);
    const fieldOpts = (v) => FACILITY_FIELDS.map((f) => `<option value="${f}" ${v === f ? 'selected' : ''}>${esc(T(`fields.${f}`))}</option>`).join('');
    return `<div class="pb-layouts ed-card"><h4>${esc(T('yourLayouts'))}</h4>
      ${own.length ? own.map((p) => `<div class="pb-layoutrow"><label class="ed-f"><span>${esc(T('layoutName'))}</span><input data-pb-pname="${esc(p.id)}" value="${esc(p.name)}"></label>
        <small>${esc(T('labelsN', { n: Object.keys(p.labels).length }))} · ${esc(T('words', { n: Object.keys(p.values || {}).length }))}</small>
        <span class="pb-btools"><button class="mini" data-pb="pedit" data-id="${esc(p.id)}" aria-expanded="${this.editing === p.id}">${esc(T('edit'))}</button><button class="mini" data-pb="pexport" data-id="${esc(p.id)}">${esc(T('export'))}</button><button class="mini danger" data-pb="pdel" data-id="${esc(p.id)}">${esc(T('del'))}</button></span>
        ${this.editing === p.id ? `<table class="pb-map"><tbody>${Object.entries(p.labels).sort(([a], [b]) => Number(a in SHIPPED_PROFILES[0].labels) - Number(b in SHIPPED_PROFILES[0].labels)).map(([k, v]) => `<tr><td><b>${esc(k)}</b></td><td><select data-pb-plabel="${esc(k)}">${fieldOpts(v)}</select></td><td><button class="mini danger" data-pb="pdelLabel" data-key="${esc(k)}" aria-label="${esc(T('remove'))}">✕</button></td></tr>`).join('')}
          ${Object.entries(p.values || {}).map(([k, v]) => `<tr><td>“${esc(k)}”</td><td>${esc(T(`vkinds.${v.as}`))}${v.name ? `: ${esc(v.name)}` : ''}</td><td><button class="mini danger" data-pb="pdelValue" data-key="${esc(k)}" aria-label="${esc(T('remove'))}">✕</button></td></tr>`).join('')}</tbody></table>` : ''}</div>`).join('') : `<p class="small">${esc(T('noLayouts'))}</p>`}
      <p class="small">${esc(T('shipped'))} ${allProfiles([]).map((p) => esc(nm(p))).join(' · ')}</p>
      <div class="pb-actions"><button class="mini" data-pb="pimport">${esc(T('importL'))}</button><input type="file" id="pbProfFile" accept=".json,application/json" hidden></div>
    </div>`;
  }

  step_split() {
    const s = this.session;
    const L = s.lines;
    const live = s.blocks.filter((b) => !b.skip).length;
    return `<section class="pb-sec">
      <h3>${esc(live === 1 ? T('splitTitle1') : T('splitTitle', { n: live }))}</h3>
      <p class="pb-lead">${esc(T('splitHelp'))}</p>
      ${s.norm.ocr ? `<p class="warn">${esc(T('ocrSeen'))}</p>` : ''}
      ${s.norm.dropped.length ? `<details class="pb-dropped"><summary>${esc(T('dropped', { n: s.norm.dropped.length }))}</summary><ul>${s.norm.dropped.map((x) => `<li><code>${esc(x.text.trim())}</code></li>`).join('')}</ul></details>` : ''}
      <ol class="pb-blocks">${s.blocks.map((b, i) => {
        const lines = L.slice(b.start, b.end).map((x, k) => ({ x, j: b.start + k })).filter(({ x }) => x.t);
        return `<li class="pb-block ${b.skip ? 'off' : ''}">
          <div class="pb-bhead"><b>${esc(b.title || '…')}</b> <small>${esc(T('lines', { n: lines.length }))}</small>
            <span class="pb-btools">${i ? `<button class="mini" data-pb="merge" data-i="${i}">⤒ ${esc(T('merge'))}</button>` : ''}<button class="mini" data-pb="skip" data-i="${i}">${esc(T(b.skip ? 'putBack' : 'leaveOut'))}</button></span></div>
          <p class="pb-peek">${esc(lines.slice(1, 3).map(({ x }) => x.t).join(' · ').slice(0, 160))}</p>
          <details><summary>${esc(T('showLines'))}</summary><ol class="pb-lines">${lines.map(({ x, j }, k) => `<li>${k ? `<button class="mini pb-cut" data-pb="split" data-line="${j}" title="${esc(T('splitHere'))}" aria-label="${esc(T('splitHere'))}">✂</button>` : '<span class="pb-cut"></span>'}<span>${esc(x.t)}</span></li>`).join('')}</ol></details>
        </li>`;
      }).join('')}</ol>
      ${this.nav('paste', 'toLabels')}
    </section>`;
  }

  fieldOptions(selected) {
    if (TABLE_FIELDS[this.session.kind]) {
      const list = TABLE_FIELDS[this.session.kind];
      if (this.session.kind === 'levels') {
        const cats = this.ed.model.categories.map((c) => `cat:${c.name}`);
        const opts = [...new Set([...(selected?.startsWith('cat:') ? [selected] : []), ...cats])];
        return `${opts.map((v) => `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(findNamed(this.ed.model.categories, v.slice(4)) ? `${T('fields.cat')}: ${v.slice(4)}` : T('fields.newCat', { name: v.slice(4) }))}</option>`).join('')}<option value="ignore" ${selected === 'ignore' ? 'selected' : ''}>${esc(T('fields.ignore'))}</option>`;
      }
      return list.map((f) => `<option value="${f}" ${f === selected ? 'selected' : ''}>${esc(T(`fields.${f}`))}</option>`).join('');
    }
    return FACILITY_FIELDS.map((f) => `<option value="${f}" ${f === selected ? 'selected' : ''}>${esc(T(`fields.${f}`))}</option>`).join('');
  }

  step_labels() {
    const s = this.session;
    const labs = s.labels();
    const table = !!TABLE_FIELDS[s.kind];
    const fresh = labs.filter((l) => this.newKeys.has(l.key));
    const known = labs.filter((l) => !this.newKeys.has(l.key));
    const row = (l) => `<tr class="${this.newKeys.has(l.key) ? 'pb-ask' : ''}"><td><b>${esc(l.text)}</b> <small>×${l.count}</small></td><td class="pb-ex">${esc(l.example || '')}</td><td><select data-pb-map="${esc(l.key)}" aria-label="${esc(l.text)}">${this.fieldOptions(l.field || l.guess)}</select></td></tr>`;
    const head = `<thead><tr><th>${esc(T('yourLabel'))}</th><th>${esc(T('example2'))}</th><th>${esc(T('means'))}</th></tr></thead>`;
    const qs = table ? [] : s.questions();
    for (const q of qs) this.answers[q.key] ||= { as: q.guess, name: q.text };
    const lists = { size: this.ed.model.sizes, category: this.ed.model.categories, order: this.ed.model.orderKinds };
    const profName = s.profile.name;
    return `<section class="pb-sec">
      <h3>${esc(T(table ? 'columnsTitle' : 'labelsTitle'))}</h3>
      <p class="pb-lead">${esc(table ? T('columnsHelp') : s.profile.builtin ? T('labelsHelp') : T('labelsHelpNamed', { name: profName }))}</p>
      ${fresh.length ? `<div class="ed-scroll"><table class="pb-map">${head}<tbody>${fresh.map(row).join('')}</tbody></table></div>` : `<p class="small">${esc(T('none'))}</p>`}
      ${known.length ? `<details class="pb-known"><summary>${esc(T('knownLabels', { n: known.length }))}</summary><div class="ed-scroll"><table class="pb-map">${head}<tbody>${known.map(row).join('')}</tbody></table></div></details>` : ''}
      ${qs.length ? `<h4>${esc(T('valuesTitle'))}</h4><p class="small">${esc(T('valuesHelp'))}</p>
        <ul class="pb-qs">${qs.map((q) => {
          const a = this.answers[q.key];
          const list = lists[a.as];
          return `<li class="pb-ask"><span class="pb-qword">“<b>${esc(q.text)}</b>” <small>(${esc(T('foundAs', { what: T(`vkinds.${q.from}`) }))}, ×${q.count})</small></span>
            <label class="ed-f bare"><span>${esc(T('isA'))}</span><select data-pb-q="${esc(q.key)}" aria-label="“${esc(q.text)}” ${esc(T('isA'))}">${VALUE_KINDS.map((k) => `<option value="${k}" ${a.as === k ? 'selected' : ''}>${esc(T(`vkinds.${k}`))}</option>`).join('')}</select></label>
            ${list ? `<label class="ed-f bare"><span>${esc(T('named'))}</span><input data-pb-qname="${esc(q.key)}" value="${esc(a.name)}" list="pbl-${a.as}" size="14" aria-label="${esc(T('named'))}">${findNamed(list, a.name) ? '' : ` <i class="pb-new">${esc(T('new'))}</i>`}</label>` : ''}</li>`;
        }).join('')}</ul>
        ${Object.entries(lists).map(([k, l]) => `<datalist id="pbl-${k}">${l.map((x) => `<option value="${esc(x.name)}">`).join('')}</datalist>`).join('')}` : ''}
      ${this.nav(s.kind === 'facilities' ? 'split' : 'paste', 'remember', T('remember'))}
    </section>`;
  }

  step_review() {
    const d = this.drafts[this.cur];
    if (!d) return `<section class="pb-sec"><p>${esc(T('doneNone'))}</p>${this.nav('paste', null)}</section>`;
    const n = this.drafts.length;
    const unsureN = this.unsureCount(d);
    const left = this.drafts.filter((x, k) => !this.marks.has(k) && k !== this.cur).length;
    const list = n > 1 ? `<nav class="pb-list" aria-label="${esc(T('steps.review'))}">${this.drafts.map((x, k) => `<button data-pb="pick" data-k="${k}" class="${k === this.cur ? 'on' : ''} ${this.marks.get(k) || ''}">${this.marks.get(k) === 'ok' ? '✓' : this.marks.get(k) === 'skip' ? '–' : this.unsureCount(x) ? '?' : '•'} ${esc(x.name || x.title || `${k + 1}`)}</button>`).join('')}</nav>` : '';
    const L = this.session.lines;
    const from = d.kind === 'facility' ? d.start : 0;
    const to = d.kind === 'facility' ? d.end : L.length;
    const src = `<aside class="pb-src"><h4>${esc(T('fromText'))}</h4><p class="small">${esc(T('fromTextHelp'))}</p><ol class="pb-lines">${L.slice(from, to).map((x, k) => (x.t ? `<li data-line="${from + k}" class="${x.ocr ? 'ocr' : ''}">${esc(x.t)}</li>` : '')).join('')}</ol></aside>`;
    return `<section class="pb-sec pb-review ${n > 1 ? 'many' : ''}">
      ${list}
      <div class="pb-form">
        <div class="pb-count"><b>${esc(T('nOfM', { n: this.cur + 1, m: n }))}</b>${unsureN ? ` <span class="pb-flag">? ${esc(T('toCheck', { n: unsureN }))}</span>` : ''}</div>
        ${d.kind === 'facility' ? this.facilityForm(d) : this.tableForm(d)}
        <div class="pb-actions"><button class="primary" id="pbAccept" data-pb="accept">${esc(T('accept'))} ↵</button><button data-pb="skipDraft">${esc(T('leaveThis'))}</button><button data-pb="prev" ${this.cur ? '' : 'disabled'}>← ${esc(T('prev'))}</button></div>
        <p class="pb-keys small">${esc(T('keys'))}</p>
        ${left ? `<p><button class="mini" data-pb="acceptRest">${esc(T('acceptRest', { n: left + (this.marks.has(this.cur) ? 0 : 1) }))}</button></p>` : ''}
      </div>
      ${src}
    </section>`;
  }

  unsureCount(d) {
    if (d.kind === 'facility') return d.unsure.size + d.orders.reduce((a, o) => a + o.outcomes.filter((x) => x.unsure?.length).length, 0);
    return (d.unsure?.size || 0) + d.rows.filter((r) => r.unsure?.size).length;
  }

  /** One field of the review form; `unsure` marks it to check, `isNew` says it will be added to the rules. */
  fld(path, label, value, { type = 'text', unsure = false, isNew = false, src = [], list = '', cls = '', attrs = '' } = {}) {
    const v = value === null || value === undefined ? '' : value;
    const input = type === 'textarea' ? `<textarea data-f="${path}" rows="3">${esc(v)}</textarea>` : `<input data-f="${path}" type="${type}" value="${esc(v)}" ${list ? `list="${list}"` : ''} ${type === 'number' ? 'inputmode="decimal" step="any"' : ''} ${attrs}>`;
    return `<label class="ed-f ${cls} ${unsure ? 'pb-unsure' : ''}" data-src="${src.join(',')}"><span>${esc(label)}${unsure ? ` <i class="pb-q" title="${esc(T('unsure'))}">?</i>` : ''}${isNew ? ` <i class="pb-new">${esc(T('new'))}</i>` : ''}</span>${input}</label>`;
  }

  facilityForm(d) {
    const m = this.ed.model;
    const u = (f) => d.unsure.has(f);
    const S = (f) => d.src[f] || [];
    const newSize = d.size && !findNamed(m.sizes, d.size);
    const newCat = d.category && !findNamed(m.categories, d.category);
    const orders = d.orders.map((o, j) => `<div class="pb-order ${!o.verb ? 'pb-unsure' : ''}" data-src="${o.i ?? ''}">
      <div class="ed-row">${this.fld(`orders.${j}.verb`, T('kind'), o.verb, { list: 'pbl-kinds', unsure: !o.verb, isNew: o.verb && !findNamed(m.orderKinds, o.verb), src: [o.i ?? ''] })}${this.fld(`orders.${j}.days`, T('orderDays'), o.days, { type: 'number', cls: 'short', src: [o.i ?? ''] })}<button class="mini danger" data-pb="rmOrder" data-o="${j}" aria-label="${esc(T('remove'))}">✕</button></div>
      ${o.outcomes.map((x, k) => {
        const xu = (f) => (x.unsure || []).includes(f);
        const P = `orders.${j}.outcomes.${k}`;
        return `<div class="pb-out"><div class="ed-row">${this.fld(`${P}.name`, `${T('outcome')} ${k + 1}`, x.name, { unsure: xu('name'), src: [x.i] })}${this.fld(`${P}.makes`, T('makes'), amountsText(x.give), { cls: 'grow', src: [x.i], unsure: (x.give || []).some((g) => g.isNew), isNew: (x.give || []).some((g) => g.isNew) })}</div>
          <div class="ed-row">${this.fld(`${P}.cost`, T('ocost'), x.cost || '', { type: 'number', cls: 'short', unsure: xu('cost'), src: [x.i] })}${this.fld(`${P}.days`, T('odays'), x.days, { type: 'number', cls: 'short', src: [x.i] })}${this.fld(`${P}.roll`, T('roll'), x.roll, { cls: 'short', unsure: xu('roll'), src: [x.i], attrs: 'placeholder="1d20"' })}${this.fld(`${P}.dc`, T('dc'), x.dc, { type: 'number', cls: 'short', src: [x.i] })}<button class="mini danger" data-pb="rmOutcome" data-o="${j}" data-x="${k}" aria-label="${esc(T('remove'))}">✕</button></div></div>`;
      }).join('')}
      <button class="mini ed-new" data-pb="addOutcome" data-o="${j}">${esc(T('addOutcome'))}</button>
    </div>`).join('');
    return `<div class="pb-fac">
      ${this.fld('name', T('name'), d.name, { unsure: u('name'), src: S('name'), cls: 'wide' })}
      <div class="ed-grid">
        ${this.fld('category', T('category'), d.category, { list: 'pbl-cats', unsure: u('category'), isNew: newCat, src: S('category') })}
        ${this.fld('level', T('level'), d.level, { type: 'number', unsure: u('level'), src: S('level') })}
        ${this.fld('size', T('size'), d.size, { list: 'pbl-sizes', unsure: u('size'), isNew: newSize, src: S('size') })}
        ${newSize ? this.fld('space', `${T('space')}${m.settings.space_unit ? ` (${m.settings.space_unit})` : ''}`, d.space, { type: 'number', src: S('size') }) : ''}
        ${this.fld('hirelings', T('hirelings'), d.hirelings, { type: 'number', unsure: u('hirelings'), src: S('hirelings') })}
        ${this.fld('cost', T('cost'), d.cost, { type: 'number', unsure: u('cost'), src: S('cost') })}
        ${this.fld('days', T('days'), d.days, { type: 'number', src: S('cost') })}
        ${this.fld('source', T('source'), d.source, { unsure: u('source'), src: S('source') })}
      </div>
      ${this.fld('notes', T('notes'), (d.notes || []).join('\n'), { type: 'textarea', unsure: u('notes'), src: S('notes'), cls: 'wide' })}
      <h4>${esc(T('orders'))}</h4>
      ${orders}
      <button class="mini ed-new" data-pb="addOrder">${esc(T('addOrder'))}</button>
      <datalist id="pbl-cats">${m.categories.map((c) => `<option value="${esc(c.name)}">`).join('')}</datalist>
      <datalist id="pbl-sizes">${m.sizes.map((c) => `<option value="${esc(c.name)}">`).join('')}</datalist>
      <datalist id="pbl-kinds">${m.orderKinds.map((c) => `<option value="${esc(c.name)}">`).join('')}</datalist>
    </div>`;
  }

  tableForm(d) {
    if (!d.rows.length) return `<p class="warn">${esc(T('noRows'))}</p>`;
    const cell = (r, j, f, v, { type = 'text', unsure = false, cls = '' } = {}) => `<td class="${unsure ? 'pb-unsure' : ''}"><input data-f="rows.${j}.${f}" type="${type}" value="${esc(v ?? '')}" class="${cls}" aria-label="${esc(f)}" ${type === 'number' ? 'inputmode="decimal"' : ''}></td>`;
    const tr = (r, j, cells) => `<tr class="${r.unsure?.size ? 'pb-unsure' : ''}" data-src="${(r.src || []).join(',')}">${cells}<td><button class="mini danger" data-pb="rmRow" data-r="${j}" aria-label="${esc(T('remove'))}">✕</button></td></tr>`;
    if (d.kind === 'events') {
      return `<div class="ed-row">${this.fld('name', T('tname'), d.name, { src: d.src.name, unsure: !d.name })}${this.fld('dice', T('dice'), d.dice, { cls: 'short', unsure: d.unsure.has('dice') })}</div>
        <div class="ed-scroll"><table class="pb-rows"><thead><tr><th>${esc(T('from'))}</th><th>${esc(T('to'))}</th><th>${esc(T('whatHappens'))}</th><th>${esc(T('more'))}</th><th>${esc(T('coinPlus'))}</th><th>${esc(T('coinMinus'))}</th><th>${esc(T('attack'))}</th><th></th></tr></thead><tbody>
        ${d.rows.map((r, j) => tr(r, j, `${cell(r, j, 'min', r.min, { type: 'number', cls: 'tiny', unsure: r.unsure.has('range') })}${cell(r, j, 'max', r.max, { type: 'number', cls: 'tiny', unsure: r.unsure.has('range') })}${cell(r, j, 'label', r.label, { unsure: r.unsure.has('label') })}${cell(r, j, 'text', r.text)}${cell(r, j, 'plus', r.give?.find((g) => g.good === 'Coin')?.amount, { cls: 'tiny', unsure: r.unsure.has('effects') })}${cell(r, j, 'minus', r.take?.find((g) => g.good === 'Coin')?.amount, { cls: 'tiny', unsure: r.unsure.has('effects') })}<td class="${r.unsure.has('effects') ? 'pb-unsure' : ''}"><input type="checkbox" data-f="rows.${j}.attack" ${r.attack ? 'checked' : ''} aria-label="${esc(T('attack'))}"></td>`)).join('')}
        </tbody></table></div>`;
    }
    if (d.kind === 'levels') {
      const cols = d.columns.filter((c) => c.field.startsWith('cat:'));
      return `<div class="ed-scroll"><table class="pb-rows"><thead><tr><th>${esc(T('rlevel'))}</th>${cols.map((c) => `<th>${esc(c.field.slice(4))}${findNamed(this.ed.model.categories, c.field.slice(4)) ? '' : ` <i class="pb-new">${esc(T('new'))}</i>`}</th>`).join('')}<th></th></tr></thead><tbody>
        ${d.rows.map((r, j) => tr(r, j, `${cell(r, j, 'level', r.level, { type: 'number', cls: 'tiny', unsure: r.unsure.has('level') })}${cols.map((c) => cell(r, j, `counts.${c.j}`, r.counts[c.j], { type: 'number', cls: 'tiny' })).join('')}`)).join('')}
        </tbody></table></div>`;
    }
    return `<div class="ed-scroll"><table class="pb-rows"><thead><tr><th>${esc(T('zname'))}</th><th>${esc(T('space'))}</th><th>${esc(T('bcoin'))}</th><th>${esc(T('bdays'))}</th><th>${esc(T('ecoin'))}</th><th>${esc(T('edays'))}</th><th></th></tr></thead><tbody>
      ${d.rows.map((r, j) => tr(r, j, `${cell(r, j, 'name', r.name, { unsure: r.unsure.has('name') })}${cell(r, j, 'space', r.space, { type: 'number', cls: 'tiny', unsure: r.unsure.has('space') })}${cell(r, j, 'build.coin', r.build.coin, { type: 'number', cls: 'tiny' })}${cell(r, j, 'build.days', r.build.days, { type: 'number', cls: 'tiny' })}${cell(r, j, 'enlarge.coin', r.enlarge.coin, { type: 'number', cls: 'tiny' })}${cell(r, j, 'enlarge.days', r.enlarge.days, { type: 'number', cls: 'tiny' })}`)).join('')}
      </tbody></table></div>`;
  }

  step_done() {
    const s = this.session;
    if (!s.accepted.size) return `<section class="pb-sec"><h3>${esc(T('doneTitle'))}</h3><p>${esc(T('doneNone'))}</p><div class="pb-actions"><button class="primary" data-pb="backReview">${esc(T('backReview'))}</button><button data-pb="close">${esc(T('closeNoAdd'))}</button></div></section>`;
    // A trial commit, to show what will change and what the checks say: the editor's model is not touched.
    const learned = s.learned;
    const r = s.commit();
    s.learned = learned;
    const S = r.summary;
    const lines = [
      S.added && T('sumFac', { n: S.added }), S.updated && T('sumUpd', { n: S.updated }), S.tables && T('sumTable'), S.levels && T('sumLevels', { n: S.levels }), S.sizes && T('sumSizes', { n: S.sizes }),
      S.categories && T('sumCats', { n: S.categories }), S.kinds && T('sumKinds', { n: S.kinds }), S.goods && T('sumGoods', { n: S.goods }),
    ].filter(Boolean);
    const probs = this.ed.checkOther(r.model);
    const errs = probs.filter((p) => !p.warn);
    const warns = probs.filter((p) => p.warn);
    return `<section class="pb-sec">
      <h3>${esc(T('doneTitle'))}</h3>
      <ul class="pb-sum">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
      <p class="small">${esc(T('checks'))}</p>
      ${errs.length ? `<p class="warn">${esc(T('checksN', { n: errs.length }))}</p><ul class="pb-probs">${errs.slice(0, 8).map((p) => `<li>${esc(p.message)}</li>`).join('')}</ul>` : `<p class="ok">✓ ${esc(T('checksOk'))}${warns.length ? ` (${esc(T('notes2', { n: warns.length }))})` : ''}</p>`}
      ${r.profile ? `<p class="small">${esc(T('layoutSaved', { name: r.profile.name }))}</p>` : ''}
      <p class="ed-private">🔒 ${esc(NOTICE[getLang()] || NOTICE.en)}</p>
      <div class="pb-actions"><button class="primary" data-pb="commit">${esc(T('addThem'))}</button><button data-pb="backReview">${esc(T('backReview'))}</button><button data-pb="close">${esc(T('closeNoAdd'))}</button></div>
    </section>`;
  }
}
