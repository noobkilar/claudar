import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createExplainer, explainKey, explainPrompt, needsExplaining, parseExplanations, runnerFromEnv } from '../server/explain.mjs';

const JIRA = ['mcp__claude_ai_Atlassian_MCP__createJiraIssue', { cloudId: 'acme.atlassian.net', projectKey: 'ABC', issueType: 'Story' }];
const MOVE = ['mcp__claude_ai_Atlassian_MCP__transitionJiraIssue', { issueIdOrKey: 'ABC-9584' }];

function fakeRunner(answer) {
  const jobs = [];
  const fetchImpl = async (url, opts = {}) => {
    if (opts.method === 'POST') { jobs.push(JSON.parse(opts.body)); return { ok: true, json: async () => ({ id: `j${jobs.length}` }) }; }
    return { ok: true, json: async () => ({ status: 'done', result: { text: typeof answer === 'function' ? answer(jobs.at(-1)) : answer } }) };
  };
  return { jobs, fetchImpl };
}
const settle = () => new Promise((r) => setTimeout(r, 40));

test('needsExplaining: MCP calls and commands with no description, nothing else', () => {
  assert.equal(needsExplaining(...JIRA), true);
  assert.equal(needsExplaining('Bash', { command: 'git status' }), true);
  assert.equal(needsExplaining('Bash', { command: 'git status', description: 'État du dépôt' }), false);
  assert.equal(needsExplaining('Read', { file_path: '/a' }), false);
});

test('the prompt lists every call in order, and the answer must have one sentence per call', () => {
  const prompt = explainPrompt([{ name: JIRA[0], input: JIRA[1] }, { name: MOVE[0], input: MOVE[1] }]);
  assert.match(prompt, /1\. mcp__claude_ai_Atlassian_MCP__createJiraIssue \{"cloudId"/);
  assert.match(prompt, /2\. .*ABC-9584/);
  assert.deepEqual(parseExplanations('Voici : ["Crée une story", "Déplace ABC-9584"]', 2), ['Crée une story', 'Déplace ABC-9584']);
  assert.equal(parseExplanations('["un seul"]', 2), null);
  assert.equal(parseExplanations('pas de json', 1), null);
});

test('runnerFromEnv reads the address and token, 127.0.0.1:3021 by default, and nothing without a token', () => {
  const dir = mkdtempSync(join(tmpdir(), 'explain-'));
  writeFileSync(join(dir, 'a.env'), 'CLAUDE_RUNNER_TOKEN=abc\n');
  assert.deepEqual(runnerFromEnv(join(dir, 'a.env')), { base: 'http://127.0.0.1:3021', token: 'abc' });
  writeFileSync(join(dir, 'c.env'), 'CLAUDE_RUNNER_HOST=127.0.0.1\nCLAUDE_RUNNER_PORT=3555\nCLAUDE_RUNNER_TOKEN=abc\n');
  assert.equal(runnerFromEnv(join(dir, 'c.env')).base, 'http://127.0.0.1:3555');
  writeFileSync(join(dir, 'b.env'), 'CLAUDE_RUNNER_ROOT=/x\n');
  assert.equal(runnerFromEnv(join(dir, 'b.env')), null);
  assert.equal(runnerFromEnv(join(dir, 'none.env')), null);
});

test('calls are batched into one Haiku text job, answered by event, then served from the disk cache', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'explain-')), 'cache.json');
  const { jobs, fetchImpl } = fakeRunner('["Crée une story dans ABC", "Déplace ABC-9584"]');
  const ex = createExplainer({ runner: { base: 'http://r', token: 't' }, file, fetchImpl, batchMs: 5, pollMs: 1 });
  const got = [];
  ex.events.on('explained', (t) => got.push(t));
  const first = ex.request([{ name: JIRA[0], input: JIRA[1] }, { name: MOVE[0], input: MOVE[1] }]);
  assert.deepEqual(first.texts, {});
  ex.request([{ name: JIRA[0], input: JIRA[1] }]);
  await settle();
  assert.equal(jobs.length, 1, 'one job for both calls, the repeat included');
  assert.deepEqual([jobs[0].mode, jobs[0].model, jobs[0].caller], ['text', 'haiku', 'claudar']);
  assert.deepEqual(got, [{ [first.keys[0]]: 'Crée une story dans ABC', [first.keys[1]]: 'Déplace ABC-9584' }]);
  const again = createExplainer({ runner: { base: 'http://r', token: 't' }, file, fetchImpl, batchMs: 5, pollMs: 1 });
  assert.equal(again.request([{ name: MOVE[0], input: MOVE[1] }]).texts[explainKey(...MOVE)], 'Déplace ABC-9584');
  assert.ok(JSON.parse(readFileSync(file, 'utf8')));
});

test('a runner that fails is left alone for a while, and nothing is asked without one', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'explain-')), 'cache.json');
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return { ok: false, status: 503 }; };
  const ex = createExplainer({ runner: { base: 'http://r', token: 't' }, file, fetchImpl, batchMs: 5, pollMs: 1 });
  const lost = [];
  ex.events.on('unavailable', (keys) => lost.push(...keys));
  ex.request([{ name: JIRA[0], input: JIRA[1] }]);
  await settle();
  assert.equal(lost.length, 1);
  assert.equal(ex.request([{ name: MOVE[0], input: MOVE[1] }]).isAvailable, false);
  await settle();
  assert.equal(calls, 1);
  const none = createExplainer({ runner: null, file, fetchImpl, batchMs: 5 });
  assert.equal(none.request([{ name: JIRA[0], input: JIRA[1] }]).isAvailable, false);
});
