// "Extract with a language model": an optional second reader for "Paste from your own book", through
// the user's own OpenRouter account (js/openrouter.js). Off unless the user turns it on, each time,
// in the paste box (js/pastebox.js); the reader on this device (js/paste.js) stays the default and
// works offline.
//
// What it does: the paste is read on this device first (js/paste.js: cleanup, the split into
// facilities, the layout); the cleaned text is cut into parts at the facilities' edges; each part
// goes to the model the user chose, with our instructions, a JSON Schema of the editor's fields and
// the user's layout as hints; the answer is checked against the schema (asked again once, then the
// reader on this device's result is used); the model's drafts are compared with this device's, and
// every field the model marked unsure, the text does not show, or the two readers read differently
// is marked "?" with both readings, for the same review step as a local paste. Nothing is added
// until the user confirms; undo works as for any paste.
//
// What is sent: only the user's pasted text (cleaned on this device), our instructions, the schema
// and the user's layout (labels in their book and what they mean). Never the group's rules, saves,
// the OpenRouter key (it goes in the request's header, to OpenRouter only) or anything else.
// No relay and no key of ours: the text goes from this browser to OpenRouter and the model's
// provider, under the user's account and their terms.
//
// Pure: no DOM, no network of its own (the OpenRouter client is passed in), so the tests run it
// against a mock of OpenRouter.
import { validate } from './schema.js';
import { keyOf, findNamed, SHIPPED_PROFILES } from './paste.js';
import { costOf } from './openrouter.js';

/** Sizes and limits. */
export const LIMITS = {
  partChars: 7000,      // a part sent at once (about 1,800 tokens of text)
  maxChars: 120000,     // all the parts of one paste (about a chapter)
  maxParts: 24,
  confirmUsd: 0.05,     // above this estimate (or an unknown price), the user confirms the cost
  timeout: 120000,      // ms for one part
  tries: 2,             // a part is asked at most twice (once again after a bad answer)
};

// ---------------------------------------------------------------------------------------------
// The answer's shape: a JSON Schema for each kind of paste (strict structured outputs: every key
// required, no other keys, nullable values as type lists). Generic field names only.

const S = (type) => ({ type });
const N = (type) => ({ type: [type, 'null'] });
const list = (items) => ({ type: 'array', items });
const obj = (properties) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
const unsure = (fields) => ({ type: 'array', items: { type: 'string', enum: fields }, description: 'the fields of this object whose value is uncertain' });

export const FACILITY_UNSURE = ['name', 'category', 'level', 'size', 'space', 'hirelings', 'cost', 'days', 'source', 'notes', 'orders'];
export const OUTCOME_UNSURE = ['name', 'makes', 'cost', 'days', 'roll', 'dc'];

const SCHEMA_OF = {
  facilities: obj({
    facilities: list(obj({
      name: S('string'), category: N('string'), level: N('integer'), size: N('string'), space: N('number'),
      hirelings: N('integer'), cost: N('number'), days: N('integer'), source: N('string'), notes: N('string'),
      orders: list(obj({
        kind: S('string'), days: N('integer'),
        outcomes: list(obj({ name: S('string'), makes: list(obj({ good: S('string'), amount: S('string') })), cost: N('number'), days: N('integer'), roll: N('string'), dc: N('integer'), unsure: unsure(OUTCOME_UNSURE) })),
      })),
      unsure: unsure(FACILITY_UNSURE),
    })),
  }),
  events: obj({
    name: N('string'), dice: N('string'),
    rows: list(obj({ min: S('integer'), max: S('integer'), label: S('string'), text: N('string'), coin_gain: N('string'), coin_loss: N('string'), attack: N('boolean'), damage: N('integer'), unsure: unsure(['range', 'label', 'effects']) })),
    unsure: unsure(['name', 'dice']),
  }),
  levels: obj({
    categories: list(S('string')),
    rows: list(obj({ level: S('integer'), counts: list(N('integer')), unsure: unsure(['level', 'counts']) })),
  }),
  sizes: obj({
    rows: list(obj({ name: S('string'), space: N('number'), build_cost: N('number'), build_days: N('integer'), enlarge_cost: N('number'), enlarge_days: N('integer'), unsure: unsure(['name', 'space', 'build', 'enlarge']) })),
  }),
};

/** The response_format json_schema for a kind of paste: { name, strict, schema }. */
export function schemaFor(kind) {
  return { name: `openbastion_${kind}`, strict: true, schema: SCHEMA_OF[kind] };
}

// ---------------------------------------------------------------------------------------------
// The instructions

const WHAT = {
  facilities: 'facilities (rooms or buildings of a stronghold that hirelings work in)',
  events: 'one event table (a die roll, and what happens on each range of results)',
  levels: 'the level table (how many facilities of each category a character has at each level)',
  sizes: 'the sizes of facilities (with their space and what building or enlarging costs)',
};
const FIELDS = {
  facilities: [
    'name: the facility\'s name, as written.',
    'category: its category or type, if the text names one.',
    'level: the minimum character level to have it.',
    'size: its size word, as written (without the space). space: the space it takes, as a number, in the text\'s unit.',
    'hirelings: how many hirelings (workers, staff) it has.',
    'cost and days: what building it costs (a number, in the text\'s money) and how many days it takes, if the text says.',
    'orders: the orders its hirelings can be given. kind: the order\'s name or verb, as written. days: how long it takes, if said.',
    'outcomes of an order: what it makes or does. name: a short name, as written. makes: goods or money it produces, each { good, amount }: money as good "coin"; amount a number or dice as written ("1d4", "2d6+1"). cost: money it costs. days: days it takes. roll: the dice of a check ("1d20"), dc: the number to reach.',
    'source: a page or section reference, if the text gives one.',
    'notes: the rest of the facility\'s rules text (prerequisites, description), copied as written.',
  ],
  events: [
    'name: the table\'s name, if given. dice: the dice rolled ("1d100", "2d6").',
    'rows: one per range of results. min and max: the range (a single number: min = max; "00" on d100 is 100). label: what happens, in a few words, as written. text: the rest of the row\'s text.',
    'coin_gain and coin_loss: money the bastion gains or loses on that row (a number or dice, as written), if the text says. attack: true if the row is an attack on the stronghold. damage: how many facilities are damaged, if said.',
  ],
  levels: [
    'categories: the names of the columns that count facilities (as written), in order.',
    'rows: one per level. level: the character level. counts: for each category, in the same order, the number in that column (null if empty).',
  ],
  sizes: [
    'rows: one per size. name: the size word. space: the space, as a number. build_cost and build_days: what building a facility of that size costs and takes. enlarge_cost and enlarge_days: what enlarging to it costs and takes.',
  ],
};

/** The words of a layout the user taught the reader on this device (not the generic field names). */
export function layoutHints(profile) {
  if (!profile) return { labels: {}, values: {} };
  const generic = SHIPPED_PROFILES[0].labels;
  const labels = Object.fromEntries(Object.entries(profile.labels || {}).filter(([k, v]) => generic[k] !== v && v !== 'ignore').slice(0, 80));
  const values = Object.fromEntries(Object.entries(profile.values || {}).filter(([, v]) => v.as !== 'ignore').slice(0, 80));
  return { labels, values };
}

const FIELD_WORDS = { name: 'the name', category: 'the category', level: 'the minimum level', size: 'the size', hirelings: 'the hirelings', cost: 'the build cost', days: 'the build days', orders: 'a list of the order kinds', order: 'an order (the label is its kind)', outcome: 'an outcome of an order', notes: 'the description (notes)', note: 'a note (keep its label)', source: 'the source or page' };

/** The system message: the instructions, the fields, the user's layout as hints, and (without structured outputs) the schema. */
export function instructions(kind, profile, { schema = false } = {}) {
  const h = layoutHints(profile);
  const lines = [
    `You read text that a user pasted from their own copy of a tabletop rulebook and extract ${WHAT[kind]} into JSON for a rules editor. The user reviews every value before anything is kept.`,
    '',
    'Rules:',
    '- Extract faithfully: copy names and words as they are written in the text (same language and spelling). Fix only broken line ends and obvious scanning (OCR) slips.',
    '- Never invent or fill in values from general knowledge or any other source. If the text does not give a value, use null (or an empty list). Do not work out values the text does not state.',
    '- Mark uncertainty per field: put the name of every field whose value you are not sure of (unclear or damaged text, ambiguous wording, read from context) in that object\'s "unsure" list.',
    `- Leave out text that is not part of ${kind === 'facilities' ? 'a facility' : 'the table'} (introductions, page headers and numbers, sidebars).`,
    '- Numbers are plain numbers without units ("500 gp" is 500). Dice are written like "1d4", "2d6+1", "1d100".',
    '',
    'Fields:',
    ...FIELDS[kind].map((f) => `- ${f}`),
  ];
  if (Object.keys(h.labels).length || Object.keys(h.values).length) {
    lines.push('', 'Hints from the user\'s own layout (labels in their book and what they mean):');
    for (const [k, v] of Object.entries(h.labels)) lines.push(`- "${k}" is ${FIELD_WORDS[v] || v}`);
    for (const [k, v] of Object.entries(h.values)) lines.push(`- the word "${k}" is ${v.as === 'note' ? 'just a note' : `a ${v.as === 'order' ? 'order kind' : v.as}`}${v.name && keyOf(v.name) !== k ? ` named "${v.name}"` : ''}`);
  }
  if (schema) lines.push('', 'Answer with one JSON object, and nothing else, that follows this JSON Schema:', JSON.stringify(SCHEMA_OF[kind]));
  return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------
// Parts

/**
 * Cuts the cleaned text of a read session into parts to send: at the facilities' edges (the
 * reader on this device's split), each at most LIMITS.partChars; a facility longer than that is
 * cut at a blank line (or a line). A table: by lines. Returns [{ start, end, text }] (line indexes).
 */
export function planParts(session, { partChars = LIMITS.partChars } = {}) {
  const L = session.lines;
  const table = session.kind !== 'facilities';
  const lineText = (i) => (table ? L[i].raw.replace(/\s+$/, '') : L[i].t);
  const edges = table ? [{ start: 0, end: L.length }] : session.blocks.map((b) => ({ start: b.start, end: b.end }));
  // Lines before the first block or between blocks belong to the block before.
  if (!table && edges.length) { edges[0].start = 0; for (let k = 0; k < edges.length; k++) edges[k].end = k + 1 < edges.length ? edges[k + 1].start : L.length; }
  const pieces = [];
  for (const e of edges) {
    let s = e.start;
    let size = 0;
    let lastBlank = -1;
    for (let i = e.start; i < e.end; i++) {
      const n = lineText(i).length + 1;
      if (size + n > partChars && i > s) {
        const cut = lastBlank > s ? lastBlank : i;
        pieces.push({ start: s, end: cut });
        s = cut;
        size = 0;
        for (let j = s; j < i; j++) size += lineText(j).length + 1;
        lastBlank = -1;
      }
      size += n;
      if (!L[i].t) lastBlank = i;
    }
    if (e.end > s) pieces.push({ start: s, end: e.end });
  }
  const parts = [];
  for (const p of pieces) {
    const len = lenOf(L, p, lineText);
    const last = parts[parts.length - 1];
    if (last && !table && last.len + len <= partChars) { last.end = p.end; last.len += len; } else parts.push({ ...p, len });
  }
  return parts.map((p) => ({ start: p.start, end: p.end, text: L.slice(p.start, p.end).map((x, k) => lineText(p.start + k)).join('\n').replace(/\n{3,}/g, '\n\n').trim() })).filter((p) => p.text);
}
const lenOf = (L, p, lineText) => { let n = 0; for (let i = p.start; i < p.end; i++) n += lineText(i).length + 1; return n; };

const tokens = (chars) => Math.ceil(chars / 3.6);

/** The request body for one part. `model`: { id, structured }. */
export function requestBody(kind, part, profile, model) {
  const structured = model.structured !== false;
  const body = {
    model: model.id,
    messages: [
      { role: 'system', content: instructions(kind, profile, { schema: !structured }) },
      { role: 'user', content: part.text },
    ],
    temperature: 0,
    max_tokens: Math.min(16000, Math.ceil(tokens(part.text.length) * 2.2) + 600),
  };
  if (structured) {
    body.response_format = { type: 'json_schema', json_schema: schemaFor(kind) };
    body.provider = { require_parameters: true };
  }
  return body;
}

/**
 * What sending the parts would cost, about: { parts, chars, tokensIn, tokensOut, usd (null if the
 * price is unknown), tooLong, confirm (the user must say yes first) }. `model`: an entry of the
 * price list ({ prompt, completion } per token), or null.
 */
export function estimate(parts, kind, profile, model, { limits = LIMITS } = {}) {
  const chars = parts.reduce((a, p) => a + p.text.length, 0);
  const sys = instructions(kind, profile, { schema: model ? model.structured === false : false }).length;
  const tokensIn = parts.reduce((a, p) => a + tokens(sys + p.text.length) + 12, 0);
  const tokensOut = parts.reduce((a, p) => a + Math.ceil(tokens(p.text.length) * 1.3) + 120, 0);
  const usd = model ? costOf(model, tokensIn, tokensOut) : null;
  const tooLong = chars > limits.maxChars || parts.length > limits.maxParts;
  return { parts: parts.length, chars, tokensIn, tokensOut, usd, tooLong, confirm: usd === null || usd > limits.confirmUsd };
}

// ---------------------------------------------------------------------------------------------
// Checking an answer

/** Reads a model's answer: JSON (a code fence or words around it are tolerated), checked against the schema and for sense. { ok, value, errors }. */
export function parseAnswer(content, kind) {
  let text = String(content ?? '').trim();
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (fence) text = fence[1].trim();
  if (!text.startsWith('{')) { const a = text.indexOf('{'); const b = text.lastIndexOf('}'); if (a >= 0 && b > a) text = text.slice(a, b + 1); }
  let value;
  try { value = JSON.parse(text); } catch { return { ok: false, value: null, errors: [{ path: '(top)', message: 'not JSON' }] }; }
  const errors = validate(SCHEMA_OF[kind], value);
  if (!errors.length) errors.push(...sense(kind, value));
  return { ok: !errors.length, value: errors.length ? null : value, errors };
}

/** What the schema cannot say: ranges in order, sizes of things, no negative counts. */
function sense(kind, v) {
  const e = [];
  const bad = (path, message) => e.push({ path, message });
  const long = (s, n = 4000) => typeof s === 'string' && s.length > n;
  const neg = (x) => typeof x === 'number' && x < 0;
  if (kind === 'facilities') {
    if (v.facilities.length > 200) bad('facilities', 'too many');
    v.facilities.forEach((f, i) => {
      if (long(f.name, 200) || long(f.notes, 8000)) bad(`facilities[${i}]`, 'text too long');
      for (const k of ['level', 'space', 'hirelings', 'cost', 'days']) if (neg(f[k])) bad(`facilities[${i}].${k}`, 'negative');
      if (f.level !== null && f.level > 30) bad(`facilities[${i}].level`, 'not a level');
      for (const o of f.orders) for (const x of o.outcomes) if (neg(x.cost) || neg(x.days) || (x.dc !== null && (x.dc < 0 || x.dc > 100))) bad(`facilities[${i}].orders`, 'a number out of range');
    });
  } else if (kind === 'events') {
    if (v.rows.length > 300) bad('rows', 'too many');
    v.rows.forEach((r, i) => { if (r.min < 0 || r.max < r.min || r.max > 1000) bad(`rows[${i}]`, 'not a range'); if (long(r.label, 400) || long(r.text)) bad(`rows[${i}]`, 'text too long'); });
  } else if (kind === 'levels') {
    v.rows.forEach((r, i) => { if (r.level < 0 || r.level > 30) bad(`rows[${i}].level`, 'not a level'); if (r.counts.length > v.categories.length || r.counts.some(neg)) bad(`rows[${i}].counts`, 'counts do not match the categories'); });
  } else if (kind === 'sizes') {
    v.rows.forEach((r, i) => { for (const k of ['space', 'build_cost', 'build_days', 'enlarge_cost', 'enlarge_days']) if (neg(r[k])) bad(`rows[${i}].${k}`, 'negative'); });
  }
  return e;
}

// ---------------------------------------------------------------------------------------------
// The reader on this device, as the comparison

/**
 * The reader on this device's drafts for a session already read: unknown labels go to their
 * guesses (shown, never saved as the user's layout), words asked are left as they are.
 */
export function localReading(session) {
  if (session.kind === 'facilities') {
    const unknown = session.labels().filter((l) => !l.known);
    if (unknown.length) session.mapAll();
    session.learned = false;
  }
  return session.drafts();
}

// ---------------------------------------------------------------------------------------------
// From an answer to drafts of the review

const isEmpty = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
const sq = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const numOrNull = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** A list of goods as one field's text ("1d4 Gadgets, 2d6 gp"), and back. */
export const amountsText = (list) => (list || []).map((g) => `${g.amount} ${g.good === 'Coin' ? 'gp' : g.good}`).join(', ');
export const amountsBack = (text) => String(text || '').split(/[,;]/).map((s) => s.trim()).filter(Boolean).map((s) => {
  const m = /^(\S+)\s+(.+)$/.exec(s);
  if (!m) return { good: 'Coin', amount: s };
  return { good: /^(gp|mo|coin|coins|monete|gold)$/i.test(m[2]) ? 'Coin' : m[2], amount: m[1] };
});
const isCoin = (g) => /^(coin|coins|gp|gold|gold pieces?|money|mo|monete|monete d'oro)$/i.test(sq(g));
const amountOf = (a) => sq(a).replace(/\s+/g, '').replace(/^\+/, '');

/** Where in a part a value is written: the lines that hold it (for the "from your text" side). */
function linesOf(L, part, value) {
  const k = keyOf(value);
  if (!k) return [];
  const out = [];
  for (let i = part.start; i < part.end; i++) if (L[i].t && keyOf(L[i].t).includes(k)) { out.push(i); if (out.length >= 2) break; }
  return out;
}

const NUMWORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const NUMWORDS_IT = ['zero', 'uno', 'due', 'tre', 'quattro', 'cinque', 'sei', 'sette', 'otto', 'nove', 'dieci', 'undici', 'dodici'];
/** Whether a number is written in a text (as digits, with or without a thousands mark, or as a word up to twelve). */
export function numberInText(n, text) {
  if (n === null || n === undefined || n === '') return true;
  const x = Number(n);
  if (!Number.isFinite(x)) return false;
  const digits = String(x);
  const withMark = x >= 1000 ? `${digits.slice(0, -3)}[,.' ]?${digits.slice(-3)}` : digits;
  if (new RegExp(`(?<![\\d])0*${withMark}(?![\\d])`).test(text)) return true;
  const t = text.toLowerCase();
  if (x === 0 && /\b(no|none|nessun[oa]?)\b/.test(t)) return true;
  return x <= 12 && (new RegExp(`\\b${NUMWORDS[x]}\\b`).test(t) || new RegExp(`\\b${NUMWORDS_IT[x]}\\b`).test(t));
}
/** Whether words are in a text (ignoring case, accents and punctuation around). */
export const wordsInText = (s, text) => isEmpty(s) || keyOf(text).replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').includes(keyOf(s).replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim());

/** A facility of the answer, as a draft of the review (the same shape as the reader on this device's). */
function facilityDraft(f, part, session) {
  const L = session.lines;
  const firstLine = (v) => linesOf(L, part, v)[0] ?? part.start;
  const d = {
    kind: 'facility', via: 'model', name: sq(f.name), category: sq(f.category), level: numOrNull(f.level), size: sq(f.size), space: numOrNull(f.space),
    hirelings: numOrNull(f.hirelings), cost: numOrNull(f.cost), days: numOrNull(f.days), source: sq(f.source),
    notes: String(f.notes ?? '').split(/\n+/).map(sq).filter(Boolean),
    orders: f.orders.map((o) => {
      const i = firstLine(o.kind);
      return {
        verb: sq(o.kind), days: numOrNull(o.days), i,
        outcomes: o.outcomes.map((x) => ({
          name: sq(x.name), i: linesOf(L, part, x.name)[0] ?? i,
          give: x.makes.filter((g) => sq(g.good) && amountOf(g.amount)).map((g) => (isCoin(g.good) ? { good: 'Coin', amount: amountOf(g.amount) } : { good: sq(g.good), amount: amountOf(g.amount) })),
          cost: Number(x.cost) || 0, days: numOrNull(x.days), roll: sq(x.roll), dc: numOrNull(x.dc), unsure: [...new Set(x.unsure)],
        })),
      };
    }),
    unsure: new Set(f.unsure), why: {}, src: {}, unknown: [], start: part.start, end: part.end, ocr: false,
  };
  return d;
}

/** Marks what the text does not show: a name or a number the model gave that is not in the part. */
function markNotInText(d, partText) {
  const flag = (field) => { d.unsure.add(field); d.why[field] ||= 'notInText'; };
  for (const k of ['name', 'category', 'size', 'source']) if (!isEmpty(d[k]) && !wordsInText(d[k], partText)) flag(k);
  for (const k of ['level', 'hirelings', 'cost', 'days', 'space']) if (!isEmpty(d[k]) && !numberInText(d[k], partText)) flag(k);
  d.orders.forEach((o, j) => {
    if (o.verb && !wordsInText(o.verb, partText)) { flag('orders'); d.why[`orders.${j}.verb`] = 'notInText'; }
    for (const x of o.outcomes) {
      for (const k of ['cost', 'days', 'dc']) if (x[k] && !numberInText(x[k], partText)) x.unsure.includes(k) || x.unsure.push(k);
      for (const g of x.give) if (!/d/i.test(g.amount) && !numberInText(g.amount.replace(/^-/, ''), partText)) x.unsure.includes('makes') || x.unsure.push('makes');
    }
  });
}

const same = (a, b) => (isEmpty(a) && isEmpty(b)) || (typeof a === 'number' || typeof b === 'number' ? numOrNull(a) === numOrNull(b) : keyOf(a) === keyOf(b) || (!!keyOf(a) && keyOf(a).replace(/s$/, '') === keyOf(b).replace(/s$/, '')));

/**
 * Compares a model draft with this device's draft of the same facility: every field they read
 * differently (or that only this device found) gets both readings, `alts[path] = { model, local }`,
 * and a "?". The model's reading stays in the field; the review can switch to the other.
 */
export function compareFacility(d, local) {
  d.alts = {};
  const alt = (path, m, l, mark) => { d.alts[path] = { model: m, local: l }; mark(); };
  for (const k of ['name', 'category', 'level', 'size', 'hirelings', 'cost', 'days', 'source']) {
    if (isEmpty(local[k]) || same(d[k], local[k])) continue;
    alt(k, d[k] ?? '', local[k], () => { d.unsure.add(k); d.why[k] ||= 'differs'; });
  }
  if (d.size && local.size && !same(d.size, local.size) && local.space !== null && d.space === null) d.space = local.space;
  const verbs = (x) => x.orders.map((o) => keyOf(o.verb)).filter(Boolean).sort().join('|');
  if (verbs(d) !== verbs(local) && local.orders.some((o) => o.verb)) {
    d.alts.orders = { model: structuredClone(d.orders), local: structuredClone(local.orders) };
    d.unsure.add('orders');
    d.why.orders ||= 'differs';
  } else {
    d.orders.forEach((o, j) => {
      const lo = local.orders.find((y) => keyOf(y.verb) === keyOf(o.verb));
      if (!lo) return;
      if (!isEmpty(lo.days) && !same(o.days, lo.days)) d.alts[`orders.${j}.days`] = { model: o.days ?? '', local: lo.days };
      o.outcomes.forEach((x, k) => {
        const lx = lo.outcomes[k];
        if (!lx) return;
        const mark = (f) => { if (!x.unsure.includes(f)) x.unsure.push(f); };
        const P = `orders.${j}.outcomes.${k}`;
        for (const f of ['cost', 'days', 'roll', 'dc']) {
          const lv = f === 'cost' ? (lx.cost || null) : lx[f];
          const mv = f === 'cost' ? (x.cost || null) : x[f];
          if (!isEmpty(lv) && !same(mv, lv)) { d.alts[`${P}.${f}`] = { model: mv ?? '', local: lv }; mark(f); }
        }
        const mt = amountsText(x.give); const lt = amountsText(lx.give);
        if (lt && keyOf(mt) !== keyOf(lt)) { d.alts[`${P}.makes`] = { model: mt, local: lt }; mark('makes'); }
      });
    });
  }
  return d;
}

/** Facilities: the model's drafts for the parts it read, this device's for the others. */
function facilityDrafts(session, parts, results, local) {
  const L = session.lines;
  const out = [];
  parts.forEach((part, p) => {
    const mine = local.filter((d) => d.start >= part.start && d.start < part.end);
    const r = results[p];
    if (!r || !r.value) { for (const d of mine) out.push(Object.assign(d, { via: 'local', fallback: r?.why || 'notSent' })); return; }
    const used = new Set();
    r.value.facilities.forEach((f, k) => {
      const d = facilityDraft(f, part, session);
      session.resolve(d);
      // The same facility as this device read it: by name, else in the same place in the part.
      let m = mine.find((x) => !used.has(x) && (same(x.name, d.name) || (keyOf(x.name) && keyOf(d.name) && (keyOf(x.name).includes(keyOf(d.name)) || keyOf(d.name).includes(keyOf(x.name))))));
      if (!m && mine.length === r.value.facilities.length && !used.has(mine[k])) m = mine[k];
      if (m) {
        used.add(m);
        d.start = m.start; d.end = m.end;
        compareFacility(d, m);
      } else {
        const at = linesOf(L, part, d.name)[0];
        if (at !== undefined) { d.start = at; const next = mine.find((x) => x.start > at); d.end = next ? next.start : part.end; }
        d.alone = true;
      }
      markNotInText(d, part.text);
      // Fields' lines, for the "from your text" side; a field from a line with an OCR fix is checked.
      for (const k of ['name', 'category', 'level', 'size', 'hirelings', 'cost', 'source']) {
        const from = m?.src?.[k]?.length ? m.src[k] : (isEmpty(d[k]) ? [] : linesOf(L, { start: d.start, end: d.end }, String(d[k])));
        if (from.length) d.src[k] = from;
      }
      d.src.notes = m?.src?.notes || [];
      d.src.orders = d.orders.map((o) => o.i);
      for (let i = d.start; i < d.end; i++) if (L[i]?.ocr) d.ocr = true;
      if (d.ocr) for (const [k, v] of Object.entries(d.src)) if (v.some((i) => L[i]?.ocr)) d.unsure.add(k);
      out.push(d);
    });
    // What only this device found: shown, left out unless the user puts it back (a lone line, such
    // as a page header read as a heading, is not shown at all).
    for (const d of mine) if (!used.has(d) && L.slice(d.start, d.end).filter((x) => x.t).length > 1) out.push(Object.assign(d, { via: 'localOnly', preSkip: true }));
  });
  out.forEach((d, k) => { d.i = k; });
  return out;
}

/** A table of the answer as a draft (events, levels, sizes), compared with this device's. */
function tableDraft(kind, values, parts, session, local) {
  const L = session.lines;
  const all = { start: 0, end: L.length };
  const text = parts.map((p) => p.text).join('\n');
  const rowLines = (s) => linesOf(L, all, s);
  const v0 = values[0];
  let d;
  if (kind === 'events') {
    const rows = values.flatMap((v) => v.rows);
    d = {
      kind, via: 'model', name: sq(v0.name), dice: sq(v0.dice).replace(/^d/i, '1d'), header: [], columns: [], unsure: new Set(v0.unsure), src: { name: v0.name ? rowLines(v0.name).slice(0, 1) : [] },
      rows: rows.map((r) => {
        const give = r.coin_gain ? [{ good: 'Coin', amount: amountOf(r.coin_gain) }] : [];
        const take = r.coin_loss ? [{ good: 'Coin', amount: amountOf(r.coin_loss).replace(/^-/, '') }] : [];
        const u = new Set(r.unsure);
        if (!numberInText(r.min, text) && !(r.min === 100 && /\b00\b/.test(text))) u.add('range');
        return { min: r.min, max: r.max, label: sq(r.label), text: sq(r.text), give, take, attack: !!r.attack, damage: Number(r.damage) || 0, src: rowLines(r.label).slice(0, 1), unsure: u };
      }),
    };
    if (!d.dice) d.dice = local?.dice || '';
    if (local) {
      d.alts = {};
      if (local.dice && !same(d.dice, local.dice)) { d.alts.dice = { model: d.dice, local: local.dice }; d.unsure.add('dice'); }
      if (local.name && !same(d.name, local.name)) { d.alts.name = { model: d.name, local: local.name }; d.unsure.add('name'); }
      if (local.rows.length !== d.rows.length) { d.alts.rows = { model: structuredClone(d.rows), local: structuredClone(local.rows), n: [d.rows.length, local.rows.length] }; d.unsure.add('rows'); }
      d.rows.forEach((r, j) => {
        const lr = local.rows.find((x) => x.min === r.min);
        if (!lr) { r.unsure.add('range'); return; }
        if (!r.src.length) r.src = lr.src;
        if (lr.max !== r.max) { d.alts[`rows.${j}.max`] = { model: r.max, local: lr.max }; r.unsure.add('range'); }
        const coin = (list) => (list || []).find((g) => g.good === 'Coin')?.amount || '';
        if (coin(lr.give) && coin(lr.give) !== coin(r.give)) { d.alts[`rows.${j}.plus`] = { model: coin(r.give), local: coin(lr.give) }; r.unsure.add('effects'); }
        if (coin(lr.take) && coin(lr.take) !== coin(r.take)) { d.alts[`rows.${j}.minus`] = { model: coin(r.take), local: coin(lr.take) }; r.unsure.add('effects'); }
      });
    }
  } else if (kind === 'levels') {
    const cats = v0.categories.map(sq);
    d = {
      kind, via: 'model', header: [], unsure: new Set(), src: {},
      columns: cats.map((c, j) => { const known = findNamed(session.model.categories, c); return { key: `levels:${keyOf(c)}`, text: c, field: `cat:${known ? known.name : c}`, known: !!known, j }; }),
      rows: values.flatMap((v) => v.rows).map((r) => ({ level: r.level, counts: Object.fromEntries(cats.map((c, j) => [j, r.counts[j] ?? 0])), src: [], unsure: new Set(r.unsure) })),
    };
    if (local) {
      d.alts = {};
      d.rows.forEach((r, j) => {
        const lr = local.rows.find((x) => x.level === r.level);
        if (!lr) { r.unsure.add('level'); return; }
        r.src = lr.src;
        d.columns.forEach((c) => {
          const lc = local.columns.find((x) => same(x.field.slice(4), c.field.slice(4)));
          if (lc && Number(lr.counts[lc.j] ?? 0) !== Number(r.counts[c.j] ?? 0)) { d.alts[`rows.${j}.counts.${c.j}`] = { model: r.counts[c.j], local: lr.counts[lc.j] }; r.unsure.add('level'); }
        });
      });
    }
  } else {
    d = {
      kind, via: 'model', header: [], columns: [], unsure: new Set(), src: {},
      rows: values.flatMap((v) => v.rows).map((r) => ({ name: sq(r.name), space: Number(r.space) || 0, build: { coin: Number(r.build_cost) || 0, days: Number(r.build_days) || 0 }, enlarge: { coin: Number(r.enlarge_cost) || 0, days: Number(r.enlarge_days) || 0 }, src: rowLines(r.name).slice(0, 1), unsure: new Set(r.unsure.map((u) => (u === 'build' || u === 'enlarge' ? 'space' : u))) })),
    };
    if (local) {
      d.alts = {};
      d.rows.forEach((r, j) => {
        const lr = local.rows.find((x) => same(x.name, r.name));
        if (!lr) { r.unsure.add('name'); return; }
        for (const [path, mv, lv] of [['space', r.space, lr.space], ['build.coin', r.build.coin, lr.build.coin], ['build.days', r.build.days, lr.build.days], ['enlarge.coin', r.enlarge.coin, lr.enlarge.coin], ['enlarge.days', r.enlarge.days, lr.enlarge.days]]) {
          if (lv && Number(lv) !== Number(mv)) { d.alts[`rows.${j}.${path}`] = { model: mv, local: lv }; r.unsure.add('space'); }
        }
      });
    }
  }
  d.ocr = false;
  d.i = 0;
  return d;
}

// ---------------------------------------------------------------------------------------------
// The run

const pause = (ms, signal) => new Promise((resolve) => { const t = setTimeout(resolve, ms); signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true }); });

/**
 * Sends the parts to the model, one at a time, and makes the drafts of the review.
 * `client`: the OpenRouter client (its chat()); `model`: { id, structured }; `signal`: Cancel;
 * `onProgress({ part, parts, tries })`. Resolves { drafts, report }: report = { parts, sent,
 * byModel, fallbacks: [{ part, why }], problem ('credit' | 'key' | 'rate' | null), cancelled,
 * tries }. Whatever happens, every part has drafts: the model's, or this device's.
 */
export async function extract(session, { client, model, signal = null, onProgress = () => {}, parts = null, local = null, limits = LIMITS, wait = pause }) {
  const kind = session.kind;
  local ||= localReading(session);
  parts ||= planParts(session, limits);
  const report = { parts: parts.length, sent: 0, byModel: 0, fallbacks: [], problem: null, cancelled: false, tries: 0, invalid: 0 };
  const results = parts.map(() => null);
  for (let p = 0; p < parts.length; p++) {
    if (signal?.aborted) { report.cancelled = true; break; }
    const body = requestBody(kind, parts[p], session.profile, model);
    let why = 'invalid';
    let stop = false;
    for (let t = 0; t < limits.tries; t++) {
      onProgress({ part: p, parts: parts.length, tries: t });
      const r = await client.chat(body, { signal, timeout: limits.timeout });
      report.tries++;
      if (r.problem === 'cancelled' || signal?.aborted) { report.cancelled = true; stop = true; break; }
      if (r.problem === 'credit' || r.problem === 'key') { report.problem = r.problem; why = r.problem; stop = true; break; }
      if (r.problem === 'rate') {
        why = 'rate';
        if (t + 1 >= limits.tries) { report.problem = 'rate'; stop = true; break; }
        await wait(Math.max(2, r.wait || 0) * 1000, signal);
        continue;
      }
      if (r.problem) { why = r.problem; continue; }
      const a = parseAnswer(r.content, kind);
      if (a.ok) { results[p] = { value: a.value }; break; }
      report.invalid++;
      why = 'invalid';
    }
    report.sent++;
    if (results[p]) report.byModel++;
    else if (!stop || report.problem) report.fallbacks.push({ part: p, why });
    if (stop) break;
  }
  for (let p = 0; p < parts.length; p++) if (!results[p] && !report.fallbacks.some((f) => f.part === p)) report.fallbacks.push({ part: p, why: report.cancelled ? 'cancelled' : 'notSent' });
  for (const f of report.fallbacks) results[f.part] = { value: null, why: f.why };
  let drafts;
  if (kind === 'facilities') drafts = facilityDrafts(session, parts, results, local);
  else if (results.every((r) => r?.value)) drafts = [tableDraft(kind, results.map((r) => r.value), parts, session, local[0])];
  else drafts = local.map((d) => Object.assign(d, { via: 'local', fallback: report.fallbacks[0]?.why || 'notSent' }));
  return { drafts, report };
}
