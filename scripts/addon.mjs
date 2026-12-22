// claudar addon list | add <git url|folder> | remove <id> | update <id> | on|off <id>
// Exit 0 done, 2 refused.
import { existsSync, rmSync, statSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { BUILTIN, OPTIONAL, createCatalog } from '../server/addons.mjs';
import { ADDON_ID, addonsDir, givenBy, loadInstalled, readManifest, readSources } from '../server/installed.mjs';
import { dropAddon, placeAddon, promptingClone, recordOf, stageAddon } from '../server/addoninstall.mjs';
import { defaultStateDir, loadState, saveState } from '../server/state.mjs';

const refused = (message) => ({ isDone: false, message });
const done = (message) => ({ isDone: true, message });
const isFolder = (path) => { try { return statSync(path).isDirectory(); } catch { return false; } };
const installedFolder = (dir, id) => (ADDON_ID.test(id) && existsSync(join(dir, id)) ? join(dir, id) : null);

// Asks before putting anything in place.
async function install({ source, path = '', dir, confirm, expected = null }) {
  let staged;
  try {
    staged = await stageAddon({ source, path, dir, clone: promptingClone });
  } catch (err) {
    return refused(err.message);
  }
  const { staging, manifest, commit, tree } = staged;
  try {
    if (expected && manifest.id !== expected) return refused(`la source contient « ${manifest.id} », pas « ${expected} »`);
    if (!expected && existsSync(join(dir, manifest.id))) return refused(`« ${manifest.id} » est déjà installé : claudar addon update ${manifest.id}`);
    if (!await confirm({ manifest, source, given: givenBy(staging, manifest) })) return refused('rien n’a été installé');
    placeAddon({ staging, manifest, dir, record: { source, path, commit, tree, catalog: null } });
    return { ...done(`« ${manifest.id} » ${manifest.version ?? ''} installé`.replace('  ', ' ')), id: manifest.id };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

export const addAddon = ({ source, dir = addonsDir(), confirm }) => install({ source: isFolder(source) ? resolve(source) : source, dir, confirm });

export async function updateAddon({ id, dir = addonsDir(), confirm }) {
  const record = installedFolder(dir, id) && recordOf(readSources(dir)[id]);
  if (!record) return refused(`« ${id} » n’est pas installé, ou sa source est inconnue`);
  return install({ source: record.source, path: record.path, dir, confirm, expected: id });
}

export function removeAddon({ id, dir = addonsDir() }) {
  if (!installedFolder(dir, id)) return refused(`« ${id} » n’est pas installé`);
  dropAddon(dir, id);
  return done(`« ${id} » retiré (ses données restent dans ${join(defaultStateDir(), 'addons', id)})`);
}

const port = () => process.env.CLAUDAR_PORT || '3020';

// The running server's answer, or null when none listens.
async function ask(path, body) {
  let secret;
  try { secret = readFileSync(join(defaultStateDir(), 'secret'), 'utf8').trim(); } catch { return null; }
  const origin = `http://127.0.0.1:${port()}`;
  try {
    const res = await fetch(`${origin}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'x-claudar-secret': secret, origin, 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    return { status: res.status, data: res.status === 204 ? null : await res.json().catch(() => null) };
  } catch {
    return null;
  }
}

async function offlineCatalog() {
  const installed = await loadInstalled({ isOn: () => false, contextFor: () => ({}) });
  const state = loadState();
  // Written at once: creating the secret would otherwise make the server take this for an older install.
  saveState(defaultStateDir(), state);
  return createCatalog({ state, save: (s) => saveState(defaultStateDir(), s), installed: () => installed });
}

function restart() {
  try {
    execFileSync('systemctl', ['--user', 'is-active', '--quiet', 'claudar.service']);
    execFileSync('systemctl', ['--user', 'restart', 'claudar.service']);
    return 'Claudar redémarré.';
  } catch {
    return 'Relance claudar serve pour l’appliquer.';
  }
}

async function switchAddon(id, isOn) {
  const answer = await ask('/addons/switch', { id, isOn });
  if (!answer) {
    const result = (await offlineCatalog()).switch(id, isOn);
    if (result !== 'ok') return refused(result === 'builtin' ? `« ${id} » est intégré : il reste activé` : `addon inconnu : ${id}`);
    return done(`« ${id} » ${isOn ? 'activé' : 'désactivé'}`);
  }
  if (answer.status !== 204) return refused(answer.data?.message ?? `addon inconnu : ${id}`);
  return done(`« ${id} » ${isOn ? 'activé' : 'désactivé'}`);
}

async function list() {
  const answer = await ask('/addons/catalog');
  const { addons } = answer?.data?.addons ? answer.data : (await offlineCatalog()).list();
  for (const a of addons) {
    const note = a.origin === 'installed' ? `  ${a.version ?? ''} ${a.source ?? ''}${a.error ? `  en erreur : ${a.error}` : ''}` : '';
    process.stdout.write(`${a.id.padEnd(16)} ${a.origin.padEnd(10)} ${a.isOn ? 'on' : 'off'}${note.trimEnd()}\n`);
  }
}

async function confirmInTerminal({ manifest, source, given }) {
  for (const { path, text } of given.rules) process.stdout.write(`\n--- rule ${path}\n${text.trimEnd()}\n`);
  for (const { name, text } of given.skills) process.stdout.write(`\n--- skill ${name}\n${text.trimEnd()}\n`);
  process.stdout.write(`\n${JSON.stringify(manifest, null, 2)}\n\nSource : ${source}\nCe code tourne avec tes droits et peut écrire dans tes sessions.\n`);
  const reader = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await reader.question('Installer ? [o/N] ');
  reader.close();
  return /^(o|oui|y|yes)$/i.test(answer.trim());
}

const USAGE = `usage: claudar addon list | add <git url|folder> | remove <id> | update <id> | on|off <id>
built-in: ${BUILTIN.join(', ')}
optional: ${Object.keys(OPTIONAL).join(', ')}`;

async function main([command, target]) {
  const fail = (message) => { process.stderr.write(`${message}\n`); process.exitCode = 2; };
  const report = (result, after = () => '') => (result.isDone ? process.stdout.write(`${result.message}${after(result)}\n`) : fail(result.message));
  if (command === 'list') return list();
  if (!target) return fail(USAGE);
  if (command === 'on' || command === 'off') {
    // A server module starts and stops for good with the process only.
    const hasServer = Boolean(installedFolder(addonsDir(), target) && readManifest(join(addonsDir(), target)).manifest?.server);
    return report(await switchAddon(target, command === 'on'), () => (hasServer ? `. ${restart()}` : ''));
  }
  if (command === 'remove') return report(removeAddon({ id: target }), () => `. ${restart()}`);
  if (command !== 'add' && command !== 'update') return fail(USAGE);
  if (!process.stdin.isTTY || !process.stdout.isTTY) return fail(`claudar addon ${command} needs a terminal: it asks before running someone’s code`);
  if (command === 'update') return report(await updateAddon({ id: target, confirm: confirmInTerminal }), () => `. ${restart()}`);
  const added = await addAddon({ source: target, confirm: confirmInTerminal });
  // Removed earlier while switched off, it would otherwise come back off.
  if (added.isDone) await switchAddon(added.id, true);
  return report(added, () => `. ${restart()}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
