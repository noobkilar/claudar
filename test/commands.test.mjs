import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commandsOf, BUILT_IN } from '../server/commands.mjs';

const listing = (isInitial, lines) => JSON.stringify({ type: 'attachment', attachment: { type: 'skill_listing', isInitial, content: lines.join('\n') } });

test('commandsOf lists the built-ins and the skills the session was told about, later listings winning', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'cmd-')), 's.jsonl');
  writeFileSync(file, [listing(true, ['- old: gone after the next full listing']), listing(true, ['- chg: Assembles a change request', '- superpowers:brainstorming: You MUST use this']), JSON.stringify({ type: 'user', message: { content: 'hi' } })].join('\n') + '\n');
  let names = commandsOf(file).map((c) => c.name);
  assert.ok(names.includes('chg') && names.includes('superpowers:brainstorming') && !names.includes('old'));
  assert.ok(names.includes('compact') && names.includes('context'), 'built-ins are there');
  appendFileSync(file, listing(false, ['- mep: Run the gestures']) + '\n');
  const cmds = commandsOf(file);
  assert.equal(cmds.find((c) => c.name === 'mep').description, 'Run the gestures');
  assert.equal(cmds.find((c) => c.name === 'chg').kind, 'skill');
  assert.equal(cmds.find((c) => c.name === 'compact').kind, 'built-in');
  assert.ok(BUILT_IN.every((c) => c.name && c.description));
});

test('a skill listed by name only, with no description line, is still offered', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'cmd-')), 's.jsonl');
  writeFileSync(file, JSON.stringify({ type: 'attachment', attachment: { type: 'skill_listing', isInitial: true, names: ['chg', 'release-board'], content: '- chg: Assembles a change request\n- release-board' } }) + '\n');
  const cmds = commandsOf(file);
  assert.equal(cmds.find((c) => c.name === 'release-board')?.description, '');
  assert.equal(cmds.find((c) => c.name === 'chg').description, 'Assembles a change request');
});
