// Shared by the tests and tools/balance.mjs: loads the shipped rules packages from disk.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readShipped, loadPackages, compileRules, readPackage } from '../js/package.js';

export const root = fileURLToPath(new URL('..', import.meta.url));
export const readText = async (p) => readFileSync(root + p, 'utf8');
export const schema = JSON.parse(readFileSync(root + 'rules/schema/package.schema.json', 'utf8'));

let shipped = null;
export async function shippedPackages() {
  shipped ||= await readShipped(readText, 'rules');
  return structuredClone(shipped);
}

export async function shippedSet() {
  return loadPackages(await shippedPackages(), schema);
}

const cache = new Map();
/** The compiled rules for a state's settings (cached, as the game does). */
export function ctxFor(set, opts = {}) {
  return (state) => {
    const k = JSON.stringify([state.settings.preset, state.settings.toggles, state.settings.params, opts]);
    if (!cache.has(k)) cache.set(k, compileRules(set, state.settings, opts));
    return cache.get(k);
  };
}

export { readPackage };
