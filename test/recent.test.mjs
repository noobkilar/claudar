import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { recentSessions, transcriptFacts } from '../server/recent.mjs';

const NOW = Date.parse('2026-12-08T20:00:00Z');
const ev = (at, session, extra = {}) => JSON.stringify({ at, session, event: 'UserPromptSubmit', repo: 'api', branch: 'stories/ABC-1-x', ticket: 'ABC-1', ...extra });

test('groups the activity log by session over 30 days', () => {
  const dir = mkdtempSync(join(tmpdir(), 'act-'));
  writeFileSync(join(dir, '2026-12-07.jsonl'), [ev('2026-12-07T10:00:00Z', 'a'), ev('2026-12-07T11:00:00Z', 'b', { repo: 'spa' })].join('\n') + '\n');
  writeFileSync(join(dir, '2026-12-08.jsonl'), [ev('2026-12-08T09:00:00Z', 'a'), ev('2026-12-08T09:01:00Z', 'a', { event: 'Stop' })].join('\n') + '\n');
  const rows = recentSessions({ activityDir: dir, now: NOW, titleOf: (id) => ({ title: `T-${id}`, cwd: '/x' }) });
  assert.deepEqual(rows.map((r) => [r.sessionId, r.prompts, r.lastAt, r.repo, r.title]), [
    ['a', 2, '2026-12-08T09:01:00Z', 'api', 'T-a'],
    ['b', 1, '2026-12-07T11:00:00Z', 'spa', 'T-b'],
  ]);
});

test('skips days older than 30', () => {
  const dir = mkdtempSync(join(tmpdir(), 'act-'));
  writeFileSync(join(dir, '2026-11-01.jsonl'), ev('2026-11-01T10:00:00Z', 'old') + '\n');
  writeFileSync(join(dir, '2026-11-20.jsonl'), ev('2026-11-20T10:00:00Z', 'new') + '\n');
  assert.deepEqual(recentSessions({ activityDir: dir, now: NOW, titleOf: () => ({}) }).map((r) => r.sessionId), ['new']);
});

test('transcriptFacts takes the last title and the cwd', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tr-'));
  mkdirSync(join(dir, '-p'));
  const file = join(dir, '-p', 's.jsonl');
  writeFileSync(file, [
    { type: 'user', cwd: '/home/x/api', message: { content: 'first prompt here' } },
    { type: 'ai-title', aiTitle: 'Old' },
    { type: 'custom-title', customTitle: 'Renamed' },
  ].map((o) => JSON.stringify(o)).join('\n') + '\n');
  assert.deepEqual(transcriptFacts(file), { title: 'Renamed', customTitle: 'Renamed', cwd: '/home/x/api', firstPrompt: 'first prompt here', summary: ['first prompt here'], todo: null });
});

import { subjectOf, groupBySubject } from '../server/recent.mjs';

test('a subject is the backlog item first, then the ticket, then the branch, then the title', () => {
  assert.deepEqual(subjectOf({ todo: 'abc123', ticket: 'ABC-1', branch: 'b', title: 't' }), { key: 'todo:abc123', kind: 'todo', label: 'abc123' });
  assert.deepEqual(subjectOf({ ticket: 'ABC-1', branch: 'stories/ABC-1-x', title: 't' }), { key: 'ticket:ABC-1', kind: 'ticket', label: 'ABC-1' });
  assert.deepEqual(subjectOf({ repo: 'api', branch: 'stories/x', title: 't' }), { key: 'branch:api:stories/x', kind: 'branch', label: 'api · stories/x' });
  assert.deepEqual(subjectOf({ repo: 'api', branch: 'main', title: 'Audit 2026-12-08 08:21' }), { key: 'title:audit', kind: 'title', label: 'Audit 2026-12-08 08:21' });
});

test('groups count the sessions pointing at the same subject, newest group first', () => {
  const rows = [
    { sessionId: 'a', ticket: 'ABC-1', lastAt: '2026-12-08T10:00:00Z', isLive: true, title: 'A' },
    { sessionId: 'b', ticket: 'ABC-2', lastAt: '2026-12-08T11:00:00Z', title: 'B' },
    { sessionId: 'c', ticket: 'ABC-1', lastAt: '2026-12-07T10:00:00Z', title: 'C' },
  ];
  const groups = groupBySubject(rows);
  assert.deepEqual(groups.map((g) => [g.key, g.count, g.liveCount, g.sessions.map((s) => s.sessionId)]), [
    ['ticket:ABC-2', 1, 0, ['b']],
    ['ticket:ABC-1', 2, 1, ['a', 'c']],
  ]);
});

test('transcriptFacts reads the backlog marker of the first prompt', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tr-'));
  const file = join(dir, 's.jsonl');
  writeFileSync(file, JSON.stringify({ type: 'user', cwd: '/x', message: { content: 'Do it. Supprime [todo:f7a8b9] du board' } }) + '\n');
  assert.equal(transcriptFacts(file).todo, 'f7a8b9');
});

test('a local command report (a meta line) is never the first prompt', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tr-'));
  const file = join(dir, 's.jsonl');
  writeFileSync(file, [
    { type: 'user', isMeta: true, cwd: '/home/x/api', message: { content: '## Context Usage\n\n**Model:** x' } },
    { type: 'user', message: { content: 'the real question' } },
  ].map((o) => JSON.stringify(o)).join('\n') + '\n');
  assert.equal(transcriptFacts(file).firstPrompt, 'the real question');
});

test('transcriptFacts ignores a default name given as the session name', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tr-'));
  mkdirSync(join(dir, '-p'));
  const file = join(dir, '-p', 's.jsonl');
  writeFileSync(file, [
    { type: 'custom-title', customTitle: 'Nouvelle session' },
    { type: 'user', cwd: '/home/x/api', message: { content: 'valider la MR 5344' } },
  ].map((o) => JSON.stringify(o)).join('\n') + '\n');
  assert.deepEqual(transcriptFacts(file), { title: 'valider la MR 5344', customTitle: null, cwd: '/home/x/api', firstPrompt: 'valider la MR 5344', summary: ['valider la MR 5344'], todo: null });
});

import { summaryOf } from '../server/recent.mjs';

test('a summary keeps the first line of each prompt, without ids, paths or links', () => {
  const lines = summaryOf([
    'Fix the login redirect on 84a3fee2-1050-4ea2-8c4b-f941d7b4e532\nthen add a test',
    'look at /home/dev/.local/state/claudar/images/ada48f92aaf41fef.png and https://example.com/x?y=1 please',
    'Fix the login redirect on 84a3fee2-1050-4ea2-8c4b-f941d7b4e532',
    '   ',
    'ok',
  ]);
  assert.deepEqual(lines, ['Fix the login redirect on', 'look at and please']);
});

test('a summary is cut to five lines: the first two and the last three', () => {
  const prompts = ['one', 'two', 'three', 'four', 'five', 'six', 'seven'].map((w) => `${w} prompt`);
  assert.deepEqual(summaryOf(prompts), ['one prompt', 'two prompt', 'five prompt', 'six prompt', 'seven prompt']);
});

test('a long prompt is cut on a word with an ellipsis', () => {
  const [line] = summaryOf([`${'word '.repeat(40)}end`]);
  assert.ok(line.length <= 101 && line.endsWith('…'));
});

test('transcriptFacts summarises the prompts, text blocks included, system notes left out', () => {
  const dir = mkdtempSync(join(tmpdir(), 'tr-'));
  mkdirSync(join(dir, '-p'));
  const file = join(dir, '-p', 'sum.jsonl');
  writeFileSync(file, [
    { type: 'user', cwd: '/x', message: { content: '<command-name>/clear</command-name>' } },
    { type: 'user', cwd: '/x', message: { content: 'Add a dark theme' } },
    { type: 'user', isMeta: true, message: { content: 'meta note' } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'done' }] } },
    { type: 'user', message: { content: [{ type: 'text', text: 'Now fix the contrast' }, { type: 'tool_result', content: 'x' }] } },
  ].map((o) => JSON.stringify(o)).join('\n') + '\n');
  assert.deepEqual(transcriptFacts(file).summary, ['Add a dark theme', 'Now fix the contrast']);
});

function transcripts(sessions) {
  const root = mkdtempSync(join(tmpdir(), 'projects-'));
  mkdirSync(join(root, '-h-api', 'sid', 'subagents'), { recursive: true });
  for (const [id, at, lines] of sessions) {
    const file = join(root, '-h-api', `${id}.jsonl`);
    writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
    utimesSync(file, new Date(at), new Date(at));
  }
  return root;
}
const asked = (text, extra = {}) => ({ type: 'user', cwd: '/h/api', gitBranch: 'stories/x', entrypoint: 'cli', message: { content: text }, ...extra });
const S1 = '11111111-1111-1111-1111-111111111111';
const S2 = '22222222-2222-2222-2222-222222222222';
const S3 = '33333333-3333-3333-3333-333333333333';

test('without an activity log, the sessions come from the transcripts of the last 30 days', () => {
  const projectsDir = transcripts([
    [S1, '2026-12-08T10:00:00Z', [asked('Add a theme')]],
    [S2, '2026-10-01T10:00:00Z', [asked('Too old')]],
    [S3, '2026-12-08T11:00:00Z', [asked('A headless call', { entrypoint: 'sdk-cli' })]],
    ['agent-abc', '2026-12-08T11:00:00Z', [asked('Not a session')]],
  ]);
  const rows = recentSessions({ activityDir: join(projectsDir, 'absent'), projectsDir, now: NOW });
  assert.deepEqual(rows.map((r) => [r.sessionId, r.title, r.repo, r.branch, r.prompts, r.lastAt]), [[S1, 'Add a theme', 'api', 'stories/x', null, '2026-12-08T10:00:00.000Z']]);
});

test('the activity log wins for its sessions, the transcripts add those from before it started', () => {
  const dir = mkdtempSync(join(tmpdir(), 'act-'));
  writeFileSync(join(dir, '2026-12-07.jsonl'), ev('2026-12-07T10:00:00Z', S1) + '\n');
  const projectsDir = transcripts([
    [S1, '2026-12-08T10:00:00Z', [asked('Logged')]],
    [S2, '2026-12-01T10:00:00Z', [asked('Before the log')]],
    [S3, '2026-12-08T10:00:00Z', [asked('Left out of the log on purpose')]],
  ]);
  const rows = recentSessions({ activityDir: dir, projectsDir, now: NOW, titleOf: () => ({}) });
  assert.deepEqual(rows.map((r) => [r.sessionId, r.prompts]), [[S1, 1], [S2, null]]);
});
