import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { dirname, relative } from 'node:path';
import { createLineCache } from './linecache.mjs';

const WRITING_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const MAX_PATCH_CHARS = 60_000;

const writesOf = (line) => (line.type === 'assistant' && Array.isArray(line.message?.content) ? line.message.content.filter((c) => c?.type === 'tool_use' && WRITING_TOOLS.has(c.name)) : []);

// A transcript's writing calls, and its first dated line: all touchedFiles reads.
export const changeLinesOf = createLineCache((line, memo) => {
  const content = writesOf(line);
  const isFirstDated = Boolean(line.timestamp) && !memo.isDated;
  if (isFirstDated) memo.isDated = true;
  return content.length || isFirstDated ? { type: line.type, timestamp: line.timestamp, message: { content } } : undefined;
}, { maxFiles: 200 });

// The files a session wrote, read from its transcript lines, and when it started.
export function touchedFiles(lines) {
  const files = new Set();
  let startedAt = null;
  for (const line of lines) {
    startedAt ??= line.timestamp ?? null;
    for (const c of writesOf(line)) {
      const path = c.input?.file_path ?? c.input?.notebook_path;
      if (path) files.add(path);
    }
  }
  return { files: [...files], startedAt };
}

const execFileP = promisify(execFile);

const git = async (cwd, args) => {
  try {
    return (await execFileP('git', args, { cwd, encoding: 'utf8', maxBuffer: 8 << 20 })).stdout;
  } catch (e) {
    return typeof e.stdout === 'string' ? e.stdout : null;
  }
};

const gitSucceeds = async (cwd, args) => {
  try {
    await execFileP('git', args, { cwd, maxBuffer: 8 << 20 });
    return true;
  } catch {
    return false;
  }
};

function countLines(patch) {
  let added = 0;
  let removed = 0;
  for (const l of patch.split('\n')) {
    if (l.startsWith('+') && !l.startsWith('+++')) added++;
    else if (l.startsWith('-') && !l.startsWith('---')) removed++;
  }
  return { added, removed };
}

// Per repo: each written file against the commit that was HEAD when the session started, so what it
// committed and what it left uncommitted both show. A file outside any repo is skipped.
export async function sessionChanges({ files, startedAt }) {
  const byRoot = new Map();
  for (const file of files) {
    let dir = dirname(file);
    while (dir !== dirname(dir) && !existsSync(dir)) dir = dirname(dir);
    const root = (await git(dir, ['rev-parse', '--show-toplevel']))?.trim();
    if (!root) continue;
    if (!byRoot.has(root)) byRoot.set(root, []);
    byRoot.get(root).push(relative(root, file));
  }
  const repos = [];
  for (const [root, paths] of byRoot) {
    const base = (startedAt && (await git(root, ['rev-list', '-1', `--before=${startedAt}`, 'HEAD']))?.trim()) || 'HEAD';
    const commits = startedAt ? ((await git(root, ['log', '--format=%h %s', `--since=${startedAt}`])) ?? '').split('\n').filter(Boolean) : [];
    const out = [];
    for (const path of paths.sort()) {
      const tracked = await gitSucceeds(root, ['ls-files', '--error-unmatch', '--', path]) || await gitSucceeds(root, ['cat-file', '-e', `${base}:${path}`]);
      let patch = tracked ? await git(root, ['diff', base, '--', path]) ?? '' : existsSync(`${root}/${path}`) ? await git(root, ['diff', '--no-index', '--', '/dev/null', path]) ?? '' : '';
      if (patch.length > MAX_PATCH_CHARS) patch = `${patch.slice(0, MAX_PATCH_CHARS)}\n… (coupé)`;
      out.push({ path, isNew: !tracked, ...countLines(patch), patch });
    }
    repos.push({ root, base: base.slice(0, 9), commits, files: out.filter((f) => f.patch) });
  }
  return repos;
}
