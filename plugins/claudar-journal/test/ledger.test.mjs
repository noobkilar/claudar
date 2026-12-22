import './tmp.mjs';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SESSION = '11111111-2222-4333-8444-555555555555';
let ledgerFor;
let NoActivity;

// One session crossing midnight UTC: a skill before, an MCP call after.
before(async () => {
  const root = mkdtempSync(join(tmpdir(), 'dj-ledger-'));
  Object.assign(process.env, { CLAUDAR_JOURNAL_DIR: join(root, 'journal'), CLAUDAR_JOURNAL_ACTIVITY_DIR: join(root, 'activity'), CLAUDE_PROJECTS_DIR: join(root, 'projects') });
  mkdirSync(process.env.CLAUDAR_JOURNAL_ACTIVITY_DIR, { recursive: true });
  const act = (at) => JSON.stringify({ at, session: SESSION, event: 'UserPromptSubmit', repo: 'api', branch: 'main', ticket: null });
  writeFileSync(join(process.env.CLAUDAR_JOURNAL_ACTIVITY_DIR, '2026-11-09.jsonl'), [act('2026-11-09T23:50:00Z'), act('2026-11-09T23:58:00Z')].join('\n') + '\n');
  writeFileSync(join(process.env.CLAUDAR_JOURNAL_ACTIVITY_DIR, '2026-11-10.jsonl'), [act('2026-11-10T00:01:00Z'), act('2026-11-10T00:10:00Z')].join('\n') + '\n');
  const dir = join(process.env.CLAUDE_PROJECTS_DIR, '-api');
  mkdirSync(dir, { recursive: true });
  const call = (at, name, input) => JSON.stringify({ type: 'assistant', cwd: '/x/work/projects/acme/api', timestamp: at, message: { content: [{ type: 'tool_use', id: at, name, input }] } });
  writeFileSync(join(dir, `${SESSION}.jsonl`), [
    call('2026-11-09T23:55:00.000Z', 'Skill', { skill: 'slots' }),
    call('2026-11-10T00:05:00.000Z', 'mcp__claude_ai_Atlassian__getJiraIssue', {}),
    call('2026-11-10T00:06:00.000Z', 'mcp__claude_ai_Atlassian__getJiraIssue', {}),
  ].join('\n') + '\n');
  ({ ledgerFor, NoActivity } = await import('../src/build.mjs'));
});

test('a day shows only what its sessions used inside the day', async () => {
  const first = await ledgerFor('2026-11-09', 'UTC');
  assert.equal(first.day, '2026-11-09');
  assert.equal(first.sessions.length, 1);
  assert.equal(first.sessions[0].session, SESSION);
  assert.deepEqual(first.sessions[0].repos, ['api']);
  assert.deepEqual(first.sessions[0].tools.map((t) => [t.kind, t.name, t.count]), [['skill', 'slots', 1]]);

  const second = await ledgerFor('2026-11-10', 'UTC');
  assert.deepEqual(second.sessions[0].tools.map((t) => [t.kind, t.name, t.count]), [['mcp', 'claude_ai_Atlassian/getJiraIssue', 2]]);
  assert.equal(second.sessions[0].counts.mcp, 2);
  assert.equal(second.sessions[0].entries.length, 2);
});

test('a day with no activity is NoActivity', async () => {
  await assert.rejects(() => ledgerFor('2026-10-01', 'UTC'), NoActivity);
});

test('the rows Claude Code 2.1.346 writes are not counted as unrecognised', async () => {
  const path = join(mkdtempSync(join(tmpdir(), 'dj-rows-')), 'rows.jsonl');
  const rows = [{ type: 'data-flow-records' }, { type: 'api-request-route' }, { type: 'derived-from' }, { type: 'attachment', attachment: { type: 'inlined_image_paths' } }];
  writeFileSync(path, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const { readLedger } = await import('../src/ledger.mjs');
  assert.equal((await readLedger([path], { installed: new Set() })).unrecognised, 0);
});
