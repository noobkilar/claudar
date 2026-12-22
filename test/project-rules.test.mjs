import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const rules = readdirSync(`${root}.claude/rules`).map((name) => `.claude/rules/${name}`);

test('a project rule names only paths that exist', () => {
  const missing = ['CLAUDE.md', ...rules].flatMap((file) => {
    const text = readFileSync(root + file, 'utf8');
    const named = [...text.matchAll(/`((?:[\w.-]+\/)+[\w.-]*|[\w-]+\.sh)`/g)].map((m) => m[1]).filter((p) => !p.startsWith('web/out/'));
    const scoped = [...text.matchAll(/^  - "([^"*]+)/gm)].map((m) => m[1]);
    return [...named, ...scoped].filter((p) => !existsSync(root + p)).map((p) => `${file}: ${p}`);
  });
  assert.deepEqual(missing, []);
});
