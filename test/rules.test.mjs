import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rulesOf } from '../server/rules.mjs';

const at = '2026-12-08T10:00:00Z';

test('instructions attachment lists each file with its type and reason', () => {
  const line = { type: 'attachment', timestamp: at, attachment: { type: 'instructions', reason: 'session_start', files: [{ path: '/h/.claude/CLAUDE.md', type: 'User', content: 'x' }, { path: '/r/CLAUDE.md', type: 'Project' }] } };
  assert.deepEqual(rulesOf(line), [
    { at, path: '/h/.claude/CLAUDE.md', type: 'User', reason: 'session_start' },
    { at, path: '/r/CLAUDE.md', type: 'Project', reason: 'session_start' },
  ]);
});

test('nested_memory gives a Nested rule with its path', () => {
  const line = { type: 'attachment', timestamp: at, attachment: { type: 'nested_memory', path: '/r/.claude/rules/a.md', content: { type: 'Project' } } };
  assert.deepEqual(rulesOf(line), [{ at, path: '/r/.claude/rules/a.md', type: 'Nested', reason: null }]);
});

test('other lines give nothing', () => {
  assert.deepEqual(rulesOf({ type: 'user', message: { content: 'x' } }), []);
});

test('the rule tracker says why each load happened: start, resume, compaction, or the file a tool read', async () => {
  const { createRuleTracker } = await import('../server/rules.mjs');
  const t = createRuleTracker();
  const att = (uuid, parentUuid, attachment) => ({ type: 'attachment', uuid, parentUuid, timestamp: at, attachment });
  const all = { type: 'instructions', files: [{ path: '/h/.claude/CLAUDE.md', type: 'User' }] };
  const loads = [];
  const push = (line) => loads.push(...t.push(line));
  push(att('a1', 'u1', all));
  push({ type: 'user', uuid: 'u1', parentUuid: null, timestamp: at, message: { content: 'bonjour' } });
  // The attachment is written before its prompt in the file, but points at it: resolved on the prompt.
  push({ type: 'assistant', uuid: 'x1', parentUuid: 'u1', timestamp: at, message: { content: [{ type: 'tool_use', id: 'tu1', name: 'Read', input: { file_path: '/r/api/app/X.php' } }] } });
  push({ type: 'user', uuid: 'r1', parentUuid: 'x1', timestamp: at, message: { content: [{ type: 'tool_result', tool_use_id: 'tu1' }] } });
  push(att('a2', 'r1', { type: 'nested_memory', path: '/r/api/.claude/rules/repositories.md' }));
  push({ type: 'system', subtype: 'compact_boundary', uuid: 'c1', parentUuid: null, timestamp: at });
  push(att('a3', 'c1', all));
  push({ type: 'user', uuid: 'u2', parentUuid: 'a3', timestamp: at, message: { content: 'oui' } });
  push(att('a4', 'u3', all));
  push({ type: 'user', uuid: 'u3', parentUuid: 'u2', timestamp: at, message: { content: 'on continue' } });
  assert.deepEqual(loads.map((l) => [l.path.split('/').pop(), l.why.kind, l.why.file ?? null]), [
    ['CLAUDE.md', 'start', null],
    ['repositories.md', 'read', '/r/api/app/X.php'],
    ['CLAUDE.md', 'compact', null],
    ['CLAUDE.md', 'resume', null],
  ]);
  assert.equal(loads[1].why.tool, 'Read');
});
