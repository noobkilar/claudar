import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { activityEntry } from '../src/record.mjs';

const NOW = new Date('2026-10-22T14:00:00Z');
const S = 'aaaaaaaa-0000-0000-0000-000000000001';
const repoOn = (branch, lastMessage = '') => ({ repo: () => 'api', branch: () => branch, lastCommitMessage: () => lastMessage });

test('a prompt records when, which session, repo, branch, the branch ticket and a key typed in the prompt', () => {
  const entry = activityEntry({ session_id: S, hook_event_name: 'UserPromptSubmit', cwd: '/x', prompt: 'look at XYZ-12 please' }, { now: NOW, git: repoOn('stories/ABC-1-list') });
  assert.deepEqual(entry, { at: '2026-10-22T14:00:00Z', session: S, event: 'UserPromptSubmit', repo: 'api', branch: 'stories/ABC-1-list', ticket: 'ABC-1', hint: 'XYZ-12', via: 'prompt' });
});

test('the prompt text itself is never kept', () => {
  const entry = activityEntry({ session_id: S, hook_event_name: 'UserPromptSubmit', cwd: '/x', prompt: 'my secret plan' }, { now: NOW, git: repoOn('main') });
  assert.equal(JSON.stringify(entry).includes('secret'), false);
  assert.equal(entry.ticket, null);
  assert.equal('hint' in entry, false);
});

test('a Stop records the same fields with no hint', () => {
  const entry = activityEntry({ session_id: S, hook_event_name: 'Stop', cwd: '/x' }, { now: NOW, git: repoOn('main') });
  assert.deepEqual(entry, { at: '2026-10-22T14:00:00Z', session: S, event: 'Stop', repo: 'api', branch: 'main', ticket: null });
});

test('a git commit names its ticket from the message, or from the commit it made', () => {
  const commit = (command, last) => activityEntry({ session_id: S, hook_event_name: 'PostToolUse', tool_name: 'Bash', cwd: '/x', tool_input: { command } }, { now: NOW, git: repoOn('main', last) });
  assert.deepEqual(commit('git commit -m "[STORY] #ABC-7"'), { at: '2026-10-22T14:00:00Z', session: S, event: 'TicketHint', repo: 'api', branch: 'main', ticket: null, hint: 'ABC-7', via: 'commit' });
  assert.equal(commit('git -C ../api commit -F msg.txt', '[BUGFIX] #ABC-9\n\nbody').hint, 'ABC-9');
  assert.equal(commit('ls -la'), null);
  assert.equal(commit('git commit -m "no ticket"'), null);
  assert.equal(commit('git commit -m "#ABC-0000"'), null);
});

test('a Jira write names its ticket from its arguments or from the key it created', () => {
  const jira = (tool_input, tool_response) => activityEntry({ session_id: S, hook_event_name: 'PostToolUse', tool_name: 'mcp__atlassian__transitionJiraIssue', cwd: '/x', tool_input, tool_response }, { now: NOW, git: repoOn('main') });
  assert.equal(jira({ issueIdOrKey: 'ABC-3' }).hint, 'ABC-3');
  assert.equal(jira({ inputs: { issueIdOrKey: 'ABC-4' } }).hint, 'ABC-4');
  assert.equal(jira({}, { key: 'ABC-5', id: '1' }).hint, 'ABC-5');
  assert.equal(jira({ issueIdOrKey: 'ABC-3' }).via, 'jira');
  assert.equal(jira({}, { nothing: true }), null);
});

test('an event without a session, or an unknown one, records nothing', () => {
  assert.equal(activityEntry({ hook_event_name: 'Stop', cwd: '/x' }, { now: NOW, git: repoOn('main') }), null);
  assert.equal(activityEntry({ session_id: S, hook_event_name: 'PreCompact', cwd: '/x' }, { now: NOW, git: repoOn('main') }), null);
});

test('the hook appends one line to the day file in its own directory and always exits 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cj-record-'));
  const run = (input) => execFileSync('node', [new URL('../bin/record.mjs', import.meta.url).pathname], { input, env: { ...process.env, CLAUDAR_JOURNAL_ACTIVITY_DIR: dir }, cwd: dir });
  run(JSON.stringify({ session_id: S, hook_event_name: 'Stop', cwd: dir }));
  run('not json');
  const [file] = readdirSync(dir);
  assert.match(file, /^\d{4}-\d{2}-\d{2}\.jsonl$/);
  const lines = readFileSync(join(dir, file), 'utf8').trim().split('\n');
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0]).event, 'Stop');
});
