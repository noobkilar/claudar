import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BUILTIN, OPTIONAL } from './addons.mjs';
import { settingsProblem } from './addonsettings.mjs';

export const addonsDir = () => process.env.CLAUDAR_ADDONS_DIR || join(homedir(), '.local', 'share', 'claudar', 'addons');
export const ADDON_ID = /^[a-z][a-z0-9-]{1,30}$/;
export const isTakenId = (id) => BUILTIN.includes(id) || Object.hasOwn(OPTIONAL, id);

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const isFile = (path) => { try { return statSync(path).isFile(); } catch { return false; } };
const isFolder = (path) => { try { return statSync(path).isDirectory(); } catch { return false; } };
const isTexts = (value) => Array.isArray(value) && value.every((v) => typeof v === 'string');
const hasSymlink = (folder) => readdirSync(folder, { withFileTypes: true }).some((e) => e.isSymbolicLink() || e.isDirectory() && hasSymlink(join(folder, e.name)));

// A file or folder of the addon, symlinks resolved, or null when it leaves the folder.
function inside(dir, relative, isKind = isFile) {
  if (typeof relative !== 'string' || !relative || relative.split('/').includes('..')) return null;
  try {
    const path = realpathSync(join(dir, relative));
    return path.startsWith(`${realpathSync(dir)}${sep}`) && isKind(path) ? path : null;
  } catch {
    return null;
  }
}

// Skill names share one namespace: the addon's id keeps two addons apart, and Claudar's own stay its own.
function skillProblem(manifest, dir, relative) {
  const folder = inside(dir, relative, isFolder);
  if (!folder || !inside(dir, `${relative}/SKILL.md`)) return `skill « ${relative} » is not a folder of the addon holding SKILL.md`;
  if (hasSymlink(folder)) return `skill « ${relative} » holds a symlink`;
  const name = basename(relative);
  if (name !== manifest.id && !name.startsWith(`${manifest.id}-`)) return `skill « ${name} » is not named « ${manifest.id} » or « ${manifest.id}-… »`;
  if (name.startsWith('claudar') || name === 'playwright-cli') return `skill « ${name} » is a name of Claudar's own`;
  return null;
}

// The names on a session's PATH that are Claudar's own: an addon never takes one.
const reservedBin = () => new Set([...(existsSync(join(REPO, 'bin')) ? readdirSync(join(REPO, 'bin')) : []), 'playwright-cli']);
const BIN_NAME = /^[a-z][a-z0-9-]{1,40}$/;

function binProblem({ bin }, dir) {
  if (bin === undefined) return null;
  if (!isTexts(bin)) return 'bin is not a list of paths';
  const reserved = reservedBin();
  const seen = new Set();
  for (const path of bin) {
    const file = inside(dir, path);
    if (!file || lstatSync(join(dir, path)).isSymbolicLink()) return `bin: « ${path} » is not a plain file of the addon`;
    const name = basename(path);
    if (!BIN_NAME.test(name)) return `bin: CLI « ${name} » is not a lowercase name (letters, digits, dashes)`;
    if (reserved.has(name)) return `bin: CLI « ${name} » is a name of Claudar's own`;
    if (seen.has(name)) return `bin: CLI « ${name} » is listed twice`;
    seen.add(name);
  }
  return null;
}

function givenProblem(manifest, dir) {
  const { rules = [], skills = [] } = manifest;
  if (!isTexts(rules)) return 'rules is not a list of paths';
  if (!isTexts(skills)) return 'skills is not a list of paths';
  const lost = rules.find((path) => !inside(dir, path));
  if (lost !== undefined) return `rules: « ${lost} » names no file of the addon`;
  return skills.map((path) => skillProblem(manifest, dir, path)).find(Boolean) ?? binProblem(manifest, dir);
}

const describedBy = (text) => /^---\n(?:.*\n)*?description:[ \t]*(.*)\n/.exec(text)?.[1].replace(/^(["'])(.*)\1$/, '$2') ?? '';

// What an addon gives the sessions, read from a manifest already checked.
export function givenBy(dir, { rules = [], skills = [], bin = [] }) {
  return {
    bin: bin.map((path) => {
      const file = inside(dir, path);
      const buffer = readFileSync(file);
      return { name: basename(path), file, text: buffer.includes(0) ? '(fichier binaire)' : buffer.toString('utf8') };
    }),
    rules: rules.map((path) => ({ path, text: readFileSync(inside(dir, path), 'utf8') })),
    skills: skills.map((path) => {
      const folder = inside(dir, path, isFolder);
      const text = readFileSync(join(folder, 'SKILL.md'), 'utf8');
      return { name: basename(path), dir: folder, description: describedBy(text), text };
    }),
  };
}

const forLayer = (id, { rules, skills, bin }) => ({ id, rules: rules.map((r) => r.text), skills: skills.map((s) => s.dir), bin: bin.map(({ name, file }) => ({ name, file })) });

// A file that vanished since the manifest was read leaves that addon out, not Claudar down.
function givenToLayer(id, dir, manifest) {
  try { return forLayer(id, givenBy(dir, manifest)); } catch (err) { console.error(`addon ${id}`, err); return null; }
}

export function layerAddons({ installed, isOn }) {
  return installed
    .filter((a) => a.manifest && !a.error && isOn(a.id) && (a.manifest.rules?.length || a.manifest.skills?.length || a.manifest.bin?.length))
    .map((a) => givenToLayer(a.id, a.dir, a.manifest))
    .filter(Boolean);
}

function problemOf(manifest, dir) {
  if (!manifest || typeof manifest !== 'object') return 'addon.json is not an object';
  if (!ADDON_ID.test(manifest.id ?? '')) return `bad id « ${manifest.id} »`;
  if (isTakenId(manifest.id)) return `the id « ${manifest.id} » is taken by Claudar`;
  if (manifest.apiVersion !== 1) return `apiVersion ${manifest.apiVersion} is not supported (1 is)`;
  if (typeof manifest.name !== 'string' || !manifest.name) return 'name is missing';
  if (!['session', 'global'].includes(manifest.scope)) return 'scope is « session » or « global »';
  for (const key of ['description', 'version', 'icon']) if (manifest[key] !== undefined && typeof manifest[key] !== 'string') return `${key} is not a text`;
  if (manifest.needs !== undefined && !(Array.isArray(manifest.needs) && manifest.needs.every((n) => typeof n === 'string'))) return 'needs is not a list of texts';
  if (!inside(dir, manifest.web)) return 'web names no file of the addon';
  if (manifest.server !== undefined && !inside(dir, manifest.server)) return 'server names no file of the addon';
  if (manifest.i18n !== undefined && !(typeof manifest.i18n === 'string' && /^web\/.+\.json$/.test(manifest.i18n) && inside(dir, manifest.i18n))) return 'i18n names no .json file under web/';
  const settings = settingsProblem(manifest.settings);
  if (settings) return settings;
  return givenProblem(manifest, dir);
}

export function readManifest(dir) {
  try {
    const manifest = JSON.parse(readFileSync(join(dir, 'addon.json'), 'utf8'));
    const error = problemOf(manifest, dir);
    return error ? { error } : { manifest };
  } catch (err) {
    return { error: `addon.json: ${err.message}` };
  }
}

export const sourcesFile = (dir) => join(dir, '.sources.json');
export function readSources(dir) {
  try { return JSON.parse(readFileSync(sourcesFile(dir), 'utf8')); } catch { return {}; }
}

// An install from before commits were kept wrote the source alone.
export function recordOf(value) {
  if (!value) return null;
  const record = typeof value === 'string' ? { source: value } : value;
  return { source: record.source ?? null, path: record.path ?? '', commit: record.commit ?? null, tree: record.tree ?? null, catalog: record.catalog ?? null };
}

// Claudar listens only once every module is loaded: one that hangs must not hold it.
function within(ms, work) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`no answer from the server module after ${ms} ms`)), ms); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

// What a running addon's `hooks` answer to a lifecycle event of Claudar's own, in addon order.
// One that throws is logged and skipped: it must not break the event for Claudar or the others.
export async function callHooks(entries, name, ...args) {
  const answers = [];
  for (const entry of entries) {
    if (!entry.run || typeof entry.hooks?.[name] !== 'function') continue;
    try { answers.push(await entry.hooks[name](...args)); } catch (err) { console.error(`addon ${entry.id} hook ${name}`, err); }
  }
  return answers;
}

export function stopAddon(entry) {
  entry.run = null;
  try { entry.stop?.(); } catch (err) { console.error(`addon ${entry.id}`, err); }
  Object.assign(entry, { routes: {}, stop: null, hooks: {}, starting: null });
}

// Switching off while `activate` runs voids the run: what it then returns is stopped at once.
export function startAddon(entry) {
  if (!entry.manifest?.server || entry.run) return entry.starting ?? Promise.resolve();
  const run = Symbol(entry.id);
  Object.assign(entry, { run, error: null });
  const work = (async () => {
    try {
      const module = await import(pathToFileURL(inside(entry.dir, entry.manifest.server)).href);
      const made = await module.activate(entry.context());
      if (entry.run !== run) return made?.stop?.();
      Object.assign(entry, { routes: made?.routes ?? {}, stop: made?.stop ?? null, hooks: made?.hooks ?? {} });
    } catch (err) {
      if (entry.run === run) Object.assign(entry, { run: null, error: String(err?.message ?? err) });
    }
  })();
  entry.starting = within(entry.timeoutMs, work).catch((err) => { if (entry.run === run) entry.error = String(err.message); });
  return entry.starting;
}

async function load(dir, id, { isOn, contextFor, timeoutMs }) {
  const folder = join(dir, id);
  const entry = { id, dir: folder, manifest: null, error: null, routes: {}, stop: null, run: null, starting: null, context: () => contextFor(id), timeoutMs };
  const { manifest, error } = readManifest(folder);
  if (error) return Object.assign(entry, { error });
  if (manifest.id !== id) return Object.assign(entry, { error: `the folder « ${id} » holds the addon « ${manifest.id} »` });
  entry.manifest = manifest;
  if (isOn(id)) await startAddon(entry);
  return entry;
}

export async function loadInstalled({ dir = addonsDir(), isOn, contextFor, timeoutMs = 5000 }) {
  if (!existsSync(dir)) return [];
  const sources = readSources(dir);
  const ids = readdirSync(dir).filter((name) => !name.startsWith('.') && existsSync(join(dir, name, 'addon.json')));
  const all = [];
  for (const id of ids.sort()) all.push(Object.assign(await load(dir, id, { isOn, contextFor, timeoutMs }), { source: recordOf(sources[id])?.source ?? null }));
  return all;
}

// One addon installed or updated while Claudar runs.
export async function loadOne({ dir = addonsDir(), id, isOn, contextFor, timeoutMs = 5000 }) {
  const entry = await load(dir, id, { isOn, contextFor, timeoutMs });
  return Object.assign(entry, { source: recordOf(readSources(dir)[id])?.source ?? null });
}

// The list is read after the load: another addon may have been replaced meanwhile.
export async function replaceAddon({ id, get, set, load }) {
  const isOld = (a) => a.id === id;
  const old = get().find(isOld);
  if (old) stopAddon(old);
  const entry = await load();
  set([...get().filter((a) => !isOld(a)), ...(entry ? [entry] : [])]);
}

export function webFile({ dir, manifest }, relative) {
  if (!manifest || relative !== manifest.web && !relative.startsWith('web/')) return null;
  const path = inside(dir, relative);
  if (!path) return null;
  const isWeb = path === inside(dir, manifest.web) || path.startsWith(`${realpathSync(dir)}${sep}web${sep}`);
  return isWeb ? { path } : null;
}
