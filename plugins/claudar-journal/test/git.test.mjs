import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitsOfDay } from '../src/git.mjs';

const TZ = 'America/Toronto';
const EMAIL = 'dev@example.com';

function repoWithHistory() {
  const dir = mkdtempSync(join(tmpdir(), 'dj-git-'));
  const git = (args, date, email = EMAIL) =>
    execFileSync('git', args, { cwd: dir, env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_EMAIL: email, GIT_AUTHOR_NAME: 'Dev', GIT_COMMITTER_NAME: 'Dev' } });
  git(['init', '-q', '-b', 'main'], '2026-10-22T14:00:00Z');
  writeFileSync(join(dir, 'a'), '1');
  git(['add', 'a'], '2026-10-22T14:00:00Z');
  git(['commit', '-q', '-m', '[STORY] #ABC-12'], '2026-10-22T14:00:00Z');
  git(['switch', '-q', '-c', 'stories/ABC-12-x'], '2026-10-22T14:00:00Z');
  writeFileSync(join(dir, 'b'), '1');
  git(['add', 'b'], '2026-10-22T15:00:00Z');
  git(['commit', '-q', '-m', 'second'], '2026-10-22T15:00:00Z');
  git(['switch', '-q', 'main'], '2026-10-22T15:00:00Z');
  git(['merge', '-q', '--no-ff', '-m', 'Merge ABC-12', 'stories/ABC-12-x'], '2026-10-22T16:00:00Z');
  writeFileSync(join(dir, 'c'), '1');
  git(['add', 'c'], '2026-10-22T16:30:00Z', 'someone@else.com');
  git(['commit', '-q', '-m', 'not mine'], '2026-10-22T16:30:00Z', 'someone@else.com');
  writeFileSync(join(dir, 'd'), '1');
  git(['add', 'd'], '2026-10-24T14:00:00Z');
  git(['commit', '-q', '-m', 'another day'], '2026-10-24T14:00:00Z');
  return dir;
}

test("the developer's commits and merges of the day, with their ticket", () => {
  const dir = repoWithHistory();
  const rows = commitsOfDay([dir], '2026-10-22', EMAIL, TZ);
  assert.equal(rows.length, 3);
  const merge = rows.find((r) => r.isMerge);
  assert.equal(merge.subject, 'Merge ABC-12');
  assert.equal(merge.ticket, 'ABC-12');
  assert.equal(rows.find((r) => r.subject === '[STORY] #ABC-12').ticket, 'ABC-12');
  assert.equal(rows.find((r) => r.subject === 'second').ticket, null);
  assert.ok(rows.every((r) => r.repo === dir));
});

test('a path that is not a repository is skipped', () => {
  assert.deepEqual(commitsOfDay([mkdtempSync(join(tmpdir(), 'dj-none-'))], '2026-10-22', EMAIL, TZ), []);
});

test('two worktrees of one repository report each commit once', () => {
  const dir = repoWithHistory();
  const worktree = join(mkdtempSync(join(tmpdir(), 'dj-wt-')), 'wt');
  execFileSync('git', ['-C', dir, 'worktree', 'add', '-q', '-b', 'other', worktree]);
  assert.equal(commitsOfDay([dir, worktree, join(dir, 'sub-does-not-exist'), dir], '2026-10-22', EMAIL, TZ).length, 3);
});

test('a commit rewritten on another day keeps the day it was written', () => {
  const dir = repoWithHistory();
  const env = { ...process.env, GIT_AUTHOR_DATE: '2026-10-22T18:00:00Z', GIT_COMMITTER_DATE: '2026-10-24T18:00:00Z', GIT_AUTHOR_EMAIL: EMAIL, GIT_COMMITTER_EMAIL: EMAIL, GIT_AUTHOR_NAME: 'Dev', GIT_COMMITTER_NAME: 'Dev' };
  writeFileSync(join(dir, 'e'), '1');
  execFileSync('git', ['add', 'e'], { cwd: dir, env });
  execFileSync('git', ['commit', '-q', '-m', 'cherry-picked later'], { cwd: dir, env });
  assert.ok(commitsOfDay([dir], '2026-10-22', EMAIL, TZ).some((r) => r.subject === 'cherry-picked later'));
  assert.ok(!commitsOfDay([dir], '2026-10-24', EMAIL, TZ).some((r) => r.subject === 'cherry-picked later'));
});
