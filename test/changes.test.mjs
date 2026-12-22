import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { touchedFiles, sessionChanges } from '../server/changes.mjs';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_DATE: '2026-12-09T09:00:00Z', GIT_COMMITTER_DATE: '2026-12-09T09:00:00Z' } });

test('the files a session wrote come from its Edit, Write and MultiEdit calls, once each', () => {
  const lines = [
    { type: 'assistant', timestamp: '2026-12-09T10:00:00Z', message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: '/r/a.js' } }, { type: 'tool_use', name: 'Read', input: { file_path: '/r/b.js' } }] } },
    { type: 'assistant', timestamp: '2026-12-09T10:01:00Z', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: '/r/c.js' } }, { type: 'tool_use', name: 'MultiEdit', input: { file_path: '/r/a.js' } }] } },
  ];
  assert.deepEqual(touchedFiles(lines), { files: ['/r/a.js', '/r/c.js'], startedAt: '2026-12-09T10:00:00Z' });
});

test('a session\'s changes are its files against the commit before it started, new files included', async () => {
  const repo = mkdtempSync(join(tmpdir(), 'chg-'));
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'user.email', 't@t');
  git(repo, 'config', 'user.name', 't');
  writeFileSync(join(repo, 'a.js'), 'one\n');
  writeFileSync(join(repo, 'other.js'), 'x\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'base');
  writeFileSync(join(repo, 'a.js'), 'one\ntwo\n');
  writeFileSync(join(repo, 'other.js'), 'y\n');
  mkdirSync(join(repo, 'new'));
  writeFileSync(join(repo, 'new', 'b.js'), 'fresh\n');
  const [r] = await sessionChanges({ files: [join(repo, 'a.js'), join(repo, 'new', 'b.js')], startedAt: '2026-12-09T10:00:00Z' });
  assert.equal(r.root, repo);
  assert.deepEqual(r.files.map((f) => [f.path, f.added, f.removed]), [['a.js', 1, 0], ['new/b.js', 1, 0]]);
  assert.match(r.files[0].patch, /^\+two$/m);
  assert.doesNotMatch(r.files.map((f) => f.patch).join(''), /other\.js/);
});
