import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ruleFilesFor } from '../server/flowrules.mjs';

const repo = () => {
  const dir = mkdtempSync(join(tmpdir(), 'rules-'));
  mkdirSync(join(dir, '.claude', 'rules'), { recursive: true });
  return dir;
};
const rule = (dir, name, content) => writeFileSync(join(dir, '.claude', 'rules', name), content);

test('rules whose paths overlap the touches are listed, always-on rules are not', () => {
  const dir = repo();
  rule(dir, 'server.md', '---\npaths:\n  - "server/**"\n  - "runner/**"\n---\n\n# Server\n');
  rule(dir, 'web.md', '---\npaths:\n  - "web/**"\n---\n\n# Web\n');
  rule(dir, 'always.md', '# Always\n');
  rule(dir, 'nopaths.md', '---\ndescription: x\n---\n\n# No paths\n');
  rule(dir, 'notes.txt', '---\npaths:\n  - "server/**"\n---\n');
  assert.deepEqual(ruleFilesFor(dir, ['server/flowwork.mjs']), [join(dir, '.claude', 'rules', 'server.md')]);
  assert.deepEqual(ruleFilesFor(dir, ['web/**', 'runner/x']).map((path) => path.split('/').pop()), ['server.md', 'web.md']);
});

test('a malformed frontmatter is ignored', () => {
  const dir = repo();
  rule(dir, 'broken.md', '---\npaths:\n  - "server/**"\n\n# never closed\n');
  rule(dir, 'ok.md', '---\npaths: ["server/**"]\n---\n');
  assert.deepEqual(ruleFilesFor(dir, ['server/**']).map((path) => path.split('/').pop()), ['ok.md']);
});

test('a repo with no rules folder gives an empty list', () => {
  assert.deepEqual(ruleFilesFor(mkdtempSync(join(tmpdir(), 'rules-')), ['server/**']), []);
});
