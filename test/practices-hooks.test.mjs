import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const hook = name => fileURLToPath(new URL(`../practices/hooks/${name}`, import.meta.url));

function guard(command, env = {}) {
  const input = JSON.stringify({ tool_name: 'Bash', tool_input: { command } });
  return spawnSync(hook('guard-branch-tracking.mjs'), { input, encoding: 'utf8', env: { ...process.env, ...env } });
}

test('blocks a branch created from origin/main without --no-track', () => {
  const run = guard('git switch -c feature/x origin/main');
  assert.equal(run.status, 2);
  assert.match(run.stderr, /--no-track/);
});

test('blocks checkout -b from a release root', () => {
  assert.equal(guard('git checkout -b fix/y origin/releases/2027.01/root').status, 2);
});

test('allows --no-track, a branch with no start point, and a plain push', () => {
  for (const command of ['git switch --no-track -c feature/x origin/main', 'git switch -c feature/x', 'git push', 'ls -la']) {
    assert.equal(guard(command).status, 0, command);
  }
});

test('honours CLAUDAR_INTEGRATION_BRANCHES', () => {
  const env = { CLAUDAR_INTEGRATION_BRANCHES: 'trunk' };
  assert.equal(guard('git switch -c x origin/trunk', env).status, 2);
  assert.equal(guard('git switch -c x origin/main', env).status, 0);
});

test('allows anything when stdin is not JSON', () => {
  assert.equal(spawnSync(hook('guard-branch-tracking.mjs'), { input: 'nope', encoding: 'utf8' }).status, 0);
});

function language(prompt, { pinned, session = 's1', home } = {}) {
  home ??= mkdtempSync(join(tmpdir(), 'lang-home-'));
  if (pinned) {
    mkdirSync(join(home, '.config', 'claudar'), { recursive: true });
    writeFileSync(join(home, '.config', 'claudar', 'response-language'), pinned);
  }
  const run = spawnSync(hook('response-language.mjs'), {
    input: JSON.stringify({ prompt, session_id: session }),
    encoding: 'utf8',
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: '', XDG_STATE_HOME: '' },
  });
  assert.equal(run.status, 0);
  return run.stdout ? JSON.parse(run.stdout).hookSpecificOutput.additionalContext : null;
}

test('pins the language from the config file', () => {
  assert.match(language('does it work', { pinned: 'French' }), /reply in French/);
});

test('guesses French and English', () => {
  assert.match(language('est-ce que ça marche avec la nouvelle version'), /reply in French/);
  assert.match(language('does it work with the new version'), /reply in English/);
});

test('an English error pasted into a French session keeps French', () => {
  const home = mkdtempSync(join(tmpdir(), 'lang-home-'));
  language('est-ce que tu peux regarder pourquoi ça plante', { home });
  assert.match(language('Error: connection refused at line 12 in the handler', { home }), /reply in French/);
});

test('blocks every shape that creates a tracking branch', () => {
  for (const command of [
    'git worktree add -b x ../wt origin/main',
    'git checkout -B x origin/main',
    'git switch -C x origin/main',
    'git switch --create=x origin/main',
    'git switch -c x origin/main;',
    'git switch -c x "origin/main"',
    'git branch x origin/main',
    'git switch --no-track -c a origin/main && git checkout -b b origin/main',
  ]) assert.equal(guard(command).status, 2, command);
});

test('does not block flags that belong to another command in the chain', () => {
  for (const command of [
    'git checkout feat && git diff -b origin/main',
    'git checkout feat && git log -c origin/main',
    'git switch -c x origin/dev && ls build/root',
    'git branch -d old',
    'git branch --list',
  ]) assert.equal(guard(command).status, 0, command);
});
