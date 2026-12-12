// Playing a bastion together, online, through Lilienstern's realtime rooms (js/realtime.js; the
// server is lilienstern-server's /rt). The server only relays and orders events and forgets a
// room after a day; the bastion lives in everyone's saves, and the Dungeon Master is its
// authority.
//
// The room's events (each at most 2 KB):
//   snap     { sid, i, n, z, part }   the DM's copy of the bastion, in parts (deflated, base64):
//                                     sent when the room opens, and to anyone who asks
//   hello    { character, name }      a player says which character they play
//   propose  { nonce, cmd }           a player asks for a command
//   commit   { n, cmd, fp, nonce }    the DM applied command number n (the bastion's history
//                                     length before it); fp is the fingerprint after it
//   reject   { nonce, why }           the DM refused a proposal
//   held     { nonce, cmd, peer }     (approval on) a proposal waits for the DM
//   resync   { why }                  a player's copy went wrong: the DM sends a snap again
//   offer    { sid, i, n, z, part }   a player offers their own copy (the DM may adopt it)
//
// Only commits and snaps from the DM count (`meta.dm` is the DM's peer id, which their token
// keeps across reloads). Every client applies the same commits in the same order with the same
// rules (js/engine.js is deterministic), checks the fingerprint, and asks for a snap if it
// differs. A room can always be opened again from the DM's save: the new room starts from its snap.
import { apply, fingerprint, DM, CommandError } from './engine.js';

const PART = 1500;

async function pack(obj) {
  const text = JSON.stringify(obj);
  if (typeof CompressionStream === 'undefined') return { z: false, data: btoa(unescape(encodeURIComponent(text))) };
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const buf = new Uint8Array(await new Response(stream).arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { z: true, data: btoa(s) };
}

async function unpack(z, data) {
  if (!z) return JSON.parse(decodeURIComponent(escape(atob(data))));
  const bin = atob(data);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return JSON.parse(await new Response(stream).text());
}

const nonce = () => Math.random().toString(36).slice(2, 10);

export class Party {
  /**
   * `rt`: a joined realtime room (or a mock with the same `on`, `send`, `you`, `meta`, `setMeta`).
   * `role`: 'dm' or 'player'. `character`: the player's character id. `load(state, extra)`: the
   * game's way to take a new copy (from a snap); `ctxFor(state)`: compiled rules for a state;
   * `getState()`: the current copy. `extra` travels with snaps: a custom rules package, say.
   */
  constructor({ rt, role, character = null, name = '', getState, load, ctxFor, extra = null, approve = () => false, onChange = () => {}, onNotice = () => {}, pace = 60 }) {
    Object.assign(this, { rt, role, character, name, getState, load, ctxFor, extra, approve, onChange, onNotice, pace });
    this.parts = new Map(); // sid -> { n, parts: [], from }
    this.waiting = new Map(); // nonce -> { cmd, resolve }
    this.held = []; // (DM) proposals waiting for approval
    this.seats = new Map(); // peer id -> { character, name }
    this.offers = []; // (DM) copies offered by players
    this.inbox = Promise.resolve();
    this.synced = role === 'dm';
    this.off = rt.on('event', (e) => { this.inbox = this.inbox.then(() => this.onEvent(e)).catch((err) => this.onNotice({ t: 'error', message: err.message })); });
  }

  get dmPeer() { return this.rt.meta?.dm; }
  get isDM() { return this.role === 'dm'; }

  /** The DM, once the room is open: says who the DM is and sends the bastion. */
  async open() {
    if (!this.isDM) return;
    const meta = { ...(this.rt.meta || {}), dm: this.rt.you, bastion: this.getState().id, name: this.getState().name };
    await this.rt.setMeta(meta);
    this.rt.meta = meta;
    await this.sendSnap('snap');
  }

  /** A player, once in the room: says which character they play. */
  hello() {
    if (!this.isDM) this.rt.send('hello', { character: this.character, name: this.name });
  }

  async sendSnap(kind = 'snap') {
    const st = this.getState();
    const { z, data } = await pack({ state: st, extra: this.extra });
    const sid = nonce();
    const n = Math.ceil(data.length / PART) || 1;
    for (let i = 0; i < n; i++) {
      this.rt.send(kind, { sid, i, n, z, part: data.slice(i * PART, (i + 1) * PART), fp: fingerprint(st), len: st.history.length });
      // Keep under the server's 20 events a second.
      if (this.pace && i % 10 === 9) await new Promise((r) => setTimeout(r, this.pace * 10));
    }
  }

  /**
   * Asks for a command. The DM applies it at once and commits it; a player proposes it and gets
   * a promise that settles when the DM commits or refuses it.
   */
  request(cmd) {
    if (!this.isDM && !this.character) return Promise.resolve({ ok: false, why: 'Choose your character first (Party tab)', code: 'who' });
    const by = this.isDM ? (cmd.by || DM) : this.character;
    const c = { ...cmd, by };
    if (this.isDM) return Promise.resolve(this.commit(c, null));
    const id = nonce();
    return new Promise((resolve) => {
      this.waiting.set(id, { cmd: c, resolve });
      this.rt.send('propose', { nonce: id, cmd: c });
    });
  }

  /** (DM) Applies and commits a command; returns { ok, lines } or { ok: false, why }. */
  commit(cmd, id) {
    const st = this.getState();
    const n = st.history.length;
    try {
      const { lines } = apply(st, this.ctxFor(st), cmd);
      this.rt.send('commit', { n, cmd, fp: fingerprint(st), nonce: id });
      this.onChange({ cmd, lines, mine: !id });
      return { ok: true, lines };
    } catch (e) {
      if (!(e instanceof CommandError)) throw e;
      if (id) this.rt.send('reject', { nonce: id, why: e.message, code: e.code });
      return { ok: false, why: e.message, code: e.code };
    }
  }

  /** (DM) Accepts or refuses a held proposal. */
  decide(id, accept) {
    const h = this.held.find((x) => x.nonce === id);
    if (!h) return;
    this.held = this.held.filter((x) => x !== h);
    if (accept) this.commit(h.cmd, id);
    else this.rt.send('reject', { nonce: id, why: 'The Dungeon Master said no', code: 'dm' });
    this.onNotice({ t: 'held', n: this.held.length });
  }

  async onEvent(e) {
    const fromDM = e.from === this.dmPeer;
    const d = e.data || {};
    switch (e.type) {
      case 'snap':
      case 'offer': {
        if (e.type === 'snap' && (!fromDM || this.isDM)) return;
        if (e.type === 'offer' && !this.isDM) return;
        let p = this.parts.get(d.sid);
        if (!p) { p = { n: d.n, parts: [], from: e.from }; this.parts.set(d.sid, p); }
        p.parts[d.i] = d.part;
        if (p.parts.filter((x) => x !== undefined).length < p.n) return;
        this.parts.delete(d.sid);
        const obj = await unpack(d.z, p.parts.join(''));
        if (e.type === 'offer') {
          this.offers.push({ from: e.from, state: obj.state, at: e.ts });
          this.onNotice({ t: 'offer', from: e.from, name: this.seats.get(e.from)?.name, day: obj.state.day, turn: obj.state.turn });
          return;
        }
        await this.load(obj.state, obj.extra);
        this.synced = true;
        this.onNotice({ t: 'synced', fp: fingerprint(this.getState()) });
        this.onChange({ snap: true });
        return;
      }
      case 'hello':
        this.seats.set(e.from, { character: d.character, name: d.name });
        this.onNotice({ t: 'seat', peer: e.from, character: d.character, name: d.name });
        return;
      case 'propose': {
        if (!this.isDM) {
          if (this.waiting.has(d.nonce)) this.onNotice({ t: 'sent' });
          return;
        }
        const seat = this.seats.get(e.from);
        const cmd = d.cmd || {};
        if (!seat || cmd.by !== seat.character) {
          this.rt.send('reject', { nonce: d.nonce, why: 'Say which character you play first', code: 'who' });
          return;
        }
        if (cmd.by === DM || cmd.op === 'advance') {
          this.rt.send('reject', { nonce: d.nonce, why: 'Only the Dungeon Master can do that', code: 'dm' });
          return;
        }
        if (this.approve(cmd)) {
          this.held.push({ nonce: d.nonce, cmd, peer: e.from, name: seat.name });
          this.rt.send('held', { nonce: d.nonce, cmd, peer: e.from });
          this.onNotice({ t: 'held', n: this.held.length });
          return;
        }
        this.commit(cmd, d.nonce);
        return;
      }
      case 'commit': {
        if (!fromDM) return;
        const w = d.nonce && this.waiting.get(d.nonce);
        if (w) { this.waiting.delete(d.nonce); w.resolve({ ok: true }); }
        if (this.isDM || !this.synced) return;
        const st = this.getState();
        if (d.n < st.history.length) return;
        if (d.n > st.history.length) { this.ask('behind'); return; }
        try {
          const { lines } = apply(st, this.ctxFor(st), d.cmd);
          this.onChange({ cmd: d.cmd, lines, mine: !!w });
        } catch (err) {
          this.ask(`refused: ${err.message}`);
          return;
        }
        if (fingerprint(st) !== d.fp) this.ask('fingerprint');
        return;
      }
      case 'reject': {
        if (!fromDM) return;
        const w = this.waiting.get(d.nonce);
        if (w) { this.waiting.delete(d.nonce); w.resolve({ ok: false, why: d.why, code: d.code }); }
        return;
      }
      case 'held': {
        if (!fromDM) return;
        if (this.waiting.has(d.nonce)) this.onNotice({ t: 'waiting', cmd: d.cmd });
        return;
      }
      case 'resync':
        if (this.isDM) await this.sendSnap('snap');
        return;
    }
  }

  ask(why) {
    this.synced = false;
    this.onNotice({ t: 'resync', why });
    this.rt.send('resync', { why });
  }

  /** (Player) Offers this browser's copy to the DM (after a room was opened from an old save). */
  offer() { return this.sendSnap('offer'); }

  /** (DM) Adopts a copy a player offered and sends it to everyone. */
  async adopt(i) {
    const o = this.offers[i];
    if (!o) return;
    this.offers.splice(i, 1);
    await this.load(o.state, this.extra);
    this.onChange({ snap: true });
    await this.sendSnap('snap');
  }

  close() { this.off?.(); }
}

/**
 * An in-memory stand-in for a realtime room, for tests and for playing "online" on one device:
 * the same `join`, `on`, `send`, `setMeta`, `you`, `meta` as js/realtime.js, events in one order
 * with sequence numbers, a late joiner getting the room's events in its welcome.
 */
export class MockHub {
  constructor() { this.rooms = new Map(); this.next = 1; }
  client(name = '') { return new MockClient(this, name); }
}

class MockClient {
  constructor(hub, name) { this.hub = hub; this.name = name; this.listeners = { event: [] }; this.you = 0; this.meta = {}; }
  on(type, fn) { (this.listeners[type] ||= []).push(fn); return () => { this.listeners[type] = this.listeners[type].filter((f) => f !== fn); }; }
  async join(code = '') {
    let room = code && this.hub.rooms.get(code);
    if (code && !room) throw Object.assign(new Error('no-room'), { code: 'no-room' });
    if (!room) {
      code = `R${this.hub.rooms.size + 1}`;
      room = { code, peers: [], events: [], seq: 0, meta: {}, nextPeer: 1 };
      this.hub.rooms.set(code, room);
    }
    this.room = room;
    this.you = room.nextPeer++;
    room.peers.push(this);
    this.meta = room.meta;
    // The welcome's events: everything kept so far, delivered after a listener exists.
    const past = room.events.slice();
    queueMicrotask(() => { for (const e of past) this.deliver(e); });
    return { room: code, you: this.you, meta: room.meta, events: past };
  }
  deliver(e) { for (const f of this.listeners.event || []) f(e); }
  async setMeta(meta) {
    this.room.meta = meta;
    for (const p of this.room.peers) p.meta = meta;
  }
  send(type, data) {
    const room = this.room;
    const e = { seq: ++room.seq, ts: room.seq, from: this.you, type, data: JSON.parse(JSON.stringify(data)) };
    if (JSON.stringify(data).length > 2048) throw new Error(`event ${type} is over 2 KB`);
    room.events.push(e);
    for (const p of room.peers) queueMicrotask(() => p.deliver(e));
  }
  leave() { this.room.peers = this.room.peers.filter((p) => p !== this); }
}
