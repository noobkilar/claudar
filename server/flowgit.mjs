import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { promisify } from 'node:util';
import { hasUncommittedChanges } from './selfclose.mjs';

const execFileP = promisify(execFile);
const GIT_TIMEOUT_MS = 30_000;

const gitWithin = (timeoutMs) => async (cwd, ...args) => (await execFileP('git', ['-C', cwd, ...args], { timeout: timeoutMs })).stdout.replace(/\n$/, '');

// The common dir is what every worktree of a repository shares.
export async function readCheckout(folder, { timeoutMs = GIT_TIMEOUT_MS } = {}) {
  const git = gitWithin(timeoutMs);
  const commonDir = realpathSync(await git(folder, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
  return { commonDir, prefix: await git(folder, 'rev-parse', '--show-prefix') };
}

export async function isEveryFileTracked(folder, names, { timeoutMs = GIT_TIMEOUT_MS } = {}) {
  try {
    await gitWithin(timeoutMs)(folder, 'ls-files', '--error-unmatch', '--', ...names);
    return true;
  } catch {
    return false;
  }
}

export async function readHead(folder, planFolder, { timeoutMs = GIT_TIMEOUT_MS } = {}) {
  const git = gitWithin(timeoutMs);
  // Relative to its own checkout, so the path holds in any worktree of the repository.
  const prefix = planFolder ? await git(planFolder, 'rev-parse', '--show-prefix') : '';
  const paths = prefix ? [':(top)', `:(top,exclude,literal)${prefix}`] : [];
  const head = await git(folder, 'log', '-1', '--no-show-signature', '--format=%H', '--', ...paths)
    || await git(folder, 'rev-parse', 'HEAD');
  return { head, isClean: !await hasUncommittedChanges(folder, { timeoutMs }) };
}

export const readTip = (folder, { timeoutMs = GIT_TIMEOUT_MS } = {}) => gitWithin(timeoutMs)(folder, 'rev-parse', 'HEAD');

const URL_FORM = /^[a-z+]+:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?\/?$/i;
const SCP_FORM = /^(?:[^@/]+@)?([^/:]+):(.+?)(?:\.git)?\/?$/;
// The port is dropped: an ssh port is not the web host's port.
const REMOTE_FORMS = [URL_FORM, SCP_FORM];

export async function readRemote(folder, { timeoutMs = GIT_TIMEOUT_MS } = {}) {
  let url;
  try {
    url = await gitWithin(timeoutMs)(folder, 'remote', 'get-url', 'origin');
  } catch {
    return null;
  }
  const found = REMOTE_FORMS.map((form) => form.exec(url.trim())).find(Boolean);
  return found ? { host: found[1], project: found[2] } : null;
}

const isOptionLike = (value) => typeof value !== 'string' || !value || value.startsWith('-');

async function worktreeBranches(repoDir, timeoutMs) {
  const listing = await gitWithin(timeoutMs)(repoDir, 'worktree', 'list', '--porcelain');
  const found = new Map();
  for (const block of listing.split('\n\n')) {
    const path = /^worktree (.+)$/m.exec(block)?.[1];
    if (path) found.set(realpathOrSelf(path), /^branch refs\/heads\/(.+)$/m.exec(block)?.[1] ?? null);
  }
  return found;
}

const realpathOrSelf = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

export async function addWorktree({ repoDir, path, branch, from }, { timeoutMs = GIT_TIMEOUT_MS } = {}) {
  if (isOptionLike(branch) || (from !== undefined && isOptionLike(from))) throw new Error('addWorktree: branch and start point must not start with "-"');
  const git = gitWithin(timeoutMs);
  const held = (await worktreeBranches(repoDir, timeoutMs)).get(realpathOrSelf(path));
  if (held === branch) return;
  if (held !== undefined || existsSync(path)) throw new Error(`addWorktree: ${path} is already in use${held ? ` by branch ${held}` : ''}`);
  const hasBranch = await git(repoDir, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`).then(() => true, () => false);
  if (hasBranch) await git(repoDir, 'worktree', 'add', '--', path, branch);
  else if (from === undefined) throw new Error(`addWorktree: branch ${branch} does not exist and no start point was given`);
  else await git(repoDir, 'worktree', 'add', '-b', branch, '--', path, from);
}

const TASK_LINE = /^(\s*[-*] )\[([ xX])\](.*)$/;

// A union merge keeps both sides of a hunk: a task then shows up ticked and unticked, so each is kept once, ticked if any side ticked it.
function mergedTicks(text) {
  const ticked = new Set(text.split('\n').map((line) => TASK_LINE.exec(line)).filter((m) => m && m[2] !== ' ').map((m) => m[3]));
  const seen = new Set();
  return text.split('\n').flatMap((line) => {
    const task = TASK_LINE.exec(line);
    if (!task) return [line];
    if (seen.has(task[3])) return [];
    seen.add(task[3]);
    return [ticked.has(task[3]) ? `${task[1]}[x]${task[3]}` : line];
  }).join('\n');
}

// Quoted for the attributes file (C-style), glob characters escaped for the pattern.
const attributePattern = (relative) => `"${relative.replace(/[\\[\]*?]/g, (c) => `\\\\${c}`).replace(/"/g, '\\"')}"`;

// tickedPaths: trackers that several branches tick at once; they merge by line union and never hold the merge.
export async function mergeBranch({ folder, branch, tickedPaths = [] }, { timeoutMs = GIT_TIMEOUT_MS } = {}) {
  if (isOptionLike(branch)) throw new Error('mergeBranch: branch must not start with "-"');
  const git = gitWithin(timeoutMs);
  const scratch = mkdtempSync(join(tmpdir(), 'claudar-merge-'));
  try {
    const top = await git(folder, 'rev-parse', '--show-toplevel');
    const relatives = tickedPaths.map((path) => relative(realpathOrSelf(top), realpathOrSelf(path)));
    const attributes = join(scratch, 'attributes');
    writeFileSync(attributes, relatives.map((path) => `${attributePattern(path)} merge=union\n`).join(''));
    await git(folder, '-c', `core.attributesFile=${attributes}`, 'merge', '--no-ff', '--no-commit', branch);
    const isMerging = await git(folder, 'rev-parse', '-q', '--verify', 'MERGE_HEAD').then(() => true, () => false);
    if (isMerging) {
      for (const path of relatives) {
        const file = join(top, path);
        if (existsSync(file)) writeFileSync(file, mergedTicks(readFileSync(file, 'utf8')));
      }
      await git(folder, 'add', '--', ...relatives.filter((path) => existsSync(join(top, path))));
      await git(folder, 'commit', '--no-edit', '-q');
    }
    return { isMerged: true };
  } catch (error) {
    const files = (await git(folder, 'diff', '--name-only', '--diff-filter=U').catch(() => '')).split('\n').filter(Boolean);
    await git(folder, 'merge', '--abort').catch(() => {});
    if (await git(folder, 'status', '--porcelain').catch(() => 'unreadable')) throw new Error(`mergeBranch: ${folder} is not clean after the abort`);
    if (!files.length) throw error;
    return { isMerged: false, files };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

export async function isMerged({ folder, branch }, { timeoutMs = GIT_TIMEOUT_MS } = {}) {
  if (isOptionLike(branch)) throw new Error('isMerged: branch must not start with "-"');
  try {
    await gitWithin(timeoutMs)(folder, 'merge-base', '--is-ancestor', branch, 'HEAD');
    return true;
  } catch (error) {
    if (error.code === 1) return false;
    throw error;
  }
}

export const readBranch = (folder, { timeoutMs = GIT_TIMEOUT_MS } = {}) => gitWithin(timeoutMs)(folder, 'symbolic-ref', '--short', 'HEAD');
