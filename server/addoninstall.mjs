import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import { basename, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { readManifest, readSources, recordOf, sourcesFile } from './installed.mjs';

export { recordOf };

const GIT_TIMEOUT_MS = 60_000;
const run = promisify(execFile);
const isFolder = (path) => { try { return statSync(path).isDirectory(); } catch { return false; } };
const cloneArgs = (url, into) => ['clone', '--quiet', '--depth', '1', '--', url, into];
const unclonable = (url, err) => new Error(`ni un dossier ni un dépôt git clonable : ${url}\n${String(err.stderr ?? err.message).trim()}`);

// The terminal's: git may ask for a password.
export function promptingClone(url, into) {
  try { execFileSync('git', cloneArgs(url, into), { stdio: ['inherit', 'ignore', 'pipe'] }); } catch (err) { throw unclonable(url, err); }
}

// The page's: no transport that runs a command, nothing that waits for an answer.
export async function strictClone(url, into) {
  const env = { ...process.env, GIT_ALLOW_PROTOCOL: 'https:ssh', GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: 'ssh -oBatchMode=yes' };
  try { await run('git', cloneArgs(url, into), { env, timeout: GIT_TIMEOUT_MS }); } catch (err) { throw unclonable(url, err); }
}

export const isSafePath = (path) => typeof path === 'string' && !path.startsWith('/') && !path.split('/').includes('..');

export function revisionOf(checkout, path = '') {
  const parse = (what) => execFileSync('git', ['-C', checkout, 'rev-parse', '--verify', '--quiet', what], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  try {
    return { commit: parse('HEAD'), tree: parse(path ? `HEAD:${path}` : 'HEAD^{tree}') };
  } catch {
    return { commit: null, tree: null };
  }
}

function refuseSymlinks(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) throw new Error(`symlink refused: ${entry.name}`);
    if (entry.isDirectory()) refuseSymlinks(join(folder, entry.name));
  }
}

function folderAt(checkout, path) {
  let folder = checkout;
  for (const part of path.split('/').filter((p) => p && p !== '.')) {
    folder = join(folder, part);
    if (!existsSync(folder) || !lstatSync(folder).isDirectory()) throw new Error(`no folder at the path « ${path} »`);
  }
  return folder;
}

// Fetches into a hidden folder of the addons dir and checks; nothing is installed yet.
export async function stageAddon({ source, path = '', dir, clone, isStrict = false }) {
  if (!isSafePath(path)) throw new Error(`path refused: « ${path} »`);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const checkout = mkdtempSync(join(dir, '.checkout-'));
  const staging = mkdtempSync(join(dir, '.staging-'));
  const skipGit = (from) => basename(from) !== '.git';
  try {
    let revision = { commit: null, tree: null };
    if (!isStrict && isFolder(source)) cpSync(folderAt(resolve(source), path), staging, { recursive: true, filter: skipGit });
    else {
      await clone(source, checkout);
      revision = revisionOf(checkout, path);
      cpSync(folderAt(checkout, path), staging, { recursive: true, filter: skipGit, verbatimSymlinks: true });
    }
    if (isStrict) refuseSymlinks(staging);
    const { manifest, error } = readManifest(staging);
    if (error) throw new Error(error);
    return { staging, manifest, ...revision };
  } catch (err) {
    rmSync(staging, { recursive: true, force: true });
    throw err;
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
}

export function keepRecord(dir, id, record) {
  const sources = readSources(dir);
  if (record) sources[id] = record; else delete sources[id];
  writeFileSync(sourcesFile(dir), `${JSON.stringify(sources, null, 2)}\n`);
}

export function placeAddon({ staging, manifest, dir, record }) {
  const target = join(dir, manifest.id);
  rmSync(target, { recursive: true, force: true });
  renameSync(staging, target);
  keepRecord(dir, manifest.id, record);
}

export function dropAddon(dir, id) {
  rmSync(join(dir, id), { recursive: true, force: true });
  keepRecord(dir, id, null);
}
