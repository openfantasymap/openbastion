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
//
// The fold itself is js/replay.js (BastionReplay), pure and shared with other readers. A crew's
// lair (the Crew and Lair rules) sits at a Forged in the Dark table (model `blades`): its turns
// are the table's downtime phases, and after each the master also raises the table tracks
// (heat, wanted, rep, tier, hold) that moved.
import { LiliensternTable } from '../vendor/tabula/lilienstern.js';
import { lowerEffects } from '../vendor/tabula/patch.js';
import { project } from '../vendor/tabula/projection.js';
import { makeDeviceKeys, deviceFromJwk } from '../vendor/tabula/seal.js';
import { DM, rulesRecord, turnDays } from './engine.js';
import { BastionReplay, ENGINE, daysOf, downtimesOf, toTabula, fromTabula } from './replay.js';

export { ENGINE, daysOf, downtimesOf, toTabula, fromTabula };
/** The models of the tables a bastion (dnd-5.2) or a crew's lair (blades) joins. */
export const MODEL = 'dnd-5.2';
export const MODELS = ['dnd-5.2', 'blades'];

/**
 * The table a page was opened for: `?party=<id>` (with `?tabula=<server>`), as Tabula for Foundry
 * VTT's "Open in OpenBastion" links it; null when absent or not a party id.
 */
export function tabulaPartyParam(params) {
  const p = String(params?.get?.('party') || '').trim();
  return /^[a-z0-9][a-z0-9-]{0,63}$/.test(p) ? p : null;
}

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
   * (dnd-5.2, or blades for a crew's lair); `ctxFor(state, rules)`: compiled rules for a bastion
   * (and the rules record of its attach); `onState(state)`: the bastion was (re)built from the
   * log; `onChange({cmd, lines})`: a command ran; `onNotice(n)`: something to tell the user;
   * `opts`: switches, as functions: `autoAccept` (players' orders at once), `autoPatches` (sheet
   * patches after the master's transfers), `reports` (report after advances).
   */
  constructor({ table, model, ctxFor, onState = () => {}, onChange = () => {}, onNotice = () => {}, opts = {} }) {
    this.table = table instanceof LiliensternTable ? table : new LiliensternTable(table);
    Object.assign(this, { model, ctxFor, onState, onChange, onNotice });
    this.opts = { autoAccept: () => true, autoPatches: () => true, reports: () => true, ...opts };
    this.replay = new BastionReplay({ model, ctxFor, seats: () => this.st.seats, onState: (s) => this.onState(s), onChange: (x) => this.onChange(x), onNotice: (n) => this.onNotice(n) });
    this.waiting = new Map(); // this device's own proposals: id -> resolve
    this.handouts = new Map();
    this.sent = new Set(); // what this device already sent (reports, characters, decisions, patches)
    this.decisions = new Map(); // proposals decided before anyone waited for them: id -> { ok, why }
    this.live = false;
    this.table.onEntry((e) => this.fold(e));
  }

  // The replay's state (js/replay.js), as the game reads it.
  get state() { return this.replay.state; }
  get holding() { return this.replay.holding; }
  get attachEntry() { return this.replay.attachEntry; }
  get pending() { return this.replay.pending; }
  get fps() { return this.replay.fps; }
  get advances() { return this.replay.advances; }
  get reported() { return this.replay.reported; }
  get patched() { return this.replay.patched; }
  get transfers() { return this.replay.transfers; }
  get lastStores() { return this.replay.lastStores; }

  get st() { return this.table.st; }
  get role() { return this.table.role; }
  get isMaster() { return this.role === 'master'; }
  get seat() { return this.table.seat; }
  /** The character in this player's seat. */
  get character() { return this.st.seats.find((s) => s.seat === this.seat)?.character || null; }
  characterOfSeat(seat) { return this.replay.characterOfSeat(seat); }
  /** The compiled rules of the bastion at the table. */
  ctx() { return this.replay.ctx(); }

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
    if (e.mode !== 'propose') {
      if (e.type === 'accept') this.settle(e.body.ref, { ok: true });
      if (e.type === 'reject') this.settle(e.body.ref, { ok: false, why: e.body.why || e.body.code, code: e.body.code });
      if (e.type === 'handout.send') {
        this.handouts.set(e.id, e);
        this.onNotice({ t: 'handout', id: e.id });
      }
    }
    this.replay.fold(e);
    this.soon();
  }

  byOf(e) { return this.replay.byOf(e); }
  run(cmd, by) { return this.replay.run(cmd, by); }

  settle(id, r) {
    const w = this.waiting.get(id);
    if (w) { this.waiting.delete(id); w(r); } else this.decisions.set(id, r);
  }

  /** Would this command run on the bastion as it is now? (A trial on a copy.) */
  trial(cmd, by) { return this.replay.trial(cmd, by); }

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
      if (last && this.fps.get(last)?.tracks && !this.replay.raised.has(last)) await once(`tracks:${last}`, () => this.raiseTracks(last));
    }
  }

  /** (Master) The bastion's report after an advance: fingerprint, stores, their change, the turns' lines. */
  report(through) {
    const { tracks, ...r } = this.fps.get(through);
    return this.table.send('holding.report', r, { to: ['table'] });
  }

  /**
   * (Master) A crew's table tracks (heat, wanted, rep, tier, hold) that an advance moved, as an
   * `event.raise` of the table's model, when the model has those tracks (blades).
   */
  raiseTracks(through) {
    const t = this.fps.get(through)?.tracks;
    const known = new Set((this.model?.tableTracks || []).map((x) => x.id));
    if (!t || !Object.keys(t.tracks).every((k) => known.has(k))) return null;
    return this.table.send('event.raise', t, { to: ['table'], causes: [through] });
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
    if (this.model?.id === 'blades' && !ctx.crew) throw new Error('A Forged in the Dark table takes a crew\'s lair: start a new game with the Crew and Lair rules');
    const pkg = ctx.packages.find((p) => p.id === 'openbastion') || ctx.packages.find((p) => p.kind === 'bastion') || ctx.packages[0];
    const hid = id || `${ctx.crew ? 'lair' : 'bastion'}-${state.id}`.slice(0, 64);
    return this.table.send('holding.attach', { holding: {
      id: hid, type: ctx.crew ? 'lair' : 'bastion', name: state.name, engine: ENGINE,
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
        // A crew's lair at a Forged in the Dark table: its turns are the table's downtime phases.
        const downtime = this.state.crew && (this.model?.calendar?.units || []).some((u) => u.id === 'downtime');
        const td = turnDays(this.state, this.ctx());
        const by = downtime ? [{ unit: 'downtime', n: Math.max(1, Math.ceil((this.state.day % td + Number(cmd.days)) / td)) }] : [{ unit: 'day', n: Math.round(Number(cmd.days)) }];
        await this.table.send('time.advance', { by, reason: downtime ? 'The end of a downtime phase' : 'The bastion\'s days' }, { to: ['*'] });
        return { ok: true };
      }
      if (cmd.op === 'take') {
        const item = this.ctx().cat.items[cmd.item];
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

