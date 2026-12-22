import './tmp.mjs';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { importActivity } from '../src/import.mjs';

const SESSION = '11111111-2222-4333-8444-555555555555';
const NOW = Date.parse('2026-11-20T12:00:00Z');
let projectsDir;
let activityDir;

const row = (at, extra) => JSON.stringify({ timestamp: at, cwd: '/nowhere/api', gitBranch: 'stories/ABC-7-thing', ...extra });
const prompt = (at, text) => row(at, { type: 'user', message: { content: text } });
const reply = (at, content = [{ type: 'text', text: 'secret answer' }]) => row(at, { type: 'assistant', message: { content } });

beforeEach(() => {
  const root = mkdtempSync(join(tmpdir(), 'dj-import-'));
  projectsDir = join(root, 'projects');
  activityDir = join(root, 'activity');
  mkdirSync(join(projectsDir, '-nowhere-api', SESSION, 'subagents'), { recursive: true });
  writeFileSync(join(projectsDir, '-nowhere-api', `${SESSION}.jsonl`), [
    prompt('2026-11-18T10:00:00.500Z', 'secret question'),
    row('2026-11-18T10:00:30Z', { type: 'user', message: { content: [{ type: 'tool_result', content: 'x' }] } }),
    reply('2026-11-18T10:01:00Z', [{ type: 'tool_use', name: 'Bash', input: { command: 'git commit -m "#ABC-9 secret"' } }]),
    reply('2026-11-18T10:02:00Z'),
    prompt('2026-11-19T09:00:00Z', 'and now'),
    reply('2026-11-19T09:05:00Z'),
  ].join('\n') + '\n');
  writeFileSync(join(projectsDir, '-nowhere-api', SESSION, 'subagents', 'agent-a1.jsonl'), prompt('2026-11-18T11:00:00Z', 'task') + '\n');
});

const lines = (day) => readFileSync(join(activityDir, `${day}.jsonl`), 'utf8').trim().split('\n').map(JSON.parse);
const run = (options) => importActivity({ projectsDir, activityDir, timeZone: 'UTC', now: NOW, ...options });

test('a transcript gives the lines the hook would have written, day by day', async () => {
  const result = await run();
  assert.deepEqual(result, { sessions: 1, lines: 5, days: ['2026-11-18', '2026-11-19'] });
  assert.deepEqual(lines('2026-11-18').map((l) => [l.event, l.at, l.ticket, l.hint]), [
    ['UserPromptSubmit', '2026-11-18T10:00:00Z', 'ABC-7', undefined],
    ['TicketHint', '2026-11-18T10:01:00Z', 'ABC-7', 'ABC-9'],
    ['Stop', '2026-11-18T10:02:00Z', 'ABC-7', undefined],
  ]);
  assert.equal(lines('2026-11-18')[0].repo, 'api');
});

test('no prompt, answer or command is copied', async () => {
  await run();
  assert.doesNotMatch(readdirSync(activityDir).map((f) => readFileSync(join(activityDir, f), 'utf8')).join(''), /secret/);
});

test('importing twice adds nothing', async () => {
  await run();
  assert.deepEqual(await run(), { sessions: 0, lines: 0, days: [] });
});

test('what the hook already recorded for a session is not doubled', async () => {
  mkdirSync(activityDir, { recursive: true });
  appendFileSync(join(activityDir, '2026-11-19.jsonl'), JSON.stringify({ at: '2026-11-19T09:00:00Z', session: SESSION, event: 'UserPromptSubmit' }) + '\n');
  assert.equal((await run()).lines, 3);
  assert.equal(lines('2026-11-19').length, 1);
});

test('only the days asked for are imported', async () => {
  assert.deepEqual((await run({ days: 1 })).days, ['2026-11-19']);
  assert.equal(existsSync(join(activityDir, '2026-11-18.jsonl')), false);
});
