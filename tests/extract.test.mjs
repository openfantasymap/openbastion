// "Extract with a language model" (js/extract.js, js/openrouter.js), against a mock of OpenRouter
// (tests/mock-openrouter.mjs): the PKCE sign-in and the key kept in memory only (never in saves,
// exports, packages, storage or logs); what is sent; answers checked against the schema, asked
// again once, then the reader on this device; the two readings compared; a chapter cut into parts,
// with progress and Cancel; the cost estimate and when to confirm it; no credit, rate limits,
// timeouts and a revoked key. Every text here is invented ("Test Facility A"...).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as F from './paste-fixtures.mjs';
import { mockOpenRouter, fakeWindow, withFetch, MODELS } from './mock-openrouter.mjs';
import { fakeIndexedDB } from './fake-idb.mjs';
import { testModel } from './book-fixture.mjs';
import { PasteSession } from '../js/paste.js';
import { blankModel, toPackage, rulesFile } from '../js/book.js';
import { Library } from '../js/library.js';
import { createOpenRouter, challengeOf, costParts, MESSAGE } from '../js/openrouter.js';
import { extract, planParts, estimate, parseAnswer, requestBody, instructions, localReading, schemaFor, numberInText, LIMITS } from '../js/extract.js';

const tick = () => new Promise((r) => setTimeout(r, 15));
/** Waits until the client has sent the sign-in window to OpenRouter. */
const opened = async (win) => { for (let i = 0; i < 200 && !win.popup?.url; i++) await tick(); };
const MAP = { title: 'name', rank: 'level', kind: 'category', footprint: 'size', staff: 'hirelings', duties: 'orders', yield: 'outcome', ref: 'source' };

/** The user's layout for the "Title: / Rank: / ..." invented book, learned from a paste read on this device. */
function learnedLayout() {
  const s = new PasteSession({ model: blankModel() });
  s.read(F.LABEL_VALUE);
  s.mapAll(Object.fromEntries(s.labels().filter((l) => !l.known).map((l) => [l.key, MAP[l.key] || l.guess])));
  for (const q of s.questions()) s.answer(q.key, { as: q.guess, name: q.text });
  for (const d of s.drafts()) s.accept(d.i, d);
  return s.commit().profile;
}

/** An honest model for that invented layout: reads each "Title:" facility of a part as written. */
function honest(text) {
  const facilities = [];
  let f = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const m = /^(\w+):\s*(.*)$/.exec(line);
    if (!m) { if (f && line) f.notes = f.notes ? `${f.notes} ${line}` : line; continue; }
    const [, k, v] = m;
    if (k === 'Title') { f = { name: v, category: null, level: null, size: null, space: null, hirelings: null, cost: null, days: null, source: null, notes: null, orders: [], unsure: [] }; facilities.push(f); continue; }
    if (!f) continue;
    if (k === 'Rank') f.level = Number(v);
    else if (k === 'Kind') f.category = v;
    else if (k === 'Footprint') f.size = v;
    else if (k === 'Staff') f.hirelings = Number(v);
    else if (k === 'Duties') f.orders = v.split(/,\s*/).map((kind) => ({ kind, days: null, outcomes: [] }));
    else if (k === 'Ref') f.source = v;
    else if (k === 'Yield') {
      const y = /^(\w+):\s*(.*)$/.exec(v);
      const o = f.orders.find((x) => x.kind === y[1]);
      const t = y[2];
      const goods = /(\d*d\d+|\d+) (gadgets|lamps)/.exec(t);
      const earn = /earns (\S+) gp/.exec(t);
      o.outcomes.push({
        name: goods ? goods[2][0].toUpperCase() + goods[2].slice(1) : 'Coin',
        makes: [...(goods ? [{ good: goods[2], amount: goods[1] }] : []), ...(earn ? [{ good: 'coin', amount: earn[1] }] : [])],
        cost: Number(/costs (\d+) gp/.exec(t)?.[1]) || null, days: Number(/in (\d+) days/.exec(t)?.[1]) || null,
        roll: /check (\d*d\d+)/.exec(t)?.[1] || null, dc: Number(/DC (\d+)/.exec(t)?.[1]) || null, unsure: [],
      });
    }
  }
  return { facilities };
}
const userText = (body) => body.messages.find((x) => x.role === 'user').content;

/** A client signed in to the mock (the popup way). */
async function signedIn(mock, win = fakeWindow()) {
  const or = createOpenRouter({ win, label: 'OpenBastion: paste from your book', title: 'OpenBastion' });
  const done = or.connect({ redirect: false });
  await opened(win);
  const back = mock.signIn(win.popup.url);
  win.post({ type: MESSAGE, code: back.searchParams.get('code'), state: back.searchParams.get('state') });
  await done;
  return { or, win };
}

/** A paste read on this device, as the paste box does before sending. */
function readPaste(text, { model = blankModel(), profiles = [], kind = 'auto' } = {}) {
  const s = new PasteSession({ model, profiles });
  s.read(text, { kind });
  const local = localReading(s);
  return { s, local };
}
const HAIKU = { id: 'anthropic/claude-haiku-5.5', structured: true };

test('PKCE sign-in: the challenge, state, label, limit and callback; forged answers ignored; the key in memory only', async () => {
  assert.equal(await challengeOf('abc'), createHash('sha256').update('abc').digest('base64url'));
  const mock = mockOpenRouter();
  await withFetch(mock, async () => {
    const win = fakeWindow();
    const or = createOpenRouter({ win, label: 'OpenBastion: paste from your book', limit: 1, callbackUrl: 'openrouter-callback.html' });
    const done = or.connect({ redirect: false });
    await opened(win);
    const auth = new URL(win.popup.url);
    assert.equal(auth.origin, 'https://openrouter.ai');
    assert.equal(auth.pathname, '/auth');
    assert.equal(auth.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(auth.searchParams.get('key_label'), 'OpenBastion: paste from your book');
    assert.equal(auth.searchParams.get('limit'), '1');
    assert.equal(auth.searchParams.get('callback_url'), 'http://127.0.0.1:8000/openbastion/openrouter-callback.html');
    assert.ok(!auth.href.includes('verifier'), 'the verifier never goes in a URL');
    const back = mock.signIn(auth.href);
    win.post({ type: MESSAGE, code: back.searchParams.get('code'), state: back.searchParams.get('state') }, 'https://elsewhere.example');
    win.post({ type: MESSAGE, code: back.searchParams.get('code'), state: 'forged' });
    assert.equal(or.connected, false);
    win.post({ type: MESSAGE, code: back.searchParams.get('code'), state: back.searchParams.get('state') });
    assert.equal(await done, true);
    assert.equal(or.connected, true);
    assert.equal(mock.state.keys.size, 1);
    const stored = [...win.localStorage.m.values(), ...win.sessionStorage.m.values()].join(' ');
    assert.ok(!stored.includes('sk-or'), 'the key is in no browser storage');
    assert.ok(!JSON.stringify(or).includes('sk-or'), 'nor in what the client shows');
    or.disconnect();
    assert.equal(or.connected, false);
  });
});

test('a blocked sign-in window is an error to show (the paste box stays where it is); a wrong verifier is refused', async () => {
  const mock = mockOpenRouter();
  await withFetch(mock, async () => {
    const win = fakeWindow({ blocked: true });
    const or = createOpenRouter({ win });
    await assert.rejects(or.connect({ redirect: false }), (e) => e.code === 'blocked');
    assert.equal(win.assigned, null, 'no trip away from the page');
    assert.equal(win.sessionStorage.getItem('openbastion.openrouter.pending'), null);
    // A code exchanged with another verifier: OpenRouter says no, there is no key.
    const w2 = fakeWindow();
    const or2 = createOpenRouter({ win: w2 });
    const done = or2.connect({ redirect: false });
    await opened(w2);
    const back = mock.signIn(w2.popup.url);
    const res = await fetch('https://openrouter.ai/api/v1/auth/keys', { method: 'POST', body: JSON.stringify({ code: back.searchParams.get('code'), code_verifier: 'not-the-verifier' }) });
    assert.equal(res.status, 403);
    w2.post({ type: MESSAGE, code: back.searchParams.get('code'), state: back.searchParams.get('state') });
    await assert.rejects(done);
    assert.equal(or2.connected, false);
  });
});

test('schema-valid extraction: the model\'s drafts in the review\'s shape, then added like any paste, and undone', async () => {
  const mock = mockOpenRouter();
  mock.state.answer = (body) => ({ json: honest(userText(body)) });
  await withFetch(mock, async () => {
    const { or } = await signedIn(mock);
    const { s } = readPaste(F.LABEL_VALUE, { model: testModel() });
    const { drafts, report } = await extract(s, { client: or, model: HAIKU });
    assert.deepEqual([report.byModel, report.parts, report.fallbacks.length, report.problem], [1, 1, 0, null]);
    assert.deepEqual(drafts.map((d) => [d.via, d.name, d.level, d.category, d.size, d.hirelings, d.source]), [
      ['model', 'Test Facility A', 3, 'Plain', 'Snug', 2, 'p. 12'],
      ['model', 'Test Facility B', 5, 'Gated', 'Garrison', 1, 'p. 13'],
    ]);
    const a = drafts[0];
    assert.deepEqual(a.orders.map((o) => o.verb), ['Tinker', 'Barter']);
    assert.deepEqual(a.orders[0].outcomes[0].give, [{ good: 'gadgets', amount: '1d4', isNew: true }]);
    assert.deepEqual(a.orders[1].outcomes[0].give, [{ good: 'Coin', amount: '2d6' }]);
    assert.equal(drafts[1].orders[0].outcomes[0].dc, 12);
    assert.ok(a.src.name.length && a.src.level.length, 'fields point at their lines');
    // The same review and commit as a local paste: nothing changes until commit, and undo puts it back.
    const before = JSON.stringify(s.model);
    for (const d of drafts) s.accept(d.i, d);
    const r = s.commit();
    assert.equal(JSON.stringify(s.model), before);
    assert.equal(r.summary.added + r.summary.updated, 2);
    assert.equal(r.profile, null, 'guessed labels are not saved as the user\'s layout');
    assert.ok(r.model.facilities.some((f) => f.name === 'Test Facility B' && f.level === 5));
    assert.equal(JSON.stringify(r.undo), before);
  });
});

test('what is sent: only the pasted text, our instructions, the schema and the user\'s layout', async () => {
  const mock = mockOpenRouter();
  mock.state.answer = (body) => ({ json: honest(userText(body)) });
  const layout = learnedLayout();
  await withFetch(mock, async () => {
    const { or } = await signedIn(mock);
    const { s } = readPaste(F.LABEL_VALUE, { model: testModel(), profiles: [layout] });
    await extract(s, { client: or, model: HAIKU });
    const { body, headers } = mock.state.chats[0];
    assert.deepEqual(Object.keys(body).sort(), ['max_tokens', 'messages', 'model', 'provider', 'response_format', 'temperature']);
    assert.deepEqual(body.messages.map((x) => x.role), ['system', 'user']);
    assert.equal(userText(body), F.LABEL_VALUE.trim(), 'the user\'s text, as pasted (cleaned on this device)');
    const sys = body.messages[0].content;
    assert.match(sys, /Never invent/);
    assert.match(sys, /use null/);
    assert.match(sys, /"unsure" list/);
    assert.match(sys, /"footprint" is the size/, 'the user\'s layout, as hints');
    // Structured outputs: the schema goes as response_format, and only to providers that honour it.
    assert.deepEqual(body.response_format, { type: 'json_schema', json_schema: schemaFor('facilities') });
    assert.equal(body.response_format.json_schema.strict, true);
    assert.deepEqual(body.provider, { require_parameters: true });
    // Nothing of the group's rules (facilities, tables, goods not in the paste) and no key in the body.
    const all = JSON.stringify(body);
    for (const w of ['Test Facility C', 'Test happenings', 'Widget', 'Sentry', 'sk-or']) assert.ok(!all.includes(w), w);
    assert.match(headers.authorization, /^Bearer sk-or-v1-test-/, 'the key goes in the header, to OpenRouter only');
    assert.equal(headers['X-OpenRouter-Title'], 'OpenBastion');
    // A model without structured outputs: the schema goes in the instructions, the answer is plain JSON (fences tolerated).
    mock.state.answer = (b) => ({ content: `Here it is:\n\`\`\`json\n${JSON.stringify(honest(userText(b)))}\n\`\`\`` });
    const { s: s2 } = readPaste(F.LABEL_VALUE, { profiles: [layout] });
    const { report } = await extract(s2, { client: or, model: { id: 'test/plain', structured: false } });
    const plain = mock.state.chats[1].body;
    assert.equal(plain.response_format, undefined);
    assert.equal(plain.provider, undefined);
    assert.ok(plain.messages[0].content.includes(JSON.stringify(schemaFor('facilities').schema)));
    assert.equal(report.byModel, 1);
  });
});

test('an invalid answer is asked again once, then the reader on this device is used', async () => {
  for (const bad of ['not JSON at all', JSON.stringify({ facilities: [{ name: 'Test Facility A' }] }), JSON.stringify({ facilities: [], extra: 1 }), JSON.stringify({ facilities: [{ ...honest(F.LABEL_VALUE).facilities[0], level: -3 }] })]) {
    assert.equal(parseAnswer(bad, 'facilities').ok, false, bad.slice(0, 40));
  }
  const mock = mockOpenRouter();
  await withFetch(mock, async () => {
    const { or } = await signedIn(mock);
    // Bad twice: this device's reading, said so.
    mock.state.answer = () => ({ content: '{"facilities": [{"name": "Half an answer"' });
    const { s, local } = readPaste(F.LABEL_VALUE);
    const localNames = local.map((d) => d.name);
    const r1 = await extract(s, { client: or, model: HAIKU, local: structuredClone(local) });
    assert.equal(mock.state.chats.length, 2, 'asked once more, not again');
    assert.deepEqual([r1.report.invalid, r1.report.byModel, r1.report.fallbacks], [2, 0, [{ part: 0, why: 'invalid' }]]);
    assert.deepEqual(r1.drafts.map((d) => [d.via, d.fallback, d.name]), localNames.map((n) => ['local', 'invalid', n]));
    // Bad once, then good: the model's.
    mock.state.answer = (body, i) => (i === 2 ? { content: 'Sorry, I cannot.' } : { json: honest(userText(body)) });
    const { s: s2 } = readPaste(F.LABEL_VALUE);
    const r2 = await extract(s2, { client: or, model: HAIKU });
    assert.deepEqual([r2.report.invalid, r2.report.byModel, r2.report.tries], [1, 1, 2]);
    assert.ok(r2.drafts.every((d) => d.via === 'model'));
  });
});

test('disagreements with the reader on this device: both readings kept, marked "?"; what the text does not show, too', async () => {
  const layout = learnedLayout();
  const mock = mockOpenRouter();
  mock.state.answer = (body) => {
    const a = honest(userText(body));
    a.facilities[0].level = 9;                              // this device reads 3 (and 9 is nowhere in the text)
    a.facilities[0].source = null;                          // this device reads "p. 12"
    a.facilities[0].orders[0].outcomes[0].cost = 25;        // this device reads 20
    a.facilities[0].unsure = ['hirelings'];                 // the model says it is unsure
    a.facilities.pop();                                     // the model leaves Test Facility B out
    return { json: a };
  };
  await withFetch(mock, async () => {
    const { or } = await signedIn(mock);
    const { s, local } = readPaste(F.LABEL_VALUE, { profiles: [layout] });
    assert.equal(local[0].level, 3);
    const { drafts } = await extract(s, { client: or, model: HAIKU });
    const [a, b] = drafts;
    assert.equal(a.via, 'model');
    assert.equal(a.level, 9, 'the model\'s reading is in the field');
    assert.deepEqual(a.alts.level, { model: 9, local: 3 });
    assert.deepEqual(a.alts.source, { model: '', local: 'p. 12' });
    assert.deepEqual(a.alts['orders.0.outcomes.0.cost'], { model: 25, local: 20 });
    assert.ok(a.orders[0].outcomes[0].unsure.includes('cost'));
    for (const f of ['level', 'source', 'hirelings']) assert.ok(a.unsure.has(f), f);
    assert.equal(a.why.level, 'differs');
    assert.equal(a.alts.name, undefined, 'what both read alike is not asked');
    assert.equal(a.alts.category, undefined);
    // A value that is not in the text is checked even when this device found nothing to compare.
    const { s: s3 } = readPaste('Test Facility Q\nA small invented shed by the gate.');
    mock.state.answer = () => ({ json: { facilities: [{ ...honest('Title: Test Facility Q').facilities[0], level: 7, size: 'Vast' }] } });
    const { drafts: [q] } = await extract(s3, { client: or, model: HAIKU });
    assert.equal(q.why.level, 'notInText');
    assert.equal(q.why.size, 'notInText');
    assert.ok(q.unsure.has('level') && q.unsure.has('size'));
    // What only this device found: shown, left out unless the user puts it back.
    assert.deepEqual([b.via, b.preSkip, b.name], ['localOnly', true, 'Test Facility B']);
  });
});

test('tables: an event table read by the model, compared row by row', async () => {
  const mock = mockOpenRouter();
  mock.state.answer = () => ({ json: { name: 'Test happenings', dice: '1d100', unsure: [], rows: [
    { min: 1, max: 40, label: 'Quiet days', text: null, coin_gain: null, coin_loss: null, attack: false, damage: null, unsure: [] },
    { min: 41, max: 65, label: 'Found coins', text: 'gain 2d6 gp', coin_gain: '2d6', coin_loss: null, attack: false, damage: null, unsure: [] },
    { min: 66, max: 85, label: 'A leaky roof', text: 'The stores lose 10 gp to the water and the mould.', coin_gain: null, coin_loss: '15', attack: false, damage: null, unsure: [] },
    { min: 86, max: 99, label: 'An invented raid', text: null, coin_gain: null, coin_loss: null, attack: true, damage: null, unsure: ['effects'] },
    { min: 100, max: 100, label: 'A travelling tinker', text: null, coin_gain: null, coin_loss: null, attack: false, damage: null, unsure: [] },
  ] } });
  await withFetch(mock, async () => {
    const { or } = await signedIn(mock);
    const { s } = readPaste(F.EVENTS_TABS, { model: testModel(), kind: 'events' });
    const { drafts: [d] } = await extract(s, { client: or, model: HAIKU });
    assert.deepEqual([d.kind, d.via, d.dice, d.rows.length], ['events', 'model', '1d100', 5]);
    assert.deepEqual(d.alts['rows.2.minus'], { model: '15', local: '10' });
    assert.ok(d.rows[2].unsure.has('effects'));
    assert.ok(d.rows[3].attack && d.rows[3].unsure.has('effects'));
    s.accept(d.i, d);
    const r = s.commit();
    assert.equal(r.model.tables.find((t) => t.name === 'Test happenings').rows.length, 5);
  });
});

test('chunking: a whole chapter cut at the facilities\' edges, with progress, then Cancel stops sending', async () => {
  const text = F.batch(60);
  const { s, local } = readPaste(text);
  const parts = planParts(s);
  assert.ok(parts.length >= 3 && parts.length <= 6, `${parts.length} parts`);
  for (const p of parts) {
    assert.ok(p.text.length <= LIMITS.partChars, `a part of ${p.text.length}`);
    assert.match(p.text, /^Title: Test Facility \d+$/m);
    assert.ok(p.text.startsWith('Title: '), 'a part starts where a facility starts');
  }
  const titles = parts.flatMap((p) => p.text.match(/^Title: .*$/gm));
  assert.equal(titles.length, 60);
  assert.equal(new Set(titles).size, 60, 'each facility in one part only');
  // A facility longer than a part is cut at a blank line, never lost.
  const long = `Title: Test Facility Long\n${Array.from({ length: 40 }, (_, i) => `An invented paragraph ${i} about a very long facility, with words enough to fill a line.\n`).join('\n')}`;
  const { s: sl } = readPaste(long);
  const lp = planParts(sl, { partChars: 1200 });
  assert.ok(lp.length > 2);
  assert.equal(lp.map((p) => p.text).join('\n\n').match(/An invented paragraph/g).length, 40);

  const mock = mockOpenRouter();
  const ctl = new AbortController();
  mock.state.answer = (body, i) => { if (i === 1) ctl.abort(); return { json: honest(userText(body)) }; };
  await withFetch(mock, async () => {
    const { or } = await signedIn(mock);
    const seen = [];
    const { drafts, report } = await extract(s, { client: or, model: HAIKU, parts, local, signal: ctl.signal, onProgress: (p) => seen.push(`${p.part + 1}/${p.parts}`) });
    assert.deepEqual(seen, [`1/${parts.length}`, `2/${parts.length}`]);
    assert.equal(mock.state.chats.length, 2, 'nothing more is sent after Cancel');
    assert.equal(report.cancelled, true);
    assert.equal(report.byModel, 1);
    assert.equal(drafts.length, 60, 'every facility is there: the model\'s for the first part, this device\'s for the rest');
    assert.ok(drafts.filter((d) => d.via === 'model').length >= 10);
    assert.ok(drafts.filter((d) => d.via === 'local').every((d) => d.fallback === 'cancelled'));
    // The whole chapter, not cancelled: every part read, in order.
    mock.state.answer = (body) => ({ json: honest(userText(body)) });
    const { s: s2 } = readPaste(text);
    const all = await extract(s2, { client: or, model: HAIKU });
    assert.equal(all.report.byModel, all.report.parts);
    assert.deepEqual(all.drafts.map((d) => d.name), Array.from({ length: 60 }, (_, i) => `Test Facility ${i + 1}`));
    assert.ok(all.drafts.every((d) => d.via === 'model' && !Object.keys(d.alts).length), 'an honest model and this device agree');
  });
});

test('the cost estimate, from OpenRouter\'s price list, and when the user must confirm it', async () => {
  const mock = mockOpenRouter();
  await withFetch(mock, async () => {
    const win = fakeWindow();
    const or = createOpenRouter({ win });
    const list = await or.models();
    assert.deepEqual(list.map((m) => [m.id, m.structured]), [['anthropic/claude-haiku-5.5', true], ['test/pricey', true], ['test/plain', false]]);
    assert.equal(list[0].prompt, 0.000001);
    assert.ok(win.localStorage.getItem('openbastion.openrouter.models'), 'the public price list is cached (it holds no secret)');
    const { s } = readPaste(F.batch(60));
    const parts = planParts(s);
    const cheap = estimate(parts, s.kind, s.profile, list[0]);
    assert.equal(cheap.parts, parts.length);
    assert.equal(cheap.chars, parts.reduce((a, p) => a + p.text.length, 0));
    assert.ok(cheap.tokensIn > cheap.chars / 5 && cheap.tokensOut > 0);
    assert.ok(Math.abs(cheap.usd - (cheap.tokensIn * 0.000001 + cheap.tokensOut * 0.000005)) < 1e-12);
    assert.ok(cheap.usd < LIMITS.confirmUsd && cheap.confirm === false, `${cheap.usd}`);
    assert.deepEqual(costParts(cheap.usd).unit, 'cents');
    const pricey = estimate(parts, s.kind, s.profile, list[1]);
    assert.ok(pricey.usd > LIMITS.confirmUsd && pricey.confirm === true, `${pricey.usd}`);
    const unknown = estimate(parts, s.kind, s.profile, null);
    assert.deepEqual([unknown.usd, unknown.confirm], [null, true], 'an unknown price is confirmed too');
    // Too long for one go.
    const { s: big } = readPaste(F.batch(600));
    const huge = estimate(planParts(big), big.kind, big.profile, list[0]);
    assert.equal(huge.tooLong, true);
    // The request asks for no more than a part needs.
    const body = requestBody('facilities', parts[0], s.profile, HAIKU);
    assert.ok(body.max_tokens > 1000 && body.max_tokens <= 16000);
  });
});

test('errors: no credit (402), rate limits (429), timeouts and a revoked key (401), each with a way back', async () => {
  const mock = mockOpenRouter();
  const layout = learnedLayout();
  const two = (opts = {}) => { const { s, local } = readPaste(F.LABEL_VALUE, { profiles: [layout] }); return { s, local, parts: planParts(s, { partChars: 200 }), ...opts }; };
  await withFetch(mock, async () => {
    const { or } = await signedIn(mock);
    let p = two();
    assert.equal(p.parts.length, 2);
    // 402: stop at once, this device's reading for everything.
    mock.state.answer = () => ({ status: 402 });
    let n0 = mock.state.chats.length;
    let r = await extract(p.s, { client: or, model: HAIKU, parts: p.parts, local: p.local });
    assert.deepEqual([r.report.problem, mock.state.chats.length - n0, r.report.byModel], ['credit', 1, 0]);
    assert.ok(r.drafts.every((d) => d.via === 'local'));
    assert.equal(r.drafts.length, 2);
    // 429: wait as asked, ask once more; a second 429 stops.
    const waited = [];
    const wait = async (ms) => { waited.push(ms); };
    mock.state.answer = (body, i) => (i === n0 + 1 ? { status: 429, headers: { 'retry-after': '5' } } : { json: honest(userText(body)) });
    p = two();
    n0 = mock.state.chats.length;
    r = await extract(p.s, { client: or, model: HAIKU, parts: p.parts, local: p.local, wait });
    assert.deepEqual(waited, [5000]);
    assert.deepEqual([r.report.problem, r.report.byModel], [null, 2]);
    mock.state.answer = () => ({ status: 429 });
    p = two();
    r = await extract(p.s, { client: or, model: HAIKU, parts: p.parts, local: p.local, wait });
    assert.equal(r.report.problem, 'rate');
    assert.ok(r.drafts.every((d) => d.via === 'local'));
    // A timeout: asked again, then this device's reading for that part; the next part goes on.
    mock.state.answer = (body) => (userText(body).includes('Test Facility A') ? { hang: true } : { json: honest(userText(body)) });
    p = two();
    r = await extract(p.s, { client: or, model: HAIKU, parts: p.parts, local: p.local, limits: { ...LIMITS, timeout: 40 } });
    assert.deepEqual(r.report.fallbacks, [{ part: 0, why: 'timeout' }]);
    assert.deepEqual(r.drafts.map((d) => [d.name, d.via]), [['Test Facility A', 'local'], ['Test Facility B', 'model']]);
    // 401: the key was revoked; the client forgets it and the user is asked to sign in again.
    for (const k of mock.state.keys) mock.state.revoked.add(k);
    mock.state.answer = (body) => ({ json: honest(userText(body)) });
    p = two();
    r = await extract(p.s, { client: or, model: HAIKU, parts: p.parts, local: p.local });
    assert.equal(r.report.problem, 'key');
    assert.equal(or.connected, false);
    assert.ok(r.drafts.every((d) => d.via === 'local'));
    // Not signed in at all: nothing is sent.
    n0 = mock.state.calls.length;
    r = await extract(two().s, { client: or, model: HAIKU });
    assert.equal(r.report.problem, 'key');
    assert.equal(mock.state.calls.length, n0);
  });
});

test('the OpenRouter key never goes into saves, exports, packages, storage or logs', async () => {
  const mock = mockOpenRouter();
  mock.state.answer = (body) => ({ json: honest(userText(body)) });
  const logged = [];
  const saved = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  for (const k of Object.keys(saved)) console[k] = (...a) => logged.push(a.map(String).join(' '));
  try {
    await withFetch(mock, async () => {
      const { or, win } = await signedIn(mock);
      const key = [...mock.state.keys][0];
      const { s } = readPaste(F.LABEL_VALUE, { model: testModel() });
      const { drafts } = await extract(s, { client: or, model: HAIKU });
      for (const d of drafts) s.accept(d.i, d);
      const r = s.commit();
      const lib = await Library.open({ idb: fakeIndexedDB() });
      const pkg = toPackage(r.model);
      await lib.put({ id: 'test-rules', name: 'Test rules', model: r.model, packages: [{ dir: pkg.dir, files: pkg.files }], hash: 'h' });
      await lib.putProfile({ id: 'prof-x', name: 'x', labels: {}, values: {}, columns: {} });
      const back = [await lib.get('test-rules'), await lib.profiles()];
      const places = {
        drafts: JSON.stringify(drafts, (k, v) => (v instanceof Set ? [...v] : v)),
        model: JSON.stringify(r.model), undo: JSON.stringify(r.undo),
        rulesFile: JSON.stringify(rulesFile(r.model)), package: JSON.stringify(toPackage(r.model)),
        library: JSON.stringify(back), storage: [...win.localStorage.m.values(), ...win.sessionStorage.m.values()].join(' '),
        client: JSON.stringify(or), logs: logged.join('\n'),
      };
      for (const [where, text] of Object.entries(places)) {
        assert.ok(!text.includes(key) && !text.includes('sk-or'), `no key in ${where}`);
      }
    });
  } finally { Object.assign(console, saved); }
});

test('numbers and words "in the text": digits, thousands, words up to twelve', () => {
  assert.ok(numberInText(1200, 'costs 1,200 gp'));
  assert.ok(numberInText(2, 'two workers'));
  assert.ok(numberInText(3, 'tre salariati'));
  assert.ok(!numberInText(5, 'costs 500 gp'));
  assert.ok(numberInText(null, 'anything'));
  assert.ok(instructions('events', null).includes('"00" on d100 is 100'));
});
