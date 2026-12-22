import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weightedTokens, createUsageTracker, keepAliveCostPerHour, pingIntervalMs, contextWindowFor } from '../server/usage.mjs';

const turn = (id, usage, extra = {}) => ({ type: 'assistant', uuid: `u-${id}`, timestamp: '2026-12-08T10:00:00Z', message: { id, model: 'claude-opus-5-5', usage, content: [] }, ...extra });

test('weights cache read at 0.1 and cache write at 1.25', () => {
  assert.equal(weightedTokens({ input: 2, output: 133, cacheRead: 31762, cacheWrite: 91767 }), 2 + 133 + 3176.2 + 114708.75);
});

test('weights a 1-hour cache write at 2', () => {
  assert.equal(weightedTokens({ cacheWrite: 100, cacheWrite1h: 40 }), 60 * 1.25 + 40 * 2);
});

test('weights cache read by model', () => {
  assert.equal(weightedTokens({ cacheRead: 1000 }, 'claude-sonnet-5-5'), 50);
  assert.equal(weightedTokens({ cacheRead: 1000 }, 'claude-opus-5-5'), 50);
  assert.equal(weightedTokens({ cacheRead: 1000 }, 'claude-fable-5-2'), 25);
  assert.equal(weightedTokens({ cacheRead: 1000 }, 'claude-opus-4-6'), 100);
  assert.equal(weightedTokens({ cacheRead: 1000 }), 100);
});

test('the tracker prices each request with its own model and 1-hour writes', () => {
  const t = createUsageTracker();
  t.push(turn('a', { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1000, cache_creation_input_tokens: 100, cache_creation: { ephemeral_1h_input_tokens: 40, ephemeral_5m_input_tokens: 60 } }));
  assert.equal(t.totals().weighted, 50 + 60 * 1.25 + 40 * 2);
});

test('ttl reads ephemeral_1h', () => {
  const t = createUsageTracker();
  t.push(turn('a', { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 10, cache_creation: { ephemeral_1h_input_tokens: 10, ephemeral_5m_input_tokens: 0 } }));
  assert.equal(t.ttl(), '1h');
});

test('ttl reads ephemeral_5m', () => {
  const t = createUsageTracker();
  t.push(turn('a', { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 10, cache_creation: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 10 } }));
  assert.equal(t.ttl(), '5m');
});

test('contextTokens is the last turn\'s input + cache read + cache write', () => {
  const t = createUsageTracker();
  t.push(turn('a', { input_tokens: 5, output_tokens: 9, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 }));
  t.push(turn('b', { input_tokens: 3, output_tokens: 9, cache_read_input_tokens: 200, cache_creation_input_tokens: 40 }));
  assert.equal(t.contextTokens(), 243);
  assert.equal(t.model(), 'claude-opus-5-5');
  assert.equal(t.contextFill(), 243 / contextWindowFor('claude-opus-5-5'));
});

test('a message split over several lines is counted once', () => {
  const t = createUsageTracker();
  const usage = { input_tokens: 5, output_tokens: 9, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 };
  t.push(turn('a', usage));
  t.push(turn('a', usage));
  assert.deepEqual(t.totals(), { input: 5, output: 9, cacheRead: 100, cacheWrite: 20, weighted: 5 + 9 + 5 + 25 });
});

test('keep-alive at 312k and 5 minutes costs about 470k per hour', () => {
  assert.equal(pingIntervalMs('5m'), 240000);
  assert.equal(pingIntervalMs('1h'), 3300000);
  assert.equal(keepAliveCostPerHour({ contextTokens: 312000, ttl: '5m' }), 468300);
});

test('biggest names what made the context grow: the largest thing added since the last request', () => {
  const t = createUsageTracker();
  t.push({ type: 'assistant', uuid: 'u-a', timestamp: '2026-12-08T10:00:00Z', message: { id: 'a', content: [{ type: 'tool_use', id: 'x', name: 'Bash', input: { command: 'npm test' } }], usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 } } });
  t.push({ type: 'user', uuid: 'r1', timestamp: '2026-12-08T10:00:01Z', message: { content: [{ type: 'tool_result', tool_use_id: 'x', content: 'y'.repeat(4000) }] } });
  t.push(turn('b', { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1000, cache_creation_input_tokens: 9000 }));
  t.push({ type: 'user', uuid: 'p1', timestamp: '2026-12-08T10:01:00Z', message: { content: 'refais le build' } });
  t.push(turn('c', { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 10000, cache_creation_input_tokens: 200 }));
  const top = t.biggest(2);
  assert.deepEqual(top.map((b) => [b.uuid, b.tokens, b.cause]), [
    ['u-b', 9000, { kind: 'tool', name: 'Bash', label: 'npm test', toolUseId: 'x', others: 0 }],
    ['u-c', 200, { kind: 'prompt', label: 'refais le build', others: 0 }],
  ]);
});

test('a window grows to a million once the context passes 200k', () => {
  const t = createUsageTracker();
  t.push({ ...turn('a', { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 300000, cache_creation_input_tokens: 0 }), message: { id: 'a', model: 'claude-haiku-4-5', usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 300000 } } });
  assert.equal(t.contextFill(), 0.3);
});

test('byDay splits what a session spent by local date, newest first', () => {
  const t = createUsageTracker();
  t.push({ ...turn('a', { input_tokens: 100, output_tokens: 0 }), timestamp: '2026-12-07T15:00:00' });
  t.push({ ...turn('b', { input_tokens: 50, output_tokens: 0 }), timestamp: '2026-12-08T09:00:00' });
  t.push({ ...turn('c', { input_tokens: 25, output_tokens: 0 }), timestamp: '2026-12-08T22:00:00' });
  assert.deepEqual(t.byDay(), [{ day: '2026-12-08', weighted: 75 }, { day: '2026-12-07', weighted: 100 }]);
});

test('turnOutput counts what Claude wrote since the last prompt, like the terminal spinner', () => {
  const t = createUsageTracker();
  t.push({ type: 'user', uuid: 'p0', timestamp: '2026-12-08T10:00:00Z', message: { content: 'avant' } });
  t.push(turn('a', { input_tokens: 0, output_tokens: 500 }));
  t.push({ type: 'user', uuid: 'p1', timestamp: '2026-12-08T10:01:00Z', message: { content: 'refais le build' } });
  t.push(turn('b', { input_tokens: 0, output_tokens: 200 }));
  t.push({ type: 'user', uuid: 'r', timestamp: '2026-12-08T10:01:05Z', message: { content: [{ type: 'tool_result', tool_use_id: 'x', content: 'ok' }] } });
  t.push(turn('c', { input_tokens: 0, output_tokens: 61 }));
  assert.equal(t.turnOutput(), 261);
});

test('spentSince sums what the session spent from a moment on', () => {
  const t = createUsageTracker();
  t.push({ ...turn('a', { input_tokens: 100, output_tokens: 0 }), timestamp: '2026-12-08T10:00:00Z' });
  t.push({ ...turn('b', { input_tokens: 40, output_tokens: 0 }), timestamp: '2026-12-08T12:00:00Z' });
  assert.equal(t.spentSince(Date.parse('2026-12-08T11:00:00Z')), 40);
  assert.equal(t.spentSince(0), 140);
});

test('each growth keeps its detail: the context before and after, and every addition with its size and line', () => {
  const t = createUsageTracker();
  t.push({ type: 'assistant', uuid: 'u-a', timestamp: '2026-12-08T10:00:00Z', message: { id: 'a', content: [{ type: 'tool_use', id: 'x', name: 'Read', input: { file_path: '/r/a.md' } }, { type: 'tool_use', id: 'z', name: 'Bash', input: { command: 'ls' } }], usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 } } });
  t.push({ type: 'user', uuid: 'r1', timestamp: '2026-12-08T10:00:01Z', message: { content: [{ type: 'tool_result', tool_use_id: 'x', content: 'y'.repeat(4000) }] } });
  t.push({ type: 'user', uuid: 'r2', timestamp: '2026-12-08T10:00:02Z', message: { content: [{ type: 'tool_result', tool_use_id: 'z', content: 'y'.repeat(400) }] } });
  t.push(turn('b', { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1000, cache_creation_input_tokens: 2000 }));
  const [g] = t.biggest(1);
  assert.equal(g.before, 1000);
  assert.equal(g.after, 3000);
  assert.deepEqual(g.added.map((a) => [a.uuid, a.size, a.cause.name]), [['r1', 4000, 'Read'], ['r2', 400, 'Bash']]);
});

test('text Claude Code injects is never called your message: a skill body names the skill', () => {
  const t = createUsageTracker();
  t.push(turn('a', { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 }));
  t.push({ type: 'user', uuid: 'm1', isMeta: true, timestamp: '2026-12-08T10:00:01Z', message: { content: [{ type: 'text', text: 'Base directory for this skill: /h/.claude/skills/zenity\n\n# Zenity\n' + 'x'.repeat(3000) }] } });
  t.push(turn('b', { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1000, cache_creation_input_tokens: 900 }));
  t.push({ type: 'user', uuid: 'm2', isMeta: true, timestamp: '2026-12-08T10:00:03Z', message: { content: 'hook context here' } });
  t.push(turn('c', { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1900, cache_creation_input_tokens: 50 }));
  assert.deepEqual(t.biggest(2).map((g) => g.cause), [{ kind: 'skill', name: 'zenity', others: 0 }, { kind: 'injected', label: 'hook context here', others: 0 }]);
});

test('a /context report in the transcript is kept, with the context size at that moment', async () => {
  const { readFileSync } = await import('node:fs');
  const { createUsageTracker } = await import('../server/usage.mjs');
  const u = createUsageTracker();
  const text = readFileSync(new URL('./fixtures/context-report.md', import.meta.url), 'utf8');
  u.push({ type: 'user', isMeta: true, timestamp: '2026-12-09T15:00:00Z', message: { role: 'user', content: text } });
  assert.equal(u.contextReport().used, 119_400);
  assert.equal(u.contextReport().at, '2026-12-09T15:00:00Z');
  u.push({ type: 'user', isMeta: false, message: { role: 'user', content: '## Context Usage typed by hand' } });
  assert.equal(u.contextReport().at, '2026-12-09T15:00:00Z');
});

test('the base is the first request\'s context; after a compaction the floor is the first request after it', () => {
  const t = createUsageTracker();
  assert.equal(t.baseContext(), null);
  t.push(turn('a', { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 120_000 }));
  t.push(turn('b', { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 200_000, cache_creation_input_tokens: 0 }));
  assert.equal(t.baseContext(), 120_010);
  assert.equal(t.floorAfterCompact(), null);
  t.push({ type: 'system', subtype: 'compact_boundary', timestamp: '2026-12-10T12:00:00Z' });
  t.push(turn('c', { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 140_000 }));
  t.push(turn('d', { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 160_000, cache_creation_input_tokens: 0 }));
  assert.equal(t.baseContext(), 120_010);
  assert.equal(t.floorAfterCompact(), 140_010);
});
