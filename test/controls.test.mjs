import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, appendFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createControls } from '../server/controls.mjs';

const line = (o) => `${JSON.stringify(o)}\n`;
function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'ctl-'));
  const path = join(dir, 's1.jsonl');
  const settingsPath = join(dir, 'settings.json');
  writeFileSync(settingsPath, JSON.stringify({ model: 'claude-opus-5-5[1m]', theme: 'dark' }));
  writeFileSync(path, [
    line({ type: 'attachment', attachment: { type: 'mcp_instructions_delta', addedNames: JSON.stringify(['claude.ai Slack', 'easel']), removedNames: '[]' } }),
    line({ type: 'attachment', attachment: { type: 'deferred_tools_delta', addedNames: JSON.stringify(['Read', 'mcp__claude_ai_Slack__send', 'mcp__claude_ai_Slack__read', 'mcp__flagsmith__get', 'mcp__claude_ai_Box__authenticate', 'mcp__claude_ai_Box__complete_authentication']), failedMcpServers: JSON.stringify([{ name: 'team-tools-local', errorCode: 'ECONNREFUSED' }]), pendingMcpServers: '[]' } }),
    line({ type: 'user', permissionMode: 'auto', timestamp: '2026-12-09T14:00:00Z', message: { content: 'salut' } }),
  ].join(''));
  const sent = [];
  let screen = '';
  const herdr = { prompt: async (p, t) => sent.push(['prompt', t]), sendKeys: async (p, k) => sent.push(['keys', k]), read: async () => screen };
  const input = { model: { id: 'claude-opus-5-5', display_name: 'Opus 5.5' }, effort: { level: 'medium' } };
  let clock = Date.parse('2026-12-09T15:00:00Z');
  const c = createControls({ herdr, transcriptPath: () => path, statusInputOf: () => input, settingsPath, now: () => clock, wait: async () => {} });
  return { c, sent, path, settingsPath, input, setScreen: (s) => (screen = s), tick: (ms) => (clock += ms) };
}
const row = { sessionId: 's1', pane: 'w1:p1' };

test('connectors: one per server, with its tools, and the failed ones first', () => {
  const { c } = setup();
  assert.deepEqual(c.state('s1').connectors, [
    { name: 'team-tools-local', state: 'failed', why: 'ECONNREFUSED' },
    { name: 'claude.ai Slack', state: 'connected', tools: 2 },
    { name: 'easel', state: 'connected', tools: 0 },
    { name: 'flagsmith', state: 'connected', tools: 1 },
    { name: 'claude.ai Box', state: 'signin', tools: 0 },
  ]);
});

test('effort reads auto until /effort picks a level, and a level is chosen for this session only', async () => {
  const { c, sent, path } = setup();
  assert.deepEqual(c.state('s1').effort, { level: 'medium', isAuto: true });
  await c.setEffort(row, 'max');
  assert.deepEqual(sent, [['prompt', '/effort'], ['keys', ['Right', 'Right', 'Right']], ['keys', ['s']]]);
  appendFileSync(path, line({ type: 'user', message: { content: '<command-name>/effort</command-name>\n<command-message>effort</command-message>\n<command-args></command-args>' } }));
  assert.equal(c.state('s1').effort.isAuto, true, 'the picker alone says nothing yet');
  appendFileSync(path, line({ type: 'user', message: { content: '<local-command-stdout>Set effort level to max (this session only): Deepest reasoning</local-command-stdout>' } }));
  assert.equal(c.state('s1').effort.isAuto, false);
  appendFileSync(path, line({ type: 'user', message: { content: '<local-command-stdout>Effort level set to auto</local-command-stdout>' } }));
  assert.equal(c.state('s1').effort.isAuto, true);
});

test('permission mode: Shift+Tab presses are counted until the transcript records the mode again', async () => {
  const { c, sent, path, tick } = setup();
  assert.equal(c.state('s1').permission.mode, 'auto');
  await c.setPermission(row, 'acceptEdits');
  assert.deepEqual(sent.at(-1), ['keys', ['Shift+Tab', 'Shift+Tab']]);
  assert.equal(c.state('s1').permission.mode, 'acceptEdits');
  await c.setPermission(row, 'plan');
  assert.deepEqual(sent.at(-1), ['keys', ['Shift+Tab']]);
  tick(60_000);
  appendFileSync(path, line({ type: 'user', permissionMode: 'plan', timestamp: '2026-12-09T15:05:00Z', message: { content: 'x' } }));
  assert.equal(c.state('s1').permission.mode, 'plan');
});

test('a model switch confirms the cache dialog and puts the default model back', async () => {
  const { c, sent, settingsPath, setScreen } = setup();
  const original = readFileSync(settingsPath, 'utf8');
  const herdr = { prompt: async (p, t) => { sent.push(['prompt', t]); writeFileSync(settingsPath, JSON.stringify({ model: 'sonnet', theme: 'dark' })); }, sendKeys: async (p, k) => sent.push(['keys', k]), read: async () => 'Switch model?' };
  const c2 = createControls({ herdr, transcriptPath: () => '/nope', statusInputOf: () => ({}), settingsPath, wait: async () => {} });
  await c2.setModel(row, 'sonnet');
  assert.deepEqual(sent, [['prompt', '/model sonnet'], ['keys', ['Enter']]]);
  assert.deepEqual(JSON.parse(readFileSync(settingsPath, 'utf8')), JSON.parse(original));
});
