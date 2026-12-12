// A small stand-in for the browser's IndexedDB, enough for js/library.js in the tests: databases,
// object stores (keyPath, autoIncrement), indexes, get/getAll/put/add/delete, transactions that
// complete once no request is pending (as the browser's do), and values copied on the way in and
// out. The browser test (Playwright) runs the real one.
const later = (fn) => setTimeout(fn, 0);

class Request {
  constructor(tx, run) {
    this.tx = tx;
    tx.pending++;
    later(() => {
      try { this.result = run(); } catch (e) { this.error = e; }
      tx.pending--;
      if (this.error) { this.onerror?.({ target: this }); tx.fail(this.error); } else this.onsuccess?.({ target: this });
      tx.check();
    });
  }
}

class Index {
  constructor(store, keyPath) { this.store = store; this.keyPath = keyPath; }
  getAll(key) { return new Request(this.store.tx, () => [...this.store.data.values()].filter((v) => key === undefined || v[this.keyPath] === key).map((v) => structuredClone(v))); }
}

class Store {
  constructor(tx, def) { this.tx = tx; this.def = def; this.data = def.data; }
  key(v) { return v[this.def.keyPath]; }
  get(k) { return new Request(this.tx, () => (this.data.has(k) ? structuredClone(this.data.get(k)) : undefined)); }
  getAll() { return new Request(this.tx, () => [...this.data.values()].map((v) => structuredClone(v))); }
  put(v) {
    this.tx.writes();
    return new Request(this.tx, () => {
      const copy = structuredClone(v);
      if (this.def.autoIncrement && copy[this.def.keyPath] === undefined) copy[this.def.keyPath] = this.def.next++;
      this.data.set(this.key(copy), copy);
      return this.key(copy);
    });
  }
  add(v) {
    this.tx.writes();
    return new Request(this.tx, () => {
      const copy = structuredClone(v);
      if (this.def.autoIncrement && copy[this.def.keyPath] === undefined) copy[this.def.keyPath] = this.def.next++;
      if (this.data.has(this.key(copy))) throw new Error('ConstraintError: key exists');
      this.data.set(this.key(copy), copy);
      return this.key(copy);
    });
  }
  delete(k) { this.tx.writes(); return new Request(this.tx, () => { this.data.delete(k); }); }
  index(name) { return new Index(this, this.def.indexes[name]); }
  createIndex(name, keyPath) { this.def.indexes[name] = keyPath; return new Index(this, keyPath); }
}

class Transaction {
  constructor(db, names, mode) {
    this.db = db; this.names = new Set([].concat(names)); this.mode = mode; this.pending = 0; this.finished = false;
    later(() => this.check());
  }
  writes() { if (this.mode !== 'readwrite' && this.mode !== 'versionchange') throw new Error('ReadOnlyError'); }
  objectStore(name) {
    if (this.finished) throw new Error('TransactionInactiveError');
    if (!this.names.has(name)) throw new Error(`NotFoundError: ${name} is not in this transaction`);
    return new Store(this, this.db.stores.get(name));
  }
  check() { later(() => { if (!this.finished && this.pending === 0) { this.finished = true; this.oncomplete?.(); } }); }
  fail(e) { if (this.finished) return; this.finished = true; this.error = e; this.onerror?.(); }
}

class Database {
  constructor(name) { this.name = name; this.version = 0; this.stores = new Map(); }
  get objectStoreNames() { const s = this.stores; return { contains: (n) => s.has(n) }; }
  createObjectStore(name, { keyPath, autoIncrement = false } = {}) {
    const def = { keyPath, autoIncrement, next: 1, data: new Map(), indexes: {} };
    this.stores.set(name, def);
    return new Store({ writes() {}, pending: 0, check() {} }, def);
  }
  transaction(names, mode = 'readonly') { return new Transaction(this, names, mode); }
  close() {}
}

export function fakeIndexedDB() {
  const dbs = new Map();
  return {
    open(name, version = 1) {
      const r = {};
      later(() => {
        let db = dbs.get(name);
        if (!db) { db = new Database(name); dbs.set(name, db); }
        r.result = db;
        if (db.version < version) { db.version = version; r.onupgradeneeded?.({ target: r }); }
        r.onsuccess?.({ target: r });
      });
      return r;
    },
  };
}
