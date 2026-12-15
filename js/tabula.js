// A bastion at a Tabula table (the shared table protocol, openfantasymap/table-protocol): the
// bastion is a holding of the party (engine `openbastion/1`) whose state is the replay of the
// party log, kept by a Lilienstern server (vendor/tabula/lilienstern.js). Every OpenBastion at
// the table folds the same entries in the same order with the same engine and gets the same
// bastion; the master's reports carry its fingerprint and everyone checks it.
//
// What the log says, and what the bastion does (table-protocol, integrations/openbastion.md):
//
//   holding.attach (engine openbastion/1)  the bastion is created: createBastion(init), the
//                                           table's seats as its characters
//   holding.order (committed, or accepted)  the order is an OpenBastion command, applied; a
//                                           player's is by their seat's character
//   time.advance                            the days that pass (a week is seven) run as
//                                           {op: 'advance', days}: turns, production, events
//   resource.transfer from the bastion      goods leave its stocks for a character (`take`),
//                                           coin its treasury; to the bastion, coin comes in
//   holding.report                          the master's report: its fingerprint is checked
//   party.sync                              (master) a new seat's character joins the bastion
//
// The master's OpenBastion reports after each advance, adds new seats' characters, and accepts
// players' orders at once (unless the bastion's `approve` switch is on: then the master
// decides) and the sheet patches that follow its transfers. A player's OpenBastion that holds
// its character's sheet writes the goods sent to it there: it lowers the transfer into a
// character.patch and proposes it. Sealed handouts are opened with this device's keys.
import { LiliensternTable } from '../vendor/tabula/lilienstern.js';
import { lowerEffects } from '../vendor/tabula/patch.js';
import { project } from '../vendor/tabula/projection.js';
import { makeDeviceKeys, deviceFromJwk } from '../vendor/tabula/seal.js';
import { apply, createBastion, fingerprint, CommandError, DM, rulesRecord } from './engine.js';

export const ENGINE = 'openbastion/1';
export const MODEL = 'dnd-5.2';

/** The days a time.advance passes, by the model's calendar (a week is 7 days; a score, none). */
export function daysOf(model, body) {
  const units = model?.calendar?.units || [];
  const days = (unit, depth = 0) => {
    if (unit === 'day') return 1;
    const u = units.find((x) => x.id === unit);
    return u?.base && depth < 8 ? u.base.n * days(u.base.unit, depth + 1) : 0;
  };
  return (body.by || []).reduce((a, b) => a + (Number(b.n) || 0) * days(b.unit), 0);
}

/** OpenBastion's item ids (`srd.potion-of-healing`) and Tabula's (`srd:potion-of-healing`). */
export const toTabula = (id) => id.replace(/^srd\./, 'srd:');
export const fromTabula = (id) => String(id).replace(/^srd:/, 'srd.');

const clone = (x) => JSON.parse(JSON.stringify(x));

/** This device's keys for sealed handouts and offline entries, kept in `store` (localStorage). */
export async function deviceKeys(store, user) {
  const k = `openbastion.tabula.device.${user}`;
  try {
    const j = store.get(k);
    if (j) return await deviceFromJwk(JSON.parse(j));
  } catch { /* made again below */ }
  const kid = `ob-${Array.from(globalThis.crypto.getRandomValues(new Uint8Array(6)), (b) => (b % 36).toString(36)).join('')}`;
  const keys = await makeDeviceKeys(kid, 'OpenBastion');
  store.set(k, JSON.stringify(keys.jwk));
  return keys;
}

export class TabulaBastion {
  /**
   * `table`: a LiliensternTable (or its options, to make one); `model`: the table's system model
   * (dnd-5.2); `ctxFor(state)`: compiled rules for a bastion; `onState(state)`: the bastion was
   * (re)built from the log; `onChange({cmd, lines})`: a command ran; `onNotice(n)`: something to
   * tell the user; `opts`: switches, as functions: `autoAccept` (players' orders at once),
   * `autoPatches` (sheet patches after the master's transfers), `reports` (report after advances).
   */
  constructor({ table, model, ctxFor, onState = () => {}, onChange = () => {}, onNotice = () => {}, opts = {} }) {
    this.table = table instanceof LiliensternTable ? table : new LiliensternTable(table);
    Object.assign(this, { model, ctxFor, onState, onChange, onNotice });
    this.opts = { autoAccept: () => true, autoPatches: () => true, reports: () => true, ...opts };
    this.state = null;
    this.holding = null;
    this.attachEntry = null;
    this.pending = new Map(); // open proposals this bastion cares about: id -> entry
    this.waiting = new Map(); // this device's own proposals: id -> resolve
    this.fps = new Map(); // advance id -> the bastion's fingerprint after it
    this.advances = []; // advance ids, in order
    this.reported = new Set();
    this.patched = new Set(); // entries a character.patch follows from
    this.transfers = []; // transfers from the bastion to characters
    this.handouts = new Map();
    this.sent = new Set(); // what this device already sent (reports, characters, decisions, patches)
    this.decisions = new Map(); // proposals decided before anyone waited for them: id -> { ok, why }
    this.live = false;
    this.table.onEntry((e) => this.fold(e));
  }

  get st() { return this.table.st; }
  get role() { return this.table.role; }
  get isMaster() { return this.role === 'master'; }
  get seat() { return this.table.seat; }
  /** The character in this player's seat. */
  get character() { return this.st.seats.find((s) => s.seat === this.seat)?.character || null; }
  characterOfSeat(seat) { return this.st.seats.find((s) => s.seat === seat)?.character?.id || null; }

  /** Joins the table: the log folded (the bastion rebuilt from it), the room joined. */
  async connect() {
    await this.table.connect();
    this.live = true;
    if (this.table.o.keys && !(this.st.keys[this.table.client.user] || []).some((k) => k.kid === this.table.o.keys.kid)) {
      await this.table.client.publishKeys();
    }
    await this.duties();
    return this;
  }

  // ------------------------------------------------------------------------------- the fold

  fold(e) {
    const ours = (h) => !!this.holding && h === this.holding;
    if (e.mode === 'propose') {
      if ((e.type === 'holding.order' && ours(e.body.holding)) || e.type === 'character.patch' || e.type === 'time.advance') this.pending.set(e.id, e);
      this.soon();
      return;
    }
    switch (e.type) {
      case 'accept': {
        const p = this.pending.get(e.body.ref);
        this.pending.delete(e.body.ref);
        this.settle(e.body.ref, { ok: true });
        if (p) this.effect(p, e);
        break;
      }
      case 'reject':
        this.pending.delete(e.body.ref);
        this.settle(e.body.ref, { ok: false, why: e.body.why || e.body.code, code: e.body.code });
        break;
      case 'holding.report':
        if (ours(e.body.holding)) {
          this.reported.add(e.body.through);
          const mine = this.fps.get(e.body.through);
          if (mine) this.onNotice({ t: 'report', ok: mine.fingerprint === e.body.fingerprint, fingerprint: e.body.fingerprint, mine: mine.fingerprint });
          this.lastStores = e.body.stores || this.lastStores;
        }
        break;
      case 'handout.send':
        this.handouts.set(e.id, e);
        this.onNotice({ t: 'handout', id: e.id });
        break;
      default:
        this.effect(e, null);
    }
    this.soon();
  }

  /** A committed entry, or an accepted proposal (`acc`: its accept). */
  effect(e, acc) {
    for (const c of e.causes || []) if (e.type === 'character.patch') this.patched.add(c);
    const b = e.body;
    switch (e.type) {
      case 'holding.attach':
        if (!this.holding && b.holding.engine === ENGINE) this.build(e);
        break;
      case 'holding.order':
        if (this.holding && b.holding === this.holding) this.run(b.order, this.byOf(e));
        break;
      case 'time.advance': {
        const days = daysOf(this.model, b);
        if (!this.state || days <= 0) break;
        for (let left = days; left > 0; left -= 3650) this.run({ op: 'advance', days: Math.min(left, 3650) }, DM);
        // What the report of this advance says: the bastion right after it.
        const st = this.state;
        const stores = {};
        for (const [k, v] of Object.entries(st.stores)) if (Number.isFinite(v)) stores[k] = Math.round(v * 100) / 100;
        const notes = st.log.filter((x) => x.day > st.day - days).flatMap((x) => x.lines.map((l) => String(l.t + (l.label ? `: ${typeof l.label === 'string' ? l.label : l.label.en || ''}` : '')).slice(0, 200))).slice(0, 32);
        this.fps.set(e.id, { fingerprint: fingerprint(st), tick: st.day, stores, notes });
        this.advances.push(e.id);
        break;
      }
      case 'resource.transfer': {
        if (!this.state) break;
        if (b.from.holding === this.holding) {
          for (const q of b.items) {
            if (q.kind === 'currency' && q.id === 'gp') this.run({ op: 'adjust', res: 'Coin', delta: -q.qty, note: 'transfer' }, DM);
            else if (q.kind === 'item') this.run({ op: 'take', item: fromTabula(q.id), qty: q.qty, to: b.to.character || b.to.seat || 'party' }, DM);
          }
          if (b.to.character) this.transfers.push(e);
        }
        if (b.to.holding === this.holding) {
          for (const q of b.items) if (q.kind === 'currency' && q.id === 'gp') this.run({ op: 'deposit', amount: q.qty }, DM);
        }
        break;
      }
      default:
    }
  }

  /** Who an order is by: the master's says (or the Dungeon Master); a player's, their seat's character. */
  byOf(e) {
    if ((e.auth?.role || e.from.role) === 'master') return e.body.order.by || DM;
    return this.characterOfSeat(e.from.seat) || '?';
  }

  build(e) {
    const h = e.body.holding;
    const p = h.init.params || {};
    try {
      const ctx = this.ctxFor({ settings: { preset: p.preset || 'keep', toggles: p.toggles || {}, params: p.params || {} } });
      const st = createBastion(ctx, {
        id: p.id, seed: h.init.seed, name: h.name, preset: p.preset || 'keep', toggles: p.toggles || {}, params: p.params || {},
        turnDays: p.turnDays || null, characters: p.characters || [], location: p.location || h.location || {}, site: p.site, style: p.style,
      });
      this.holding = h.id;
      this.attachEntry = e;
      this.state = st;
      const theirs = p.rules?.hash;
      if (theirs && theirs !== rulesRecord(ctx).hash) this.onNotice({ t: 'rules', theirs, ours: rulesRecord(ctx).hash });
      this.onState(st);
    } catch (err) {
      this.onNotice({ t: 'error', message: `the bastion could not be built: ${err.message}` });
    }
  }

  run(cmd, by) {
    if (!this.state) return null;
    try {
      const { lines } = apply(this.state, this.ctxFor(this.state), { ...cmd, by });
      this.onChange({ cmd: { ...cmd, by }, lines });
      return lines;
    } catch (err) {
      if (!(err instanceof CommandError)) throw err;
      this.onNotice({ t: 'refused', cmd, why: err.message });
      return null;
    }
  }

  settle(id, r) {
    const w = this.waiting.get(id);
    if (w) { this.waiting.delete(id); w(r); } else this.decisions.set(id, r);
  }

  /** Would this command run on the bastion as it is now? (A trial on a copy.) */
  trial(cmd, by) {
    if (!this.state) return { ok: false, why: 'No bastion at this table yet' };
    try {
      apply(clone(this.state), this.ctxFor(this.state), { ...cmd, by });
      return { ok: true };
    } catch (err) {
      if (!(err instanceof CommandError)) throw err;
      return { ok: false, why: err.message, code: err.code };
    }
  }

  // ------------------------------------------------------------------------------- duties

  soon() {
    if (!this.live || this.scheduled) return;
    this.scheduled = true;
    setTimeout(() => { this.scheduled = false; this.duties().catch((err) => this.onNotice({ t: 'error', message: err.message })); }, 0);
  }

  /** What this device does once it has caught up: the master's reports and decisions, a player's sheet. */
  async duties() {
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    try {
      do {
        this.again = false;
        if (this.isMaster) await this.masterDuties();
        else if (this.role === 'player') await this.playerDuties();
      } while (this.again);
    } finally { this.busy = false; }
  }

  async masterDuties() {
    if (!this.state) return;
    const once = async (key, fn) => { if (this.sent.has(key)) return; this.sent.add(key); try { await fn(); } catch (err) { this.onNotice({ t: 'error', message: err.message }); } };
    // New seats' characters join the bastion.
    for (const s of this.st.seats) {
      const c = s.character;
      if (c && !this.state.characters.some((x) => x.id === c.id)) {
        await once(`char:${c.id}`, () => this.table.send('holding.order', { holding: this.holding, order: { op: 'character', add: { id: c.id, name: String(c.name || c.id).slice(0, 40), player: s.user } } }, { to: ['table'] }));
      }
    }
    // Players' orders: accepted at once (after a trial), unless the master decides them.
    for (const p of [...this.pending.values()]) {
      if (p.type === 'holding.order' && this.opts.autoAccept()) {
        const by = this.byOf(p);
        const t = p.body.order.op === 'advance' ? { ok: false, why: 'Only the master lets time pass' } : this.trial(p.body.order, by);
        await once(`decide:${p.id}`, () => (t.ok ? this.table.accept(p.id) : this.table.reject(p.id, 'invalid', t.why)));
      }
      if (p.type === 'character.patch' && this.opts.autoPatches() && (p.causes || []).some((c) => this.transfers.some((tr) => tr.id === c && tr.body.to.character === p.body.character))) {
        await once(`decide:${p.id}`, () => this.table.accept(p.id));
      }
    }
    // A report after each advance that stepped the bastion.
    if (this.opts.reports()) {
      const last = this.advances.at(-1);
      if (last && !this.reported.has(last)) await once(`report:${last}`, () => this.report(last));
    }
  }

  /** (Master) The bastion's report after an advance: fingerprint, stores, their change, the turns' log. */
  report(through) {
    const r = this.fps.get(through);
    const before = this.lastStores || this.attachEntry?.body.holding.init.stores || {};
    const delta = {};
    for (const k of new Set([...Object.keys(r.stores), ...Object.keys(before)])) {
      const d = Math.round(((r.stores[k] || 0) - (before[k] || 0)) * 100) / 100;
      if (d) delta[k] = d;
    }
    return this.table.send('holding.report', { holding: this.holding, through, tick: r.tick, fingerprint: r.fingerprint, stores: r.stores, delta, notes: r.notes }, { to: ['table'] });
  }

  async playerDuties() {
    const mine = this.character?.id;
    const sheet = mine && this.st.sheets[mine];
    if (!sheet) return;
    for (const tr of this.transfers) {
      if (tr.body.to.character !== mine || this.patched.has(tr.id) || this.sent.has(`patch:${tr.id}`)) continue;
      this.sent.add(`patch:${tr.id}`);
      const effects = tr.body.items.map((q) => (q.kind === 'currency'
        ? { op: 'adjust', target: { character: mine }, field: `currencies.${q.id}`, delta: q.qty }
        : { op: 'item.add', target: { character: mine }, item: q }));
      try {
        const bodies = lowerEffects(this.model, this.st.sheets, effects, tr.id);
        for (const body of bodies) await this.table.propose('character.patch', body, { causes: [tr.id], to: ['master', `seat:${this.seat}`] });
      } catch (err) { this.onNotice({ t: 'error', message: `the sheet could not take it: ${err.message}` }); }
    }
  }

  // ------------------------------------------------------------------------------- acting

  /** (Master) Brings this bastion to the table: a fresh one, its characters the table's seats. */
  async attach(state, ctx, { id = null } = {}) {
    if (this.holding) throw new Error('This table already has a bastion');
    if (state.history.length) throw new Error('Bring a new bastion to the table: this one already has a history');
    const characters = this.st.seats.filter((s) => s.character).map((s) => ({ id: s.character.id, name: String(s.character.name || s.character.id).slice(0, 40), player: s.user }));
    const pkg = ctx.packages.find((p) => p.id === 'openbastion') || ctx.packages[0];
    const hid = id || `bastion-${state.id}`.slice(0, 64);
    return this.table.send('holding.attach', { holding: {
      id: hid, type: 'bastion', name: state.name, engine: ENGINE,
      package: { id: pkg.id, version: pkg.version, origin: 'shipped' }, owners: ['party'],
      init: { seed: state.seed, params: { id: state.id, preset: state.settings.preset, toggles: state.settings.toggles, params: state.settings.params, turnDays: state.settings.turnDays, characters, location: state.location, site: state.site, style: state.plan?.style, rules: rulesRecord(ctx) }, stores: { ...state.stores } },
    } }, { to: ['table'] });
  }

  /**
   * A command from the game. The master's go to the log as orders (time as the table's time,
   * goods for a character as transfers); a player's are proposed. Returns { ok, why }; a
   * player's resolves when the master decides.
   */
  async request(cmd) {
    if (!this.state) return { ok: false, why: 'No bastion at this table yet' };
    const to = ['table'];
    if (this.isMaster) {
      const by = cmd.by || DM;
      if (cmd.op === 'advance') {
        await this.table.send('time.advance', { by: [{ unit: 'day', n: Math.round(Number(cmd.days)) }], reason: 'The bastion\'s days' }, { to: ['*'] });
        return { ok: true };
      }
      if (cmd.op === 'take') {
        const item = this.ctxFor(this.state).cat.items[cmd.item];
        const who = cmd.to || (by !== DM ? by : null);
        if (!item || !who) return { ok: false, why: 'Whom is it for?' };
        const t = this.trial(cmd, by);
        if (!t.ok) return t;
        await this.table.send('resource.transfer', { from: { holding: this.holding }, to: { character: who }, items: [{ kind: 'item', id: toTabula(item.id), name: item.name, qty: Math.max(1, Math.round(cmd.qty || 1)) }] }, { to });
        return { ok: true };
      }
      if (cmd.op === 'deposit') {
        await this.table.send('resource.transfer', { from: by !== DM ? { character: by } : { world: true, note: 'paid in' }, to: { holding: this.holding }, items: [{ kind: 'currency', id: 'gp', name: 'gp', qty: Number(cmd.amount) }] }, { to });
        return { ok: true };
      }
      const t = this.trial(cmd, by);
      if (!t.ok) return t;
      await this.table.send('holding.order', { holding: this.holding, order: { ...cmd, by } }, { to });
      return { ok: true };
    }
    const by = this.character?.id;
    if (!by) return { ok: false, why: 'Take a seat at the table first' };
    if (cmd.op === 'advance') return { ok: false, why: 'The master lets time pass at the table' };
    if (cmd.op === 'take') return { ok: false, why: 'Ask the master to send it to your character' };
    const t = this.trial(cmd, by);
    if (!t.ok) return t;
    const e = await this.table.propose('holding.order', { holding: this.holding, order: { ...cmd, by } }, { to });
    if (e.provisional) return { ok: true, held: true };
    if (this.decisions.has(e.id)) return this.decisions.get(e.id);
    return new Promise((resolve) => this.waiting.set(e.id, resolve));
  }

  /** (Master) Decides a held proposal. */
  decide(id, yes, why = '') { return yes ? this.table.accept(id) : this.table.reject(id, 'denied', why || 'The master said no'); }

  /** Players' orders waiting for the master. */
  held() { return [...this.pending.values()].filter((p) => p.type === 'holding.order'); }

  /** The handouts this device may read: [{ id, title, sealed, text? }]. */
  async readHandouts() {
    const out = [];
    for (const [id, e] of this.handouts) {
      const h = { id, title: e.body.title, sealed: !!e.body.sealed, from: e.auth?.user };
      if (e.body.public) h.text = e.body.public.text;
      else if (e.body.sealed && this.table.o.keys) {
        try { const o = await this.table.open(e); if (o) h.text = o.content.text ?? JSON.stringify(o.content); } catch { /* not for this device */ }
      }
      out.push(h);
    }
    return out;
  }

  /** (Master) A note sealed for one seat (and the master). */
  sealNote(seat, title, text) { return this.table.client.sendSealed(title, { text }, [seat]); }

  /** The projection of this player's character, from the sheet this device holds (or null). */
  projection() {
    const c = this.character;
    const s = c && this.st.sheets[c.id];
    if (!s) return null;
    try { return project(this.model, s.data, s.format); } catch { return null; }
  }

  close() { this.table.close(); }
}

