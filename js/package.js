// Rules packages: reading, checking and compiling them.
//
// A package is a folder: package.toml (its manifest), params.toml (its numbers, used as $name in
// every other file), GlassBox rules (.gbx) and bastion scripts (.bst), and catalogues (.toml).
// A game loads several together: a setting package (srd52-lite: hirelings, creatures, items) and
// a bastion package that requires it (openbastion: the original rules). A group may replace
// either with their own (RULES-FORMAT.md); the game checks an imported package against the JSON
// Schema (rules/schema/package.schema.json), GlassBox's parser and the script compiler, and
// reports every problem with its file and line.
import { parseToml, TomlError } from './glassbox/toml.js';
import { substitute } from './glassbox/params.js';
import { Rules, compile as compileGlassBox, GlassBoxError } from './glassbox/glassbox.js';
import { compileScript, checkScript, BLOCKS, ScriptError } from './script.js';
import { validate } from './schema.js';

export class RulesError extends Error {
  constructor(errors) {
    super(errors.length === 1 ? errors[0] : `${errors.length} problems in the rules:\n${errors.slice(0, 12).join('\n')}${errors.length > 12 ? '\n…' : ''}`);
    this.errors = errors;
  }
}

export const SHIPPED = ['srd52-lite', 'openbastion'];

/** Reads a package folder with `read(path)` (a fetch or a file read) into { dir, files }. */
export async function readPackage(read, dir) {
  const files = {};
  files['package.toml'] = await read(`${dir}/package.toml`);
  const { value } = parseToml(files['package.toml'].replace(/\$[A-Za-z0-9_]+/g, '0'), `${dir}/package.toml`);
  const names = [value.params, ...(value.scripts || []), ...(value.standalone || []), ...(value.catalogues || [])].filter(Boolean);
  for (const n of names) files[n] = await read(`${dir}/${n}`);
  return { dir, files };
}

const hashText = (s, h = 0x811c9dc5) => {
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
};
/** A short hash of a package set's files, so saves and rooms know which rules they ran. */
export function rulesHash(pkgs) {
  let h = 0x811c9dc5;
  for (const p of [...pkgs].sort((a, b) => a.id.localeCompare(b.id))) {
    for (const name of Object.keys(p.files).sort()) h = hashText(`${p.id}/${name}\n${p.files[name]}\n`, h);
  }
  return h.toString(16).padStart(8, '0');
}

function paramsOf(files, file, errors) {
  if (!file) return {};
  const text = files[file];
  if (text === undefined) { errors.push(`${file}: missing (package.toml names it)`); return {}; }
  try {
    const { value } = parseToml(text, file);
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (typeof v === 'object') errors.push(`${file}: ${k}: a parameter is a number, a string or true/false`);
      else out[k] = typeof v === 'string' ? v : String(v);
    }
    return out;
  } catch (e) {
    errors.push(e.message);
    return {};
  }
}

const schemaErrors = (schema, def, value, file, lines) => validate({ ...schema, $ref: `#/$defs/${def}` }, value, schema).map((e) => {
  // The line a key was set on, when the TOML reader knows it.
  const key = e.path.replace(/\[(\d+)\]/g, '.$1');
  let line = 0;
  for (let k = key; k && !line; k = k.includes('.') ? k.slice(0, k.lastIndexOf('.')) : '') line = lines?.get(k) || 0;
  return `${file}${line ? `:${line}` : ''}: ${e.path === '(top)' ? '' : `${e.path}: `}${e.message}`;
});

/**
 * Loads packages ([{ dir?, files, origin }]) as one rule set: parses and checks every manifest,
 * catalogue and parameter file, and resolves what each requires. Throws a RulesError listing
 * every problem. The result is compiled for a game's settings by `compileRules`.
 */
export function loadPackages(list, schema) {
  const errors = [];
  const pkgs = [];
  for (const p of list) {
    const files = p.files || {};
    const where = (f) => `${p.dir || p.id || 'package'}/${f}`;
    if (files['package.toml'] === undefined) { errors.push(`${p.dir || 'a package'}: no package.toml`); continue; }
    let pre;
    try {
      pre = parseToml(files['package.toml'].replace(/\$[A-Za-z0-9_]+/g, '0'), where('package.toml')).value;
    } catch (e) { errors.push(e.message); continue; }
    const params = paramsOf(files, pre.params, errors);
    pkgs.push({ id: pre.id, dir: p.dir || pre.id, origin: p.origin || 'imported', files, params, pre, where });
  }
  if (errors.length) throw new RulesError(errors);
  // Later packages of the same id replace earlier ones (an imported package replaces a shipped one).
  const byId = new Map();
  for (const p of pkgs) byId.set(p.id, p);
  const chosen = [...byId.values()];
  // Parameters: one name space for the whole set.
  const defaults = {};
  const owner = {};
  for (const p of chosen) {
    for (const [k, v] of Object.entries(p.params)) {
      if (k in defaults) errors.push(`${p.where(p.pre.params)}: parameter ${k} is also declared by ${owner[k]}`);
      defaults[k] = v;
      owner[k] = p.id;
    }
  }
  // Requirements, setting packages first.
  const order = [];
  const visiting = new Set();
  const visit = (p, from) => {
    if (order.includes(p)) return;
    if (visiting.has(p.id)) { errors.push(`${p.id}: requires itself (through ${from})`); return; }
    visiting.add(p.id);
    for (const r of p.pre.requires || []) {
      const q = byId.get(r);
      if (!q) errors.push(`${p.where('package.toml')}: requires the package ${r}, which is not loaded`);
      else visit(q, p.id);
    }
    visiting.delete(p.id);
    order.push(p);
  };
  for (const p of chosen) visit(p, p.id);
  // Check every file once with the default parameters.
  for (const p of order) {
    let man;
    try {
      const text = substitute(defaults, p.where('package.toml'), p.files['package.toml']);
      const parsed = parseToml(text, p.where('package.toml'));
      man = parsed.value;
      if (schema) errors.push(...schemaErrors(schema, 'manifest', man, p.where('package.toml'), parsed.lines));
    } catch (e) { errors.push(e.message); continue; }
    p.man = man;
    for (const f of [...(man.scripts || []), ...(man.standalone || []), ...(man.catalogues || [])]) {
      if (p.files[f] === undefined) errors.push(`${p.where(f)}: missing (package.toml names it)`);
    }
    p.cat = {};
    for (const f of man.catalogues || []) {
      if (p.files[f] === undefined) continue;
      try {
        const parsed = parseToml(substitute(defaults, p.where(f), p.files[f]), p.where(f));
        if (schema) errors.push(...schemaErrors(schema, 'catalogue', parsed.value, p.where(f), parsed.lines));
        for (const [k, v] of Object.entries(parsed.value)) (p.cat[k] ||= []).push(...(Array.isArray(v) ? v : []));
      } catch (e) { errors.push(e.message); }
    }
  }
  if (errors.length) throw new RulesError(errors);
  const set = { packages: order, defaults, hash: rulesHash(order.map((p) => ({ id: p.id, files: p.files }))) };
  // Compile once with the defaults, so an imported package's .gbx and .bst errors show at once.
  compileRules(set, {}, { schema });
  return set;
}

const lower = (ns) => ns.toLowerCase();

/** The effective parameters for a game's settings: defaults, then the preset, then switches, then overrides. */
export function effectiveParams(set, settings = {}) {
  const out = { ...set.defaults };
  const bastion = set.packages.find((p) => p.man.kind === 'bastion') || set.packages[set.packages.length - 1];
  const preset = (bastion.man.preset || []).find((x) => x.id === settings.preset);
  const toggles = togglesOf(set, settings);
  const put = (k, v, why) => {
    if (!(k in set.defaults)) throw new RulesError([`${why}: there is no parameter ${k}`]);
    out[k] = typeof v === 'string' ? v : String(v);
  };
  if (preset) for (const [k, v] of Object.entries(preset.params || {})) put(k, v, `preset ${preset.id}`);
  for (const p of set.packages) {
    for (const t of p.man.toggle || []) {
      const side = toggles[t.id] ? t.on : t.off;
      for (const [k, v] of Object.entries(side || {})) put(k, v, `switch ${t.id}`);
    }
  }
  for (const [k, v] of Object.entries(settings.params || {})) put(k, v, 'settings');
  return out;
}

/** Every switch's state: its default, then the preset's, then the game's own choice. */
export function togglesOf(set, settings = {}) {
  const out = {};
  for (const p of set.packages) for (const t of p.man.toggle || []) out[t.id] = t.default;
  const bastion = set.packages.find((p) => p.man.kind === 'bastion');
  const preset = (bastion?.man.preset || []).find((x) => x.id === settings.preset);
  Object.assign(out, preset?.toggles || {});
  for (const [k, v] of Object.entries(settings.toggles || {})) if (k in out) out[k] = !!v;
  return out;
}

/**
 * Compiles a loaded set for a game's settings ({ preset, toggles, params }): the GlassBox rules,
 * the scripts, the catalogue and the engine's numbers. `standalone: false` leaves out the built-in
 * surroundings (a world host brings its own). Throws a RulesError.
 */
export function compileRules(set, settings = {}, { standalone = true } = {}) {
  const errors = [];
  const params = effectiveParams(set, settings);
  const toggles = togglesOf(set, settings);
  const gb = new Rules();
  const cat = { resources: {}, maps: {}, units: {}, lands: [], facilities: {}, defenders: {}, creatures: {}, items: {}, tables: [], presets: [], toggles: [] };
  let engine = {};
  const seenIds = {};
  const claim = (kind, id, where) => {
    const k = `${kind}:${id}`;
    if (seenIds[k]) errors.push(`${where}: ${kind} ${id} is also defined in ${seenIds[k]}`);
    seenIds[k] = where;
  };
  const mans = [];
  for (const p of set.packages) {
    let man;
    try { man = parseToml(substitute(params, p.where('package.toml'), p.files['package.toml']), p.where('package.toml')).value; } catch (e) { errors.push(e.message); continue; }
    mans.push([p, man]);
    const ns = man.namespace || p.id;
    for (const r of man.resource || []) {
      claim('resource', r.id, p.id);
      try { gb.declareResource(r.id, r.scope, { reach: r.reach ?? 6, private: !!r.private }); } catch (e) { errors.push(`${p.where('package.toml')}: ${e.message}`); }
      cat.resources[r.id] = { ...r, package: p.id };
    }
    for (const m of man.map || []) {
      claim('map', m.id, p.id);
      gb.maps.push({ id: m.id, decay: m.decay ?? 0, diffuse: m.diffuse ?? 0, min: m.min ?? 0, max: m.max ?? Infinity });
      cat.maps[m.id] = { ...m, package: p.id };
    }
    for (const u of man.unit || []) { gb.declareUnit(u.id, u.name || u.id); cat.units[u.id] = u; }
    if (man.kind === 'bastion') {
      engine = { ...man.engine };
      cat.tables = man.table || [];
      cat.presets = man.preset || [];
    }
    cat.toggles.push(...(man.toggle || []));
    // Catalogues, with the parameters filled in.
    for (const f of man.catalogues || []) {
      let value;
      try { value = parseToml(substitute(params, p.where(f), p.files[f]), p.where(f)).value; } catch (e) { errors.push(e.message); continue; }
      for (const l of value.land || []) {
        claim('land', l.id, p.id);
        const unit = `${ns}.land.${l.id}`;
        gb.declareUnit(unit, l.name || l.id);
        cat.lands.push({ ...l, unit });
      }
      for (const fac of value.facility || []) {
        claim('facility', fac.id, p.id);
        const unit = `${ns}.${fac.id}`;
        gb.declareUnit(unit, fac.name);
        const orders = {};
        for (const o of fac.order || []) {
          if (orders[o.id]) errors.push(`${p.where(f)}: facility ${fac.id} has two orders ${o.id}`);
          orders[o.id] = { ...o, unit: `${unit}.${o.id}` };
          gb.declareUnit(orders[o.id].unit, `${fac.name}: ${o.name}`);
        }
        cat.facilities[fac.id] = { ...fac, unit, orders, package: p.id, area: undefined };
      }
      for (const d of value.defender || []) {
        claim('defender', d.id, p.id);
        const unit = `${ns}.defender.${d.id}`;
        gb.declareUnit(unit, d.name || d.id);
        cat.defenders[d.id] = { ...d, unit };
      }
      for (const c of value.creature || []) {
        const id = `${lower(ns)}.${c.id}`;
        claim('creature', id, p.id);
        cat.creatures[id] = { ...c, id, package: p.id };
      }
      for (const it of value.item || []) {
        const id = `${lower(ns)}.${it.id}`;
        claim('item', id, p.id);
        cat.items[id] = { ...it, id, package: p.id };
      }
    }
  }
  // Cross-references in the catalogue.
  for (const fac of Object.values(cat.facilities)) {
    for (const r of fac.requires || []) if (!cat.facilities[r]) errors.push(`facility ${fac.id}: requires ${r}, which no package defines`);
    for (const k of Object.keys({ ...fac.build, ...fac.enlarge })) if (k !== 'days' && !cat.resources[k]) errors.push(`facility ${fac.id}: its cost names ${k}, which is not a declared resource`);
    if (fac.needs && !cat.maps[fac.needs]) errors.push(`facility ${fac.id}: needs ${fac.needs}, which is not a declared map`);
  }
  for (const d of Object.values(cat.defenders)) {
    if (!cat.creatures[d.creature]) errors.push(`defender ${d.id}: there is no creature ${d.creature} (from a setting package such as srd52-lite)`);
    for (const r of d.requires || []) if (!cat.facilities[r]) errors.push(`defender ${d.id}: requires ${r}, which no package defines`);
  }
  // Scripts: GlassBox blocks compile into `gb`; bastion blocks into `script`.
  const script = { events: [], decisions: [], attacks: [], outcomes: [], rumours: [] };
  const known = {
    tables: new Set(cat.tables.map((t) => t.id)),
    creatures: new Set(Object.keys(cat.creatures)),
    facilities: new Set(Object.keys(cat.facilities)),
    defenders: new Set(Object.keys(cat.defenders)),
    toggles: new Set(cat.toggles.map((t) => t.id)),
    declareMap: (m) => gb.declareMap(m),
  };
  const warnings = [];
  for (const [p, man] of mans) {
    const files = [...(man.scripts || []), ...(standalone ? man.standalone || [] : [])];
    for (const f of files) {
      const file = p.where(f);
      try {
        const { warnings: w, rest } = compileGlassBox(gb, file, substitute(params, file, p.files[f]), BLOCKS);
        warnings.push(...w);
        const s = compileScript(file, rest, known);
        for (const k of Object.keys(script)) script[k].push(...s[k]);
      } catch (e) {
        if (e instanceof GlassBoxError || e instanceof ScriptError || e instanceof TomlError) errors.push(e.message);
        else errors.push(`${file}: ${e.message}`);
      }
    }
  }
  errors.push(...checkScript(script));
  // Every unit kind the engine places needs at least a declaration; a facility with an order but
  // no rule for it would do nothing, which is worth saying.
  const ruled = new Set(gb.unitRules.flatMap((r) => r.units));
  for (const fac of Object.values(cat.facilities)) {
    for (const o of Object.values(fac.orders)) if (!ruled.has(gb.unit(o.unit))) errors.push(`facility ${fac.id}: order ${o.id} has no GlassBox rule (appliesTo ${o.unit})`);
  }
  if (errors.length) throw new RulesError(errors);
  for (const t of cat.tables) t.weight = Number(t.weight);
  const attribution = set.packages.map((p) => p.man.attribution).filter(Boolean);
  return { gb, script, cat, engine, params, toggles, warnings, attribution, hash: set.hash, packages: set.packages.map((p) => ({ id: p.id, version: p.man.version, name: p.man.name, name_it: p.man.name_it, original: !!p.man.original, origin: p.origin, license: p.man.license, kind: p.man.kind })) };
}

/** Reads the shipped packages with `read(path)` (relative to the game's folder). */
export async function readShipped(read, base = 'rules') {
  const out = [];
  for (const id of SHIPPED) out.push({ ...(await readPackage(read, `${base}/${id}`)), origin: 'shipped' });
  return out;
}
