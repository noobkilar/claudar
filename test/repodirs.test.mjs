import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { folderNamed, repoNameOf } from '../server/repodirs.mjs';

const home = mkdtempSync(join(tmpdir(), 'claudar-repodirs-'));
for (const dir of ['api', 'both', '.worktrees/api-GH-4', '.worktrees/both']) mkdirSync(join(home, dir), { recursive: true });

test('a folder of the projects home is found by name', () => {
  assert.equal(folderNamed(home, 'api'), join(home, 'api'));
});

test('a worktree is found by name in .worktrees', () => {
  assert.equal(folderNamed(home, 'api-GH-4'), join(home, '.worktrees', 'api-GH-4'));
});

test('the projects home wins over .worktrees', () => {
  assert.equal(folderNamed(home, 'both'), join(home, 'both'));
});

test('an unknown name, a path or a hidden folder gives nothing', () => {
  for (const name of ['nope', '../api', 'api/..', '.worktrees', '', null]) assert.equal(folderNamed(home, name), null, String(name));
});

test('the worktrees folder can live elsewhere', () => {
  const trees = mkdtempSync(join(tmpdir(), 'claudar-trees-'));
  mkdirSync(join(trees, 'api-GH-9'));
  assert.equal(folderNamed(home, 'api-GH-9', trees), join(trees, 'api-GH-9'));
});

test('a worktree left in .worktrees is still found when the folder moved', () => {
  assert.equal(folderNamed(home, 'api-GH-4', join(home, 'elsewhere')), join(home, '.worktrees', 'api-GH-4'));
});

test('a folder belongs to its repository, a worktree to the main checkout', () => {
  mkdirSync(join(home, 'web', '.git', 'worktrees', 'web-GH-1'), { recursive: true });
  mkdirSync(join(home, 'web', 'src'));
  mkdirSync(join(home, '.worktrees', 'web-GH-1', 'src'), { recursive: true });
  writeFileSync(join(home, '.worktrees', 'web-GH-1', '.git'), `gitdir: ${join(home, 'web', '.git', 'worktrees', 'web-GH-1')}\n`);
  assert.equal(repoNameOf(join(home, 'web', 'src')), 'web');
  assert.equal(repoNameOf(join(home, '.worktrees', 'web-GH-1', 'src')), 'web');
  assert.equal(repoNameOf(join(home, 'api')), 'api');
  assert.equal(repoNameOf(null), null);
});
