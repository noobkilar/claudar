import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

export function folderNamed(projectsHome, name, worktreesDir = join(projectsHome, '.worktrees'), base = null) {
  if (typeof name !== 'string' || !/^\w[\w.-]*$/.test(name)) return null;
  return [...(base ? [join(base, name)] : []), join(projectsHome, name), join(worktreesDir, name), join(projectsHome, '.worktrees', name)].find((dir) => existsSync(dir)) ?? null;
}

export function repoNameOf(cwd) {
  if (!cwd) return null;
  for (let dir = cwd; dir !== dirname(dir); dir = dirname(dir)) {
    const dotGit = join(dir, '.git');
    if (!existsSync(dotGit)) continue;
    if (statSync(dotGit).isDirectory()) return basename(dir);
    const gitDir = resolve(dir, readFileSync(dotGit, 'utf8').replace(/^gitdir:/, '').trim());
    const [main, inside] = gitDir.split('/.git/');
    return basename(inside?.startsWith('worktrees/') ? main : dir);
  }
  return basename(cwd);
}
