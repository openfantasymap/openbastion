// The rules editor: "bring your own book". A group that owns a book with bastion rules types
// them in here, for itself: forms for the settings, categories, sizes, the level table, order
// kinds, goods, facilities (one form each, with their orders and outcomes), event tables and the
// attack rule; problems shown as you type (the model's own checks, then the JSON Schema, GlassBox
// and the system's checks on the package it makes); a trial on a test bastion or a copy of the
// current one; saving in this browser (IndexedDB, js/library.js) with automatic backups; export
// and import of a package file to pass round the group; the generated TOML and .gbx to read or
// download. The model and the package are js/book.js's; the editor only shows and edits them.
//
// Nothing in the editor names any book's content: the help says what each field means, and the
// "source/page" fields are for the group to say where in their own book a rule is.
//
// "Paste from your book" (js/pastebox.js, js/paste.js) is an optional way in: on the facilities,
// event tables, sizes and level table steps, text copied from the group's own book is read on the
// device, reviewed, and only then added; a whole paste can be undone. Optionally, for one paste
// at a time, the user can have it extracted by a language model through their own OpenRouter
// account (js/extract.js, js/openrouter.js); a switch in the settings hides that option.
import {
  blankModel, blankCategory, blankSize, blankLevel, blankKind, blankGood, blankFacility, blankOrder, blankOutcome, blankTable, blankRow, blankDefender,
  ensureIds, duplicateFacility, toPackage, fromPackage, checkModel, rulesFile, readRulesFile, trialRun, SUGGESTED_VERBS, NOTICE, DEFAULTS,
} from './book.js';
import { packageHash, loadPackages, compileRules, RulesError } from './package.js';
import { crewWords, crewSection, crewFacilityFields, CREW_ADD, blankCrew, blankFacilityCrew } from './crewedit.js';
import { apply, facDef, turnDays, CommandError } from './engine.js';
import { lineText } from './text.js';
import { getLang, setLang, LANGS } from './i18n.js';
import { forget } from './places.js';
import { openPasteBox, pasteOn, setPasteOn, llmOffered, setLlmOffered } from './pastebox.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ---------------------------------------------------------------------------------------------
// Words

const W = {
  en: {
    title: 'Rules editor', subtitle: 'Bring your own book', close: 'Close the editor', help: 'Help', saved: 'Saved in this browser {time}', saving: 'Saving…', notSaved: 'Not saved: {why}', readOnly: 'Read only: these are the rules of the Dungeon Master’s room.',
    purpose: 'Type your group’s bastion rules in from your own book, then play with them. Follow the numbered steps; “+ New facility” is under step 7, and “📋 Paste from your book” there fills the forms from text you copy from your own PDF or ebook. Everything is saved in this browser as you type.',
    privacy: 'Private: what you type is your group’s own, from your own book, for your private use. It stays in this browser, and what you paste is read on this device unless you choose to extract it with your own OpenRouter account; share it only within your group. Do not publish it.',
    next: 'Next step →', prev: '← Back', problems: 'Problems', noProblems: 'No problems: these rules can be used.', warnings: 'notes', show: 'Show', go: 'Go there',
    steps: { settings: 'Book & settings', categories: 'Categories', sizes: 'Sizes', levels: 'Level table', orders: 'Order kinds', goods: 'Goods', facilities: 'Facilities', events: 'Event tables', attacks: 'Defenders & attacks', try: 'Try it', share: 'Use & share with your group', advanced: 'Advanced' },
    helps: {
      settings: 'Name your rules and say which book they come from (for your group: title, edition). The turn is how many days pass between two bastion turns; 7 is offered, 10 is OpenBastion’s own. Switches set what is on when a bastion starts; the Dungeon Master can change them at the table (menu › Presets and switches).',
      categories: 'Categories group facilities that follow the same rules: for instance some you build with coin and some a character gains as they rise in level. “Counts” means the level table limits how many of this category a character may have. “Acquired by” says whether they are built (cost and days) or granted (free, at once). “Can be enlarged” lets them grow to a bigger size.',
      sizes: 'Named sizes, smallest first. Space is how much room the facility takes, in the unit you name in Settings. Build is the cost and days to build a facility of this size; Enlarge is the cost and days to grow one into this size from the size before it.',
      levels: 'One row for each level where something changes. In each category that counts, the number of facilities a character of at least that level may have. A facility can also need a minimum level by itself (in its own form).',
      orders: 'Order kinds are the verbs a facility can be told to do. Each facility lists the kinds it takes, and each order has its own outcomes. You may start from a few suggested plain verbs, or type your own.',
      goods: 'What orders and events make or cost, besides coin: items, trade goods, information. A unit (flasks, bundles) and a value in gp are optional.',
      facilities: 'One form for each facility. Category, minimum level and size decide who may have it and what it costs; hirelings are how many work there. Orders: choose a kind, then add its outcomes: what it makes, what it costs, how many days it takes (empty: one turn), and a check if your book asks for one (dice, the number to reach, and what you get on a miss). Notes and source/page are for your group (where in your book it is).',
      events: 'An event table is rolled with its dice at the end of a turn, when its condition holds: every turn (or every few), when one order kind was given to every facility that can take it, when any facility was given it, or only when the Dungeon Master rolls by hand. Each row is a range of the roll and what happens: goods gained or lost, facilities damaged, an attack, a note.',
      attacks: 'Defenders are creatures from the SRD that guard the bastion (orders can bring them, or the Dungeon Master hires them). The attack rule: OpenBastion’s own sum (raiders’ threat against the defence), or dice: roll a number of dice, each showing one of the faces you list takes a defender; facilities can add or remove dice; with no defenders, facilities are damaged instead.',
      try: 'A test bastion builds one of each facility, gives each its first order and plays a few turns, with costs and building time off. Trying on your current bastion plays one turn on a copy: nothing is saved.',
      share: 'Use these rules for a new bastion, or for the current one if it fits. Export a package file to send to your group (only to your group). In an online room, the Dungeon Master’s rules go to the players of the room, who cannot edit them.',
      advanced: 'The files these forms make: an ordinary GlassBox package (RULES-FORMAT.md). You can read and download them, edit them by hand and import them again (menu › Rules › Import your own rules).',
    },
    name: 'Name', nameIt: 'Name in Italian (optional)', id: 'Id', version: 'Version', source: 'Your book (title, edition)', sourcePh: 'e.g. the book your group owns', description: 'Description (optional)',
    turn: 'Days in a turn', turnDefault: 'OpenBastion’s 10 days', turn7: '7 days', turnOther: 'Other', startCoin: 'Starting coin (gp)', startLevel: 'Characters start at level', spaceUnit: 'Unit of space', spaceUnitPh: 'e.g. squares', spaceSquares: 'One building: 5-ft squares per unit of space (1 if blank)', roomFit: 'One building: a room too small for its size', fitRefuse: 'is refused', fitWarn: 'is allowed with a warning', fitOff: 'is not checked', furnish: 'One building: furnished as', roomKind: 'One building: stands in', furnishAuto: 'by its name (or plain)', roomsAny: 'any room, tower or yard', roomsRoom: 'a walled room (or tower)', roomsCellar: 'a cellar', roomsTower: 'a tower', roomsYard: 'a yard',
    landCosts: 'Land and digging (OpenBastion’s map)', tileCost: 'A tile (gp)', villageCost: 'A village tile (gp)', digCost: 'Digging, per cell (gp)',
    switches: 'On when a bastion starts', useGates: 'Level gates', useEvents: 'Event tables', useAttacks: 'Attacks',
    add: '+ Add', remove: 'Remove', up: 'Move up', down: 'Move down', duplicate: 'Duplicate', none: '— none —', empty: 'Nothing here yet.',
    newCategory: '+ New category', counts: 'Counts in the level table', acquire: 'Acquired by', acquireBuild: 'building (cost and days)', acquireGrant: 'being granted (free, at once)', enlargeable: 'Can be enlarged',
    newSize: '+ New size', space: 'Space', build: 'Build', enlarge: 'Enlarge to it', coin: 'gp', days: 'days',
    newLevel: '+ New level row', level: 'Level', noCountingCats: 'No category counts yet: tick “Counts in the level table” on a category first.',
    newKind: '+ New order kind', suggested: 'Add the suggested plain verbs', suggestedNote: 'craft, empower, harvest, maintain, recruit, research, trade: only the words; you write what each does.',
    newGood: '+ New good', unit: 'Unit', value: 'Value (gp)',
    newFacility: '+ New facility', search: 'Search facilities', facilityN: '{n} facilities', noFacility: 'No facilities yet. Press “📋 Paste from your book” to bring them in from your own PDF or ebook, or “+ New facility” to type the first one.', pick: 'Choose a facility on the list, or add one.', backToList: '← All facilities',
    category: 'Category', minLevel: 'Minimum level', size: 'Size', hirelings: 'Hirelings', ownCost: 'Its own build cost (empty: its size’s)', notes: 'Notes (for your group)', sourcePage: 'Source / page', sourcePagePh: 'where it is in your book',
    orders: 'Orders', newOrder: '+ New order', kind: 'Kind', orderName: 'Name (optional)', orderDays: 'Days (empty: one turn)', repeat: 'Starts again when done', outcomes: 'Outcomes', newOutcome: '+ New outcome',
    outcome: 'Outcome', makes: 'Makes', cost: 'Costs (gp)', check: 'Check (dice)', dc: 'Reach', onFail: 'On a miss', defendersFrom: 'Defenders', more: '+', good: 'good', amount: 'how many (3, 1d4…)',
    keys: 'Keys: Alt+N new facility · Alt+D duplicate · Alt+↑/↓ move · / search', addGood: 'New good named…',
    newTable: '+ New table', dice: 'Dice', when: 'Rolls', whenTurn: 'every turn', whenEvery: 'every', whenEveryTurns: 'turns', whenAll: 'when this order kind was given to every facility that takes it:', whenAny: 'when any facility was given this order kind:', whenManual: 'only when the Dungeon Master rolls it', chance: 'Chance it is rolled (0–1)',
    rows: 'Rows', newRow: '+ New row', from: 'From', to: 'To', label: 'What happens', gives: 'Gives', takes: 'Takes', damage: 'Facilities damaged', attack: 'An attack', attackDice: 'its dice', defLose: 'Defenders lost', note: 'Note',
    defenders: 'Defenders', newDefender: '+ New defender', creature: 'SRD creature', hire: 'Hire (gp)',
    method: 'Attack rule', methodNone: 'No attacks', methodSum: 'OpenBastion’s sum (raiders’ threat against the defence)', methodDice: 'Dice: some faces take a defender',
    attackName: 'Name of an attack', diceCount: 'Number of dice (or dice for it)', sides: 'Sides of each die', loseOn: 'Faces that take a defender (e.g. 1, 2)', undefended: 'With no defenders: facilities damaged', modifiers: 'Facilities that change the dice', newModifier: '+ New modifier', diceChange: 'dice (+ or −)', each: 'for each one', raiders: 'Raiders', newRaider: '+ New raider', count: 'How many',
    tryTest: 'Try on a test bastion (3 turns)', tryCurrent: 'Try one turn on a copy of my bastion', tryProblems: 'Fix the problems first (they are listed below).', tryNothing: 'Nothing happened.', tryIncompatible: 'Your bastion has facilities these rules do not know: {list}. Try a test bastion, or start a new bastion with these rules.', tryDone: 'What happened:',
    useNew: 'Found a new bastion with these rules', useHere: 'Use them for this bastion', useHereNo: 'This bastion has facilities these rules do not have ({list}): found a new one.', dmOnlyUse: 'Only the Dungeon Master chooses the rules.',
    exportFile: 'Export a package file (.obrules.json)', importFile: 'Import a package file', importAs: 'Imported as {name}.', backups: 'Automatic backups', restore: 'Restore', noBackups: 'No backups yet: one is kept every few minutes while you type.', whyEdit: 'while editing', whyRestore: 'before a restore', whyImport: 'before an import', whyDelete: 'when deleted',
    files: 'The generated files', download: 'Download', downloadAll: 'Download the package file',
    lang: 'Language', oneOrder: '1 order', nOrders: '{n} orders', outDays: 'Days (empty: the order’s)',
    paste: 'Paste from your book', pasteWhy: { facilities: 'Copy facilities from your own PDF or ebook and paste them: the forms fill in, you check them.', events: 'Copy an event table from your own PDF or ebook and paste it.', sizes: 'Copy the sizes (a table) from your own book and paste them.', levels: 'Copy the level table from your own book and paste it.' },
    pasteSwitch: 'Offer “Paste from your book” in the editor', editorSwitches: 'In this editor (this browser only)',
    llmSwitch: 'Offer “Extract with a language model” in the paste box (optional, off each time until you turn it on; it sends the pasted text to OpenRouter under your own account)',
    pasted: 'Added from your paste: {what}.', undoPaste: 'Undo the paste', undoPasteNote: 'puts the rules back as they were before it', dismiss: 'Hide', pastedFac: '{n} facilities', pastedUpd: '{n} replaced', pastedTable: 'an event table', pastedLevels: '{n} level rows', pastedSizes: '{n} sizes', undone: 'The paste was undone: the rules are as they were before it.',
  },
  it: {
    title: 'Editor delle regole', subtitle: 'Porta il tuo manuale', close: 'Chiudi l’editor', help: 'Aiuto', saved: 'Salvato in questo browser {time}', saving: 'Salvataggio…', notSaved: 'Non salvato: {why}', readOnly: 'Sola lettura: sono le regole della stanza del Master.',
    purpose: 'Inserite le regole del bastione del vostro gruppo dal vostro manuale, poi giocateci. Seguite i passi numerati; “+ Nuova struttura” è al passo 7, e lì “📋 Incolla dal tuo manuale” riempie i moduli dal testo che copiate dal vostro PDF o ebook. Tutto si salva in questo browser mentre scrivete.',
    privacy: 'Privato: ciò che inserite è del vostro gruppo, dal vostro manuale, per uso privato. Resta in questo browser, e ciò che incollate si legge su questo dispositivo a meno che scegliate di estrarlo col vostro account OpenRouter; condividetelo solo nel gruppo. Non pubblicatelo.',
    next: 'Passo successivo →', prev: '← Indietro', problems: 'Problemi', noProblems: 'Nessun problema: queste regole si possono usare.', warnings: 'note', show: 'Mostra', go: 'Vai',
    steps: { settings: 'Manuale e impostazioni', categories: 'Categorie', sizes: 'Dimensioni', levels: 'Tabella dei livelli', orders: 'Tipi di ordine', goods: 'Beni', facilities: 'Strutture', events: 'Tabelle degli eventi', attacks: 'Difensori e attacchi', try: 'Prova', share: 'Usa e condividi nel gruppo', advanced: 'Avanzate' },
    helps: {
      settings: 'Date un nome alle regole e dite da quale manuale vengono (per il gruppo: titolo, edizione). Il turno è quanti giorni passano tra due turni del bastione; si offre 7, 10 è quello di OpenBastion. Gli interruttori dicono cosa è acceso quando nasce un bastione; il Master può cambiarli al tavolo (menu › Preimpostazioni e interruttori).',
      categories: 'Le categorie raggruppano strutture con le stesse regole: per esempio alcune si costruiscono con monete e altre un personaggio le ottiene salendo di livello. “Conta” significa che la tabella dei livelli limita quante strutture di questa categoria può avere un personaggio. “Si ottiene” dice se si costruiscono (costo e giorni) o si ricevono (gratis, subito). “Si può ampliare” le lascia crescere a una dimensione maggiore.',
      sizes: 'Dimensioni con un nome, dalla più piccola. Lo spazio è quanto posto occupa la struttura, nell’unità scelta nelle Impostazioni. Costruire è costo e giorni per una struttura di questa dimensione; Ampliare è costo e giorni per portarne una a questa dimensione da quella prima.',
      levels: 'Una riga per ogni livello in cui cambia qualcosa. Per ogni categoria che conta, quante strutture può avere un personaggio di almeno quel livello. Una struttura può anche richiedere un livello minimo (nel suo modulo).',
      orders: 'I tipi di ordine sono i verbi che si possono dare a una struttura. Ogni struttura elenca i tipi che accetta, e ogni ordine ha i suoi esiti. Potete partire da alcuni verbi semplici suggeriti, o scrivere i vostri.',
      goods: 'Ciò che ordini ed eventi producono o costano, oltre alle monete: oggetti, merci, informazioni. Unità (fiaschi, fasci) e valore in mo sono facoltativi.',
      facilities: 'Un modulo per struttura. Categoria, livello minimo e dimensione decidono chi può averla e quanto costa; i salariati sono quanti ci lavorano. Ordini: scegliete un tipo, poi aggiungete gli esiti: cosa produce, quanto costa, quanti giorni richiede (vuoto: un turno), e una prova se il manuale la chiede (dadi, il numero da raggiungere, e cosa si ottiene se fallisce). Note e fonte/pagina sono per il gruppo (dove si trova nel manuale).',
      events: 'Una tabella degli eventi si tira con i suoi dadi alla fine di un turno, quando vale la sua condizione: ogni turno (o ogni pochi), quando un tipo di ordine è stato dato a tutte le strutture che lo accettano, quando è stato dato ad almeno una, o solo quando il Master la tira a mano. Ogni riga è un intervallo del tiro e cosa succede: beni guadagnati o persi, strutture danneggiate, un attacco, una nota.',
      attacks: 'I difensori sono creature dell’SRD che proteggono il bastione (gli ordini possono portarli, o il Master li assume). La regola degli attacchi: la somma di OpenBastion (minaccia dei predoni contro la difesa), o i dadi: si tira un numero di dadi, ognuno che mostra una delle facce indicate toglie un difensore; le strutture possono aggiungere o togliere dadi; senza difensori, vengono danneggiate delle strutture.',
      try: 'Un bastione di prova costruisce una struttura per tipo, dà a ognuna il primo ordine e gioca qualche turno, senza costi né tempi di costruzione. Provare sul bastione attuale gioca un turno su una copia: non si salva niente.',
      share: 'Usate queste regole per un nuovo bastione, o per quello attuale se è compatibile. Esportate un file del pacchetto da mandare al gruppo (solo al gruppo). In una stanza online le regole del Master vanno ai giocatori della stanza, che non possono modificarle.',
      advanced: 'I file che questi moduli producono: un normale pacchetto GlassBox (RULES-FORMAT.md). Potete leggerli e scaricarli, modificarli a mano e importarli di nuovo (menu › Regole › Importa le tue regole).',
    },
    name: 'Nome', nameIt: 'Nome in italiano (facoltativo)', id: 'Id', version: 'Versione', source: 'Il vostro manuale (titolo, edizione)', sourcePh: 'es. il manuale che il gruppo possiede', description: 'Descrizione (facoltativa)',
    turn: 'Giorni per turno', turnDefault: 'I 10 giorni di OpenBastion', turn7: '7 giorni', turnOther: 'Altro', startCoin: 'Monete iniziali (mo)', startLevel: 'I personaggi iniziano al livello', spaceUnit: 'Unità di spazio', spaceUnitPh: 'es. quadretti', spaceSquares: 'Un solo edificio: quadretti da 5 piedi per unità di spazio (1 se vuoto)', roomFit: 'Un solo edificio: una stanza troppo piccola per la sua dimensione', fitRefuse: 'è rifiutata', fitWarn: 'è permessa con un avviso', fitOff: 'non è controllata', furnish: 'Un solo edificio: arredata come', roomKind: 'Un solo edificio: sorge in', furnishAuto: 'secondo il nome (o semplice)', roomsAny: 'qualsiasi stanza, torre o cortile', roomsRoom: 'una stanza murata (o torre)', roomsCellar: 'una cantina', roomsTower: 'una torre', roomsYard: 'un cortile',
    landCosts: 'Terre e scavi (la mappa di OpenBastion)', tileCost: 'Una casella (mo)', villageCost: 'Una casella di villaggio (mo)', digCost: 'Scavo, per cella (mo)',
    switches: 'Acceso quando nasce un bastione', useGates: 'Livelli richiesti', useEvents: 'Tabelle degli eventi', useAttacks: 'Attacchi',
    add: '+ Aggiungi', remove: 'Rimuovi', up: 'Su', down: 'Giù', duplicate: 'Duplica', none: '— nessuno —', empty: 'Ancora niente.',
    newCategory: '+ Nuova categoria', counts: 'Conta nella tabella dei livelli', acquire: 'Si ottiene', acquireBuild: 'costruendo (costo e giorni)', acquireGrant: 'ricevendola (gratis, subito)', enlargeable: 'Si può ampliare',
    newSize: '+ Nuova dimensione', space: 'Spazio', build: 'Costruire', enlarge: 'Ampliare a questa', coin: 'mo', days: 'giorni',
    newLevel: '+ Nuova riga', level: 'Livello', noCountingCats: 'Nessuna categoria conta ancora: spuntate prima “Conta nella tabella dei livelli” su una categoria.',
    newKind: '+ Nuovo tipo di ordine', suggested: 'Aggiungi i verbi semplici suggeriti', suggestedNote: 'fabbrica, potenzia, raccogli, mantieni, recluta, ricerca, commercia: solo le parole; cosa fa ognuno lo scrivete voi.',
    newGood: '+ Nuovo bene', unit: 'Unità', value: 'Valore (mo)',
    newFacility: '+ Nuova struttura', search: 'Cerca strutture', facilityN: '{n} strutture', noFacility: 'Ancora nessuna struttura. Premete “📋 Incolla dal tuo manuale” per portarle dal vostro PDF o ebook, o “+ Nuova struttura” per scrivere la prima.', pick: 'Scegliete una struttura dall’elenco, o aggiungetene una.', backToList: '← Tutte le strutture',
    category: 'Categoria', minLevel: 'Livello minimo', size: 'Dimensione', hirelings: 'Salariati', ownCost: 'Costo di costruzione proprio (vuoto: quello della dimensione)', notes: 'Note (per il gruppo)', sourcePage: 'Fonte / pagina', sourcePagePh: 'dove si trova nel manuale',
    orders: 'Ordini', newOrder: '+ Nuovo ordine', kind: 'Tipo', orderName: 'Nome (facoltativo)', orderDays: 'Giorni (vuoto: un turno)', repeat: 'Ricomincia quando finisce', outcomes: 'Esiti', newOutcome: '+ Nuovo esito',
    outcome: 'Esito', makes: 'Produce', cost: 'Costa (mo)', check: 'Prova (dadi)', dc: 'Da raggiungere', onFail: 'Se fallisce', defendersFrom: 'Difensori', more: '+', good: 'bene', amount: 'quanti (3, 1d4…)',
    keys: 'Tasti: Alt+N nuova struttura · Alt+D duplica · Alt+↑/↓ sposta · / cerca', addGood: 'Nuovo bene chiamato…',
    newTable: '+ Nuova tabella', dice: 'Dadi', when: 'Si tira', whenTurn: 'ogni turno', whenEvery: 'ogni', whenEveryTurns: 'turni', whenAll: 'quando questo tipo di ordine è stato dato a tutte le strutture che lo accettano:', whenAny: 'quando questo tipo di ordine è stato dato ad almeno una struttura:', whenManual: 'solo quando la tira il Master', chance: 'Probabilità di tirarla (0–1)',
    rows: 'Righe', newRow: '+ Nuova riga', from: 'Da', to: 'A', label: 'Cosa succede', gives: 'Dà', takes: 'Toglie', damage: 'Strutture danneggiate', attack: 'Un attacco', attackDice: 'i suoi dadi', defLose: 'Difensori persi', note: 'Nota',
    defenders: 'Difensori', newDefender: '+ Nuovo difensore', creature: 'Creatura SRD', hire: 'Ingaggio (mo)',
    method: 'Regola degli attacchi', methodNone: 'Nessun attacco', methodSum: 'La somma di OpenBastion (minaccia dei predoni contro la difesa)', methodDice: 'Dadi: alcune facce tolgono un difensore',
    attackName: 'Nome di un attacco', diceCount: 'Numero di dadi (o dadi per deciderlo)', sides: 'Facce di ogni dado', loseOn: 'Facce che tolgono un difensore (es. 1, 2)', undefended: 'Senza difensori: strutture danneggiate', modifiers: 'Strutture che cambiano i dadi', newModifier: '+ Nuovo modificatore', diceChange: 'dadi (+ o −)', each: 'per ognuna', raiders: 'Predoni', newRaider: '+ Nuovo predone', count: 'Quanti',
    tryTest: 'Prova su un bastione di prova (3 turni)', tryCurrent: 'Prova un turno su una copia del mio bastione', tryProblems: 'Prima correggete i problemi (elencati qui sotto).', tryNothing: 'Non è successo niente.', tryIncompatible: 'Il vostro bastione ha strutture che queste regole non conoscono: {list}. Provate un bastione di prova, o fondate un nuovo bastione con queste regole.', tryDone: 'Cosa è successo:',
    useNew: 'Fonda un nuovo bastione con queste regole', useHere: 'Usale per questo bastione', useHereNo: 'Questo bastione ha strutture che queste regole non hanno ({list}): fondatene uno nuovo.', dmOnlyUse: 'Solo il Master sceglie le regole.',
    exportFile: 'Esporta il file del pacchetto (.obrules.json)', importFile: 'Importa un file del pacchetto', importAs: 'Importato come {name}.', backups: 'Copie di sicurezza automatiche', restore: 'Ripristina', noBackups: 'Ancora nessuna copia: se ne tiene una ogni pochi minuti mentre scrivete.', whyEdit: 'durante le modifiche', whyRestore: 'prima di un ripristino', whyImport: 'prima di un’importazione', whyDelete: 'alla cancellazione',
    files: 'I file prodotti', download: 'Scarica', downloadAll: 'Scarica il file del pacchetto',
    lang: 'Lingua', oneOrder: '1 ordine', nOrders: '{n} ordini', outDays: 'Giorni (vuoto: quelli dell’ordine)',
    paste: 'Incolla dal tuo manuale', pasteWhy: { facilities: 'Copiate le strutture dal vostro PDF o ebook e incollatele: i moduli si riempiono, voi li controllate.', events: 'Copiate una tabella degli eventi dal vostro PDF o ebook e incollatela.', sizes: 'Copiate le dimensioni (una tabella) dal vostro manuale e incollatele.', levels: 'Copiate la tabella dei livelli dal vostro manuale e incollatela.' },
    pasteSwitch: 'Offri “Incolla dal tuo manuale” nell’editor', editorSwitches: 'In questo editor (solo questo browser)',
    llmSwitch: 'Offri “Estrai con un modello linguistico” nel riquadro dell’incolla (facoltativo, spento ogni volta finché non lo accendete; manda il testo incollato a OpenRouter col vostro account)',
    pasted: 'Aggiunto dall’incolla: {what}.', undoPaste: 'Annulla l’incolla', undoPasteNote: 'rimette le regole com’erano prima', dismiss: 'Nascondi', pastedFac: '{n} strutture', pastedUpd: '{n} sostituite', pastedTable: 'una tabella degli eventi', pastedLevels: '{n} righe dei livelli', pastedSizes: '{n} dimensioni', undone: 'Incolla annullato: le regole sono com’erano prima.',
  },
};

crewWords(W);

function T(key, vars) {
  let v = W[getLang()] || W.en;
  let e = W.en;
  for (const p of key.split('.')) { v = v?.[p]; e = e?.[p]; }
  return String(v ?? e ?? key).replace(/\{(\w+)\}/g, (_, k) => (vars && k in vars ? vars[k] : `{${k}}`));
}

/** An item's name in the current language (its Italian one when there is one). */
const nm = (x) => (getLang() === 'it' && x?.name_it) || x?.name || x?.id || '';
// One building: the furnishing sets (data/furnishing.json) a facility can be drawn with, and the
// kinds of room it can stand in.
let SETS = null;
if (typeof window !== 'undefined' && typeof fetch === 'function') fetch('data/furnishing.json').then((r) => r.json()).then((d) => { SETS = d.sets; }).catch(() => {});
const FURNISH_SETS = () => [['', T('furnishAuto')], ...Object.entries(SETS || {}).map(([id, x]) => [id, nm(x)])];
const ROOM_KINDS = () => [['', T('roomsAny')], ['room', T('roomsRoom')], ['cellar', T('roomsCellar')], ['tower', T('roomsTower')], ['yard', T('roomsYard')]];

const SECTIONS = ['settings', 'categories', 'sizes', 'levels', 'orders', 'goods', 'facilities', 'events', 'attacks', 'try', 'share', 'advanced'];
/** The steps of a model: a crew's lair has one more, the crew (js/crewedit.js). */
const sectionsOf = (m) => (m.crew ? [...SECTIONS.slice(0, SECTIONS.indexOf('try')), 'crew', ...SECTIONS.slice(SECTIONS.indexOf('try'))] : SECTIONS);

// ---------------------------------------------------------------------------------------------
// The editor

/**
 * Opens the editor over the game. `host`: { library, shipped, schema, state, ctx, isDM,
 * useRules(packages, { newBastion }), toast, download, onClose }. `entry`: a library entry
 * ({ id, name, model }) or { model, readOnly } for the room's rules.
 */
export function openEditor(host, entry) {
  const ed = new Editor(host, entry);
  ed.mount();
  return ed;
}

class Editor {
  constructor(host, entry) {
    this.host = host;
    this.libId = entry.id || null;
    this.readOnly = !!entry.readOnly;
    this.model = ensureIds(structuredClone(entry.model || blankModel()));
    this.section = entry.section || 'settings';
    this.sel = { facilities: this.model.facilities.length ? 0 : -1 };
    this.search = '';
    this.problems = [];
    this.helpOpen = {};
    this.status = this.readOnly ? '' : getLang() === 'it' ? 'Salvataggio automatico in questo browser' : 'Saved automatically in this browser';
    this.timer = null;
    this.saveTimer = null;
    this.setting = host.shipped.filter((p) => p.dir.endsWith('srd52-lite'));
    this.creatures = Object.values(compileRules(loadPackages(this.setting, host.schema), {}).cat.creatures).sort((a, b) => a.name.localeCompare(b.name));
    this.trial = null;
  }

  mount() {
    const el = document.createElement('div');
    el.id = 'ruleEditor';
    el.className = 'ed';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'edTitle');
    document.body.append(el);
    this.el = el;
    el.addEventListener('input', (e) => this.onInput(e));
    el.addEventListener('change', (e) => this.onInput(e, true));
    el.addEventListener('click', (e) => this.onClick(e));
    this.keys = (e) => this.onKey(e);
    window.addEventListener('keydown', this.keys, true);
    this.check();
    this.render();
    el.querySelector('#edClose')?.focus();
  }

  close() {
    if (this.paste?.open) this.paste.close(true);
    this.flush();
    window.removeEventListener('keydown', this.keys, true);
    this.el.remove();
    this.host.onClose?.();
  }

  // ---- model edits

  set(path, value) {
    const keys = path.split('.');
    let o = this.model;
    for (const k of keys.slice(0, -1)) o = o[/^\d+$/.test(k) ? Number(k) : k];
    o[keys[keys.length - 1]] = value;
  }

  get(path) {
    let o = this.model;
    for (const k of path.split('.')) o = o?.[/^\d+$/.test(k) ? Number(k) : k];
    return o;
  }

  changed({ render = true } = {}) {
    if (this.readOnly) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.check(); this.renderProblems(); this.renderSteps(); }, 250);
    clearTimeout(this.saveTimer);
    this.status = T('saving');
    this.saveTimer = setTimeout(() => this.save(), 700);
    if (render) this.render(); else this.renderStatus();
  }

  check() {
    try {
      this.problems = checkModel(this.model, { setting: this.setting, schema: this.host.schema });
    } catch (e) {
      this.problems = [{ section: 'settings', index: null, message: e.message }];
    }
  }

  errors() { return this.problems.filter((p) => !p.warn); }

  async save() {
    if (this.readOnly || !this.host.library) return;
    ensureIds(this.model);
    const pkg = toPackage(this.model);
    if (!this.libId) this.libId = `lib-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    try {
      await this.host.library.put({ id: this.libId, name: this.model.meta.name, model: structuredClone(this.model), packages: [pkg], hash: packageHash(pkg), origin: 'editor' });
      const d = new Date();
      this.status = T('saved', { time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` });
    } catch (e) {
      this.status = T('notSaved', { why: e.message });
    }
    this.renderStatus();
  }

  flush() {
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; if (!this.readOnly) this.save(); }
  }

  // ---- events

  onInput(e, isChange = false) {
    const t = e.target;
    if (t.id === 'edSearch') { this.search = t.value; this.renderFacilityList(); return; }
    if (t.id === 'edPasteOn') { if (isChange) { setPasteOn(t.checked); } return; }
    if (t.id === 'edLlmOn') { if (isChange) { setLlmOffered(t.checked); } return; }
    if (t.dataset.lang && isChange) return;
    const path = t.dataset.path;
    if (!path || this.readOnly) return;
    const type = t.dataset.type || 'text';
    let v;
    if (type === 'bool') v = t.checked;
    else if (type === 'num') v = t.value === '' ? 0 : Number(t.value);
    else if (type === 'opt') v = t.value === '' ? null : Number(t.value);
    else if (type === 'faces') v = t.value.split(/[,\s]+/).map(Number).filter((x) => Number.isInteger(x) && x >= 1);
    else if (type === 'cost') v = t.value === '' ? null : { ...(this.get(path) || { coin: 0, days: 0 }), coin: Number(t.value) };
    else v = t.value;
    if (type === 'good' && t.value === '__new') {
      const name = prompt(T('addGood'));
      if (!name) { t.value = ''; return; }
      const g = { ...blankGood(), name };
      this.model.goods.push(g);
      ensureIds(this.model);
      v = g.id;
    }
    this.set(path, v);
    // Inputs that change what else is shown re-render on change; typing does not (keeps focus).
    const rerender = isChange && (t.tagName === 'SELECT' || t.type === 'checkbox' || t.type === 'radio' || t.dataset.rerender);
    if (t.dataset.label) this.renderFacilityList();
    this.changed({ render: !!rerender });
  }

  onClick(e) {
    const b = e.target.closest('button,[data-go]');
    if (!b) return;
    const d = b.dataset;
    if (b.id === 'edClose') return this.close();
    if (d.step) { this.section = d.step; this.render(); this.el.querySelector('.ed-body')?.scrollTo(0, 0); return; }
    if (d.help) { this.helpOpen[d.help] = !this.helpOpen[d.help]; this.render(); return; }
    if (d.goto) { const [sec, idx] = d.goto.split(':'); this.section = sec; if (sec === 'facilities' && idx !== '' && idx !== 'null') this.sel.facilities = Number(idx); this.render(); return; }
    if (d.lang) { setLang(d.lang); this.host.onLang?.(d.lang); this.render(); return; }
    if (d.pickfac !== undefined) { this.sel.facilities = Number(d.pickfac); this.render(); this.focusFirst('.ed-form'); return; }
    if (d.listback !== undefined) { this.sel.facilities = -1; this.render(); return; }
    if (this.readOnly && !d.safe) return;
    const act = d.act;
    if (!act) return;
    this[`act_${act}`]?.(d, b);
  }

  onKey(e) {
    if (!this.el.isConnected) return;
    // The paste box, when open, has the keys (Escape closes it, not the editor).
    if (this.paste?.open) { e.stopPropagation(); this.paste.onKey(e); return; }
    const typing = e.target.closest?.('input,textarea,select');
    if (e.key === 'Escape' && !typing) { e.stopPropagation(); this.close(); return; }
    // The game's own keys stay quiet while the editor is open.
    e.stopPropagation();
    if (this.section !== 'facilities' || this.readOnly) return;
    if (e.altKey && (e.key === 'n' || e.key === 'N')) { e.preventDefault(); this.act_newFacility(); }
    else if (e.altKey && (e.key === 'd' || e.key === 'D')) { e.preventDefault(); this.act_dupFacility({ i: String(this.sel.facilities) }); }
    else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); this.act_moveFacility({ i: String(this.sel.facilities), dir: e.key === 'ArrowUp' ? '-1' : '1' }); }
    else if (e.key === '/' && !typing) { e.preventDefault(); this.el.querySelector('#edSearch')?.focus(); }
  }

  focusFirst(sel) { setTimeout(() => this.el.querySelector(`${sel} input, ${sel} select`)?.focus(), 0); }

  // ---- actions (buttons with data-act)

  listOf(path) { return this.get(path); }
  act_add({ path, what }) {
    const make = { ...CREW_ADD, category: blankCategory, size: blankSize, level: () => blankLevel(Math.max(0, ...this.model.levels.map((l) => Number(l.level) || 0)) + 1), kind: blankKind, good: blankGood, order: () => blankOrder(this.model.orderKinds[0]?.id || ''), outcome: blankOutcome, table: blankTable, defender: blankDefender, modifier: () => ({ facility: '', dice: -1, each: false }), raider: () => ({ creature: 'srd.bandit', count: '1d4' }), give: () => ({ good: '', amount: '1' }), defgive: () => ({ defender: this.model.defenders[0]?.id || '', amount: '1' }) }[what];
    const list = this.listOf(path);
    if (what === 'row') {
      const last = list[list.length - 1];
      const n = last ? Number(last.max) + 1 : 1;
      list.push(blankRow(n, n));
    } else list.push(make());
    this.changed();
    setTimeout(() => { const items = this.el.querySelectorAll(`[data-list="${path}"] > .ed-item`); items[items.length - 1]?.querySelector('input,select')?.focus(); }, 0);
  }
  act_remove({ path, i }) { this.listOf(path).splice(Number(i), 1); this.changed(); }
  // A crew's lair (js/crewedit.js): make one, drop it, a faction's clock, a room's crew part.
  act_makeCrew() {
    this.model.crew = blankCrew();
    this.model.attack = { ...this.model.attack, method: 'fitd', name: this.model.attack.name || 'A rival’s raid' };
    this.model.meta.attribution = 'This work is based on Blades in the Dark (found at http://www.bladesinthedark.com/), product of One Seven Design, developed and authored by John Harper, and licensed for our use under the Creative Commons Attribution 3.0 Unported license (http://creativecommons.org/licenses/by/3.0/).';
    this.model.settings.room_cost = 0;
    this.model.settings.room_days = 0;
    this.changed();
  }
  act_dropCrew() {
    if (!confirm(getLang() === 'it' ? 'Togliere la banda da queste regole?' : 'Take the crew out of these rules?')) return;
    this.model.crew = null;
    if (this.model.attack.method === 'fitd') this.model.attack.method = 'none';
    delete this.model.meta.attribution;
    this.section = 'settings';
    this.changed();
  }
  act_crewClock({ i }) {
    const f = this.model.crew.factions[Number(i)];
    f.clock = f.clock ? null : { name: '', name_it: '', size: 8, kind: 'raid' };
    this.changed();
  }
  act_facilityCrew({ path }) { this.set(`${path}.crew`, blankFacilityCrew()); this.changed(); }
  sec_crew() { return crewSection(this); }
  act_move({ path, i, dir }) {
    const list = this.listOf(path);
    const a = Number(i);
    const b = a + Number(dir);
    if (b < 0 || b >= list.length) return;
    [list[a], list[b]] = [list[b], list[a]];
    this.changed();
  }
  act_suggested() {
    for (const v of SUGGESTED_VERBS) if (!this.model.orderKinds.some((k) => k.id === v.id)) this.model.orderKinds.push({ ...v });
    this.changed();
  }
  act_turn({ days }) { this.model.settings.turn_days = Number(days); this.changed(); }
  act_newFacility() {
    const f = blankFacility();
    f.category = this.model.categories[0]?.id || '';
    f.size = this.model.sizes[0]?.id || '';
    this.model.facilities.push(f);
    this.sel.facilities = this.model.facilities.length - 1;
    this.search = '';
    this.changed();
    setTimeout(() => this.el.querySelector('#edFacName')?.focus(), 0);
  }
  act_dupFacility({ i }) {
    const f = this.model.facilities[Number(i)];
    if (!f) return;
    const copy = duplicateFacility(this.model, f);
    this.model.facilities.splice(Number(i) + 1, 0, copy);
    ensureIds(this.model);
    this.sel.facilities = Number(i) + 1;
    this.changed();
    setTimeout(() => { const n = this.el.querySelector('#edFacName'); n?.focus(); n?.select(); }, 0);
  }
  act_moveFacility({ i, dir }) {
    const a = Number(i);
    const b = a + Number(dir);
    const list = this.model.facilities;
    if (!list[a] || b < 0 || b >= list.length) return;
    [list[a], list[b]] = [list[b], list[a]];
    this.sel.facilities = b;
    this.changed();
  }
  act_removeFacility({ i }) {
    const f = this.model.facilities[Number(i)];
    if (!f || !confirm(`${T('remove')}: ${f.name || '?'}?`)) return;
    this.model.facilities.splice(Number(i), 1);
    this.sel.facilities = Math.min(Number(i), this.model.facilities.length - 1);
    this.changed();
  }
  act_paste({ target }) { this.paste = openPasteBox(this, target); }

  /** What a paste box confirmed: the new model, the one before it (to undo), the layout it learned. */
  applyPaste({ model, undo, summary, profile }) {
    this.model = ensureIds(model);
    this.pasteUndo = { before: undo, summary };
    if (profile) this.host.library?.putProfile?.(profile).catch(() => {});
    if (summary.added || summary.updated) this.sel.facilities = this.model.facilities.length - 1;
    this.check();
    this.changed();
  }
  act_undoPaste() {
    if (!this.pasteUndo) return;
    // The layout learned stays (it is the group's, not the rules'); the rules go back.
    const profiles = this.model.pasteProfiles;
    this.model = ensureIds(structuredClone(this.pasteUndo.before));
    if (profiles) this.model.pasteProfiles = profiles;
    this.pasteUndo = null;
    this.sel.facilities = this.model.facilities.length ? 0 : -1;
    this.check();
    this.changed();
    this.host.toast?.(T('undone'));
  }
  act_dismissUndo() { this.pasteUndo = null; this.render(); }
  /** The layouts (label profiles) the paste box keeps in these rules. */
  setPasteProfiles(list) { this.model.pasteProfiles = list.filter((p) => !p.builtin).map((p) => structuredClone(p)); this.changed({ render: false }); }
  /** The model's checks on another model (the paste box's preview). */
  checkOther(model) {
    try { return checkModel(model, { setting: this.setting, schema: this.host.schema }); } catch (e) { return [{ section: 'settings', index: null, message: e.message }]; }
  }
  pasteOffer(target) {
    if (this.readOnly || !pasteOn()) return '';
    return `<div class="pb-offer"><button class="primary" data-act="paste" data-target="${target}">📋 ${esc(T('paste'))}</button><small>${esc(T(`pasteWhy.${target}`))}</small></div>`;
  }
  pasteDone() {
    const u = this.pasteUndo;
    if (!u || this.readOnly) return '';
    const S = u.summary;
    const what = [S.added && T('pastedFac', { n: S.added }), S.updated && T('pastedUpd', { n: S.updated }), S.tables && T('pastedTable'), S.levels && T('pastedLevels', { n: S.levels }), S.sizes && T('pastedSizes', { n: S.sizes })].filter(Boolean).join(', ');
    return `<div class="pb-undo" role="status">✓ ${esc(T('pasted', { what }))} <button data-act="undoPaste">↶ ${esc(T('undoPaste'))}</button> <small>${esc(T('undoPasteNote'))}</small> <button class="mini" data-act="dismissUndo" aria-label="${esc(T('dismiss'))}">✕</button></div>`;
  }

  act_tryTest() {
    if (this.errors().length) { this.trial = { error: T('tryProblems') }; this.render(); return; }
    try {
      const set = loadPackages([...this.setting, { ...toPackage(this.model), origin: 'imported' }], this.host.schema);
      const r = trialRun((s) => compileRules(set, s), { turns: 3 });
      this.trial = { lines: describe(r.state, r.ctx), problems: r.problems };
    } catch (e) {
      this.trial = { error: e instanceof RulesError ? e.errors.join('\n') : e.message };
    }
    this.host.afterTrial?.();
    this.render();
  }
  act_tryCurrent() {
    const st = this.host.state();
    if (this.errors().length) { this.trial = { error: T('tryProblems') }; this.render(); return; }
    try {
      const set = loadPackages([...this.setting, { ...toPackage(this.model), origin: 'imported' }], this.host.schema);
      const ctx = compileRules(set, st.settings);
      const missing = [...new Set(Object.values(st.facilities).map((f) => f.type).filter((type) => !ctx.cat.facilities[type]))];
      if (missing.length) { this.trial = { error: T('tryIncompatible', { list: missing.join(', ') }) }; this.render(); return; }
      const copy = structuredClone(st);
      const before = copy.log.length;
      apply(copy, ctx, { op: 'advance', days: turnDays(copy, ctx) - (copy.day % turnDays(copy, ctx)) });
      this.trial = { lines: describe({ ...copy, log: copy.log.slice(before) }, ctx) };
    } catch (e) {
      this.trial = { error: e instanceof RulesError ? e.errors.join('\n') : e instanceof CommandError ? e.message : e.message };
    }
    forget();
    this.host.afterTrial?.();
    this.render();
  }
  async act_useNew() { await this.save(); this.host.useRules([toPackage(this.model)], { newBastion: true, name: this.model.meta.name }); this.close(); }
  async act_useHere() { await this.save(); if (this.host.useRules([toPackage(this.model)], { newBastion: false })) this.close(); }
  act_export() {
    ensureIds(this.model);
    this.host.download(`${this.model.meta.id}.obrules.json`, JSON.stringify(rulesFile(this.model), null, 1));
  }
  act_exportFile({ name }) {
    const pkg = toPackage(this.model);
    this.host.download(name, pkg.files[name], 'text/plain');
  }
  act_import() { this.el.querySelector('#edImportFile').click(); }
  async act_restore({ key }) {
    const e = await this.host.library.restore(Number(key));
    this.model = ensureIds(structuredClone(e.model));
    this.check();
    this.render();
  }

  // ---- rendering

  render() {
    if (!sectionsOf(this.model).includes(this.section)) this.section = 'settings';
    const sec = this.section;
    const SECTIONS = sectionsOf(this.model);
    const i = SECTIONS.indexOf(sec);
    // Each section's help is open the first time, until "?" closes it.
    if (this.helpOpen[sec] === undefined) this.helpOpen[sec] = true;
    this.el.classList.toggle('ro', this.readOnly);
    this.el.innerHTML = `
      <header class="ed-top">
        <div class="ed-title"><h2 id="edTitle">${esc(T('title'))} <small>· ${esc(T('subtitle'))}</small></h2><span class="ed-pkg">${esc(this.model.meta.name)}</span> <span class="ed-status" id="edStatus">${esc(this.readOnly ? T('readOnly') : this.status)}</span></div>
        <div class="ed-tools"><span class="lang">${LANGS.map((l) => `<button data-lang="${l}" data-safe="1" class="${getLang() === l ? 'on' : ''}">${l.toUpperCase()}</button>`).join('')}</span><button id="edClose" class="primary" data-safe="1">✕ ${esc(T('close'))}</button></div>
      </header>
      <p class="ed-purpose">${esc(T('purpose'))}</p>
      <p class="ed-private" role="note">🔒 ${esc(T('privacy'))}</p>
      <nav class="ed-steps" id="edSteps" aria-label="${esc(T('steps.settings'))}"></nav>
      <div class="ed-body">
        <section class="ed-sec" data-sec="${sec}">
          <div class="ed-sec-head"><h3>${i + 1}. ${esc(T(`steps.${sec}`))}</h3><button class="ed-q" data-help="${sec}" data-safe="1" aria-expanded="${!!this.helpOpen[sec]}" title="${esc(T('help'))}">?</button></div>
          ${this.helpOpen[sec] ? `<p class="ed-help">${esc(T(`helps.${sec}`))}</p>` : ''}
          ${this.pasteDone()}
          <div class="ed-fs">${this[`sec_${sec}`]()}</div>
        </section>
      </div>
      <footer class="ed-foot">
        <div class="ed-probs" id="edProbs"></div>
        <div class="ed-nav"><button data-step="${SECTIONS[Math.max(0, i - 1)]}" data-safe="1" ${i ? '' : 'disabled'}>${esc(T('prev'))}</button><button class="primary" data-step="${SECTIONS[Math.min(SECTIONS.length - 1, i + 1)]}" data-safe="1" ${i < SECTIONS.length - 1 ? '' : 'disabled'}>${esc(T('next'))}</button></div>
      </footer>
      <input type="file" id="edImportFile" accept=".json,application/json" hidden>`;
    this.renderSteps();
    this.el.querySelector('.ed-steps button.on')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    this.renderProblems();
    // Read only (the room's rules): fields can be read, not changed; lists can still be browsed.
    if (this.readOnly) this.el.querySelectorAll('.ed-fs input, .ed-fs select, .ed-fs textarea').forEach((x) => { if (x.id !== 'edSearch') x.disabled = true; });
    const f = this.el.querySelector('#edImportFile');
    f.onchange = async () => { const file = f.files[0]; if (file) await this.host.importInto(file, this); };
  }

  renderStatus() { const s = this.el.querySelector('#edStatus'); if (s) s.textContent = this.readOnly ? T('readOnly') : this.status; }

  renderSteps() {
    const nav = this.el.querySelector('#edSteps');
    if (!nav) return;
    const filled = {
      settings: !!this.model.meta.name, categories: this.model.categories.length > 0, sizes: this.model.sizes.length > 0, levels: this.model.levels.length > 0, orders: this.model.orderKinds.length > 0,
      goods: this.model.goods.length > 0, facilities: this.model.facilities.length > 0, events: this.model.tables.length > 0, attacks: this.model.attack.method !== 'none', try: !!this.trial?.lines, share: false, advanced: false,
      crew: !!this.model.crew,
    };
    nav.innerHTML = sectionsOf(this.model).map((s, i) => {
      const n = this.errors().filter((p) => p.section === s).length;
      return `<button data-step="${s}" data-safe="1" class="${s === this.section ? 'on' : ''} ${filled[s] ? 'filled' : ''}" ${s === this.section ? 'aria-current="step"' : ''}><span class="n">${filled[s] && !n ? '✓' : i + 1}</span>${esc(T(`steps.${s}`))}${s === 'facilities' && this.model.facilities.length ? ` <small>(${this.model.facilities.length})</small>` : ''}${n ? ` <i class="ed-bad">${n}</i>` : ''}</button>`;
    }).join('');
  }

  renderProblems() {
    const box = this.el.querySelector('#edProbs');
    if (!box) return;
    const errs = this.errors();
    const warns = this.problems.filter((p) => p.warn);
    if (!errs.length && !warns.length) { box.innerHTML = `<p class="ok">✓ ${esc(T('noProblems'))}</p>`; return; }
    const item = (p) => `<li class="${p.warn ? 'w' : ''}"><button class="mini" data-goto="${p.section}:${p.index ?? ''}" data-safe="1">${esc(T(`steps.${p.section}`))}</button> ${esc(p.message)}</li>`;
    box.innerHTML = `<details ${errs.length ? 'open' : ''}><summary><b class="${errs.length ? 'warn' : ''}">${esc(T('problems'))}: ${errs.length}</b>${warns.length ? ` · ${warns.length} ${esc(T('warnings'))}` : ''}</summary><ul>${errs.slice(0, 30).map(item).join('')}${warns.slice(0, 10).map(item).join('')}</ul></details>`;
  }

  // ---- form pieces

  input(path, { label, type = 'text', ph = '', cls = '', attrs = '', id = '', listLabel = false } = {}) {
    const v = this.get(path);
    const dt = type === 'number' ? 'num' : type === 'opt' ? 'opt' : 'text';
    const inType = type === 'opt' ? 'number' : type;
    const value = v === null || v === undefined ? '' : v;
    return `<label class="ed-f ${cls}"><span>${esc(label)}</span><input ${id ? `id="${id}"` : ''} type="${inType}" data-path="${path}" data-type="${dt}" value="${esc(value)}" placeholder="${esc(ph)}" ${listLabel ? 'data-label="1"' : ''} ${type === 'number' || type === 'opt' ? 'inputmode="decimal" step="any"' : ''} ${attrs}></label>`;
  }

  check_(path, label) { return `<label class="ed-c"><input type="checkbox" data-path="${path}" data-type="bool" ${this.get(path) ? 'checked' : ''}> ${esc(label)}</label>`; }

  select(path, options, { label = '', type = 'text', cls = '' } = {}) {
    const v = this.get(path) ?? '';
    return `<label class="ed-f ${cls}"><span>${esc(label)}</span><select data-path="${path}" data-type="${type}">${options.map(([val, text]) => `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`;
  }

  itemTools(path, i, n) {
    return `<span class="ed-itools"><button class="mini" data-act="move" data-path="${path}" data-i="${i}" data-dir="-1" ${i ? '' : 'disabled'} aria-label="${esc(T('up'))}" title="${esc(T('up'))}">↑</button><button class="mini" data-act="move" data-path="${path}" data-i="${i}" data-dir="1" ${i < n - 1 ? '' : 'disabled'} aria-label="${esc(T('down'))}" title="${esc(T('down'))}">↓</button><button class="mini danger" data-act="remove" data-path="${path}" data-i="${i}" aria-label="${esc(T('remove'))}" title="${esc(T('remove'))}">✕</button></span>`;
  }

  addButton(path, what, label) { return `<button class="ed-new" data-act="add" data-path="${path}" data-what="${what}">${esc(label)}</button>`; }

  goodOptions() { return [['', T('good')], ['Coin', T('coin')], ...this.model.goods.map((g) => [g.id, nm(g)]), ['__new', T('addGood')]]; }

  /** A list of { good, amount } pairs. */
  goodsList(path) {
    const list = this.get(path) || [];
    return `<div class="ed-pairs" data-list="${path}">${list.map((x, i) => `<span class="ed-item ed-pair">${this.select(`${path}.${i}.good`, this.goodOptions(), { type: 'good', cls: 'bare' })}<input data-path="${path}.${i}.amount" value="${esc(x.amount)}" placeholder="${esc(T('amount'))}" aria-label="${esc(T('amount'))}" size="6"><button class="mini danger" data-act="remove" data-path="${path}" data-i="${i}" aria-label="${esc(T('remove'))}">✕</button></span>`).join('')}<button class="mini ed-new" data-act="add" data-path="${path}" data-what="give" aria-label="${esc(T('add'))}">${esc(T('more'))}</button></div>`;
  }

  // ---- sections

  sec_settings() {
    const m = this.model;
    const td = Number(m.settings.turn_days);
    return `<div class="ed-grid">
      ${this.input('meta.name', { label: T('name') })}
      ${this.input('meta.name_it', { label: T('nameIt') })}
      ${this.input('meta.source', { label: T('source'), ph: T('sourcePh'), cls: 'wide' })}
      ${this.input('meta.text', { label: T('description'), cls: 'wide' })}
    </div>
    <h4>${esc(T('turn'))}</h4>
    <div class="ed-seg"><button data-act="turn" data-days="${DEFAULTS.turn_days}" class="${td === DEFAULTS.turn_days ? 'on' : ''}">${esc(T('turnDefault'))}</button><button data-act="turn" data-days="7" class="${td === 7 ? 'on' : ''}">${esc(T('turn7'))}</button>${this.input('settings.turn_days', { label: T('turnOther'), type: 'number', cls: 'inline', attrs: 'min="1" max="365" data-rerender="1"' })}</div>
    <div class="ed-grid">
      ${this.input('settings.start_coin', { label: T('startCoin'), type: 'number', attrs: 'min="0"' })}
      ${this.input('settings.start_level', { label: T('startLevel'), type: 'number', attrs: 'min="0" max="30"' })}
      ${this.input('settings.space_unit', { label: T('spaceUnit'), ph: T('spaceUnitPh') })}
      ${this.input('settings.space_squares', { label: T('spaceSquares'), type: 'number', attrs: 'min="0" step="any"' })}
      ${this.select('settings.room_fit', [['', T('fitRefuse')], ['warn', T('fitWarn')], ['off', T('fitOff')]], { label: T('roomFit') })}
    </div>
    <h4>${esc(T('switches'))}</h4>
    <div class="ed-checks">${this.check_('settings.use.gates', T('useGates'))}${this.check_('settings.use.events', T('useEvents'))}${this.check_('settings.use.attacks', T('useAttacks'))}</div>
    ${this.readOnly ? '' : `<h4>${esc(T('editorSwitches'))}</h4><div class="ed-checks"><label class="ed-c"><input type="checkbox" id="edPasteOn" ${pasteOn() ? 'checked' : ''}> ${esc(T('pasteSwitch'))}</label><label class="ed-c"><input type="checkbox" id="edLlmOn" ${llmOffered() ? 'checked' : ''}> ${esc(T('llmSwitch'))}</label></div>`}
    <details><summary>${esc(T('landCosts'))}</summary><div class="ed-grid">
      ${this.input('settings.tile_cost', { label: T('tileCost'), type: 'number', attrs: 'min="0"' })}
      ${this.input('settings.village_cost', { label: T('villageCost'), type: 'number', attrs: 'min="0"' })}
      ${this.input('settings.dig_cost', { label: T('digCost'), type: 'number', attrs: 'min="0"' })}
    </div></details>`;
  }

  sec_categories() {
    const list = this.model.categories;
    return `<div class="ed-list" data-list="categories">${list.map((c, i) => `<div class="ed-item ed-card">
      <div class="ed-row">${this.input(`categories.${i}.name`, { label: T('name') })}${this.input(`categories.${i}.name_it`, { label: T('nameIt') })}${this.itemTools('categories', i, list.length)}</div>
      <div class="ed-checks">${this.check_(`categories.${i}.counts`, T('counts'))}${this.check_(`categories.${i}.enlarge`, T('enlargeable'))}</div>
      ${this.select(`categories.${i}.acquire`, [['build', T('acquireBuild')], ['grant', T('acquireGrant')]], { label: T('acquire') })}
    </div>`).join('') || `<p class="small">${esc(T('empty'))}</p>`}</div>${this.addButton('categories', 'category', T('newCategory'))}`;
  }

  sec_sizes() {
    const list = this.model.sizes;
    const unit = this.model.settings.space_unit;
    return `${this.pasteOffer('sizes')}<div class="ed-list" data-list="sizes">${list.map((z, i) => `<div class="ed-item ed-card">
      <div class="ed-row">${this.input(`sizes.${i}.name`, { label: T('name') })}${this.input(`sizes.${i}.name_it`, { label: T('nameIt') })}${this.input(`sizes.${i}.space`, { label: `${T('space')}${unit ? ` (${unit})` : ''}`, type: 'number', cls: 'short', attrs: 'min="0"' })}${this.itemTools('sizes', i, list.length)}</div>
      <div class="ed-row"><span class="ed-k">${esc(T('build'))}</span>${this.input(`sizes.${i}.build.coin`, { label: T('coin'), type: 'number', cls: 'short', attrs: 'min="0"' })}${this.model.crew ? this.input(`sizes.${i}.build.boxes`, { label: getLang() === 'it' ? 'Caselle di miglioria' : 'Upgrade boxes', type: 'number', cls: 'short', attrs: 'min="0"' }) : ''}${this.input(`sizes.${i}.build.days`, { label: T('days'), type: 'number', cls: 'short', attrs: 'min="0"' })}
      ${i ? `<span class="ed-k">${esc(T('enlarge'))}</span>${this.input(`sizes.${i}.enlarge.coin`, { label: T('coin'), type: 'number', cls: 'short', attrs: 'min="0"' })}${this.model.crew ? this.input(`sizes.${i}.enlarge.boxes`, { label: getLang() === 'it' ? 'Caselle di miglioria' : 'Upgrade boxes', type: 'number', cls: 'short', attrs: 'min="0"' }) : ''}${this.input(`sizes.${i}.enlarge.days`, { label: T('days'), type: 'number', cls: 'short', attrs: 'min="0"' })}` : ''}</div>
    </div>`).join('') || `<p class="small">${esc(T('empty'))}</p>`}</div>${this.addButton('sizes', 'size', T('newSize'))}`;
  }

  sec_levels() {
    const cats = this.model.categories.filter((c) => c.counts);
    const list = this.model.levels;
    if (!cats.length) return `${this.pasteOffer('levels')}<p class="warn">${esc(T('noCountingCats'))}</p><button data-step="categories" data-safe="1">${esc(T('steps.categories'))} →</button>`;
    return `${this.pasteOffer('levels')}<div class="ed-scroll"><table class="ed-table"><thead><tr><th>${esc(T('level'))}</th>${cats.map((c) => `<th>${esc(c.name || c.id)}</th>`).join('')}<th></th></tr></thead>
      <tbody data-list="levels">${list.map((l, i) => `<tr class="ed-item"><td><input type="number" min="0" max="30" data-path="levels.${i}.level" data-type="num" value="${esc(l.level)}" aria-label="${esc(T('level'))}" class="short"></td>${cats.map((c) => `<td><input type="number" min="0" data-path="levels.${i}.counts.${c.id}" data-type="num" value="${esc(l.counts?.[c.id] ?? '')}" aria-label="${esc(c.name)}" class="short"></td>`).join('')}<td>${this.itemTools('levels', i, list.length)}</td></tr>`).join('')}</tbody></table></div>
      ${this.addButton('levels', 'level', T('newLevel'))}`;
  }

  sec_orders() {
    const list = this.model.orderKinds;
    return `<div class="ed-list" data-list="orderKinds">${list.map((k, i) => `<div class="ed-item ed-row">${this.input(`orderKinds.${i}.name`, { label: T('name') })}${this.input(`orderKinds.${i}.name_it`, { label: T('nameIt') })}${this.itemTools('orderKinds', i, list.length)}</div>`).join('') || `<p class="small">${esc(T('empty'))}</p>`}</div>
      ${this.addButton('orderKinds', 'kind', T('newKind'))}
      <p><button data-act="suggested">${esc(T('suggested'))}</button><br><small>${esc(T('suggestedNote'))}</small></p>`;
  }

  sec_goods() {
    const list = this.model.goods;
    return `<div class="ed-list" data-list="goods">${list.map((g, i) => `<div class="ed-item ed-row">${this.input(`goods.${i}.name`, { label: T('name') })}${this.input(`goods.${i}.name_it`, { label: T('nameIt') })}${this.input(`goods.${i}.unit`, { label: T('unit'), cls: 'short' })}${this.input(`goods.${i}.value`, { label: T('value'), type: 'number', cls: 'short', attrs: 'min="0"' })}${this.itemTools('goods', i, list.length)}</div>`).join('') || `<p class="small">${esc(T('empty'))}</p>`}</div>${this.addButton('goods', 'good', T('newGood'))}`;
  }

  facilityRows() {
    const q = this.search.trim().toLowerCase();
    const cat = (id) => nm(this.model.categories.find((c) => c.id === id));
    const size = (id) => nm(this.model.sizes.find((z) => z.id === id));
    const bad = new Set(this.errors().filter((p) => p.section === 'facilities').map((p) => p.index));
    return this.model.facilities.map((f, i) => ({ f, i })).filter(({ f }) => !q || `${f.name} ${f.name_it} ${f.source} ${f.notes}`.toLowerCase().includes(q))
      .map(({ f, i }) => `<li><button class="ed-fac ${i === this.sel.facilities ? 'on' : ''} ${bad.has(i) ? 'bad' : ''}" data-pickfac="${i}" data-safe="1"><b>${esc(f.name || '…')}</b><small>${esc([cat(f.category), f.level ? `${T('level')} ${f.level}` : '', size(f.size), f.orders.length ? T(f.orders.length === 1 ? 'oneOrder' : 'nOrders', { n: f.orders.length }) : ''].filter(Boolean).join(' · '))}</small></button></li>`).join('');
  }

  renderFacilityList() {
    const ul = this.el.querySelector('#edFacList');
    if (ul) ul.innerHTML = this.facilityRows();
  }

  sec_facilities() {
    const m = this.model;
    const i = this.sel.facilities;
    const f = m.facilities[i];
    const list = `<div class="ed-facs ${f ? 'has-sel' : ''}">
      <div class="ed-facs-head"><button class="primary ed-new" data-act="newFacility" id="edNewFac">${esc(T('newFacility'))}</button><input id="edSearch" type="search" placeholder="${esc(T('search'))}" aria-label="${esc(T('search'))}" value="${esc(this.search)}"></div>
      <small>${esc(T('facilityN', { n: m.facilities.length }))}<span class="ed-keys"> · ${esc(T('keys'))}</span></small>
      <ul id="edFacList" class="ed-faclist">${this.facilityRows()}</ul>
      ${m.facilities.length ? '' : `<p class="ed-emptybig">${esc(T('noFacility'))}</p>`}
    </div>`;
    if (!f) return `${this.pasteOffer('facilities')}<div class="ed-split">${list}<div class="ed-form">${m.facilities.length ? `<p class="small">${esc(T('pick'))}</p>` : ''}</div></div>`;
    const P = `facilities.${i}`;
    const cats = [['', T('none')], ...m.categories.map((c) => [c.id, nm(c)])];
    const sizes = [['', T('none')], ...m.sizes.map((z) => [z.id, `${nm(z)}${z.space ? ` (${[z.space, m.settings.space_unit].filter(Boolean).join(' ')})` : ''}`])];
    const kinds = m.orderKinds.map((k) => [k.id, nm(k)]);
    const orders = f.orders.map((o, j) => {
      const OP = `${P}.orders.${j}`;
      return `<div class="ed-item ed-order">
        <div class="ed-row">${kinds.length ? this.select(`${OP}.kind`, [['', T('none')], ...kinds], { label: T('kind') }) : ''}${this.input(`${OP}.name`, { label: T('orderName') })}${this.input(`${OP}.days`, { label: T('orderDays'), type: 'opt', cls: 'short', attrs: 'min="0"' })}${this.check_(`${OP}.repeat`, T('repeat'))}${this.itemTools(`${P}.orders`, j, f.orders.length)}</div>
        <div class="ed-outs" data-list="${OP}.outcomes">${o.outcomes.map((x, k) => {
          const XP = `${OP}.outcomes.${k}`;
          return `<div class="ed-item ed-out"><div class="ed-row">${this.input(`${XP}.name`, { label: `${T('outcome')} ${k + 1}` })}${this.input(`${XP}.cost`, { label: T('cost'), type: 'number', cls: 'short', attrs: 'min="0"' })}${this.input(`${XP}.days`, { label: T('outDays'), type: 'opt', cls: 'short', attrs: 'min="0"' })}${this.itemTools(`${OP}.outcomes`, k, o.outcomes.length)}</div>
            <div class="ed-row"><span class="ed-k">${esc(T('makes'))}</span>${this.goodsList(`${XP}.give`)}</div>
            <div class="ed-row">${this.input(`${XP}.roll`, { label: T('check'), cls: 'short', ph: '1d20' })}${this.input(`${XP}.dc`, { label: T('dc'), type: 'opt', cls: 'short' })}<span class="ed-k">${esc(T('onFail'))}</span>${this.goodsList(`${XP}.fail`)}</div>
            ${m.defenders.length ? `<div class="ed-row"><span class="ed-k">${esc(T('defendersFrom'))}</span><div class="ed-pairs" data-list="${XP}.defenders">${(x.defenders || []).map((d, n) => `<span class="ed-item ed-pair">${this.select(`${XP}.defenders.${n}.defender`, m.defenders.map((y) => [y.id, y.name || y.id]), { cls: 'bare' })}<input data-path="${XP}.defenders.${n}.amount" value="${esc(d.amount)}" size="5" aria-label="${esc(T('amount'))}"><button class="mini danger" data-act="remove" data-path="${XP}.defenders" data-i="${n}" aria-label="${esc(T('remove'))}">✕</button></span>`).join('')}<button class="mini ed-new" data-act="add" data-path="${XP}.defenders" data-what="defgive" aria-label="${esc(T('add'))}">+</button></div></div>` : ''}
          </div>`;
        }).join('')}</div>
        ${this.addButton(`${OP}.outcomes`, 'outcome', T('newOutcome'))}
      </div>`;
    }).join('');
    const form = `<div class="ed-form">
      <button class="mini ed-back" data-listback="1" data-safe="1">${esc(T('backToList'))}</button>
      <div class="ed-row ed-formhead">${this.input(`${P}.name`, { label: T('name'), id: 'edFacName', listLabel: true, cls: 'grow' })}<span class="ed-itools"><button class="mini" data-act="dupFacility" data-i="${i}" title="Alt+D">${esc(T('duplicate'))}</button><button class="mini" data-act="moveFacility" data-i="${i}" data-dir="-1" ${i ? '' : 'disabled'} aria-label="${esc(T('up'))}">↑</button><button class="mini" data-act="moveFacility" data-i="${i}" data-dir="1" ${i < m.facilities.length - 1 ? '' : 'disabled'} aria-label="${esc(T('down'))}">↓</button><button class="mini danger" data-act="removeFacility" data-i="${i}">${esc(T('remove'))}</button></span></div>
      <div class="ed-grid">
        ${this.input(`${P}.name_it`, { label: T('nameIt') })}
        ${this.select(`${P}.category`, cats, { label: T('category') })}
        ${this.input(`${P}.level`, { label: T('minLevel'), type: 'number', attrs: 'min="0" max="30"' })}
        ${this.select(`${P}.size`, sizes, { label: T('size') })}
        ${this.input(`${P}.hirelings`, { label: T('hirelings'), type: 'number', attrs: 'min="0"' })}
        <label class="ed-f"><span>${esc(T('ownCost'))}</span><span class="ed-pair"><input type="number" min="0" data-path="${P}.cost" data-type="cost" value="${esc(f.cost?.coin ?? '')}" placeholder="${esc(T('coin'))}" size="6" aria-label="${esc(T('coin'))}" data-rerender="1">${f.cost ? `<input type="number" min="0" data-path="${P}.cost.days" data-type="num" value="${esc(f.cost.days ?? 0)}" size="4" aria-label="${esc(T('days'))}"> ${esc(T('days'))}` : ''}</span></label>
        ${this.input(`${P}.source`, { label: T('sourcePage'), ph: T('sourcePagePh') })}
        ${this.select(`${P}.furnish`, FURNISH_SETS(), { label: T('furnish') })}
        ${this.select(`${P}.rooms`, ROOM_KINDS(), { label: T('roomKind') })}
      </div>
      <label class="ed-f wide"><span>${esc(T('notes'))}</span><textarea data-path="${P}.notes" rows="2">${esc(f.notes)}</textarea></label>
      ${crewFacilityFields(this, P)}
      <h4>${esc(T('orders'))}</h4>
      <div class="ed-orders" data-list="${P}.orders">${orders || `<p class="small">${esc(T('empty'))}</p>`}</div>
      ${this.addButton(`${P}.orders`, 'order', T('newOrder'))}
    </div>`;
    return `${this.pasteOffer('facilities')}<div class="ed-split">${list}${form}</div>`;
  }

  sec_events() {
    const m = this.model;
    const kinds = m.orderKinds.map((k) => [k.id, nm(k)]);
    return `${this.pasteOffer('events')}<div class="ed-list" data-list="tables">${m.tables.map((tb, i) => {
      const P = `tables.${i}`;
      return `<div class="ed-item ed-card">
        <div class="ed-row">${this.input(`${P}.name`, { label: T('name') })}${this.input(`${P}.name_it`, { label: T('nameIt') })}${this.input(`${P}.dice`, { label: T('dice'), cls: 'short', ph: '1d100' })}${this.itemTools('tables', i, m.tables.length)}</div>
        <div class="ed-row ed-when"><span class="ed-k">${esc(T('when'))}</span>
          <label class="ed-c"><input type="radio" name="when${i}" data-path="${P}.when" value="turn" ${tb.when === 'turn' ? 'checked' : ''}> ${esc(T('whenTurn'))}</label>
          ${tb.when === 'turn' ? `<label class="ed-c">${esc(T('whenEvery'))} <input type="number" min="1" class="short" data-path="${P}.every" data-type="num" value="${esc(tb.every)}"> ${esc(T('whenEveryTurns'))}</label>` : ''}
          <label class="ed-c"><input type="radio" name="when${i}" data-path="${P}.when" value="order_all" ${tb.when === 'order_all' ? 'checked' : ''}> ${esc(T('whenAll'))}</label>
          <label class="ed-c"><input type="radio" name="when${i}" data-path="${P}.when" value="order_any" ${tb.when === 'order_any' ? 'checked' : ''}> ${esc(T('whenAny'))}</label>
          ${tb.when === 'order_all' || tb.when === 'order_any' ? this.select(`${P}.order_kind`, [['', T('none')], ...kinds], { label: T('kind'), cls: 'inline' }) : ''}
          <label class="ed-c"><input type="radio" name="when${i}" data-path="${P}.when" value="manual" ${tb.when === 'manual' ? 'checked' : ''}> ${esc(T('whenManual'))}</label>
          ${this.input(`${P}.chance`, { label: T('chance'), type: 'number', cls: 'short', attrs: 'min="0" max="1" step="0.05"' })}
        </div>
        <h4>${esc(T('rows'))}</h4>
        <div class="ed-rows" data-list="${P}.rows">${tb.rows.map((r, j) => {
          const R = `${P}.rows.${j}`;
          return `<div class="ed-item ed-trow"><div class="ed-row">${this.input(`${R}.min`, { label: T('from'), type: 'number', cls: 'tiny' })}${this.input(`${R}.max`, { label: T('to'), type: 'number', cls: 'tiny' })}${this.input(`${R}.label`, { label: T('label'), cls: 'grow' })}${this.itemTools(`${P}.rows`, j, tb.rows.length)}</div>
            <details ${r.give.length || r.take.length || r.damage || r.attack || r.defenders_lose || r.note || r.label_it ? 'open' : ''}><summary>${esc(T('gives'))}, ${esc(T('takes').toLowerCase())}, ${esc(T('damage').toLowerCase())}, ${esc(T('attack').toLowerCase())}…</summary>
              <div class="ed-row">${this.input(`${R}.label_it`, { label: T('nameIt') })}${this.input(`${R}.text`, { label: T('description'), cls: 'grow' })}</div>
              <div class="ed-row"><span class="ed-k">${esc(T('gives'))}</span>${this.goodsList(`${R}.give`)}<span class="ed-k">${esc(T('takes'))}</span>${this.goodsList(`${R}.take`)}</div>
              <div class="ed-row">${this.input(`${R}.damage`, { label: T('damage'), type: 'number', cls: 'short', attrs: 'min="0"' })}${this.input(`${R}.defenders_lose`, { label: T('defLose'), cls: 'short' })}${this.check_(`${R}.attack`, T('attack'))}${r.attack ? this.input(`${R}.attack_dice`, { label: T('attackDice'), cls: 'short', ph: m.attack.dice || '' }) : ''}${this.input(`${R}.note`, { label: T('note'), cls: 'grow' })}</div>
            </details></div>`;
        }).join('')}</div>
        ${this.addButton(`${P}.rows`, 'row', T('newRow'))}
      </div>`;
    }).join('') || `<p class="small">${esc(T('empty'))}</p>`}</div>${this.addButton('tables', 'table', T('newTable'))}`;
  }

  sec_attacks() {
    const m = this.model;
    const A = m.attack;
    const creatures = this.creatures.map((c) => [`srd.${c.id.split('.').pop()}`, `${c.name} (CR ${c.cr})`]);
    const defs = `<h4>${esc(T('defenders'))}</h4><div class="ed-list" data-list="defenders">${m.defenders.map((d, i) => `<div class="ed-item ed-row">${this.input(`defenders.${i}.name`, { label: T('name') })}${this.select(`defenders.${i}.creature`, creatures, { label: T('creature') })}${this.input(`defenders.${i}.hire`, { label: T('hire'), type: 'number', cls: 'short', attrs: 'min="0"' })}${this.itemTools('defenders', i, m.defenders.length)}</div>`).join('') || `<p class="small">${esc(T('empty'))}</p>`}</div>${this.addButton('defenders', 'defender', T('newDefender'))}`;
    const method = `<h4>${esc(T('method'))}</h4><div class="ed-checks col">${[['none', T('methodNone')], ['sum', T('methodSum')], ['dice', T('methodDice')], ...(m.crew ? [['fitd', getLang() === 'it' ? 'L’incursione di una rivale: due tiri di fortuna a confronto (Rango, scala, difese del covo)' : 'A rival’s raid: two fortune rolls compared (Tier, scale, the lair’s defences)']] : [])].map(([v, l]) => `<label class="ed-c"><input type="radio" name="edMethod" data-path="attack.method" value="${v}" ${A.method === v ? 'checked' : ''}> ${esc(l)}</label>`).join('')}</div>`;
    let body = '';
    if (A.method !== 'none') body += `<div class="ed-row">${this.input('attack.name', { label: T('attackName') })}${this.input('attack.name_it', { label: T('nameIt') })}</div>`;
    if (A.method === 'dice') {
      body += `<div class="ed-row">${this.input('attack.dice', { label: T('diceCount'), cls: 'short', ph: '4' })}${this.input('attack.sides', { label: T('sides'), type: 'number', cls: 'short', attrs: 'min="2" max="100"' })}
        <label class="ed-f"><span>${esc(T('loseOn'))}</span><input data-path="attack.lose_on" data-type="faces" value="${esc((A.lose_on || []).join(', '))}" size="8"></label>${this.input('attack.undefended_damage', { label: T('undefended'), type: 'number', cls: 'short', attrs: 'min="0"' })}</div>
        <h4>${esc(T('modifiers'))}</h4><div class="ed-list" data-list="attack.modifiers">${(A.modifiers || []).map((x, i) => `<div class="ed-item ed-row">${this.select(`attack.modifiers.${i}.facility`, [['', T('none')], ...m.facilities.map((f) => [f.id, f.name || f.id])], { label: T('steps.facilities') })}${this.input(`attack.modifiers.${i}.dice`, { label: T('diceChange'), type: 'number', cls: 'short' })}${this.check_(`attack.modifiers.${i}.each`, T('each'))}${this.itemTools('attack.modifiers', i, A.modifiers.length)}</div>`).join('')}</div>${this.addButton('attack.modifiers', 'modifier', T('newModifier'))}`;
    }
    if (A.method === 'sum') {
      body += `<h4>${esc(T('raiders'))}</h4><div class="ed-list" data-list="attack.foes">${(A.foes || []).map((x, i) => `<div class="ed-item ed-row">${this.select(`attack.foes.${i}.creature`, creatures, { label: T('creature') })}${this.input(`attack.foes.${i}.count`, { label: T('count'), cls: 'short' })}${this.itemTools('attack.foes', i, A.foes.length)}</div>`).join('')}</div>${this.addButton('attack.foes', 'raider', T('newRaider'))}`;
    }
    return defs + method + body;
  }

  sec_try() {
    const tr = this.trial;
    return `<div class="ed-actions"><button class="primary" data-act="tryTest" data-safe="1">${esc(T('tryTest'))}</button><button data-act="tryCurrent" data-safe="1">${esc(T('tryCurrent'))}</button></div>
      ${tr?.error ? `<pre class="errors">${esc(tr.error)}</pre>` : ''}
      ${tr?.lines ? `<h4>${esc(T('tryDone'))}</h4>${tr.problems?.length ? `<ul class="warn">${tr.problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}<ol class="ed-log">${tr.lines.map((l) => `<li>${esc(l)}</li>`).join('') || `<li>${esc(T('tryNothing'))}</li>`}</ol>` : ''}`;
  }

  sec_share() {
    const dm = this.host.isDM();
    const st = this.host.state();
    const pkgFacs = new Set(this.model.facilities.map((f) => f.id));
    const missing = st ? [...new Set(Object.values(st.facilities).map((f) => f.type).filter((type) => !pkgFacs.has(type)))] : [];
    return `<p class="ed-private">🔒 ${esc(NOTICE[getLang()] || NOTICE.en)}</p>
      ${this.readOnly ? '' : `<div class="ed-actions">${dm ? `<button class="primary" data-act="useNew" ${this.errors().length ? 'disabled' : ''}>${esc(T('useNew'))}</button><button data-act="useHere" ${this.errors().length || missing.length ? 'disabled' : ''}>${esc(T('useHere'))}</button>` : `<p class="warn">${esc(T('dmOnlyUse'))}</p>`}</div>
      ${dm && missing.length ? `<p class="small">${esc(T('useHereNo', { list: missing.join(', ') }))}</p>` : ''}
      ${this.errors().length ? `<p class="warn">${esc(T('tryProblems'))}</p>` : ''}
      <div class="ed-actions"><button data-act="export">${esc(T('exportFile'))}</button><button data-act="import">${esc(T('importFile'))}</button></div>
      <h4>${esc(T('backups'))}</h4><div id="edBackups"><p class="small">…</p></div>`}`;
  }

  sec_advanced() {
    let files = {};
    try { files = toPackage(this.model).files; } catch (e) { return `<pre class="errors">${esc(e.message)}</pre>`; }
    setTimeout(() => this.fillBackups(), 0);
    return `<div class="ed-grid">${this.input('meta.id', { label: T('id') })}${this.input('meta.version', { label: T('version') })}</div>
      <h4>${esc(T('files'))}</h4>
      <div class="ed-actions"><button data-act="export" data-safe="1">${esc(T('downloadAll'))}</button></div>
      ${Object.entries(files).map(([name, text]) => `<details class="ed-file"><summary><code>${esc(name)}</code> <small>${text.length} B</small> <button class="mini" data-act="exportFile" data-name="${esc(name)}" data-safe="1">${esc(T('download'))}</button></summary><pre>${esc(text)}</pre></details>`).join('')}`;
  }

  async fillBackups() {
    const box = this.el.querySelector('#edBackups');
    if (!box || !this.host.library || !this.libId) { if (box) box.innerHTML = `<p class="small">${esc(T('noBackups'))}</p>`; return; }
    const list = await this.host.library.backups(this.libId);
    const why = (w) => T({ edit: 'whyEdit', restore: 'whyRestore', import: 'whyImport', delete: 'whyDelete' }[w] || 'whyEdit');
    box.innerHTML = list.length ? `<ul class="ed-backups">${list.slice(0, 12).map((b) => `<li>${esc(new Date(b.savedAt).toLocaleString(getLang() === 'it' ? 'it-IT' : 'en-GB'))} · ${esc(b.name)} <small>(${esc(why(b.why))})</small> <button class="mini" data-act="restore" data-key="${b.key}">${esc(T('restore'))}</button></li>`).join('')}</ul>` : `<p class="small">${esc(T('noBackups'))}</p>`;
  }
}

// The share section fills its backups after rendering.
const shareRender = Editor.prototype.sec_share;
Editor.prototype.sec_share = function share() { setTimeout(() => this.fillBackups(), 0); return shareRender.call(this); };

/** A trial's log as sentences: the turns' lines and what was done between them. */
function describe(state, ctx) {
  const out = [];
  for (const e of state.log) {
    for (const l of e.actions || []) if (['orderDone', 'orderStopped', 'enlarged', 'built', 'defendersJoined', 'levelled'].includes(l.t)) out.push(`${e.turn + 1} · ${lineText(l, state, ctx)}`);
    for (const l of e.lines) out.push(`${e.turn + 1} · ${lineText(l, state, ctx)}`);
  }
  for (const l of state.journal || []) if (['orderDone', 'orderStopped'].includes(l.t)) out.push(lineText(l, state, ctx));
  return out.filter((x) => x.trim());
}

export { T as editorText, fromPackage, readRulesFile, rulesFile };
