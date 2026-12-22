import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { conversation } from '../src/conversation.mjs';

const FIXTURE = new URL('./fixtures/transcript.jsonl', import.meta.url).pathname;

test('the conversation of a window: the prompts, then each tool call, and no tool output', async () => {
  const c = await conversation(FIXTURE, { from: Date.parse('2026-10-22T14:00:00Z'), to: Date.parse('2026-10-22T14:05:30Z') });
  assert.deepEqual(c.entries.map((e) => [e.kind, e.kind === 'tool' ? e.name : e.text.slice(0, 20)]), [
    ['prompt', 'Fix the boarding ema'],
    ['tool', 'Skill'],
    ['tool', 'Edit'],
    ['tool', 'Write'],
    ['tool', 'Bash'],
    ['tool', 'mcp__claude_ai_Atlassian__transitionJiraIssue'],
    ['prompt', 'now merge it and loo'],
  ]);
  assert.equal(c.truncated, false);
});

test('replies, thinking that was not kept, injected text and harness tags', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dj-conv-'));
  const line = (type, at, content, extra = {}) => JSON.stringify({ type, timestamp: at, message: { role: type, content }, ...extra });
  writeFileSync(join(dir, 't.jsonl'), [
    line('user', '2026-11-09T10:00:00Z', 'skill text', { isMeta: true }),
    line('user', '2026-11-09T10:00:01Z', '<command-name>/relaunch</command-name>'),
    line('user', '2026-11-09T10:00:02Z', [{ type: 'text', text: 'pourquoi ?' }]),
    line('assistant', '2026-11-09T10:00:03Z', [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text: 'Parce que.' }]),
    line('assistant', '2026-11-09T10:00:04Z', [{ type: 'thinking', thinking: 'je pense', signature: 'x' }]),
  ].join('\n'));
  const c = await conversation(join(dir, 't.jsonl'), {});
  assert.deepEqual(c.entries.map((e) => [e.kind, e.text ?? null]), [
    ['command', '/relaunch'],
    ['prompt', 'pourquoi ?'],
    ['reply', 'Parce que.'],
    ['thinking', 'je pense'],
  ]);
});

test('a missing transcript gives an empty conversation', async () => {
  assert.deepEqual(await conversation(null, {}), { entries: [], truncated: false });
});

test('everything cctail shows: a message typed mid-turn, a question and its answer, the end of a turn, and no side chain', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dj-conv2-'));
  const at = (s) => `2026-11-09T10:00:${s}Z`;
  writeFileSync(join(dir, 't.jsonl'), [
    { type: 'attachment', timestamp: at('01'), attachment: { type: 'queued_command', origin: { kind: 'human' }, prompt: 'aussi le header' } },
    { type: 'attachment', timestamp: at('02'), attachment: { type: 'queued_command', origin: { kind: 'hook' }, prompt: 'not typed' } },
    { type: 'assistant', timestamp: at('03'), message: { role: 'assistant', content: [{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: { questions: [{ header: 'Vue', question: 'Quelle vue ?', options: [{ label: 'Session' }, { label: 'Ticket' }] }] } }] } },
    { type: 'user', timestamp: at('04'), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'q1', content: 'ok' }] }, toolUseResult: { questions: [{ question: 'Quelle vue ?', header: 'Vue' }], answers: { 'Quelle vue ?': 'Session' }, annotations: { 'Quelle vue ?': { notes: 'plus clair' } } } },
    { type: 'system', subtype: 'turn_duration', timestamp: at('05'), durationMs: 95000 },
    { type: 'assistant', timestamp: at('06'), isSidechain: true, message: { role: 'assistant', content: [{ type: 'text', text: 'subagent' }] } },
  ].map((l) => JSON.stringify(l)).join('\n'));
  const c = await conversation(join(dir, 't.jsonl'), {});
  assert.deepEqual(c.entries.map(({ at: _, ...e }) => e), [
    { kind: 'prompt', text: 'aussi le header' },
    { kind: 'question', questions: [{ header: 'Vue', text: 'Quelle vue ?', options: ['Session', 'Ticket'] }] },
    { kind: 'answer', answers: [{ header: 'Vue', choice: 'Session', notes: 'plus clair' }] },
    { kind: 'turn', ms: 95000 },
  ]);
});

test('shell commands, local commands with their arguments, pasted text, interrupts and compaction', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dj-conv-'));
  const line = (type, at, content, extra = {}) => JSON.stringify({ type, timestamp: at, message: { role: type, content }, ...extra });
  const system = (at, fields) => JSON.stringify({ type: 'system', timestamp: at, ...fields });
  writeFileSync(join(dir, 't.jsonl'), [
    line('user', '2026-12-09T10:00:00Z', '<bash-input>systemctl --user restart x</bash-input>'),
    line('user', '2026-12-09T10:00:01Z', '<bash-stdout></bash-stdout><bash-stderr></bash-stderr>'),
    system('2026-12-09T10:00:02Z', { subtype: 'local_command', content: '<command-name>/context</command-name>\n<command-message>context</command-message>\n<command-args>all</command-args>' }),
    system('2026-12-09T10:00:03Z', { subtype: 'local_command', content: '<local-command-stdout>Context 42%</local-command-stdout>' }),
    line('user', '2026-12-09T10:00:04Z', '<command-name>/model</command-name><command-args>sonnet</command-args>'),
    line('user', '2026-12-09T10:00:05Z', '<pasted_content id="a">le log collé</pasted_content id="a">'),
    line('user', '2026-12-09T10:00:06Z', [{ type: 'text', text: '[Request interrupted by user]' }]),
    system('2026-12-09T10:00:07Z', { subtype: 'compact_boundary', compactMetadata: { trigger: 'auto', preTokens: 400000 } }),
    line('user', '2026-12-09T10:00:08Z', 'This session is being continued from a previous conversation…', { isCompactSummary: true }),
  ].join('\n'));
  const c = await conversation(join(dir, 't.jsonl'), {});
  assert.deepEqual(c.entries.map((e) => [e.kind, e.text]), [
    ['command', '! systemctl --user restart x'],
    ['command', '/context all'],
    ['command', '/model sonnet'],
    ['prompt', 'le log collé'],
    ['command', 'Interrompu'],
    ['command', '/compact (automatique)'],
  ]);
});
