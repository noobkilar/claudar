import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadOf } from '../scripts/session-load.mjs';

const script = fileURLToPath(new URL('../scripts/session-load.mjs', import.meta.url));

const reply = (id, [input, write, read, output], model = 'claude-x') => ({
  type: 'assistant',
  message: {
    id,
    model,
    usage: { input_tokens: input, cache_creation_input_tokens: write, cache_read_input_tokens: read, output_tokens: output },
  },
});

test('a request written as several records counts once', () => {
  const load = loadOf([reply('m1', [2, 100, 1000, 7]), reply('m1', [2, 100, 1000, 7]), reply('m2', [3, 50, 1100, 9])]);
  assert.deepEqual(load, { startupTokens: 1102, requests: 2, sentTokens: 2255, cacheWriteTokens: 150, outputTokens: 16 });
});

test('the last record of a request carries its usage', () => {
  assert.equal(loadOf([reply('m1', [1, 0, 0, 3]), reply('m1', [1, 0, 0, 40])]).outputTokens, 40);
});

test('synthetic replies and lines without usage are ignored', () => {
  const load = loadOf([
    reply('s', [0, 0, 0, 0], '<synthetic>'),
    { type: 'user', message: { content: 'hello' } },
    { type: 'assistant', message: { id: 'x', model: 'claude-x' } },
    reply('m1', [5, 0, 0, 1]),
  ]);
  assert.deepEqual(load, { startupTokens: 5, requests: 1, sentTokens: 5, cacheWriteTokens: 0, outputTokens: 1 });
});

const fakeHome = () => {
  const home = mkdtempSync(join(tmpdir(), 'load-'));
  const project = join(home, '.claude', 'projects', '-p');
  const agents = join(project, 'sid', 'subagents');
  mkdirSync(agents, { recursive: true });
  const jsonl = (...lines) => lines.map((l) => JSON.stringify(l)).join('\n') + '\n';
  writeFileSync(join(project, 'sid.jsonl'), jsonl(reply('m1', [10, 20, 30, 4])));
  writeFileSync(join(agents, 'agent-a1.jsonl'), jsonl(reply('m2', [1, 2, 3, 5])));
  writeFileSync(join(agents, 'agent-a1.meta.json'), JSON.stringify({ agentType: 'Explore' }));
  return home;
};

test('the command prints the session, its subagents and a total', () => {
  const out = execFileSync(process.execPath, [script, 'sid'], { encoding: 'utf8', env: { HOME: fakeHome() } });
  assert.deepEqual(out.trimEnd().split('\n'), [
    'sid requests=1 startup=60 sent=60 cacheWrite=20 output=4',
    'sid/a1 (Explore) requests=1 startup=6 sent=6 cacheWrite=2 output=5',
    'total requests=2 startup=66 sent=66 cacheWrite=22 output=9',
  ]);
});

test('an unknown session fails instead of counting zero', () => {
  const run = spawnSync(process.execPath, [script, 'sid', 'nope'], { encoding: 'utf8', env: { HOME: fakeHome() } });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /nope/);
  assert.equal(run.stdout, '');
});
