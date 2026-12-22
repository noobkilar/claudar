import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lstatSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unlinkClaudarLayer } from '../scripts/unlink-claudar-layer.mjs';

const isThere = (path) => { try { lstatSync(path); return true; } catch { return false; } };

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'unlink-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const [repo, claude, mine] = ['repo', 'claude', 'mine'].map((name) => join(dir, name));
  for (const path of [join(repo, 'rules'), join(repo, 'skills', 'claudar-plan'), join(claude, 'rules'), join(claude, 'skills'), join(mine, 'claudar-review')]) mkdirSync(path, { recursive: true });
  writeFileSync(join(repo, 'rules', 'claudar-secrets.md'), 'shipped');
  writeFileSync(join(mine, 'claudar-drafts.md'), 'mine');
  return { repo, claude, mine };
}

test('the links an earlier install made are removed, a dangling one included', (t) => {
  const { repo, claude } = setup(t);
  symlinkSync(join(repo, 'rules', 'claudar-secrets.md'), join(claude, 'rules', 'claudar-secrets.md'));
  symlinkSync(join(repo, 'rules', 'claudar-gone.md'), join(claude, 'rules', 'claudar-gone.md'));
  symlinkSync(join(repo, 'skills', 'claudar-plan'), join(claude, 'skills', 'claudar-plan'));
  const removed = unlinkClaudarLayer({ repo, claude });
  assert.deepEqual(removed.sort(), ['rule claudar-gone.md', 'rule claudar-secrets.md', 'skill claudar-plan']);
  assert.equal(isThere(join(claude, 'rules', 'claudar-secrets.md')), false);
  assert.equal(isThere(join(claude, 'skills', 'claudar-plan')), false);
  assert.ok(isThere(join(repo, 'skills', 'claudar-plan')), 'the link goes, not what it points to');
});

test('a file of the person\'s own, or a link to it, is left alone', (t) => {
  const { repo, claude, mine } = setup(t);
  writeFileSync(join(claude, 'rules', 'claudar-worktrees.md'), 'own file');
  mkdirSync(join(claude, 'skills', 'claudar-secret'));
  symlinkSync(join(mine, 'claudar-drafts.md'), join(claude, 'rules', 'claudar-drafts.md'));
  symlinkSync(join(mine, 'claudar-review'), join(claude, 'skills', 'claudar-review'));
  assert.deepEqual(unlinkClaudarLayer({ repo, claude }), []);
  for (const kept of ['rules/claudar-worktrees.md', 'rules/claudar-drafts.md', 'skills/claudar-review', 'skills/claudar-secret']) assert.ok(isThere(join(claude, kept)), kept);
});

test('a machine with no ~/.claude yet has nothing to remove', (t) => {
  const { repo } = setup(t);
  assert.deepEqual(unlinkClaudarLayer({ repo, claude: join(repo, 'nowhere') }), []);
});
