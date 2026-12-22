import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addAddon, removeAddon, updateAddon } from '../scripts/addon.mjs';
import { readManifest } from '../server/installed.mjs';
import { loadState } from '../server/state.mjs';

const CLI = fileURLToPath(new URL('../scripts/addon.mjs', import.meta.url));
const HELLO = fileURLToPath(new URL('./fixtures/hello', import.meta.url));
const fresh = () => mkdtempSync(join(tmpdir(), 'claudar-addon-'));

function source(id, version = '1.0.0') {
  const dir = fresh();
  writeFileSync(join(dir, 'addon.json'), JSON.stringify({ id, apiVersion: 1, name: id, version, scope: 'global', web: 'web.js' }));
  writeFileSync(join(dir, 'web.js'), 'export default () => ({});\n');
  return dir;
}

const run = (args, env) => new Promise((resolve) => {
  execFile(process.execPath, [CLI, ...args], { env: { ...process.env, ...env } }, (err, stdout, stderr) => resolve({ code: err?.code ?? 0, stdout, stderr }));
});
const envOf = () => ({ CLAUDAR_ADDONS_DIR: fresh(), CLAUDAR_STATE_DIR: fresh(), CLAUDAR_PORT: '1' });

test('the example addon has a valid manifest', () => {
  assert.equal(readManifest(HELLO).error, undefined);
});

test('add without a terminal is refused and copies nothing', async () => {
  const env = envOf();
  const r = await run(['add', HELLO], env);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /terminal/);
  assert.deepEqual(readdirSync(env.CLAUDAR_ADDONS_DIR), []);
});

test('add copies the folder once confirmed, and nothing when refused', async () => {
  const dir = fresh();
  assert.equal((await addAddon({ source: source('mine'), dir, confirm: async () => false })).isDone, false);
  assert.deepEqual(readdirSync(dir), []);
  assert.equal((await addAddon({ source: source('mine'), dir, confirm: async () => true })).isDone, true);
  assert.ok(existsSync(join(dir, 'mine', 'web.js')));
});

test('an id already installed or taken is refused and nothing is overwritten', async () => {
  const dir = fresh();
  const confirm = async () => true;
  await addAddon({ source: source('mine'), dir, confirm });
  const again = await addAddon({ source: source('mine', '2.0.0'), dir, confirm });
  assert.match(again.message, /déjà installé/);
  assert.equal(JSON.parse(readFileSync(join(dir, 'mine', 'addon.json'), 'utf8')).version, '1.0.0');
  assert.equal((await addAddon({ source: source('subagents'), dir, confirm })).isDone, false);
  assert.deepEqual(readdirSync(dir).filter((n) => !n.startsWith('.')), ['mine']);
});

test('update copies the source again, remove takes it away', async () => {
  const dir = fresh();
  const from = source('mine');
  const confirm = async () => true;
  await addAddon({ source: from, dir, confirm });
  writeFileSync(join(from, 'web.js'), 'export default () => ({ changed: true });\n');
  assert.equal((await updateAddon({ id: 'mine', dir, confirm })).isDone, true);
  assert.match(readFileSync(join(dir, 'mine', 'web.js'), 'utf8'), /changed/);
  assert.equal(removeAddon({ id: 'mine', dir }).isDone, true);
  assert.equal(existsSync(join(dir, 'mine')), false);
  assert.equal(removeAddon({ id: '../x', dir }).isDone, false);
});

test('a git source is cloned', async () => {
  const from = source('cloned');
  const { execFileSync } = await import('node:child_process');
  const git = (...args) => execFileSync('git', ['-C', from, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { stdio: 'ignore' });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'x');
  const dir = fresh();
  assert.equal((await addAddon({ source: `file://${from}`, dir, confirm: async () => true })).isDone, true);
  assert.ok(existsSync(join(dir, 'cloned', 'web.js')));
});

test('on and off write the state when no server answers', async () => {
  const env = envOf();
  assert.equal((await run(['off', 'journal'], env)).code, 0);
  assert.equal(JSON.parse(readFileSync(join(env.CLAUDAR_STATE_DIR, 'state.json'), 'utf8')).addonSwitches.journal, false);
  assert.equal((await run(['off', 'tests'], env)).code, 2);
  assert.equal((await run(['on', 'nope'], env)).code, 2);
  const list = await run(['list'], env);
  assert.match(list.stdout, /journal\s+optional\s+off/);
});

test('listing on a new install keeps the first-run defaults', async () => {
  const env = envOf();
  await run(['list'], env);
  assert.deepEqual(loadState(env.CLAUDAR_STATE_DIR).addonSwitches, { journal: true });
});
