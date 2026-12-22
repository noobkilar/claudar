import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { subagentDigests } from '../server/subagents.mjs';

test('the parent session sees what each subagent did: tools, skills, rules, tokens, time, answer', () => {
  const root = mkdtempSync(join(tmpdir(), 'dig-'));
  const dir = join(root, 's1', 'subagents');
  mkdirSync(dir, { recursive: true });
  const line = (o) => JSON.stringify({ isSidechain: true, cwd: '/home/x/work/acme/api', ...o });
  writeFileSync(join(dir, 'agent-a1.jsonl'), [
    line({ type: 'user', timestamp: '2026-12-09T10:00:00Z', message: { content: 'cherche' } }),
    line({ type: 'attachment', timestamp: '2026-12-09T10:00:00Z', attachment: { type: 'instructions', files: [{ path: '/home/x/work/acme/api/.claude/rules/testing.md', type: 'Project' }] } }),
    line({ type: 'assistant', timestamp: '2026-12-09T10:00:05Z', message: { usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 }, content: [{ type: 'tool_use', id: 't1', name: 'Grep', input: {} }, { type: 'tool_use', id: 't2', name: 'Skill', input: { skill: 'permissions' } }] } }),
    line({ type: 'assistant', timestamp: '2026-12-09T10:01:05Z', message: { usage: { input_tokens: 10, output_tokens: 20 }, content: [{ type: 'text', text: 'Trouvé dans PermissionService.' }] } }),
  ].join('\n') + '\n');
  writeFileSync(join(dir, 'agent-a1.meta.json'), JSON.stringify({ description: 'Cherche', agentType: 'Explore', model: 'haiku', finished: true, toolUseId: 'tu1' }));
  const [d] = subagentDigests(join(root, 's1.jsonl'));
  assert.equal(d.id, 'a1');
  assert.equal(d.description, 'Cherche');
  assert.equal(d.isRunning, false);
  assert.equal(d.durationMs, 65_000);
  assert.deepEqual(d.tools, { Grep: 1, Skill: 1 });
  assert.deepEqual(d.skills.map(({ home, ...k }) => k), [{ name: 'permissions', via: 'skill', cwd: '/home/x/work/acme/api', at: '2026-12-09T10:00:05Z' }]);
  assert.deepEqual(d.rules, ['/home/x/work/acme/api/.claude/rules/testing.md']);
  assert.equal(d.weighted, 100 + 50 + 100 + 10 + 20);
  assert.equal(d.answer, 'Trouvé dans PermissionService.');
});

test('a subagent opens as a session of its own: conversation, usage, rules and skills, in the session shape', async () => {
  const { subagentView } = await import('../server/subagents.mjs');
  const root = mkdtempSync(join(tmpdir(), 'view-'));
  const dir = join(root, 's1', 'subagents');
  mkdirSync(dir, { recursive: true });
  const line = (o) => JSON.stringify({ isSidechain: true, cwd: '/home/x/work/acme/api', ...o });
  writeFileSync(join(dir, 'agent-a1.jsonl'), [
    line({ type: 'user', timestamp: '2026-12-09T10:00:00Z', message: { content: 'cherche' } }),
    line({ type: 'attachment', timestamp: '2026-12-09T10:00:00Z', attachment: { type: 'instructions', files: [{ path: '/home/x/work/acme/api/.claude/rules/testing.md', type: 'Project' }] } }),
    line({ type: 'assistant', timestamp: '2026-12-09T10:00:05Z', message: { model: 'claude-haiku-5-5', usage: { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 }, content: [{ type: 'tool_use', id: 't2', name: 'Skill', input: { skill: 'permissions' } }] } }),
    line({ type: 'assistant', timestamp: '2026-12-09T10:01:05Z', message: { model: 'claude-haiku-5-5', usage: { input_tokens: 10, output_tokens: 20 }, content: [{ type: 'text', text: 'Trouvé.' }] } }),
  ].join('\n') + '\n');
  writeFileSync(join(dir, 'agent-a1.meta.json'), JSON.stringify({ description: 'Cherche', agentType: 'Explore', finished: true }));
  const v = subagentView(join(root, 's1.jsonl'), 'a1');
  assert.equal(v.id, 'a1');
  assert.equal(v.digest.agentType, 'Explore');
  assert.ok(v.entries.some((e) => e.kind === 'reply'), 'its conversation');
  assert.equal(v.usage.weighted, 100 + 50 + 100 + 10 + 20);
  assert.deepEqual(v.rules.map((r) => r.path), ['/home/x/work/acme/api/.claude/rules/testing.md']);
  assert.deepEqual(v.skills.map((k) => k.name), ['permissions']);
  assert.deepEqual(v.subagents, []);
  assert.equal(subagentView(join(root, 's1.jsonl'), 'nope'), null);
});
