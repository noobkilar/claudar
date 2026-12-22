import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { isSafePath, recordOf, revisionOf, strictClone } from './addoninstall.mjs';
import { ADDON_ID, isTakenId, readSources } from './installed.mjs';

export const DEFAULT_CATALOG = 'https://github.com/noobkilar/claudar-addons.git';
export const OFFICIAL_NAME = 'Claudar Official';
const CLAIMS_OFFICIAL = /claudar[\s_-]*official/i;
const FRESH_MS = 10 * 60_000;
const MAX_ADDONS = 200;

export const isWebSource = (url) => typeof url === 'string' && (/^(https|ssh):\/\/[^\s-]\S*$/.test(url) || /^\w[\w.-]*@\w[\w.-]*:\S+$/.test(url));

const textOf = (value, fallback) => (typeof value === 'string' && value ? value.slice(0, 300) : fallback);

function entryProblem(e, seen) {
  if (!ADDON_ID.test(e?.id ?? '')) return 'bad id';
  if (isTakenId(e.id)) return 'the id is taken by Claudar';
  if (seen.has(e.id)) return 'listed twice';
  if ((e.path === undefined) === (e.source === undefined)) return 'needs either « path » or « source »';
  if (e.path !== undefined && !isSafePath(e.path)) return 'path leaves the repository';
  if (e.source !== undefined && !isWebSource(e.source)) return 'source is not an https or ssh git address';
  return null;
}

const namesOf = (list) => (Array.isArray(list) ? list.filter((x) => typeof x === 'string').map((x) => x.split('/').pop()) : []);

// What an addon of this repository declares, read from its manifest without installing it.
function factsOf(dir) {
  try {
    if (lstatSync(dir).isSymbolicLink()) return null;
    const file = join(dir, 'addon.json');
    if (lstatSync(file).isSymbolicLink()) return null;
    const m = JSON.parse(readFileSync(file, 'utf8'));
    return {
      version: textOf(m.version, null),
      icon: textOf(m.icon, null),
      needs: Array.isArray(m.needs) ? m.needs.filter((n) => typeof n === 'string').slice(0, 10) : [],
      gives: { rules: namesOf(m.rules), skills: namesOf(m.skills), bin: namesOf(m.bin) },
      hasWeb: Boolean(m.web),
      hasSettings: Array.isArray(m.settings) && m.settings.length > 0,
    };
  } catch { return null; }
}

function readCatalog(checkout, url) {
  const file = join(checkout, 'marketplace.json');
  let listed;
  try {
    if (lstatSync(file).isSymbolicLink()) throw new Error('symlink refused');
    listed = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) { throw new Error(`marketplace.json: ${err.message}`); }
  if (!Array.isArray(listed?.addons)) throw new Error('marketplace.json: « addons » is not a list');
  const seen = new Set();
  const addons = [];
  const skipped = [];
  for (const e of listed.addons.slice(0, MAX_ADDONS)) {
    const problem = entryProblem(e, seen);
    if (problem) { skipped.push(`${textOf(e?.id, '?')}: ${problem}`); continue; }
    seen.add(e.id);
    const path = (e.path ?? '').split('/').filter((p) => p && p !== '.').join('/');
    addons.push({ id: e.id, name: textOf(e.name, e.id), description: textOf(e.description, null), scope: ['session', 'global'].includes(e.scope) ? e.scope : null, source: e.source ?? url, path, facts: e.source === undefined ? factsOf(join(checkout, path)) : null });
  }
  const named = textOf(listed.name, url);
  return { name: url === DEFAULT_CATALOG ? OFFICIAL_NAME : CLAIMS_OFFICIAL.test(named) ? url : named, addons, skipped };
}

// The catalogs are git repositories kept under the state folder, asked again after ten minutes.
export function createMarketplaces({ stateDir, addonsDir, state, save, clone = strictClone, now = Date.now }) {
  const root = join(stateDir, 'marketplaces');
  const fetched = new Map();
  const running = new Map();
  const urls = () => [DEFAULT_CATALOG, ...(state.marketplaces ?? []).filter((u) => u !== DEFAULT_CATALOG)];

  async function pull(url) {
    const checkout = join(root, createHash('sha256').update(url).digest('hex').slice(0, 16));
    mkdirSync(root, { recursive: true, mode: 0o700 });
    const next = mkdtempSync(join(root, '.next-'));
    try {
      await clone(url, next);
      rmSync(checkout, { recursive: true, force: true });
      renameSync(next, checkout);
      return { at: now(), checkout, error: null };
    } catch (err) {
      rmSync(next, { recursive: true, force: true });
      return { at: now(), checkout: existsSync(checkout) ? checkout : null, error: String(err.message) };
    }
  }

  function fetch(url, isForced) {
    const known = fetched.get(url);
    if (known && !isForced && now() - known.at < FRESH_MS) return Promise.resolve(known);
    if (!running.has(url)) running.set(url, pull(url).then((r) => { fetched.set(url, r); running.delete(url); return r; }));
    return running.get(url);
  }

  async function stateOf(entry, isForced) {
    const record = recordOf(readSources(addonsDir)[entry.id]);
    if (!existsSync(join(addonsDir, entry.id))) return { state: 'available', installedFrom: null };
    if (record?.source !== entry.source || record.path !== entry.path) return { state: 'other', installedFrom: record?.source ?? null };
    if (!record.tree) return { state: 'reinstall', installedFrom: record.source };
    const { checkout } = await fetch(entry.source, isForced);
    const { tree } = checkout ? revisionOf(checkout, entry.path) : {};
    return { state: tree && tree !== record.tree ? 'update' : 'installed', installedFrom: record.source };
  }

  async function catalogOf(url, isForced) {
    const base = { url, isDefault: url === DEFAULT_CATALOG, isOfficial: url === DEFAULT_CATALOG, name: url === DEFAULT_CATALOG ? OFFICIAL_NAME : url, addons: [], skipped: [], error: null };
    const { checkout, error } = await fetch(url, isForced);
    if (!checkout) return { ...base, error };
    try {
      const catalog = readCatalog(checkout, url);
      const addons = await Promise.all(catalog.addons.map(async (a) => {
        const found = await stateOf(a, isForced);
        return { ...a, ...found, wasUsed: found.state === 'available' && state.addonSwitches?.[a.id] === true };
      }));
      return { ...base, ...catalog, addons, error };
    } catch (err) {
      return { ...base, error: String(err.message) };
    }
  }

  return {
    list: ({ isForced = false } = {}) => Promise.all(urls().map((url) => catalogOf(url, isForced))),
    async entryOf(url, id) {
      return urls().includes(url) ? (await catalogOf(url, false)).addons.find((a) => a.id === id) ?? null : null;
    },
    async addCatalog(url) {
      if (!isWebSource(url)) throw new Error('adresse refusée : une adresse git en https ou ssh est attendue');
      if (urls().includes(url)) throw new Error('ce catalogue est déjà là');
      const { checkout, error } = await fetch(url, true);
      if (error) throw new Error(error);
      readCatalog(checkout, url);
      state.marketplaces = [...(state.marketplaces ?? []), url];
      save(state);
    },
    removeCatalog(url) {
      state.marketplaces = (state.marketplaces ?? []).filter((u) => u !== url);
      save(state);
    },
  };
}
