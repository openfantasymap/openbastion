// "Paste from your own book": a general reader for text a group copies from its own copy of a
// book (a PDF, an ebook, a scan's OCR) into the rules editor. It turns the text into drafts of
// the editor's model (facilities, an event table, the level table, sizes) for the group to
// review before anything is added.
//
// This module ships a parser only, never content: it knows no book's layout, labels or wording.
// It cleans the text (ligatures, soft hyphens, broken lines, page headers and numbers, OCR slips
// in numbers), finds the shapes common to any rulebook ("Label: value" lines, headings, bullets,
// dice, ranges, numbers with units, tables) and learns the group's own layout from the group's
// own paste: the labels it finds are mapped to the model's fields once, by the user, and that
// mapping (a "label profile") is kept and used the next time. The only profiles shipped are
// generic: they know the editor's own field names, nothing else.
//
// Privacy: everything here runs on the device. No function in this module (or in the paste box,
// js/pastebox.js) touches the network: no fetch, no XMLHttpRequest, no WebSocket, no beacon.
// What is pasted ends up only in the group's private package, when the group confirms it. The one
// way out is the paste box's optional "Extract with a language model" (js/extract.js), which the
// user turns on for a paste and which goes to their own OpenRouter account only (js/openrouter.js).
//
// Pure: no DOM, so the tests run it as the editor does.
import { blankFacility, blankCategory, blankSize, blankKind, blankGood, blankOrder, blankOutcome, blankTable, blankRow, blankLevel, ensureIds } from './book.js';

export const PROFILE_FORMAT = 'openbastion-paste-profile/1';

// ---------------------------------------------------------------------------------------------
// Fields a label (or a table's column) can be mapped to

/** A facility's fields, in the order the mapping step offers them. */
export const FACILITY_FIELDS = ['name', 'category', 'level', 'size', 'hirelings', 'cost', 'days', 'orders', 'order', 'outcome', 'notes', 'note', 'source', 'ignore'];
/** Columns of the tables. `cat:<name>` (a level table's column) is a category. */
export const TABLE_FIELDS = {
  events: ['range', 'label', 'text', 'ignore'],
  levels: ['level', 'cat', 'ignore'],
  sizes: ['name', 'space', 'cost', 'days', 'ecost', 'edays', 'ignore'],
};
/** What a value the profile does not know can be ("'Garrison' is a size? an order?"). */
export const VALUE_KINDS = ['size', 'category', 'order', 'note', 'ignore'];

const GENERIC_LABELS = {
  // The editor's own field names (English and Italian): nothing taken from any book.
  name: 'name', nome: 'name',
  category: 'category', categoria: 'category',
  level: 'level', 'minimum level': 'level', livello: 'level', 'livello minimo': 'level',
  size: 'size', dimensione: 'size',
  hirelings: 'hirelings', salariati: 'hirelings',
  cost: 'cost', costo: 'cost', 'build cost': 'cost',
  days: 'days', giorni: 'days',
  orders: 'orders', ordini: 'orders',
  outcome: 'outcome', outcomes: 'outcome', esito: 'outcome', esiti: 'outcome',
  notes: 'notes', note: 'notes', description: 'notes', descrizione: 'notes',
  source: 'source', fonte: 'source', page: 'source', pagina: 'source',
};

/** The only profiles shipped: generic, for the invented examples and any "Label: value" text. */
export const SHIPPED_PROFILES = [
  {
    id: 'generic-label-value', builtin: true, split: 'auto', name: 'Generic: “Label: value” lines', name_it: 'Generico: righe “Etichetta: valore”',
    labels: { ...GENERIC_LABELS }, values: {}, columns: {},
  },
  {
    id: 'generic-heading-bullets', builtin: true, split: 'heading', name: 'Generic: a heading, then bullets', name_it: 'Generico: un titolo, poi un elenco puntato',
    labels: { ...GENERIC_LABELS }, values: {}, columns: {},
  },
];

/** Invented examples, to see how pasting works before pasting from a book. */
export const EXAMPLES = {
  facilities: `Test Facility A
- Category: Plain
- Size: Snug (4 squares)
- Hirelings: 2
- Orders: Tinker
- Outcome: Tinker: 1d4 gadgets in 7 days, costs 20 gp
- Source: invented example, sheet 1

Test Facility B
- Category: Plain
- Minimum level: 3
- Size: Ample (9 squares)
- Hirelings: 1
- Orders: Barter
- Outcome: Barter: earns 2d6 gp; check 1d20, DC 12
- Notes: An invented counting-house.`,
  events: `Test happenings (d6)
1-2\tQuiet days
3-4\tFound coins: gain 2d6 gp
5\tA leaky roof: lose 10 gp
6\tAn invented raid`,
  levels: `Level | Gated
1 | 0
4 | 1
8 | 2`,
  sizes: `Size    Space    Cost      Days
Snug    4        200 gp    10
Ample   9        450 gp    20`,
};

// ---------------------------------------------------------------------------------------------
// Small helpers

const WS = /\s+/g;
const squash = (s) => String(s ?? '').replace(WS, ' ').trim();
/** The key a label or a value is remembered by: lower case, no punctuation around, single spaces. */
export const keyOf = (s) => squash(String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[*_]+/g, '').replace(/^[\s:.\-—–]+|[\s:.\-—–]+$/g, ''));
const words = (s) => squash(s).split(' ').filter(Boolean).length;
const cap = (s) => { const t = squash(s); return t ? t[0].toUpperCase() + t.slice(1) : t; };
/** A crude singular, enough to match "gadgets" with "Gadget". */
const sing = (k) => k.replace(/ies$/, 'y').replace(/(ss|us)$/, '$1').replace(/(x|ch|sh)es$/, '$1').replace(/s$/, '');
const sameName = (a, b) => { const x = keyOf(a); const y = keyOf(b); return !!x && (x === y || sing(x) === sing(y)); };
/** An item of a model list whose name (or Italian name, or id) is `text`. */
export const findNamed = (list, text) => (list || []).find((x) => sameName(x.name, text) || sameName(x.name_it, text) || sameName(x.id, text)) || null;

const NUMWORDS = { none: 0, no: 0, zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, nessuno: 0, nessuna: 0, uno: 1, una: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10 };

// ---------------------------------------------------------------------------------------------
// Dice, ranges, numbers with units

const DICE_RE = /(?<![\p{L}\d])(\d{0,3})d(\d{1,3}|%)(?:\s*([+-])\s*(\d{1,3}))?(?![\p{L}\d])/iu;

/** A dice expression in a text ("d100", "2d6", "1d4 + 1"): { text, n, d, k } or null. */
export function parseDice(text) {
  const m = DICE_RE.exec(String(text ?? ''));
  if (!m) return null;
  const n = m[1] === '' ? 1 : Number(m[1]);
  const d = m[2] === '%' ? 100 : Number(m[2]);
  if (n < 1 || d < 2) return null;
  const k = m[3] ? Number(`${m[3]}${m[4]}`) : 0;
  return { text: `${n}d${d}${k ? (k > 0 ? `+${k}` : k) : ''}`, n, d, k, index: m.index, length: m[0].length };
}

const RANGE_RE = /^(\d{1,3})(?:\s*-\s*|\s+(?:to|a)\s+)(\d{1,3})(?!\d)|^(\d{1,3})\s*\+|^(\d{1,3})(?!\d)(?![.,:]\d)(?!\s*(?:gp|mo|days?|giorni)\b)/i;

/**
 * A range at the start of a text ("01-40", "1-2", "17+", "00", "5"): { min, max (null: up to
 * the highest roll), rest, open } or null. "00" is 100, as on percentile dice.
 */
export function parseRange(text) {
  const t = String(text ?? '').trim();
  const m = RANGE_RE.exec(t);
  if (!m) return null;
  const num = (s) => (s === '00' ? 100 : Number(s));
  let min; let max; let open = false;
  if (m[1] !== undefined) { min = num(m[1]); max = num(m[2]); }
  else if (m[3] !== undefined) { min = num(m[3]); max = null; open = true; }
  else { min = num(m[4]); max = min; }
  const rest = t.slice(m[0].length).replace(/^\s*[.:)|\t-]?\s*/, '');
  return { min, max, open, rest };
}

const MONEY_RE = /(\d{1,3}(?:[,.]\d{3})+|\d+(?:\.\d+)?|\d{0,3}d\d{1,3}(?:\s*[+-]\s*\d{1,3})?)\s*(gp|g\.p\.|gold pieces?|gold|mo|monete d'oro|pezzi d'oro|coins?)(?![\p{L}])/iu;
const DAYS_RE = /(\d+)\s*(days?|giorni|giorno|weeks?|settimane?)(?![\p{L}])/iu;
const SPACE_UNITS = 'squares?|sq\\.?|feet|ft\\.?|cells?|quadretti|caselle|tiles?|rooms?';

/** A sum of money in a text ("500 GP", "1,200 gp", "2d6 gp"): { amount (number or dice text), index, length } or null. */
export function parseMoney(text) {
  const m = MONEY_RE.exec(String(text ?? ''));
  if (!m) return null;
  const raw = m[1].replace(/\s+/g, '');
  const amount = /d/i.test(raw) ? (parseDice(raw)?.text || raw) : Number(raw.replace(/[,.](?=\d{3}\b)/g, ''));
  return { amount, index: m.index, length: m[0].length };
}

/** A number of days in a text ("12 days", "2 weeks"): { days, index, length } or null. */
export function parseDays(text) {
  const m = DAYS_RE.exec(String(text ?? ''));
  if (!m) return null;
  const n = Number(m[1]);
  return { days: /^(weeks?|settiman)/i.test(m[2]) ? n * 7 : n, index: m.index, length: m[0].length };
}

/** A space in a text ("16 squares", "4 x 4 squares", "20 feet"): { space, index, length } or null. */
export function parseSpace(text, unit = '') {
  const units = unit ? `${SPACE_UNITS}|${unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}` : SPACE_UNITS;
  const re = new RegExp(`(\\d+)(?:\\s*[x×]\\s*(\\d+))?\\s*(?:${units})(?![\\p{L}])`, 'iu');
  const m = re.exec(String(text ?? ''));
  if (!m) return null;
  return { space: m[2] ? Number(m[1]) * Number(m[2]) : Number(m[1]), index: m.index, length: m[0].length };
}

/** A level ("5", "5th", "Level 5", "level 5+"): a number or null. */
export function parseLevel(text) {
  const t = String(text ?? '');
  if (/^\s*(none|nessuno|nessuna|—|-|n\/a)\s*$/i.test(t)) return 0;
  const m = /(\d{1,2})(?:st|nd|rd|th|°|º)?/i.exec(t);
  return m ? Number(m[1]) : null;
}

/** A count ("2", "two", "none", "2 workers"): a number or null. */
export function parseCount(text) {
  const t = String(text ?? '').trim();
  const m = /\d+/.exec(t);
  if (m) return Number(m[0]);
  const w = keyOf(t).split(' ')[0];
  return w in NUMWORDS ? NUMWORDS[w] : /^(—|-|n\/a)$/.test(t) ? 0 : null;
}

/** A list in a text ("Tinker, Barter or Forage"): its items. */
export function parseList(text) {
  return String(text ?? '').split(/\s*(?:[,;/·•|]|\bor\b|\band\b|\bo\b|\be\b|\boppure\b)\s*/i).map((x) => squash(x).replace(/[.:]+$/, '')).filter(Boolean);
}

// ---------------------------------------------------------------------------------------------
// Cleaning the text

const LIGATURES = { 'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl', 'ﬅ': 'st', 'ﬆ': 'st', 'Ꜳ': 'AA', 'ꜳ': 'aa', 'Æ': 'AE', 'æ': 'ae', 'Œ': 'OE', 'œ': 'oe' };

/** Characters: ligatures, invisible marks, odd spaces, smart quotes, dashes, bullets. */
function chars(s) {
  return s
    .replace(/[ﬀ-ﬆꜲꜳÆæŒœ]/g, (c) => LIGATURES[c] || c)
    .replace(/[​-‍⁠﻿]/g, '')
    .replace(/[  -   　]/g, ' ')
    .replace(/[‘’‚‛′`´]/g, "'").replace(/[“”„‟″«»]/g, '"')
    .replace(/[‐‑−﹣－]/g, '-')
    .replace(/(\d)\s*[‒–—―~]\s*(\d)/g, '$1-$2')
    .replace(/[‒–—―]/g, '—')
    .replace(/…/g, '...').replace(/(\d)\s*[×]\s*(\d)/g, '$1 x $2')
    .replace(/\bd%/gi, 'd100')
    .replace(/^(\s*)[•◦▪▫●○■□‣⁃∙➢➤►▶✓✔❖◆◇]\s*/, '$1- ')
    .replace(/^(\s*)[*+—]\s+(?=\S)(?!\d+\s*—?\s*$)/, '$1- ');
}

/** OCR slips inside numbers and dice ("5OO", "l0", "ld6", "1 d 6"); returns { t, n } (n: how many fixed). */
function ocrFix(t) {
  let n = 0;
  const fix = (s) => s.replace(/[Oo]/g, '0').replace(/[lI|]/g, '1');
  t = t.replace(/(?<![\p{L}\d])([0-9OolI|]*\d[0-9OolI|]*)(?=(?:gp|mo|d\d)?(?![\p{L}\d]))/gu, (w) => {
    if (!/[OolI|]/.test(w) || w.length < 2) return w;
    n++;
    return fix(w);
  });
  // A value that is a lone letter read for a digit ("Staff: O", "Rank: l").
  t = t.replace(/(:\s*)([lIO|])\s*$/, (w, a, b) => { n++; return `${a}${b === 'O' ? '0' : '1'}`; });
  // Dice: "ld6", "Id6", "1d1O", "1 d 6", "1D6".
  t = t.replace(/(?<![\p{L}\d])([0-9lI]{0,3})\s?[dD]\s?([0-9OolI]*\d[0-9OolI]*)(?![\p{L}\d])/gu, (w, a, b) => {
    const out = `${a ? fix(a) : ''}d${fix(b)}`;
    if (/^[lI]$/.test(a) || /[OolI]/.test(b) || /\s|D/.test(w)) { if (out !== w) n++; return out; }
    return w;
  });
  return { t, n };
}

const COLON_LABEL = /^([\p{L}][\p{L}\p{M} '’/&().-]{0,38}?)\s*:\s*(.*)$/u;
const BOLD_LABEL = /^(?:\*\*|__)([^*_]{1,40}?)[:.]?(?:\*\*|__)\s*[:.—-]?\s*(.*)$/u;
const DASH_LABEL = /^([\p{L}][\p{L} '’/&.]{0,30}?)\s+—\s+(.+)$/u;
const CAPS_LABEL = /^((?:[\p{Lu}][\p{Lu}'’&/.-]*\s+){0,3}[\p{Lu}][\p{Lu}'’&/.-]+)[:.]?\s+(\S.*)$/u;
const DOT_LABEL = /^([\p{Lu}][\p{L}'’]*(?:\s+[\p{L}'’]+){0,2})\.\s+(\S.*)$/u;
const LABELISH = /^(?:- )?(?:(?:\*\*|__)[^*_]{1,40}(?:\*\*|__)|[\p{L}][\p{L} '’/&().-]{0,38}:)/u;

/**
 * Cleans pasted text, as it comes from a PDF, an ebook or OCR. Returns { lines, orig, dropped,
 * ocr } where each line is { t (spaces squashed), raw (spacing kept, for tables), ind (its
 * indent), from, to (the original lines it came from), ocr (an OCR fix was made on it) }; blank
 * lines are kept (as t = ''), they separate blocks. `dropped`: [{ i, text, why }] (page numbers
 * and running headers or footers: lines that repeat). `mode`: 'prose' (facilities) or 'table'.
 */
export function normalise(raw, { mode = 'prose', known = null } = {}) {
  const orig = String(raw ?? '').replace(/\r\n?/g, '\n').split('\n');
  let ocr = 0;
  const L = orig.map((s, i) => {
    const soft = /­\s*$/.test(s);
    let t = chars(s.replace(/­(?=\s*$)/, '').replace(/­/g, '').replace(/\t/g, '\t'));
    const f = ocrFix(t);
    ocr += f.n;
    t = f.t.replace(/\s+$/, '');
    return { raw: t, from: i, to: i, ocr: f.n > 0, soft };
  });
  const tr = (i) => L[i].raw.trim();
  const blank = (i) => i < 0 || i >= L.length || !tr(i);
  const dropped = new Array(L.length).fill(null);
  // Page numbers: lines with a number alone, in an increasing run, or with blank lines round them.
  const PN = /^(?:[-—|·]\s*)?(?:page|pag\.?|pagina|p\.)?\s*(\d{1,4})(?:\s*[-—|·])?$/i;
  if (mode !== 'table') {
    const cands = [];
    L.forEach((x, i) => { const m = PN.exec(tr(i)); if (m) cands.push({ i, n: Number(m[1]) }); });
    const rising = cands.length >= 2 && cands.every((c, k) => !k || (c.n > cands[k - 1].n && c.n - cands[k - 1].n <= 40));
    for (const c of cands) if (rising || (blank(c.i - 1) && blank(c.i + 1))) dropped[c.i] = 'page';
  }
  // Running headers and footers: lines that repeat, with a page number that rises, or next to one.
  const groups = new Map();
  L.forEach((x, i) => {
    const t = tr(i);
    if (dropped[i] || !t || t.length > 90 || LABELISH.test(t) || /^- /.test(t) || parseRange(t)?.rest) return;
    const lab = DASH_LABEL.exec(t) || DOT_LABEL.exec(t);
    if (lab && words(lab[1]) <= 2) return;
    const k = keyOf(t).replace(/\d+/g, '#');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(i);
  });
  const nearDropped = (i) => {
    for (const dir of [-1, 1]) for (let j = i + dir, s = 0; j >= 0 && j < L.length && s < 2; j += dir) { if (blank(j)) continue; s++; if (dropped[j]) return true; }
    return false;
  };
  for (const [k, idx] of groups) {
    if (idx.length < 2) continue;
    const named = k.replace(/#/g, ' ').split(' ').filter((w) => /\p{L}/u.test(w)).length;
    if (k.includes('#')) {
      const last = idx.map((i) => Number(/(\d+)(?!.*\d)/.exec(tr(i))[1]));
      const edge = idx.every((i) => /^\d+(?!\d)|(?<!\d)\d+$/.test(tr(i)));
      const rising = last.every((n, j) => !j || n > last[j - 1]);
      if (edge && rising && named >= 2 && idx.length >= 3) for (const i of idx) dropped[i] = 'header';
    }
  }
  for (const [k, idx] of groups) {
    if (idx.length < 3 || k.includes('#') || k.split(' ').length < 2) continue;
    if (idx.filter(nearDropped).length * 2 >= idx.length) for (const i of idx) dropped[i] = 'header';
  }
  // Two columns run together (a PDF's columns side by side): split at the gap, page by page.
  let seq = [];
  const pages = [[]];
  L.forEach((x, i) => { if (dropped[i]) { if (pages[pages.length - 1].length) pages.push([]); } else pages[pages.length - 1].push(x); });
  const twoCols = mode !== 'table' ? columnGap(L.filter((x, i) => !dropped[i])) : null;
  for (const page of pages) {
    if (!twoCols) { seq.push(...page); continue; }
    const left = []; const right = [];
    for (const x of page) {
      const g = gapOf(x.raw);
      if (g && Math.abs(g.col - twoCols) <= 6) { left.push({ ...x, raw: g.left }); right.push({ ...x, raw: g.right }); }
      else if (/^\s*/.exec(x.raw)[0].length >= twoCols - 4 && x.raw.trim()) right.push({ ...x, raw: x.raw.trim() });
      else left.push(x);
    }
    seq.push(...left, { raw: '', from: page[page.length - 1]?.to ?? 0, to: page[page.length - 1]?.to ?? 0 }, ...right);
  }
  // Lines: hyphenated breaks joined, wrapped lines put back together.
  const out = [];
  for (const x of seq) {
    const rawLine = x.raw.replace(/\s+$/, '');
    const indent = /^[ \t]*/.exec(rawLine)[0].replace(/\t/g, '    ').length;
    const line = { t: squash(rawLine.replace(/\t/g, ' ')), raw: rawLine.trim(), ind: indent, from: x.from, to: x.to, ocr: !!x.ocr, soft: !!x.soft };
    const prev = out[out.length - 1];
    if (prev && prev.t && line.t && joins(prev, line, mode, known)) {
      const hy = prev.soft || (/[\p{L}]-$/u.test(prev.t) && !/\s-$/.test(prev.t));
      const lower = /^[\p{Ll}]/u.test(line.t);
      if (hy) { prev.t = (prev.soft ? prev.t : lower ? prev.t.slice(0, -1) : prev.t) + line.t; prev.raw = (prev.soft ? prev.raw : lower ? prev.raw.slice(0, -1) : prev.raw) + line.raw; }
      else { prev.t = `${prev.t} ${line.t}`; prev.raw = `${prev.raw} ${line.raw}`; }
      prev.to = Math.max(prev.to, line.to);
      prev.ocr ||= line.ocr;
      prev.soft = line.soft;
      prev.joined = true;
      continue;
    }
    out.push(line);
  }
  return { lines: out, orig, dropped: dropped.map((why, i) => (why ? { i, text: orig[i], why } : null)).filter(Boolean), ocr };
}

/** Whether `line` goes on `prev`: a hyphenated break, or a line that wrapped. */
function joins(prev, line, mode, known) {
  if (/^- /.test(line.t) || /^#{1,6}\s/.test(line.t) || /^#{1,6}\s/.test(prev.t)) return false;
  if (mode === 'table' && (parseRange(line.t) || line.raw.includes('|') || line.raw.includes('\t'))) return false;
  const hy = prev.soft || (/[\p{L}]-$/u.test(prev.t) && !/\s-$/.test(prev.t));
  if (hy) return true;
  const lab = COLON_LABEL.exec(line.t);
  if (lab && known?.has(keyOf(lab[1]))) return false;
  if (/^[\p{Ll}]/u.test(line.t)) return !(lab && words(lab[1]) <= 2 && /^[\p{Lu}]/u.test(lab[1]));
  return /[,;]$/.test(prev.t) && !/^[\p{Lu}][\p{Lu} ]+$/u.test(line.t);
}

/** The one wide gap in a line (3+ spaces between two runs of words): { col, left, right } or null. */
function gapOf(raw) {
  const gaps = [...raw.matchAll(/ {3,}|\t+/g)].filter((m) => m.index > 0 && m.index + m[0].length < raw.length);
  if (gaps.length !== 1) return null;
  const g = gaps[0];
  const left = raw.slice(0, g.index).trim();
  const right = raw.slice(g.index + g[0].length).trim();
  const col = g.index + g[0].length;
  if (col < 24 || (right.match(/\p{L}/gu) || []).length < 3 || /^\d/.test(right)) return null;
  return { col, left, right };
}

/** The column where a second column starts, if most lines have one there; else null. */
function columnGap(lines) {
  const full = lines.filter((x) => x.raw.trim());
  const gaps = full.map((x) => gapOf(x.raw)).filter(Boolean);
  if (gaps.length < 4 || gaps.length < full.length * 0.4) return null;
  const cols = gaps.map((g) => g.col).sort((a, b) => a - b);
  const med = cols[cols.length >> 1];
  // A column of text fills its width: some left parts run up to the gap (aligned values do not).
  const full2 = gaps.filter((g) => g.left.length >= med - 10).length;
  return cols.filter((c) => Math.abs(c - med) <= 6).length >= gaps.length * 0.7 && full2 >= Math.max(2, gaps.length * 0.25) ? med : null;
}

// ---------------------------------------------------------------------------------------------
// Lines: headings, labels, bullets

/**
 * A "Label: value" line, a bold label ("**Label.** value"), a label that ends a caps run
 * ("LABEL value"), "Label — value", or "Label. value" when the label is known (or repeats in the
 * paste: a bold run lost on copying). Returns { label, value, how } or null.
 */
export function labelOf(t, { known = null, dots = null } = {}) {
  let m = BOLD_LABEL.exec(t);
  if (m && words(m[1]) <= 5) return { label: squash(m[1]).replace(/[:.]$/, ''), value: squash(m[2]), how: 'bold' };
  m = COLON_LABEL.exec(t);
  if (m && words(m[1]) <= 4 && !/\d/.test(m[1]) && !/^https?$/i.test(m[1])) return { label: squash(m[1]), value: squash(m[2]), how: 'colon' };
  m = DASH_LABEL.exec(t);
  if (m && (known?.has(keyOf(m[1])) || dots?.has(keyOf(m[1])) || !/\p{Ll}/u.test(m[1]))) return { label: squash(m[1]), value: squash(m[2]), how: 'dash' };
  m = CAPS_LABEL.exec(t);
  if (m && /\p{Lu}{2}/u.test(m[1]) && (/^[\d(]/.test(m[2]) || /\p{Ll}/u.test(m[2]))) return { label: squash(m[1]).replace(/[:.]$/, ''), value: squash(m[2]), how: 'caps' };
  m = DOT_LABEL.exec(t);
  if (m && (known?.has(keyOf(m[1])) || dots?.has(keyOf(m[1])))) return { label: squash(m[1]), value: squash(m[2]), how: 'dot' };
  if (known) {
    // A known label with no punctuation after it ("Staff 2").
    const k = keyOf(t);
    for (const lab of known) if (lab && k.startsWith(`${lab} `) && words(lab) <= 4) return { label: t.slice(0, lab.length).trim(), value: squash(t.slice(lab.length)), how: 'known' };
  }
  return null;
}

/**
 * Labels the paste itself shows: "Word. value" (the end of a bold run lost in copying) or
 * "Word — value" prefixes that repeat in the paste.
 */
function dotLabels(lines) {
  const count = new Map();
  for (const x of lines) {
    const t = x.t.replace(/^- /, '');
    const m = DOT_LABEL.exec(t) || DASH_LABEL.exec(t);
    if (m && words(m[2]) <= 12 && words(m[1]) <= 3) { const k = keyOf(m[1]); count.set(k, (count.get(k) || 0) + 1); }
  }
  const set = new Set([...count].filter(([, n]) => n >= 2).map(([k]) => k));
  // A paste that writes its labels this way: the short ones met once are labels too (and in a
  // single block, two or more different short ones are).
  if (set.size >= 2 || [...count.keys()].filter((k) => words(k) <= 2).length >= 2) for (const k of count.keys()) if (words(k) <= 2) set.add(k);
  return set;
}

/** A heading: { text, style } or null. Styles: md1..md6, bold, caps, ul (underlined), title. */
function headingOf(lines, i, ctx) {
  const x = lines[i];
  const t = x.t;
  if (!t) return null;
  let m = /^(#{1,6})\s+(.+?)\s*#*$/.exec(t);
  if (m) return { text: m[2].replace(/^(\*\*|__)(.*)\1$/, '$2'), style: `md${m[1].length}` };
  m = /^(\*\*|__)([^*_]{1,80})\1$/.exec(t);
  if (m) return { text: squash(m[2]), style: 'bold' };
  if (/^- /.test(t) || /^\d/.test(t)) return null;
  if (ctx.label(x)) return null;
  const next = lines[i + 1];
  if (next && /^[=-]{3,}$/.test(next.t)) return { text: t, style: 'ul' };
  if (/[.,;:!?]$/.test(t) || words(t) > 9 || t.length > 70 || /\s—\s/.test(t) || parseDice(t) || parseMoney(t) || parseDays(t)) return null;
  const letters = t.replace(/[^\p{L}]/gu, '');
  if (letters.length >= 3 && letters === letters.toUpperCase() && /\p{Lu}/u.test(letters)) return { text: t, style: 'caps' };
  if (!/^[\p{Lu}]/u.test(t)) return null;
  const prev = lines[i - 1];
  const before = !prev || !prev.t || /[.!?)"]$/.test(prev.t) || !!ctx.label(prev) || /^- /.test(prev.t);
  const after = next && next.t && (ctx.label(next) || /^- /.test(next.t) || (!prev || !prev.t));
  if (!before || !after) return null;
  return { text: t, style: 'title' };
}

// ---------------------------------------------------------------------------------------------
// Splitting a batch into facilities

/**
 * Splits cleaned lines into blocks, one per facility: at headings (block headings are unique;
 * a heading that repeats is a section of each facility, like "Orders"), else where the first
 * label (or the label the profile calls the name) comes again, else at double blank lines, else
 * at blank lines when each part starts with a short title. Returns [{ start, end, title, skip }].
 */
export function splitBlocks(lines, ctx) {
  const n = lines.length;
  const heads = [];
  for (let i = 0; i < n; i++) { const h = headingOf(lines, i, ctx); if (h) heads.push({ i, ...h, key: keyOf(h.text) }); }
  const headCount = new Map();
  for (const h of heads) headCount.set(h.key, (headCount.get(h.key) || 0) + 1);
  const sub = (h) => headCount.get(h.key) > 1 || ctx.isSection(h.text);
  let starts = null;
  // 1. The profile's name label, when it comes again and again.
  const nameAt = lines.map((x, i) => (ctx.fieldOf(x) === 'name' ? i : -1)).filter((i) => i >= 0);
  if (nameAt.length >= 2) starts = nameAt.map((i) => (i > 0 && lines[i - 1].t && headingOf(lines, i - 1, ctx) ? i - 1 : i));
  // 2. Headings of the first heading's style (or bigger, in Markdown).
  if (!starts && ctx.split !== 'label') {
    const blockHeads = heads.filter((h) => !sub(h));
    if (blockHeads.length >= (ctx.split === 'heading' ? 1 : 2) || (blockHeads.length === 1 && blockHeads[0].i <= 1)) {
      const style = blockHeads[0].style;
      const level = /^md(\d)$/.exec(style)?.[1];
      starts = blockHeads.filter((h) => (level ? /^md(\d)$/.exec(h.style)?.[1] <= level : h.style === style || (style === 'title' && h.style === 'caps'))).map((h) => h.i);
    }
  }
  // 3. The first label, when it comes again.
  if (!starts) {
    const labs = lines.map((x, i) => ({ i, l: ctx.label(x) })).filter((x) => x.l);
    if (labs.length) {
      const first = keyOf(labs[0].l.label);
      const at = labs.filter((x) => keyOf(x.l.label) === first).map((x) => x.i);
      if (at.length >= 2) starts = at.map((i) => (i > 0 && lines[i - 1].t && !ctx.label(lines[i - 1]) && words(lines[i - 1].t) <= 9 ? i - 1 : i));
    }
  }
  // 4. Blank lines: two or more in a row; else one, if every part starts with a short title.
  if (!starts) {
    const parts = (minBlank) => {
      const s = [];
      let blanks = 99;
      for (let i = 0; i < n; i++) {
        if (!lines[i].t) { blanks++; continue; }
        if (blanks >= minBlank) s.push(i);
        blanks = 0;
      }
      return s;
    };
    const two = parts(2);
    if (two.length >= 2) starts = two;
    else {
      const one = parts(1);
      if (one.length >= 2 && one.every((i) => words(lines[i].t) <= 8 && !/[.,;:]$/.test(lines[i].t))) starts = one;
    }
  }
  const first = lines.findIndex((x) => x.t);
  if (!starts || !starts.length) starts = first >= 0 ? [first] : [];
  starts = [...new Set(starts)].sort((a, b) => a - b);
  const blocks = [];
  if (first >= 0 && starts[0] > first) {
    // Text before the first facility: kept as a block to look at, left out unless merged.
    blocks.push({ start: first, end: starts[0], skip: true });
  }
  starts.forEach((s, k) => blocks.push({ start: s, end: k + 1 < starts.length ? starts[k + 1] : n, skip: false }));
  for (const b of blocks) {
    while (b.end > b.start && !lines[b.end - 1].t) b.end--;
    const h = headingOf(lines, b.start, ctx);
    b.title = h ? h.text : lines[b.start]?.t || '';
  }
  return blocks.filter((b) => b.end > b.start);
}

// ---------------------------------------------------------------------------------------------
// Reading a facility

const STOP = new Set(['and', 'or', 'for', 'in', 'over', 'per', 'each', 'every', 'at', 'to', 'with', 'that', 'which', 'costing', 'costs', 'cost', 'takes', 'taking', 'after', 'within', 'on', 'if', 'when', 'from', 'by', 'e', 'o', 'per', 'in', 'con', 'che', 'ogni', 'costa', 'dopo', 'entro', 'su', 'se', 'da', 'the', 'a', 'an', 'il', 'lo', 'la', 'i', 'gli', 'le', 'un', 'uno', 'una']);
const NOT_GOODS = /^(days?|weeks?|turns?|hours?|giorni|giorno|settimane?|turni|ore|gp|mo|gold|coins?|squares?|feet|ft|cells?|hirelings?|salariati|levels?|livell[oi]|dc|times?|volte)$/i;
const COST_WORDS = /(cost|costs|costing|pay|pays|paying|spend|spends|spending|price|fee|upkeep|for|costa|costano|paga|pagano|spende|prezzo)\W*(?:\S+\W+){0,3}$/i;
const GAIN_WORDS = /(earn|earns|earning|gain|gains|make|makes|yield|yields|produce|produces|profit|sell|sells|income|receive|receives|worth|found|finds|guadagna|guadagnano|produce|rende|ottiene|vende)\W*(?:\S+\W+){0,3}$/i;

/**
 * What an order's outcome text says: { name, give: [{ good, amount }], cost, days, roll, dc,
 * unsure: [fields] }. Goods are names as written (matched to the model's goods later).
 */
export function parseOutcome(text) {
  let t = squash(text);
  const o = { name: '', give: [], cost: 0, days: null, roll: '', dc: null, unsure: [] };
  const cut = (index, length) => { t = `${t.slice(0, index)} ${t.slice(index + length)}`.replace(WS, ' '); };
  const named = /^([^:.;]{1,40}?)\s*[:—]\s+(.*)$/.exec(t);
  if (named && words(named[1]) <= 5 && !/\d/.test(named[1])) { o.name = squash(named[1]); t = named[2]; }
  // A check: "DC 12", "1d20 vs 12", "12 or higher on 1d20", "roll 1d20, 12+".
  let m = /\b(?:DC|CD)\s*(\d{1,2})\b/i.exec(t);
  if (m) {
    o.dc = Number(m[1]);
    // The dice of the check: the nearest to it that is not an amount of coin or goods.
    let best = null;
    for (const g of t.matchAll(new RegExp(DICE_RE.source, 'giu'))) {
      const after = t.slice(g.index + g[0].length, g.index + g[0].length + 12);
      if (/^\s*(gp|mo|gold|coins?|[\p{L}]{3,})/iu.test(after) && !/^\s*(check|roll|tiro|prova)/i.test(after)) continue;
      const dist = Math.abs(g.index - m.index);
      if (dist <= 40 && (!best || dist < best.dist)) best = { dist, index: g.index, length: g[0].length, text: parseDice(g[0]).text };
    }
    o.roll = best ? best.text : '1d20';
    if (!best) o.unsure.push('roll');
    for (const [at, len] of [[m.index, m[0].length], ...(best ? [[best.index, best.length]] : [])].sort((x, y) => y[0] - x[0])) cut(at, len);
  } else if ((m = /(\d{0,2}d\d{1,3})\b[^.;]{0,30}?(?:≥|>=|vs\.?|against|at least|reach(?:es|ing)?|almeno|contro|di)\s*(\d{1,2})\b/i.exec(t))) {
    o.roll = parseDice(m[1]).text; o.dc = Number(m[2]); cut(m.index, m[0].length);
  } else if ((m = /(\d{1,2})\s*(?:\+|or (?:higher|more|better)|o più)\s*(?:on|su)\s*(?:a\s+)?(\d{0,2}d\d{1,3})/i.exec(t))) {
    o.roll = parseDice(m[2]).text; o.dc = Number(m[1]); cut(m.index, m[0].length);
  }
  t = t.replace(/\b(?:check|roll|tiro|prova)\b\s*[,:]?/gi, ' ').replace(WS, ' ');
  // Days.
  const d = parseDays(t);
  if (d) { o.days = d.days; cut(d.index, d.length); }
  // Money: a cost, or coin it makes.
  for (let guard = 0; guard < 4; guard++) {
    const mo = parseMoney(t);
    if (!mo) break;
    const before = t.slice(Math.max(0, mo.index - 40), mo.index);
    const gain = GAIN_WORDS.test(before);
    const pay = COST_WORDS.test(before);
    if (gain && !pay) o.give.push({ good: 'Coin', amount: String(mo.amount) });
    else {
      if (typeof mo.amount === 'number') o.cost += mo.amount;
      else o.give.push({ good: 'Coin', amount: `-${mo.amount}` });
      if (!pay) o.unsure.push('cost');
    }
    cut(mo.index, mo.length);
  }
  // Goods: an amount, then a name ("1d4 gadgets", "3 x lamps", "2 jars of honey").
  const re = /(?<![\p{L}\d])(\d{1,3}d\d{1,3}(?:\s*[+-]\s*\d{1,3})?|\d+)\s+(?:x\s+)?((?:[\p{L}'’-]+)(?:\s+[\p{L}'’-]+){0,3})/gu;
  for (const g of t.matchAll(re)) {
    const ws = g[2].split(' ');
    const take = [];
    for (const w of ws) { if (STOP.has(w.toLowerCase()) && !(w.toLowerCase() === 'of' || w.toLowerCase() === 'di')) break; take.push(w); }
    while (take.length && /^(of|di)$/i.test(take[take.length - 1])) take.pop();
    const name = take.join(' ');
    if (!name || NOT_GOODS.test(take[0]) || NOT_GOODS.test(name)) continue;
    const before = t.slice(Math.max(0, g.index - 12), g.index);
    if (/\b(level|livello|dc|cd)\s*$/i.test(before)) continue;
    o.give.push({ good: name, amount: parseDice(g[1])?.text || g[1].replace(/\s+/g, '') });
  }
  if (!o.name) {
    const g = o.give.find((x) => x.good !== 'Coin');
    o.name = g ? cap(g.good) : o.give.length ? 'Coin' : cap(t.split(/[,.;]/)[0].split(' ').slice(0, 5).join(' '));
    o.unsure.push('name');
  }
  return o;
}

/** A size's value: { word, space } ("Snug (4 squares)", "4 squares", "Snug"). */
function sizeValue(text, unit) {
  const sp = parseSpace(text, unit);
  let word = squash(String(text).replace(/\([^)]*\)/g, ' ').replace(/\d+(\s*[x×]\s*\d+)?\s*([\p{L}.]+)?/gu, ' ').replace(/[,;:]/g, ' '));
  if (!word && sp) word = '';
  return { word: cap(word), space: sp ? sp.space : null };
}

/**
 * Reads one block into a facility draft: { kind: 'facility', name, category, level, size,
 * space, hirelings, cost, days, notes, source, orders: [{ verb, days, outcomes }], unsure: Set
 * of fields, src: { field: [line indexes] }, unknown: [{ key, label, value, i }], values: [{ field,
 * text, i }] (words to resolve: sizes, categories, order verbs), start, end }.
 */
export function readFacility(lines, block, ctx) {
  const f = { kind: 'facility', name: '', category: '', level: null, size: '', space: null, hirelings: null, cost: null, days: null, notes: [], source: '', orders: [], unsure: new Set(), src: {}, unknown: [], start: block.start, end: block.end, ocr: false };
  const src = (field, i) => { (f.src[field] ||= []).includes(i) || f.src[field].push(i); };
  const unsure = (field) => f.unsure.add(field);
  let section = null;
  let textField = null;
  let orderInd = -1;
  const lastOrder = () => f.orders[f.orders.length - 1];
  const addOrder = (verb, i, rest = '') => {
    // The same verb again (a list of kinds, then a line for each) is the same order.
    let o = f.orders.find((y) => sameName(y.verb, verb));
    if (!o) { o = { verb: squash(verb), days: null, outcomes: [], i }; f.orders.push(o); } else if (rest) o.i = i;
    const dd = /^\(([^)]*)\)\s*[:.—-]?\s*/.exec(rest);
    if (dd) { const dy = parseDays(dd[1]); if (dy) o.days = dy.days; rest = rest.slice(dd[0].length); }
    src('orders', i);
    for (const part of rest.split(/\s*;\s*(?=\S)/)) if (part.trim() && /\d|\p{L}{3}/u.test(part)) addOutcome(part, i, o);
    return o;
  };
  const addOutcome = (text, i, order = null) => {
    const x = parseOutcome(text);
    let o = order;
    if (!o) {
      // "Verb: …" names its order; else the last order; else an order to choose.
      const v = /^([^:.;—]{1,30}?)\s*[:—]/.exec(text);
      o = (v && f.orders.find((y) => sameName(y.verb, v[1]))) || lastOrder();
      if (o && v && sameName(o.verb, v[1])) { x.name = parseOutcome(text.slice(v[0].length)).name; }
      if (!o) { o = { verb: '', days: null, outcomes: [], i }; f.orders.push(o); unsure('orders'); }
    }
    x.i = i;
    o.outcomes.push(x);
    src('orders', i);
    if (x.unsure.length) unsure('orders');
  };
  const handle = (field, value, i, label) => {
    textField = null;
    switch (field) {
      case 'name': f.name = value; src('name', i); break;
      case 'category': f.category = cap(value); src('category', i); if (words(value) > 3) unsure('category'); break;
      case 'level': f.level = parseLevel(value); src('level', i); if (f.level === null || !/^\s*\d+\s*$/.test(value)) unsure('level'); break;
      case 'size': { const s = sizeValue(value, ctx.unit); f.size = s.word; f.space = s.space; src('size', i); if (!s.word) unsure('size'); break; }
      case 'hirelings': f.hirelings = parseCount(value); src('hirelings', i); if (f.hirelings === null || !/^\s*\d+\s*$/.test(value)) unsure('hirelings'); break;
      case 'cost': {
        const mo = parseMoney(value);
        const dy = parseDays(value);
        f.cost = mo && typeof mo.amount === 'number' ? mo.amount : parseCount(value);
        if (dy) f.days = dy.days;
        src('cost', i);
        if (!mo) unsure('cost');
        break;
      }
      case 'days': { const dy = parseDays(value); f.days = dy ? dy.days : parseCount(value); src('cost', i); if (!dy) unsure('cost'); break; }
      case 'orders':
        if (value) for (const v of parseList(value.replace(/\([^)]*\)/g, ''))) addOrder(v, i);
        else section = 'orders';
        break;
      case 'order': addOrder(label, i, value); section = 'outcomes'; break;
      case 'outcome': if (value) addOutcome(value, i); else section = 'outcomes'; break;
      case 'notes': if (value) f.notes.push(value); src('notes', i); textField = 'notes'; break;
      case 'note': f.notes.push(value ? `${label}: ${value}` : label); src('notes', i); textField = 'notes'; break;
      case 'source': f.source = value; src('source', i); break;
      case 'ignore': break;
      default: break;
    }
  };
  for (let i = block.start; i < block.end; i++) {
    const x = lines[i];
    if (!x.t) { textField = null; continue; }
    if (x.ocr) f.ocr = true;
    if (i === block.start) {
      const h = headingOf(lines, i, ctx);
      const lab = ctx.label(x);
      if (h || (!lab && !/^- /.test(x.t) && words(x.t) <= 9)) {
        let name = h ? h.text : x.t;
        const lv = /[\s(,—-]+(?:level|livello|lvl\.?|lv\.?)\s*(\d{1,2})\)?\s*$/i.exec(name) || /[\s(,—-]+(\d{1,2})(?:st|nd|rd|th|°)[ -](?:level|livello)\)?\s*$/i.exec(name);
        if (lv) { f.level = Number(lv[1]); name = name.slice(0, lv.index); src('level', i); unsure('level'); }
        f.name = squash(name.replace(/[:.]$/, ''));
        if (/\p{L}{3}/u.test(f.name) && !/\p{Ll}/u.test(f.name)) f.name = f.name.toLowerCase().replace(/(^|[\s(-])(\p{L})/gu, (w, a, b) => a + b.toUpperCase());
        src('name', i);
        if (!h) unsure('name');
        continue;
      }
    }
    const bullet = /^- /.test(x.t);
    const body = bullet ? x.t.slice(2) : x.t;
    if (bullet) textField = null;
    const lab = ctx.label({ ...x, t: body });
    if (lab) {
      const field = ctx.labelField(lab.label);
      if (bullet && section === 'orders' && (!field || field === 'order')) { addOrder(lab.label, i, lab.value); orderInd = x.ind; continue; }
      if (!field) { f.unknown.push({ key: keyOf(lab.label), label: lab.label, value: lab.value, i }); continue; }
      if (field !== 'order') section = null;
      handle(field, lab.value, i, lab.label);
      continue;
    }
    if (!bullet) {
      // A section heading inside the facility ("Orders" on its own line, as the profile knows it).
      const field = ctx.labelField(body);
      if (field && words(body) <= 4) { handle(field, '', i, body); continue; }
    }
    const verb = ctx.verbAt(body);
    if (bullet && section === 'outcomes' && lastOrder() && (x.ind > orderInd || !verb)) { addOutcome(body, i, lastOrder()); continue; }
    if (bullet && section === 'orders') { const v = /^([^:.—(]{1,30}?)\s*(?=[:.—(]|$)/.exec(body); addOrder(v ? v[1] : body, i, v ? body.slice(v[0].length).replace(/^[:.—]\s*/, '') : ''); orderInd = x.ind; section = 'orders'; continue; }
    if (verb) { addOrder(verb.verb, i, verb.rest); orderInd = x.ind; continue; }
    if (textField && !bullet) {
      f.notes[f.notes.length - 1] = squash(`${f.notes[f.notes.length - 1] || ''} ${body}`);
      src('notes', i);
      continue;
    }
    f.notes.push(body);
    src('notes', i);
  }
  if (!f.name) unsure('name');
  if (f.ocr) for (const k of Object.keys(f.src)) if (f.src[k].some((i) => lines[i].ocr)) unsure(k);
  return f;
}

// ---------------------------------------------------------------------------------------------
// Tables

/** A table line's cells: by pipes, tabs, or two spaces or more; else the whole line. */
export function cellsOf(raw) {
  const t = raw.trim();
  if (t.includes('|')) {
    const cells = t.replace(/^\||\|$/g, '').split('|').map(squash);
    return cells.every((c) => /^:?-{2,}:?$/.test(c) || !c) ? null : cells;
  }
  if (t.includes('\t')) return t.split(/\t+/).map(squash).filter((c) => c !== '');
  if (/ {2,}/.test(t)) return t.split(/ {2,}/).map(squash);
  return [squash(t)];
}

/** Splits a run-together row ("Snug 4 squares 200 gp 10 days") into cells: words, then numbers with units. */
function looseCells(t) {
  const out = [];
  const re = /(\d[\d,.]*(?:\s*[x×]\s*\d+)?(?:\s*(?:gp|mo|g\.p\.|gold|coins?|days?|giorni|weeks?|squares?|sq\.?|feet|ft\.?|cells?|quadretti|caselle))?|[—–-](?=\s|$)|[^\d\s—–-][^\d]*?(?=\s+\d|\s+[—–-](?:\s|$)|$))/giu;
  for (const m of t.matchAll(re)) if (m[0].trim()) out.push(squash(m[0]));
  return out;
}

const HEADER_GUESS = {
  sizes: [[/cost|price|costo|prezzo|gp|mo\b/i, 'cost'], [/day|time|giorn|tempo/i, 'days'], [/space|room|area|spazio|squares|quadretti/i, 'space'], [/name|size|nome|dimensione/i, 'name']],
  events: [[/^d\d+|^\d*d\d+|roll|dice|tiro|dadi|^\s*#\s*$/i, 'range'], [/effect|result|detail|outcome|effetto|risultato|esito/i, 'text']],
};

/**
 * Reads a table: an event table, the level table or sizes. Returns a draft: { kind, name, dice,
 * header, columns: [{ key, text, field }], rows: [...], unsure: Set, src, unknownColumns }.
 */
export function readTable(norm, kind, ctx) {
  const lines = norm.lines;
  const rows = [];
  const pre = [];
  let header = null;
  let width = 0;
  const firstRange = (cells) => parseRange(cells[0]);
  for (let i = 0; i < lines.length; i++) {
    const x = lines[i];
    if (!x.t) continue;
    let cells = cellsOf(x.raw);
    if (!cells) continue;
    if (kind !== 'events' && cells.length === 1) cells = looseCells(x.t);
    const r = kind === 'events' ? firstRange(cells) : null;
    const isRow = kind === 'events' ? !!r : /^\s*\d/.test(cells[0]) || (kind === 'sizes' && rows.length > 0 && cells.length >= 2 && cells.slice(1).some((c) => /\d/.test(c)));
    if (!isRow) {
      if (rows.length && kind === 'events') {
        // A line with no range: the row before it wrapped (or a repeated header, left out).
        if (header && keyOf(cells.join(' ')) === keyOf(header.join(' '))) continue;
        const last = rows[rows.length - 1];
        last.text = squash(`${last.text} ${x.t}`);
        last.src.push(i);
        continue;
      }
      if (!rows.length) {
        if (kind === 'sizes' && cells.length >= 2 && !header && cells.slice(1).some((c) => /\d/.test(c))) { /* a row with a name first */ } else { pre.push({ i, cells, t: x.t }); continue; }
      } else if (header && keyOf(cells.join(' ')) === keyOf(header.join(' '))) continue;
    }
    if (kind === 'events') {
      const rest = cells.length > 1 ? cells.slice(1) : [r.rest];
      if (cells.length > 1 && r.rest) rest.unshift(r.rest);
      rows.push({ min: r.min, max: r.max, open: r.open, cells: rest, src: [i], ocr: x.ocr, text: '' });
    } else rows.push({ cells, src: [i], ocr: x.ocr });
    width = Math.max(width, cells.length);
  }
  // The header: the last line before the rows with as many cells (or more than one); the title: a line before it.
  let name = '';
  let diceText = '';
  for (const p of pre) {
    const d = parseDice(p.t);
    if (d && !diceText) diceText = d.text;
    if (p.cells.length > 1 && (!header || p.cells.length >= header.length)) header = p.cells;
    else if (!name && p.cells.length === 1) name = squash(p.t.replace(/\(\s*\d{0,3}d(?:\d{1,3}|%)\s*\)/i, '').replace(/[:.]$/, ''));
  }
  if (!header && kind !== 'events' && pre.length) {
    const last = pre[pre.length - 1];
    if (last.cells.length === 1 && rows[0] && rows[0].cells.length > 1) { const lc = looseCells(last.t); if (lc.length === rows[0].cells.length) { header = lc; if (name === squash(last.t)) name = ''; } }
  }
  if (header && kind === 'events' && parseDice(header[0]) && !diceText) diceText = parseDice(header[0]).text;
  const unsure = new Set();
  const src = { name: pre.filter((p) => p.cells.length === 1).map((p) => p.i).slice(0, 1), header: pre.filter((p) => p.cells === header).map((p) => p.i) };
  const draft = { kind, name, header: header || [], rows: [], unsure, src, columns: [], ocr: rows.some((r) => r.ocr) };
  const colKey = (k, j) => `${kind}:${header ? keyOf(header[j] || `column ${j + 1}`) : `column ${j + 1}`}`;
  if (kind === 'events') {
    const hi = Math.max(...rows.map((r) => (r.max ?? r.min)));
    const lo = Math.min(...rows.map((r) => r.min));
    if (!diceText) {
      diceText = hi === 100 || (hi > 20 && rows.some((r) => r.min === 1 && hi > 90)) ? '1d100' : lo === 2 && hi === 12 ? '2d6' : lo === 3 && hi === 18 ? '3d6' : `1d${Math.max(2, hi)}`;
      unsure.add('dice');
    }
    const dice = parseDice(diceText);
    const top = dice ? dice.n * dice.d + dice.k : hi;
    // Columns after the range: the first says what happens, the rest add to it (or as the profile says).
    const cols = [];
    const nCols = Math.max(1, ...rows.map((r) => r.cells.length));
    for (let j = 0; j < nCols; j++) {
      const text = header ? header[j + 1] || '' : '';
      const k = header ? `events:${keyOf(text)}` : `events:column ${j + 2}`;
      let field = ctx.profile.columns[k];
      if (!field) field = j === 0 ? 'label' : 'text';
      cols.push({ key: k, text: text || `${j + 2}`, field, known: !!ctx.profile.columns[k] });
    }
    draft.columns = cols;
    for (const r of rows) {
      const max = r.max ?? top;
      let label = '';
      let more = [];
      r.cells.forEach((c, j) => { const f = cols[j]?.field || 'text'; if (f === 'label' && !label) label = c; else if (f !== 'ignore' && c) more.push(c); });
      if (r.text) more.push(r.text);
      const rowUnsure = new Set();
      if (!label && more.length) label = more.shift();
      // A long description: its first phrase is what happens, the rest is its text.
      if (label.length > 60) {
        const s = /^(.{8,60}?)(?:[.:;—]\s+|\s+—\s+)(.*)$/.exec(label);
        if (s) { label = s[1]; more.unshift(s[2]); } else rowUnsure.add('label');
      }
      const text = squash(more.join(' '));
      const eff = effects(`${label} ${text}`);
      if (eff.unsure) rowUnsure.add('effects');
      if (r.open) rowUnsure.add('range');
      if (r.ocr) rowUnsure.add('range');
      draft.rows.push({ min: r.min, max, label: squash(label).replace(/[:.]$/, ''), text, give: eff.give, take: eff.take, attack: eff.attack, damage: eff.damage, src: r.src, unsure: rowUnsure });
    }
    draft.dice = diceText;
    // Rows out of order, overlaps, gaps: left for the review (the model's checks say which).
    if (draft.rows.some((r, k) => k && r.min <= draft.rows[k - 1].max)) unsure.add('rows');
    return draft;
  }
  if (kind === 'levels') {
    const cols = [];
    for (let j = 1; j < width; j++) {
      const text = header ? header[j] || '' : '';
      const k = colKey(kind, j);
      let field = ctx.profile.columns[k];
      let known = !!field;
      if (!field) {
        const c = findNamed(ctx.model.categories, text);
        field = c ? `cat:${c.name}` : text ? `cat:${cap(text)}` : 'ignore';
        known = !!c;
      }
      cols.push({ key: k, text: text || `${j + 1}`, field, known, j });
    }
    draft.columns = cols;
    for (const r of rows) {
      const level = parseLevel(r.cells[0]);
      const counts = {};
      for (const c of cols) counts[c.j] = parseCount(r.cells[c.j] ?? '') ?? 0;
      draft.rows.push({ level, counts, src: r.src, unsure: new Set(r.ocr || level === null ? ['level'] : []) });
    }
    return draft;
  }
  // Sizes: columns by the profile, the header's words, or what the cells hold.
  const cols = [];
  let costs = 0; let dayCols = 0;
  for (let j = 0; j < width; j++) {
    const text = header ? header[j] || '' : '';
    const k = colKey(kind, j);
    let field = ctx.profile.columns[k];
    const known = !!field;
    if (!field && text) for (const [re, f] of HEADER_GUESS.sizes) if (re.test(text)) { field = f; break; }
    if (!field) {
      const sample = rows.map((r) => r.cells[j] || '').join(' ');
      field = j === 0 ? 'name' : parseMoney(sample) ? 'cost' : parseDays(sample) ? 'days' : parseSpace(sample, ctx.unit) ? 'space' : /\d/.test(sample) ? (cols.some((c) => c.field === 'space') ? 'days' : 'space') : 'ignore';
    }
    if (field === 'cost' && costs++) field = 'ecost';
    else if (field === 'days' && dayCols++) field = 'edays';
    cols.push({ key: k, text: text || `${j + 1}`, field, known, j });
  }
  draft.columns = cols;
  for (const r of rows) {
    const z = { name: '', space: 0, build: { coin: 0, days: 0 }, enlarge: { coin: 0, days: 0 }, src: r.src, unsure: new Set(r.ocr ? ['space'] : []) };
    for (const c of cols) {
      const v = r.cells[c.j] ?? '';
      const money = parseMoney(v); const dy = parseDays(v);
      const num = money && typeof money.amount === 'number' ? money.amount : parseCount(v) ?? 0;
      if (c.field === 'name') z.name = cap(v);
      else if (c.field === 'space') z.space = parseSpace(v, ctx.unit)?.space ?? parseCount(v) ?? 0;
      else if (c.field === 'cost') { z.build.coin = num; if (dy) z.build.days = dy.days; }
      else if (c.field === 'days') z.build.days = dy ? dy.days : parseCount(v) ?? 0;
      else if (c.field === 'ecost') { z.enlarge.coin = num; if (dy) z.enlarge.days = dy.days; }
      else if (c.field === 'edays') z.enlarge.days = dy ? dy.days : parseCount(v) ?? 0;
    }
    if (!z.name) z.unsure.add('name');
    draft.rows.push(z);
  }
  return draft;
}

/** What an event row's words do, as far as plain words say: coin gained or lost, an attack, damage. */
function effects(text) {
  const give = []; const take = [];
  let unsure = false;
  for (const m of text.matchAll(new RegExp(MONEY_RE.source, 'giu'))) {
    const before = text.slice(Math.max(0, m.index - 40), m.index);
    const amount = /d/i.test(m[1]) ? parseDice(m[1])?.text || m[1] : String(Number(m[1].replace(/[,.](?=\d{3}\b)/g, '')));
    if (/(lose|loses|lost|pay|pays|spend|spends|costs?|stolen|steal|perde|perdono|paga|pagano|spende|costa|rubat)\W*(?:\S+\W+){0,3}$/i.test(before)) take.push({ good: 'Coin', amount });
    else if (GAIN_WORDS.test(before) || /(find|finds|gain|gains|get|gets|receive|trova|trovano|riceve|ottiene)\W*(?:\S+\W+){0,3}$/i.test(before)) give.push({ good: 'Coin', amount });
    else unsure = true;
  }
  const attack = /\b(attack|attacked|raid|raided|assault|attacco|attaccat|incursione|assalto)\b/i.test(text);
  const dm = /(\d+)\s+(?:facilit(?:y|ies)|strutture?)\s+(?:is |are |get |gets |vengono |viene |è |sono )?(?:damaged|danneggiat)/i.exec(text);
  if (attack) unsure = true;
  return { give, take, attack, damage: dm ? Number(dm[1]) : 0, unsure };
}

// ---------------------------------------------------------------------------------------------
// Profiles

/** A fresh profile of the user's own, from a shipped one (or none). */
export function newProfile(from = null, name = 'My book’s layout') {
  return { id: `prof-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, name, builtin: false, split: from?.split || 'auto', labels: { ...(from?.labels || GENERIC_LABELS) }, values: { ...(from?.values || {}) }, columns: { ...(from?.columns || {}) }, updated: Date.now() };
}

/** A profile as a file to keep or pass on (.obprofile.json). */
export function exportProfile(p) {
  return { format: PROFILE_FORMAT, notice: 'A label profile: how your own book lays out its rules (labels only, no rules text).', profile: { id: p.id, name: p.name, split: p.split || 'auto', labels: { ...p.labels }, values: structuredClone(p.values || {}), columns: { ...(p.columns || {}) } } };
}

/** Reads a profile file; throws an Error if it is not one. Unknown fields are dropped. */
export function importProfile(obj) {
  const p = obj?.format === PROFILE_FORMAT ? obj.profile : obj;
  if (!p || typeof p !== 'object' || typeof p.labels !== 'object') throw new Error('This file is not a label profile.');
  const labels = {};
  for (const [k, v] of Object.entries(p.labels)) if (FACILITY_FIELDS.includes(v)) labels[keyOf(k)] = v;
  const values = {};
  for (const [k, v] of Object.entries(p.values || {})) if (v && VALUE_KINDS.includes(v.as)) values[keyOf(k)] = { as: v.as, name: squash(v.name || '') };
  const columns = {};
  for (const [k, v] of Object.entries(p.columns || {})) if (typeof v === 'string' && /^(events|levels|sizes):/.test(k)) columns[k] = v;
  return { id: typeof p.id === 'string' && p.id ? p.id : newProfile().id, name: squash(p.name) || 'Imported layout', builtin: false, split: ['auto', 'heading', 'label', 'blank'].includes(p.split) ? p.split : 'auto', labels, values, columns, updated: Date.now() };
}

/** All the profiles to choose from: the user's (newest first), then the shipped ones. */
export function allProfiles(own = []) {
  const seen = new Set();
  const out = [];
  for (const p of [...own].sort((a, b) => (b.updated || 0) - (a.updated || 0))) if (p && !seen.has(p.id)) { seen.add(p.id); out.push(p); }
  for (const p of SHIPPED_PROFILES) if (!seen.has(p.id)) out.push(p);
  return out;
}

// ---------------------------------------------------------------------------------------------
// A paste, from the text to the model

const TABLE_KINDS = ['events', 'levels', 'sizes'];

/** What a paste most likely is: 'events' (most lines start with a range), else facilities. */
export function guessKind(text, target = 'facilities') {
  if (target !== 'facilities') return target;
  const ls = String(text).split('\n').map((s) => s.trim().replace(/^\|\s*/, '')).filter((s) => s && !/^[-|: ]+$/.test(s));
  const ranged = ls.filter((s) => /^\d{1,3}(\s*[-–—]\s*\d{1,3}|\+)?(\s|\t|\||[A-Z])/.test(s)).length;
  return ls.length >= 3 && ranged >= (ls.length - 2) * 0.6 && ranged >= 2 ? 'events' : 'facilities';
}

/**
 * A paste session: the text, how it splits, the labels and their fields, questions about values,
 * the drafts to review, and at the end the model with what was accepted. Nothing changes the
 * model until commit(), which returns a new model (the one passed in is not touched).
 */
export class PasteSession {
  constructor({ model, profiles = [], unit = '', layoutName = 'My book’s layout' }) {
    this.model = model;
    this.layoutName = layoutName;
    this.own = profiles.filter((p) => !p.builtin);
    this.unit = unit || model?.settings?.space_unit || '';
    this.text = '';
    this.kind = 'facilities';
    this.profile = null;
    this.blocks = [];
    this.norm = null;
    this.status = [];
    this.learned = false;
  }

  get profiles() { return allProfiles(this.own); }

  /** Reads a paste. `kind`: 'facilities', 'events', 'levels', 'sizes' or 'auto'; `profileId`: one of the profiles, or 'auto'. */
  read(text, { kind = 'auto', profileId = 'auto', target = 'facilities' } = {}) {
    this.text = String(text ?? '');
    this.kind = kind === 'auto' ? guessKind(this.text, target) : kind;
    const table = TABLE_KINDS.includes(this.kind);
    // Read once with every label known to any profile kept as a label, then choose the profile.
    const every = new Set(this.profiles.flatMap((p) => Object.keys(p.labels)));
    this.norm = normalise(this.text, { mode: table ? 'table' : 'prose', known: every });
    this.dots = table ? new Set() : dotLabels(this.norm.lines);
    const chosen = profileId === 'auto' ? this.bestProfile() : this.profiles.find((p) => p.id === profileId) || this.bestProfile();
    this.profile = structuredClone(chosen);
    this.decisions = { merges: [], splits: [] };
    this.resplit();
    this.accepted = new Map();
    this.skipped = new Set();
    return this;
  }

  bestProfile() {
    const keys = new Set();
    for (const x of this.norm.lines) { const l = labelOf(x.t.replace(/^- /, ''), { dots: this.dots }); if (l) keys.add(keyOf(l.label)); }
    let best = null; let score = -1;
    for (const p of this.profiles) {
      let s = 0;
      for (const k of keys) if (p.labels[k]) s += 2;
      for (const k of Object.keys(p.columns || {})) if (k.startsWith(`${this.kind}:`)) s += 1;
      s += p.builtin ? 0 : 0.5;
      if (p.split === 'heading' && this.norm.lines.some((x) => /^- /.test(x.t))) s += 0.25;
      if (s > score) { best = p; score = s; }
    }
    return best;
  }

  /** The context the readers use: the profile's labels and values, the model's names. */
  ctx() {
    const p = this.profile;
    const known = new Set(Object.keys(p.labels));
    const label = (x) => (x.t ? labelOf(x.t, { known, dots: this.dots }) : null);
    const labelField = (text) => p.labels[keyOf(text)] || null;
    const kinds = this.model.orderKinds || [];
    const verbs = new Set([...kinds.flatMap((k) => [keyOf(k.name), keyOf(k.name_it), keyOf(k.id)]), ...Object.entries(p.values).filter(([, v]) => v.as === 'order').map(([k]) => k)].filter(Boolean));
    const verbAt = (t) => {
      const m = /^([\p{L}'’ -]{2,30}?)\s*(?:[:.—]\s+|\((?=[^)]*\))|[:.]$|$)(.*)$/u.exec(t);
      if (!m) return null;
      const k = keyOf(m[1]);
      if (verbs.has(k) || verbs.has(sing(k))) return { verb: m[1], rest: t.slice(m[1].length).replace(/^\s*[:.—]\s*/, '') };
      return null;
    };
    return {
      profile: p, model: this.model, unit: this.unit, split: p.split || 'auto', label, labelField, verbAt,
      fieldOf: (x) => { const l = label(x); return l ? labelField(l.label) : null; },
      isSection: (text) => { const f = labelField(text); return f === 'orders' || f === 'outcome' || f === 'notes' || f === 'note' || !!verbAt(text); },
    };
  }

  resplit() {
    if (TABLE_KINDS.includes(this.kind)) { this.blocks = []; return; }
    this.blocks = splitBlocks(this.norm.lines, this.ctx());
    for (const d of this.decisions?.merges || []) this.applyMerge(d);
    for (const d of this.decisions?.splits || []) this.applySplit(d);
  }

  applyMerge(start) { const i = this.blocks.findIndex((b) => b.start === start); if (i > 0) { this.blocks[i - 1].end = this.blocks[i].end; this.blocks[i - 1].skip = false; this.blocks.splice(i, 1); } }
  applySplit(at) {
    const i = this.blocks.findIndex((b) => at > b.start && at < b.end);
    if (i < 0) return;
    const b = this.blocks[i];
    this.blocks.splice(i + 1, 0, { start: at, end: b.end, skip: false, title: this.norm.lines[at].t });
    b.end = at;
  }

  /** Joins block i to the one before it. */
  merge(i) { const b = this.blocks[i]; if (!b || i === 0) return; this.decisions.merges.push(b.start); this.applyMerge(b.start); }
  /** Splits a block at a line (an index into the cleaned lines). */
  split(at) { this.decisions.splits.push(at); this.applySplit(at); }
  /** Leaves a block out (or back in). */
  toggleSkip(i) { const b = this.blocks[i]; if (b) b.skip = !b.skip; }

  /** The cleaned lines' text, with where each came from. */
  get lines() { return this.norm.lines; }

  /** Facility drafts (or one table draft), read with the profile as it is now. */
  drafts() {
    const ctx = this.ctx();
    if (TABLE_KINDS.includes(this.kind)) {
      const d = readTable(this.norm, this.kind, ctx);
      d.i = 0;
      return [d];
    }
    return this.blocks.map((b, i) => ({ b, i })).filter(({ b }) => !b.skip).map(({ b, i }) => {
      const d = readFacility(this.norm.lines, b, ctx);
      d.i = i;
      this.resolve(d);
      return d;
    });
  }

  /** The labels found, each { key, text, count, example, field, known, guess }; unknown ones first. */
  labels() {
    const ctx = this.ctx();
    if (TABLE_KINDS.includes(this.kind)) {
      const d = readTable(this.norm, this.kind, ctx);
      return d.columns.filter((c) => this.kind !== 'events' || d.header.length).map((c) => ({ key: c.key, text: c.text, count: d.rows.length, example: this.kind === 'levels' ? d.rows.map((r) => r.counts[c.j]).slice(0, 4).join(', ') : '', field: c.field, guess: c.field, known: c.known, column: true }));
    }
    const out = new Map();
    const seen = (key, text, value, field, first, sub) => {
      const e = out.get(key) || { key, text, count: 0, examples: [], values: [], field: field || null, known: !!field, first: 0, sub: [] };
      e.count++;
      e.values.push(value);
      if (first) e.first++;
      if (sub.length && e.sub.length < 6) e.sub.push(...sub.slice(0, 3));
      if (value && e.examples.length < 3 && !e.examples.includes(value)) e.examples.push(value);
      out.set(key, e);
    };
    const L = this.norm.lines;
    this.headed = 0;
    for (const b of this.blocks) {
      if (b.skip) continue;
      let first = true;
      let under = -1;
      for (let i = b.start; i < b.end; i++) {
        const x = L[i];
        if (!x.t) continue;
        if (i === b.start && headingOf(L, i, ctx)) { this.headed++; continue; }
        // Bullets under a label with no value (a list of orders, say) belong to that label.
        if (under >= 0 && /^- /.test(x.t) && x.ind > under) continue;
        under = -1;
        const l = ctx.label({ ...x, t: x.t.replace(/^- /, '') });
        if (l) {
          const sub = [];
          if (!l.value) { for (let j = i + 1; j < b.end && /^- /.test(L[j].t) && L[j].ind > x.ind; j++) sub.push(L[j].t.slice(2)); if (sub.length) under = x.ind; }
          seen(keyOf(l.label), l.label, l.value, ctx.labelField(l.label), first, sub);
        }
        first = false;
      }
    }
    const list = [...out.values()];
    // Many blocks: a label met once with three or more words is a sentence with a colon.
    const many = this.blocks.filter((b) => !b.skip).length > 2;
    return list.filter((e) => e.known || !(many && e.count === 1 && words(e.text) >= 3)).map((e) => ({ ...e, example: e.examples.join(' · '), guess: e.field || this.guessField(e) }))
      .sort((a, b) => Number(a.known) - Number(b.known) || b.count - a.count);
  }

  /** A field for an unknown label, from what its values look like (not from any book's words). */
  guessField(e) {
    const v = e.examples;
    const m = this.model;
    const looksOutcome = (x) => !!(parseDice(x) || parseMoney(x) || parseDays(x));
    const verbFirst = (x) => /^[\p{L}'’ -]{2,30}:\s/u.test(x);
    if (!v.length) return e.sub.length && e.sub.every((x) => verbFirst(x) || looksOutcome(x)) ? 'orders' : 'note';
    const all = (fn) => v.every(fn);
    const blocks = this.blocks.filter((b) => !b.skip).length;
    if (blocks >= 2 && !this.headed && e.first === e.count && e.count === blocks && new Set(e.values).size === e.count && all((x) => words(x) <= 8 && !looksOutcome(x))) return 'name';
    if (all((x) => verbFirst(x) && looksOutcome(x))) return 'outcome';
    if (all((x) => findNamed(m.sizes, sizeValue(x, this.unit).word) || (parseSpace(x, this.unit) && !parseMoney(x)))) return 'size';
    if (all((x) => findNamed(m.categories, x))) return 'category';
    if (all((x) => parseList(x).every((w) => findNamed(m.orderKinds, w)))) return 'orders';
    if (all((x) => { const mo = parseMoney(x); return mo && words(x) <= 5 && !GAIN_WORDS.test(x.slice(0, mo.index)); })) return 'cost';
    if (all((x) => parseDays(x) && words(x) <= 3)) return 'days';
    if (all((x) => /^(p\.|pp\.|page|pag\.|pagina)\s*\d+/i.test(x))) return 'source';
    if (all((x) => (parseDice(x) || parseMoney(x) || parseDays(x)) && words(x) <= 20) && words(e.text) <= 2) return 'order';
    if (all((x) => words(x) >= 8)) return 'notes';
    return 'note';
  }

  /** Maps a label (or a table's column) to a field; the profile remembers it. */
  mapLabel(key, field) {
    if (key.includes(':') && /^(events|levels|sizes):/.test(key)) this.profile.columns[key] = field;
    else this.profile.labels[keyOf(key)] = field;
    this.learned = true;
    this.resplit();
  }

  /** Maps every label still unknown to its guess (or the given fields): { key: field }. */
  mapAll(fields = {}) {
    for (const l of this.labels()) if (!l.known || fields[l.key]) {
      if (l.column) this.profile.columns[l.key] = fields[l.key] || l.field;
      else this.profile.labels[l.key] = fields[l.key] || l.guess;
    }
    this.learned = true;
    this.resplit();
  }

  /**
   * Values the profile and the model do not know yet, asked once each: [{ key, text, from,
   * count, guess }] ("'Garrison': a size? an order?").
   */
  questions() {
    if (TABLE_KINDS.includes(this.kind)) return [];
    const out = new Map();
    for (const d of this.drafts()) for (const q of d.ask) {
      const e = out.get(q.key) || { ...q, count: 0 };
      e.count++;
      out.set(q.key, e);
    }
    return [...out.values()];
  }

  /** Answers a question: `as` one of VALUE_KINDS, `name` the size, category or order kind it is (an existing one, or a new one). */
  answer(key, { as, name = '' }) {
    if (!VALUE_KINDS.includes(as)) throw new Error(`not a kind of value: ${as}`);
    this.profile.values[keyOf(key)] = { as, name: squash(name) };
    this.learned = true;
  }

  /** Resolves a draft's words against the model and the profile's answers; what is left is asked. */
  resolve(d) {
    const m = this.model;
    const vals = this.profile.values;
    d.ask = [];
    d.isNew = {};
    // A word the profile has an answer for goes where the answer says.
    const move = (field, text) => {
      const a = vals[keyOf(text)];
      if (!a) return false;
      const name = a.name || cap(text);
      if (field === 'size') d.size = '';
      if (field === 'category') d.category = '';
      if (a.as === 'size') d.size = name;
      else if (a.as === 'category') d.category = name;
      else if (a.as === 'order') d.orders.push({ verb: name, days: null, outcomes: [], i: (d.src[field] || [d.start])[0] });
      else if (a.as === 'note') d.notes.push(text);
      return true;
    };
    if (d.size) {
      const z = findNamed(m.sizes, d.size);
      if (z) d.size = z.name;
      else if (!move('size', d.size)) { d.ask.push({ key: keyOf(d.size), text: d.size, from: 'size', guess: 'size' }); d.isNew.size = true; }
    } else if (d.space !== null) {
      const z = (m.sizes || []).find((s) => Number(s.space) === d.space);
      if (z) d.size = z.name; else d.unsure.add('size');
    }
    if (d.size && !findNamed(m.sizes, d.size)) d.isNew.size = true;
    if (d.category) {
      const c = findNamed(m.categories, d.category);
      if (c) d.category = c.name;
      else if (!move('category', d.category)) { d.ask.push({ key: keyOf(d.category), text: d.category, from: 'category', guess: 'category' }); d.isNew.category = true; }
    }
    if (d.category && !findNamed(m.categories, d.category)) d.isNew.category = true;
    const keep = [];
    for (const o of d.orders) {
      if (!o.verb) { keep.push(o); continue; }
      const k = findNamed(m.orderKinds, o.verb);
      if (k) { o.verb = k.name; keep.push(o); continue; }
      const a = vals[keyOf(o.verb)];
      if (a) {
        if (a.as === 'order') { o.verb = a.name || cap(o.verb); o.isNew = !findNamed(m.orderKinds, o.verb); keep.push(o); }
        else if (a.as === 'size') { d.size = a.name || cap(o.verb); d.isNew.size = !findNamed(m.sizes, d.size); }
        else if (a.as === 'category') { d.category = a.name || cap(o.verb); d.isNew.category = !findNamed(m.categories, d.category); }
        else if (a.as === 'note') d.notes.push(o.verb);
        continue;
      }
      o.verb = cap(o.verb);
      o.isNew = true;
      d.ask.push({ key: keyOf(o.verb), text: o.verb, from: 'order', guess: 'order' });
      keep.push(o);
    }
    d.orders = keep;
    // Goods: the model's, by name or unit; else new ones.
    for (const o of d.orders) for (const x of o.outcomes) for (const g of x.give) if (g.good !== 'Coin') { const known = findNamed(m.goods, g.good) || (m.goods || []).find((y) => sameName(y.unit, g.good)); if (known) g.good = known.name; else g.isNew = true; }
    return d;
  }

  /** Accepts a draft (as the review left it: its fields may have been edited). */
  accept(i, draft) { this.accepted.set(i, draft); this.skipped.delete(i); }
  /** Leaves a draft out. */
  skip(i) { this.accepted.delete(i); this.skipped.add(i); }

  /**
   * The model with every accepted draft added: { model, undo, summary, profile }. The model
   * passed to the session is not changed; `undo` is that model, to put back.
   */
  commit() {
    const before = structuredClone(this.model);
    const m = structuredClone(this.model);
    const summary = { added: 0, updated: 0, tables: 0, levels: 0, sizes: 0, categories: 0, kinds: 0, goods: 0 };
    const findOrAdd = (list, name, make, count) => {
      if (!squash(name)) return null;
      let x = findNamed(list, name);
      if (!x) { x = { ...make(), name: cap(name) }; list.push(x); summary[count]++; ensureIds(m); }
      return x;
    };
    for (const d of [...this.accepted.entries()].sort((a, b) => a[0] - b[0]).map(([, x]) => x)) {
      if (d.kind === 'facility') {
        const f = { ...blankFacility(), name: squash(d.name) || 'Facility' };
        const cat = findOrAdd(m.categories, d.category, blankCategory, 'categories');
        f.category = cat?.id || '';
        const size = d.size ? findOrAdd(m.sizes, d.size, () => ({ ...blankSize(), space: d.space || 0 }), 'sizes') : null;
        f.size = size?.id || '';
        f.level = Number(d.level) || 0;
        f.hirelings = Number(d.hirelings) || 0;
        if (d.cost !== null && d.cost !== '' && d.cost !== undefined) f.cost = { coin: Number(d.cost) || 0, days: Number(d.days) || 0 };
        else if (d.days !== null && d.days !== '' && d.days !== undefined) f.cost = { coin: size?.build?.coin || 0, days: Number(d.days) || 0 };
        f.notes = (d.notes || []).map(squash).filter(Boolean).join('\n');
        f.source = squash(d.source);
        for (const o of d.orders || []) {
          const kind = o.verb ? findOrAdd(m.orderKinds, o.verb, blankKind, 'kinds') : (m.orderKinds[0] || null);
          const order = blankOrder(kind?.id || '');
          if (o.days !== null && o.days !== undefined && o.days !== '') order.days = Number(o.days) || 0;
          for (const x of o.outcomes || []) {
            const out = { ...blankOutcome(), name: squash(x.name) || cap(o.verb) || 'Outcome', cost: Number(x.cost) || 0, days: x.days === null || x.days === undefined || x.days === '' ? null : Number(x.days), roll: x.roll || '', dc: x.dc === null || x.dc === undefined || x.dc === '' ? null : Number(x.dc) };
            for (const g of x.give || []) {
              if (!squash(g.good) || !squash(g.amount)) continue;
              const good = g.good === 'Coin' ? { id: 'Coin' } : findNamed(m.goods, g.good) || m.goods.find((y) => sameName(y.unit, g.good)) || findOrAdd(m.goods, cap(g.good), () => ({ ...blankGood(), unit: squash(g.good).toLowerCase() }), 'goods');
              out.give.push({ good: good.id, amount: String(g.amount).replace(/\s+/g, '') });
            }
            order.outcomes.push(out);
          }
          f.orders.push(order);
        }
        // The same name again: the facility is updated in place (its id stays, saves keep working).
        const same = m.facilities.findIndex((x) => sameName(x.name, f.name));
        if (same >= 0) { f.id = m.facilities[same].id; m.facilities[same] = f; summary.updated++; } else { m.facilities.push(f); summary.added++; }
        ensureIds(m);
      } else if (d.kind === 'events') {
        if (!d.rows.length) continue;
        const tb = { ...blankTable(), name: squash(d.name) || 'Pasted table', dice: d.dice };
        for (const r of d.rows) {
          const row = { ...blankRow(Number(r.min), Number(r.max)), label: squash(r.label), text: squash(r.text), damage: Number(r.damage) || 0, attack: !!r.attack };
          row.give = (r.give || []).map((g) => ({ good: g.good, amount: String(g.amount) }));
          row.take = (r.take || []).map((g) => ({ good: g.good, amount: String(g.amount) }));
          tb.rows.push(row);
        }
        const same = m.tables.findIndex((x) => sameName(x.name, tb.name));
        if (same >= 0) { tb.id = m.tables[same].id; tb.when = m.tables[same].when; tb.order_kind = m.tables[same].order_kind; tb.every = m.tables[same].every; tb.chance = m.tables[same].chance; m.tables[same] = tb; } else m.tables.push(tb);
        summary.tables++;
        ensureIds(m);
      } else if (d.kind === 'levels') {
        const cats = d.columns.map((c) => {
          if (!c.field.startsWith('cat:')) return null;
          const name = c.field.slice(4);
          let cat = findNamed(m.categories, name);
          if (!cat) { cat = { ...blankCategory(), name: cap(name), counts: true, acquire: 'grant', enlarge: false }; m.categories.push(cat); summary.categories++; ensureIds(m); }
          cat.counts = true;
          return cat;
        });
        for (const r of d.rows) {
          if (r.level === null || r.level === undefined || r.level === '') continue;
          let row = m.levels.find((l) => Number(l.level) === Number(r.level));
          if (!row) { row = blankLevel(Number(r.level)); m.levels.push(row); }
          d.columns.forEach((c, k) => { if (cats[k]) row.counts[cats[k].id] = Number(r.counts[c.j]) || 0; });
          summary.levels++;
        }
        m.levels.sort((a, b) => a.level - b.level);
      } else if (d.kind === 'sizes') {
        for (const r of d.rows) {
          if (!squash(r.name)) continue;
          let z = findNamed(m.sizes, r.name);
          if (!z) { z = { ...blankSize(), name: cap(r.name) }; m.sizes.push(z); }
          z.space = Number(r.space) || 0;
          z.build = { coin: Number(r.build.coin) || 0, days: Number(r.build.days) || 0 };
          z.enlarge = { coin: Number(r.enlarge.coin) || 0, days: Number(r.enlarge.days) || 0 };
          summary.sizes++;
        }
        ensureIds(m);
      }
    }
    ensureIds(m);
    const profile = this.saveProfile(m);
    return { model: m, undo: before, summary, profile };
  }

  /** The profile as learned, kept in the model (the private package) and returned for IndexedDB. */
  saveProfile(m) {
    if (!this.learned) return null;
    let p = this.profile;
    if (p.builtin) { p = newProfile(p, nextName(this.own, this.layoutName)); this.profile = p; }
    p.updated = Date.now();
    const own = (m.pasteProfiles || []).filter((x) => x.id !== p.id);
    m.pasteProfiles = [...own, structuredClone(p)];
    this.own = [...this.own.filter((x) => x.id !== p.id), structuredClone(p)];
    return structuredClone(p);
  }
}

const nextName = (own, base) => { let n = own.length + 1; const names = new Set(own.map((p) => p.name)); while (names.has(`${base} ${n}`)) n++; return `${base} ${n}`; };

/** Puts back the model a paste started from. */
export const undoPaste = (undo) => structuredClone(undo);
