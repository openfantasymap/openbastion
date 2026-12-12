// Saves: the bastion in the browser's storage, and as a file to export, share and import. A
// campaign lasts longer than any online room, so the save is where the bastion lives; the
// Dungeon Master's save is the one rooms are opened from.
//
// A save file: { format, savedAt, state, packages }. `packages` carries a custom rules package
// (its files) when the bastion runs one, so the save works on another device; the shipped rules
// are not copied (the game has them).
import { FORMAT } from './engine.js';
import { packageHash, packageId } from './package.js';

export const SAVE_FORMAT = 'openbastion-save/1';

export function toSave(state, customPackages = []) {
  return { format: SAVE_FORMAT, savedAt: new Date().toISOString(), state, packages: customPackages.map((p) => ({ dir: p.dir, files: p.files })) };
}

/** Reads a save file's JSON; throws an Error saying what is wrong. */
export function fromSave(obj) {
  if (!obj || typeof obj !== 'object') throw new Error('This file is not an OpenBastion save.');
  if (obj.format !== SAVE_FORMAT) throw new Error(`This file is not an OpenBastion save (format ${JSON.stringify(obj.format ?? null)}).`);
  const s = obj.state;
  if (!s || s.format !== FORMAT) throw new Error('The save holds no bastion this version can read.');
  for (const k of ['id', 'name', 'seed', 'above', 'below', 'facilities', 'stores', 'history', 'log']) if (!(k in s)) throw new Error(`The save's bastion is missing ${k}.`);
  return { state: s, packages: Array.isArray(obj.packages) ? obj.packages : [] };
}

const KEY = 'openbastion.save';
const LIST = 'openbastion.saves';

/** Keeps a bastion in local storage (one slot per bastion id; the last one played is remembered). */
export function storeSave(store, state, customPackages = []) {
  try {
    store.setItem(`${KEY}.${state.id}`, JSON.stringify(toSave(state, customPackages)));
    const list = JSON.parse(store.getItem(LIST) || '[]').filter((x) => x.id !== state.id);
    list.unshift({ id: state.id, name: state.name, day: state.day });
    store.setItem(LIST, JSON.stringify(list.slice(0, 20)));
    return true;
  } catch {
    return false;
  }
}

export function listSaves(store) {
  try { return JSON.parse(store.getItem(LIST) || '[]'); } catch { return []; }
}

export function loadStored(store, id) {
  try {
    const text = store.getItem(`${KEY}.${id}`);
    return text ? fromSave(JSON.parse(text)) : null;
  } catch {
    return null;
  }
}

export function forgetSave(store, id) {
  try {
    store.removeItem(`${KEY}.${id}`);
    store.setItem(LIST, JSON.stringify(listSaves(store).filter((x) => x.id !== id)));
  } catch { /* nothing to forget */ }
}

/** The packages a bastion was played with that the game does not ship: [{ id, version, hash? }]. */
export function rulesNeeded(state) {
  return (state.rules?.packages || []).filter((p) => p.origin && p.origin !== 'shipped');
}

/**
 * Finds, among candidate packages ([{ dir, files }]: the save's own, the library's, a file the
 * player chose), the ones a bastion needs, by id and (when the save recorded it) by hash. Returns
 * { packages, missing }: a save whose rules are missing is never opened with other rules.
 */
export function bindRules(state, candidates = []) {
  const packages = [];
  const missing = [];
  for (const need of rulesNeeded(state)) {
    const hit = candidates.find((c) => c?.files && packageId(c) === need.id && (!need.hash || packageHash(c) === need.hash));
    if (hit) packages.push({ dir: hit.dir, files: hit.files });
    else missing.push(need);
  }
  return { packages, missing };
}
