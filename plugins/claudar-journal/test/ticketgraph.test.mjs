import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { layout, markCherryPicks, ticketGraph } from '../src/ticketgraph.mjs';

const row = (sha, parents, subject = sha, extra = {}) => ({ sha, short: sha, parents, subject, body: '', at: '2026-11-06T12:00:00Z', ...extra });

test('a merge and its branch take two columns that join again', () => {
  // newest first: m merges b (branch) into a (main line)
  const { rows, width } = layout([row('m', ['a', 'b']), row('b', ['a']), row('a', ['z'])]);
  assert.deepEqual(rows.map((r) => [r.sha, r.col]), [['m', 0], ['b', 1], ['a', 0]]);
  assert.equal(width, 2);
  assert.deepEqual(rows[0].edges.map((e) => [e.toRow, e.toCol]), [[2, 0], [1, 1]]);
  assert.deepEqual(rows[1].edges.map((e) => [e.toRow, e.toCol]), [[2, 0]]);
  // a parent outside the ticket's commits: an edge that leaves the graph downward
  assert.deepEqual(rows[2].edges, [{ toRow: null, toCol: 0 }]);
});

test('a cherry-pick is found by its marker or by the same subject on another commit, and points to the original', () => {
  const rows = markCherryPicks([
    row('p2', ['x'], '[BUGFIX] #ABC-1 fix', { at: '2026-11-07T12:00:00Z', body: 'same body' }),
    row('n1', ['u'], '[BUGFIX] #ABC-1 fix', { at: '2026-11-08T12:00:00Z', body: 'another change' }),
    row('p1', ['y'], 'other', { body: 'other\n\n(cherry picked from commit a1b2c3d4)' }),
    row('a1b2c3d4', ['w'], 'original'),
    row('o2', ['v'], '[BUGFIX] #ABC-1 fix', { at: '2026-11-06T12:00:00Z', body: 'same body' }),
  ]);
  assert.equal(rows.find((r) => r.sha === 'p1').pickOf, 'a1b2c3d4');
  assert.equal(rows.find((r) => r.sha === 'p2').pickOf, 'o2');
  assert.equal(rows.find((r) => r.sha === 'o2').pickOf, undefined);
  assert.equal(rows.find((r) => r.sha === 'n1').pickOf, undefined, 'the same subject with another message is not a pick');
  assert.deepEqual(rows.find((r) => r.sha === 'o2').pickedTo, ['p2']);
});

test('the ticket graph of a real repository: its branch, its merge, its cherry-pick and the branches holding them', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dj-graph-'));
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'Dev', GIT_AUTHOR_EMAIL: 'dev@x', GIT_COMMITTER_NAME: 'Dev', GIT_COMMITTER_EMAIL: 'dev@x' } });
  git('init', '-q', '-b', 'main');
  git('commit', '-q', '--allow-empty', '-m', 'base');
  git('switch', '-q', '-c', 'releases/2026.11.13/root');
  git('switch', '-q', 'main');
  git('switch', '-q', '-c', 'stories/ABC-7-thing');
  git('commit', '-q', '--allow-empty', '-m', '[STORY] #ABC-7 first');
  git('commit', '-q', '--allow-empty', '-m', 'tidy up');
  git('switch', '-q', 'main');
  git('merge', '-q', '--no-ff', 'stories/ABC-7-thing', '-m', 'Merge ABC-7: thing');
  const first = git('log', '--format=%H', '-1', '--grep', 'ABC-7 first', 'stories/ABC-7-thing').trim();
  git('switch', '-q', 'releases/2026.11.13/root');
  git('cherry-pick', '-x', '--allow-empty', first);
  const g = ticketGraph(dir, 'ABC-7');
  const subjects = g.rows.map((r) => r.subject);
  assert.ok(subjects.includes('Merge ABC-7: thing'));
  assert.ok(subjects.includes('tidy up'), 'a commit of the ticket branch without the key is part of it');
  assert.ok(!subjects.includes('base'));
  const pick = g.rows.find((r) => r.pickOf);
  assert.equal(pick.pickOf, first);
  assert.deepEqual(pick.branches, ['releases/2026.11.13/root']);
  assert.ok(g.rows.find((r) => r.sha === first).pickedTo.length === 1);
  const at = (subject) => g.rows.findIndex((r) => r.subject === subject && !r.pickOf);
  assert.ok(at('Merge ABC-7: thing') < at('tidy up') && at('tidy up') < at('[STORY] #ABC-7 first'), 'a child is above its parents');
});
