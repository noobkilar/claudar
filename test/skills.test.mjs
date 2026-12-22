import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skillUsesOf } from '../server/skills.mjs';

const at = '2026-12-08T10:00:00Z';

test('Skill tool call gives a skill use named by input.skill', () => {
  const line = { type: 'assistant', timestamp: at, message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'superpowers:brainstorming' } }] } };
  assert.deepEqual(skillUsesOf(line), [{ at, name: 'superpowers:brainstorming', via: 'skill' }]);
});

test('<command-name>/cab</command-name> gives a command use named cab', () => {
  const line = { type: 'user', timestamp: at, message: { content: '<command-name>/cab</command-name>' } };
  assert.deepEqual(skillUsesOf(line), [{ at, name: 'cab', via: 'command' }]);
});

test('sidechain lines give nothing', () => {
  const line = { type: 'user', isSidechain: true, timestamp: at, message: { content: '<command-name>/cab</command-name>' } };
  assert.deepEqual(skillUsesOf(line), []);
});

test('a skill use carries the directory it was called from', () => {
  const [use] = skillUsesOf({ type: 'assistant', timestamp: 't', cwd: '/home/x/work/acme/spa', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'e2e-coverage' } }] } });
  assert.equal(use.cwd, '/home/x/work/acme/spa');
});

import { skillHome } from '../server/skills.mjs';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('a skill says where it is defined: a plugin, the repo it ran in, or the global layer', () => {
  const home = mkdtempSync(join(tmpdir(), 'home-'));
  const repo = join(home, 'work', 'acme', 'spa');
  mkdirSync(join(repo, '.claude', 'skills', 'add-module'), { recursive: true });
  mkdirSync(join(home, '.claude', 'skills', 'slots'), { recursive: true });
  assert.deepEqual(skillHome('superpowers:brainstorming', repo, home), { kind: 'plugin', label: 'Plugin superpowers' });
  assert.deepEqual(skillHome('add-module', repo, home), { kind: 'repo', label: 'spa' });
  assert.deepEqual(skillHome('slots', repo, home), { kind: 'global', label: 'Global' });
  assert.deepEqual(skillHome('compact', repo, home), { kind: 'builtin', label: 'Claude Code' });
});
