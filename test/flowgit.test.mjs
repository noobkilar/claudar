import './tmp.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { addWorktree, mergeBranch, readBranch, readHead, readRemote, readTip } from '../server/flowgit.mjs';
import { commit, fresh, repo } from './helpers-gitrepo.mjs';

const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { encoding: 'utf8' }).trim();
const headOf = (dir) => git(dir, 'rev-parse', 'HEAD');
const PLAN = 'docs/plans/x [1]';

const planned = () => {
  const dir = repo({ 'src/a.js': 'a\n', [`${PLAN}/plan.md`]: '- [ ] a\n' });
  return { dir, planFolder: join(dir, PLAN), head: headOf(dir) };
};

test('readHead gives the last commit and a clean tree', async () => {
  const { dir, head } = planned();
  assert.deepEqual(await readHead(dir, null), { head, isClean: true });
});

test('a commit touching only the plan folder does not move the head', async () => {
  const { dir, planFolder, head } = planned();
  commit(dir, { [`${PLAN}/plan.md`]: '- [x] a\n' });
  assert.equal((await readHead(dir, planFolder)).head, head);
  assert.equal((await readHead(dir, null)).head, headOf(dir));
});

test('a commit touching the plan folder and code moves the head', async () => {
  const { dir, planFolder } = planned();
  commit(dir, { [`${PLAN}/plan.md`]: '- [x] a\n', 'src/a.js': 'b\n' });
  assert.equal((await readHead(dir, planFolder)).head, headOf(dir));
});

test('a folder below the root sees commits made outside it', async () => {
  const { dir, planFolder } = planned();
  commit(dir, { 'b.js': 'b\n' });
  assert.equal((await readHead(join(dir, 'src'), planFolder)).head, headOf(dir));
});

test('a worktree excludes its plan folder, even named in the main checkout', async () => {
  const { dir, planFolder, head } = planned();
  const tree = join(fresh(), 'tree');
  git(dir, 'worktree', 'add', '-q', '-b', 'work', tree);
  commit(tree, { [`${PLAN}/plan.md`]: '- [x] a\n' });
  assert.equal((await readHead(tree, join(tree, PLAN))).head, head);
  assert.equal((await readHead(tree, planFolder)).head, head);
});

test('a plan folder reached through a symlink is still excluded', async () => {
  const { dir, head } = planned();
  const link = join(fresh(), 'link');
  symlinkSync(dir, link);
  commit(dir, { [`${PLAN}/plan.md`]: '- [x] a\n' });
  assert.equal((await readHead(dir, join(link, PLAN))).head, head);
});

test('a plan folder that is the root excludes nothing', async () => {
  const { dir, head } = planned();
  assert.equal((await readHead(dir, dir)).head, head);
});

test('a repository holding only plan commits still gives a head', async () => {
  const dir = repo({ [`${PLAN}/plan.md`]: 'x\n' });
  assert.equal((await readHead(dir, join(dir, PLAN))).head, headOf(dir));
});

test('a changed or untracked file makes the tree dirty, the plan folder included', async () => {
  const { dir, planFolder } = planned();
  writeFileSync(join(planFolder, 'plan.md'), '- [x] a\n');
  assert.equal((await readHead(dir, planFolder)).isClean, false);
  const other = planned();
  mkdirSync(join(other.dir, 'new'));
  writeFileSync(join(other.dir, 'new/file'), 'x');
  assert.equal((await readHead(other.dir, other.planFolder)).isClean, false);
});

test('a folder that is not a repository is refused', async () => {
  await assert.rejects(readHead(fresh(), null));
});

test('a git call that hangs is given up', async () => {
  const bin = fresh();
  writeFileSync(join(bin, 'git'), '#!/bin/sh\nexec sleep 30\n', { mode: 0o755 });
  const path = process.env.PATH;
  process.env.PATH = `${bin}:${path}`;
  try {
    await assert.rejects(readHead(bin, null, { timeoutMs: 200 }), { killed: true });
  } finally {
    process.env.PATH = path;
  }
});

test('readHead leaves the index alone, so a session committing meets no lock', async () => {
  const { dir } = planned();
  const index = join(dir, '.git', 'index');
  utimesSync(join(dir, 'src', 'a.js'), new Date(0), new Date(0));
  const before = readFileSync(index);
  await readHead(dir, null);
  assert.deepEqual(readFileSync(index), before);
});

test('readTip is HEAD even when only the plan folder changed', async () => {
  const { dir, planFolder } = planned();
  commit(dir, { [`${PLAN}/plan.md`]: '- [x] a\n' });
  assert.equal(await readTip(dir), headOf(dir));
  assert.notEqual((await readHead(dir, planFolder)).head, headOf(dir));
});

test('readRemote parses the https and ssh forms of origin', async () => {
  const { dir } = planned();
  git(dir, 'remote', 'add', 'origin', 'https://github.com/acme/api.git');
  assert.deepEqual(await readRemote(dir), { host: 'github.com', project: 'acme/api' });
  git(dir, 'remote', 'set-url', 'origin', 'git@gitlab.example.com:group/sub/api.git');
  assert.deepEqual(await readRemote(dir), { host: 'gitlab.example.com', project: 'group/sub/api' });
  git(dir, 'remote', 'set-url', 'origin', 'ssh://git@github.com/acme/web');
  assert.deepEqual(await readRemote(dir), { host: 'github.com', project: 'acme/web' });
});

test('readRemote is null without an origin', async () => {
  assert.equal(await readRemote(planned().dir), null);
});

test('readRemote handles credentials, a port and a scp-like form without .git', async () => {
  const { dir } = planned();
  git(dir, 'remote', 'add', 'origin', 'https://user:token@github.com/acme/api.git');
  assert.deepEqual(await readRemote(dir), { host: 'github.com', project: 'acme/api' });
  git(dir, 'remote', 'set-url', 'origin', 'ssh://git@git.example.com:2222/acme/api.git');
  assert.deepEqual(await readRemote(dir), { host: 'git.example.com', project: 'acme/api' });
  git(dir, 'remote', 'set-url', 'origin', 'git@github.com:acme/api');
  assert.deepEqual(await readRemote(dir), { host: 'github.com', project: 'acme/api' });
});

const mergeIdentity = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' };
const withIdentity = async (run) => {
  Object.assign(process.env, mergeIdentity);
  try {
    return await run();
  } finally {
    for (const key of Object.keys(mergeIdentity)) delete process.env[key];
  }
};

test('addWorktree creates a worktree on a new branch from a start point', async () => {
  const { dir, head } = planned();
  const path = join(fresh(), 'lot-a');
  await addWorktree({ repoDir: dir, path, branch: 'work-a', from: 'HEAD' });
  assert.equal(await readBranch(path), 'work-a');
  assert.equal(headOf(path), head);
});

test('addWorktree twice is a no-op and keeps the work in the tree', async () => {
  const { dir } = planned();
  const path = join(fresh(), 'lot-a');
  await addWorktree({ repoDir: dir, path, branch: 'work-a', from: 'HEAD' });
  commit(path, { 'src/b.js': 'b\n' });
  const tip = headOf(path);
  await addWorktree({ repoDir: dir, path, branch: 'work-a', from: 'HEAD' });
  assert.equal(headOf(path), tip);
});

test('addWorktree reuses a branch left behind without its worktree', async () => {
  const { dir } = planned();
  const first = join(fresh(), 'lot-a');
  await addWorktree({ repoDir: dir, path: first, branch: 'work-a', from: 'HEAD' });
  commit(first, { 'src/b.js': 'b\n' });
  git(dir, 'worktree', 'remove', '--force', first);
  const again = join(fresh(), 'lot-a');
  await addWorktree({ repoDir: dir, path: again, branch: 'work-a', from: 'HEAD' });
  assert.equal(existsSync(join(again, 'src/b.js')), true);
});

test('addWorktree reuses a worktree of the branch without a start point', async () => {
  const { dir } = planned();
  const path = join(fresh(), 'wt');
  await addWorktree({ repoDir: dir, path, branch: 'work-a', from: 'HEAD' });
  await addWorktree({ repoDir: dir, path, branch: 'work-a' });
  await assert.rejects(addWorktree({ repoDir: dir, path: join(fresh(), 'new'), branch: 'brand-new' }));
});

test('addWorktree refuses a path held by another branch or by something that is not a worktree', async () => {
  const { dir } = planned();
  const path = join(fresh(), 'lot-a');
  await addWorktree({ repoDir: dir, path, branch: 'work-a', from: 'HEAD' });
  await assert.rejects(addWorktree({ repoDir: dir, path, branch: 'work-b', from: 'HEAD' }), /work-a/);
  const plain = fresh();
  writeFileSync(join(plain, 'keep'), 'x');
  await assert.rejects(addWorktree({ repoDir: dir, path: plain, branch: 'work-c', from: 'HEAD' }));
  assert.equal(readFileSync(join(plain, 'keep'), 'utf8'), 'x');
});

test('addWorktree refuses a branch or start point that looks like an option', async () => {
  const { dir } = planned();
  await assert.rejects(addWorktree({ repoDir: dir, path: join(fresh(), 'x'), branch: '--detach', from: 'HEAD' }));
  await assert.rejects(addWorktree({ repoDir: dir, path: join(fresh(), 'x'), branch: 'ok', from: '--orphan' }));
});

const twoBranches = (files) => {
  const { dir } = planned();
  const base = git(dir, 'branch', '--show-current');
  git(dir, 'switch', '-q', '-c', 'lot');
  commit(dir, files.lot);
  git(dir, 'switch', '-q', base);
  commit(dir, files.work);
  return dir;
};

test('mergeBranch makes a merge commit when the branches do not conflict', async () => {
  const dir = twoBranches({ lot: { 'src/b.js': 'b\n' }, work: { 'src/c.js': 'c\n' } });
  const before = headOf(dir);
  assert.deepEqual(await withIdentity(() => mergeBranch({ folder: dir, branch: 'lot' })), { isMerged: true });
  assert.equal(git(dir, 'rev-list', '--parents', '-n', '1', 'HEAD').split(' ').length, 3);
  assert.equal(git(dir, 'rev-parse', 'HEAD^1'), before);
  assert.equal(git(dir, 'status', '--porcelain'), '');
});

test('mergeBranch merges even when the branch could fast-forward', async () => {
  const { dir } = planned();
  const base = git(dir, 'branch', '--show-current');
  git(dir, 'switch', '-q', '-c', 'lot');
  commit(dir, { 'src/b.js': 'b\n' });
  git(dir, 'switch', '-q', base);
  await withIdentity(() => mergeBranch({ folder: dir, branch: 'lot' }));
  assert.equal(git(dir, 'rev-list', '--parents', '-n', '1', 'HEAD').split(' ').length, 3);
});

test('mergeBranch on a conflict returns the files, aborts and leaves the tree clean', async () => {
  const dir = twoBranches({ lot: { 'src/a.js': 'lot\n', 'src/x.js': '1\n' }, work: { 'src/a.js': 'work\n' } });
  commit(dir, { 'src/x.js': '2\n' });
  const before = headOf(dir);
  const result = await withIdentity(() => mergeBranch({ folder: dir, branch: 'lot' }));
  assert.deepEqual(result, { isMerged: false, files: ['src/a.js', 'src/x.js'] });
  assert.equal(headOf(dir), before);
  assert.equal(git(dir, 'status', '--porcelain'), '');
  assert.equal(existsSync(join(dir, '.git', 'MERGE_HEAD')), false);
});

test('mergeBranch merges the ticks of a tracker listed in tickedPaths and keeps each task once', async () => {
  const tracker = `${PLAN}/plan.md`;
  const dir = twoBranches({
    lot: { [tracker]: '- [x] a\n- [ ] b\n- [ ] c\n' },
    work: { [tracker]: '- [ ] a\n- [x] b\n- [ ] c\n' },
  });
  const result = await withIdentity(() => mergeBranch({ folder: dir, branch: 'lot', tickedPaths: [join(dir, tracker)] }));
  assert.deepEqual(result, { isMerged: true });
  assert.equal(readFileSync(join(dir, tracker), 'utf8'), '- [x] a\n- [x] b\n- [ ] c\n');
  assert.equal(git(dir, 'status', '--porcelain'), '');
  assert.equal(git(dir, 'rev-list', '--parents', '-n', '1', 'HEAD').split(' ').length, 3);
});

test('mergeBranch still holds on a conflict in a file that is not a tracker', async () => {
  const tracker = `${PLAN}/plan.md`;
  const dir = twoBranches({ lot: { 'src/a.js': 'lot\n', [tracker]: '- [x] a\n' }, work: { 'src/a.js': 'work\n' } });
  const result = await withIdentity(() => mergeBranch({ folder: dir, branch: 'lot', tickedPaths: [join(dir, tracker)] }));
  assert.deepEqual(result, { isMerged: false, files: ['src/a.js'] });
  assert.equal(git(dir, 'status', '--porcelain'), '');
});

test('mergeBranch rethrows a failure that is not a conflict', async () => {
  const { dir } = planned();
  await assert.rejects(mergeBranch({ folder: dir, branch: 'no-such-branch' }));
  await assert.rejects(mergeBranch({ folder: dir, branch: '--abort' }));
});

test('mergeBranch aborts a merge that failed for another reason', async () => {
  const dir = twoBranches({ lot: { 'src/b.js': 'b\n' }, work: { 'src/c.js': 'c\n' } });
  writeFileSync(join(dir, 'src/b.js'), 'untracked\n');
  await assert.rejects(withIdentity(() => mergeBranch({ folder: dir, branch: 'lot' })));
  assert.equal(existsSync(join(dir, '.git', 'MERGE_HEAD')), false);
  assert.equal(git(dir, 'status', '--porcelain', '--untracked-files=no'), '');
});

test('readBranch is the checked-out branch', async () => {
  const { dir } = planned();
  git(dir, 'switch', '-q', '-c', 'stories/x');
  assert.equal(await readBranch(dir), 'stories/x');
});

test('mergeBranch throws when the tree is not clean after the abort', async () => {
  const dir = twoBranches({ lot: { 'src/a.js': 'lot\n' }, work: { 'src/a.js': 'work\n' } });
  const hook = join(dir, '.git', 'hooks', 'pre-merge-commit');
  writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  writeFileSync(join(dir, 'src', 'a.js'), 'dirty\n');
  await assert.rejects(withIdentity(() => mergeBranch({ folder: dir, branch: 'lot' })));
});
