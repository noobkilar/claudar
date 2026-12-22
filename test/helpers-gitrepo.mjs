import './tmp.mjs';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export const fresh = () => mkdtempSync(join(tmpdir(), 'claudar-market-'));

export const manifestOf = (id, extra = {}) => ({ id, apiVersion: 1, name: id, version: '1.0.0', scope: 'global', web: 'web.js', ...extra });

export const addonFiles = (id, extra = {}, prefix = '') => ({ [`${prefix}addon.json`]: JSON.stringify(manifestOf(id, extra)), [`${prefix}web.js`]: 'export default () => ({});\n' });

export function commit(dir, files) {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  const git = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { stdio: 'pipe' });
  git('add', '-A');
  git('commit', '-qm', 'x');
  return dir;
}

export function repo(files) {
  const dir = fresh();
  execFileSync('git', ['init', '-q', dir]);
  return commit(dir, files);
}

// Stands for the network: an https address is answered by a local repository.
export const cloneFrom = (remotes) => async (url, into) => {
  if (!remotes[url]) throw new Error(`unreachable: ${url}`);
  execFileSync('git', ['clone', '-q', '--depth', '1', `file://${remotes[url]}`, into], { stdio: 'pipe' });
};
