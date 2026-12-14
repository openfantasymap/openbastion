// The group's rules library: the packages a group types in with the rules editor (or imports),
// kept in this browser's IndexedDB, with automatic backups. Nothing here ever leaves the browser
// unless the group exports a package file or the Dungeon Master opens an online room with it.
//
// Three object stores in the database "openbastion-rules":
//   rules    { id, name, model, packages: [{ dir, files }], hash, created, updated, origin }
//   backups  { key (auto), rulesId, savedAt, why, entry }   the versions an entry had before
//   profiles { id, name, labels, values, columns, updated }  label profiles: how the group's own
//            book lays out its rules, learned when pasting from it (js/paste.js); labels only
// A backup of the previous version is taken when an entry changes and the last backup is older
// than `every` (two minutes: an evening of typing leaves a trail, not thousands of copies), and
// always before a restore, an import over it, or a delete. Each entry keeps its newest `keep`.

const DB_NAME = 'openbastion-rules';
const VERSION = 2;

const req = (r) => new Promise((resolve, reject) => {
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error || new Error('IndexedDB request failed'));
});
const done = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
  tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
});

export class Library {
  /** Opens (and if need be creates) the library. `idb`: an IndexedDB factory (the browser's by default). */
  static async open({ idb = globalThis.indexedDB, now = () => Date.now(), every = 120000, keep = 30 } = {}) {
    if (!idb) throw new Error('This browser has no IndexedDB: the rules editor cannot keep packages here (export them to files instead).');
    const r = idb.open(DB_NAME, VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('rules')) db.createObjectStore('rules', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('backups')) db.createObjectStore('backups', { keyPath: 'key', autoIncrement: true }).createIndex('byRules', 'rulesId');
      if (!db.objectStoreNames.contains('profiles')) db.createObjectStore('profiles', { keyPath: 'id' });
    };
    const db = await req(r);
    return new Library(db, { now, every, keep });
  }

  constructor(db, { now, every, keep }) { Object.assign(this, { db, now, every, keep }); }

  async list() {
    const tx = this.db.transaction('rules', 'readonly');
    const all = await req(tx.objectStore('rules').getAll());
    return all.map((e) => ({ id: e.id, name: e.name, updated: e.updated, hash: e.hash, origin: e.origin || 'editor' })).sort((a, b) => b.updated - a.updated);
  }

  async get(id) {
    const tx = this.db.transaction('rules', 'readonly');
    return (await req(tx.objectStore('rules').get(id))) || null;
  }

  /** Every package in the library: [{ dir, files, libraryId }] (to find the one a save needs). */
  async packages() {
    const tx = this.db.transaction('rules', 'readonly');
    const all = await req(tx.objectStore('rules').getAll());
    return all.flatMap((e) => (e.packages || []).map((p) => ({ dir: p.dir, files: p.files, libraryId: e.id })));
  }

  /**
   * Saves an entry ({ id, name, model, packages, hash, origin }). `why`: 'edit' (a backup only if
   * the last is old enough), or anything else ('import', 'restore', 'delete'...: always a backup).
   * Returns { saved, backedUp }.
   */
  async put(entry, why = 'edit') {
    const t = this.now();
    const tx = this.db.transaction(['rules', 'backups'], 'readwrite');
    const rules = tx.objectStore('rules');
    const backups = tx.objectStore('backups');
    const old = await req(rules.get(entry.id));
    let backedUp = false;
    if (old && old.hash !== entry.hash) {
      const prev = await req(backups.index('byRules').getAll(entry.id));
      const last = prev.reduce((a, b) => Math.max(a, b.savedAt), -Infinity);
      if (why !== 'edit' || t - last >= this.every) {
        await req(backups.add({ rulesId: entry.id, savedAt: t, why, name: old.name, hash: old.hash, entry: old }));
        backedUp = true;
        // Keep the newest `keep`.
        const all = [...prev, { savedAt: t, key: Infinity }].sort((a, b) => b.savedAt - a.savedAt || b.key - a.key);
        for (const x of all.slice(this.keep)) if (x.key !== Infinity) await req(backups.delete(x.key));
      }
    }
    await req(rules.put({ ...entry, created: old?.created ?? t, updated: t }));
    await done(tx);
    return { saved: true, backedUp };
  }

  /** The backups of an entry, newest first: [{ key, savedAt, why, name, hash }]. */
  async backups(id) {
    const tx = this.db.transaction('backups', 'readonly');
    const all = await req(tx.objectStore('backups').index('byRules').getAll(id));
    return all.map(({ key, savedAt, why, name, hash }) => ({ key, savedAt, why, name, hash })).sort((a, b) => b.savedAt - a.savedAt || b.key - a.key);
  }

  /** Puts a backup back (the current version is backed up first). Returns the entry. */
  async restore(key) {
    const tx = this.db.transaction('backups', 'readonly');
    const b = await req(tx.objectStore('backups').get(key));
    if (!b) throw new Error('No such backup');
    await this.put({ ...b.entry }, 'restore');
    return this.get(b.entry.id);
  }

  /** Deletes an entry; its backups stay, with one more of what it was. */
  async remove(id) {
    const old = await this.get(id);
    if (!old) return;
    const tx = this.db.transaction(['rules', 'backups'], 'readwrite');
    await req(tx.objectStore('backups').add({ rulesId: id, savedAt: this.now(), why: 'delete', name: old.name, hash: old.hash, entry: old }));
    await req(tx.objectStore('rules').delete(id));
    await done(tx);
  }

  /** The label profiles learned when pasting (newest first). */
  async profiles() {
    const tx = this.db.transaction('profiles', 'readonly');
    return (await req(tx.objectStore('profiles').getAll())).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  }

  /** Keeps a label profile (a new one, or a new version of one). */
  async putProfile(p) {
    const tx = this.db.transaction('profiles', 'readwrite');
    await req(tx.objectStore('profiles').put({ ...p, builtin: false, updated: p.updated || this.now() }));
    await done(tx);
  }

  async removeProfile(id) {
    const tx = this.db.transaction('profiles', 'readwrite');
    await req(tx.objectStore('profiles').delete(id));
    await done(tx);
  }

  /** Entries that were deleted but still have backups: [{ id, name, savedAt, key }]. */
  async deleted() {
    const tx = this.db.transaction(['rules', 'backups'], 'readonly');
    const live = new Set((await req(tx.objectStore('rules').getAll())).map((e) => e.id));
    const all = await req(tx.objectStore('backups').getAll());
    const out = new Map();
    for (const b of all.sort((a, c) => c.savedAt - a.savedAt || c.key - a.key)) if (!live.has(b.rulesId) && !out.has(b.rulesId)) out.set(b.rulesId, { id: b.rulesId, name: b.name, savedAt: b.savedAt, key: b.key });
    return [...out.values()];
  }
}
