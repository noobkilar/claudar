import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const rulesDir = `${root}practices/rules`;

const EXPECTED = [
  'workflow-writing-tone.md', 'workflow-code-comments.md', 'workflow-code-naming.md', 'workflow-git-safety.md',
  'workflow-ai-attribution.md', 'workflow-working-in-a-repo.md', 'workflow-learning-loop.md', 'workflow-response-language.md',
  'workflow-plan-before-code.md', 'workflow-data-contract.md', 'workflow-definition-of-done.md', 'workflow-feature-flag.md',
  'workflow-cross-repo-plans.md', 'workflow-branches-and-commits.md', 'workflow-merge-policy.md',
  'workflow-links-and-context.md', 'workflow-close-the-loop.md', 'workflow-drafts.md', 'workflow-worktrees.md',
];

const shipped = () => (existsSync(rulesDir) ? readdirSync(rulesDir) : []);

test('the pack ships every rule the spec lists, and nothing else', () => {
  assert.deepEqual(shipped().sort(), [...EXPECTED].sort());
});

test('every layer rule is short, dash-free and prefixed', () => {
  for (const name of shipped()) {
    const text = readFileSync(`${rulesDir}/${name}`, 'utf8');
    assert.match(name, /^workflow-[a-z-]+\.md$/, name);
    assert.ok(text.trimEnd().split('\n').length <= 40, `${name} is over 40 lines`);
    assert.doesNotMatch(text, /[–—]/, `${name} has a long dash`);
  }
});

test('every skill a rule points to exists', () => {
  for (const name of shipped()) {
    for (const [, skill] of readFileSync(`${rulesDir}/${name}`, 'utf8').matchAll(/the `([a-z-]+)` skill/g)) {
      assert.ok(existsSync(`${root}practices/skills/${skill}`) || existsSync(`${root}skills/${skill}`), `${name} points to missing skill ${skill}`);
    }
  }
});
