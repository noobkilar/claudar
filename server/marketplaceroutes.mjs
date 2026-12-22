import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { dropAddon, placeAddon, stageAddon, strictClone } from './addoninstall.mjs';
import { ADDON_ID, givenBy, readManifest } from './installed.mjs';
import { pageOnly } from './profile-edit.mjs';

const STALE_MS = 60 * 60_000;
const refused = (message) => ({ status: 400, json: { code: 'refused', message } });

const forgeLink = (source, commit) => {
  const m = /^(?:https:\/\/|ssh:\/\/git@|git@)(github\.com|gitlab\.com)[/:](.+?)(?:\.git)?\/?$/.exec(source);
  return m && commit ? `https://${m[1]}/${m[2]}/tree/${commit}` : null;
};

function dropStale(dir) {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    if (/^\.(staging|checkout)-/.test(name) && Date.now() - statSync(join(dir, name)).mtimeMs > STALE_MS) rmSync(join(dir, name), { recursive: true, force: true });
  }
}

export function marketplaceRoutes({ markets, addonsDir, clone = strictClone, isService, restart, reload, enable }) {
  const pending = new Map();
  // A module imported once stays in the process: a new copy of it runs only after a restart.
  const imported = new Set();
  dropStale(addonsDir);

  const hasServer = (dir) => Boolean(existsSync(dir) && readManifest(dir).manifest?.server);
  const afterChange = async (id, needsRestart) => {
    if (!needsRestart) { await reload(id); return 'none'; }
    imported.add(id);
    if (!await isService()) return 'manual';
    restart();
    return 'restarting';
  };
  const forget = (token) => {
    rmSync(pending.get(token)?.staging ?? '', { recursive: true, force: true });
    pending.delete(token);
  };
  const guarded = (handler) => pageOnly(async (request) => {
    try { return await handler(request); } catch (err) { return refused(String(err.message)); }
  });

  return {
    'GET /marketplace': async ({ url }) => ({ json: { canRestart: await isService(), catalogs: await markets.list({ isForced: url.searchParams.get('refresh') === '1' }) } }),
    'POST /marketplace/catalogs': guarded(async ({ body }) => { await markets.addCatalog(String(body.url ?? '').trim()); return { status: 204 }; }),
    'POST /marketplace/catalogs/remove': guarded(async ({ body }) => { markets.removeCatalog(String(body.url ?? '')); return { status: 204 }; }),
    'POST /marketplace/preview': guarded(async ({ body }) => {
      const catalog = String(body.catalog ?? '');
      const entry = await markets.entryOf(catalog, String(body.id ?? ''));
      if (!entry) return refused('cet addon n’est pas dans ce catalogue');
      if (entry.state === 'other') return refused('cet addon est déjà installé depuis une autre source');
      const staged = await stageAddon({ source: entry.source, path: entry.path, dir: addonsDir, clone, isStrict: true });
      if (staged.manifest.id !== entry.id) {
        rmSync(staged.staging, { recursive: true, force: true });
        return refused(`la source contient « ${staged.manifest.id} », pas « ${entry.id} »`);
      }
      for (const [token, p] of pending) if (p.manifest.id === entry.id) forget(token);
      const token = randomBytes(16).toString('hex');
      pending.set(token, { ...staged, record: { source: entry.source, path: entry.path, commit: staged.commit, tree: staged.tree, catalog } });
      const given = givenBy(staged.staging, staged.manifest);
      const skills = given.skills.map(({ name, description, text }) => ({ name, description, text }));
      const bin = given.bin.map(({ name, text }) => ({ name, text }));
      return { json: { rules: given.rules, skills, bin, token, id: entry.id, source: entry.source, path: entry.path, commit: staged.commit, link: forgeLink(entry.source, staged.commit), manifest: staged.manifest, isUpdate: existsSync(join(addonsDir, entry.id)) } };
    }),
    'POST /marketplace/install': guarded(async ({ body }) => {
      const staged = pending.get(String(body.token ?? ''));
      if (!staged) return refused('cet aperçu a expiré : recommence l’installation');
      pending.delete(String(body.token));
      const { id } = staged.manifest;
      const target = join(addonsDir, id);
      const isUpdate = existsSync(target);
      const needsRestart = (isUpdate && hasServer(target)) || (Boolean(staged.manifest.server) && (isUpdate || imported.has(id)));
      placeAddon({ ...staged, dir: addonsDir });
      if (!isUpdate) enable(id);
      return { json: { restart: await afterChange(id, needsRestart) } };
    }),
    'POST /marketplace/remove': guarded(async ({ body }) => {
      const id = String(body.id ?? '');
      if (!ADDON_ID.test(id) || !existsSync(join(addonsDir, id))) return refused('cet addon n’est pas installé');
      const needsRestart = hasServer(join(addonsDir, id));
      dropAddon(addonsDir, id);
      if (needsRestart) await reload(id);
      return { json: { restart: await afterChange(id, needsRestart) } };
    }),
  };
}
