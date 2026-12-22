import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_PROFILE } from '../server/profile.mjs';
import { writeProfile } from '../server/profile-edit.mjs';
import { claudeCommand, createLauncher } from '../server/launcher.mjs';
import { writeMasterFiles } from '../server/master.mjs';
import { desktopScreenshot } from '../server/screenshot.mjs';
import { createAutoCompact } from '../server/autocompact.mjs';

test('the defaults are the values Claudar always used', () => {
  assert.equal(DEFAULT_PROFILE.autoCompactWindow, 1_000_000);
  assert.equal(DEFAULT_PROFILE.orchestratorModel, 'sonnet');
  assert.equal(DEFAULT_PROFILE.screenshot, null);
});

test('the launched command carries the chosen window', async () => {
  assert.equal(claudeCommand(400_000), 'CLAUDAR_SESSION=1 CLAUDE_CODE_AUTO_COMPACT_WINDOW=400000 claude --remote-control');
  const typed = [];
  const herdr = { snapshot: async () => ({ workspaces: [{}], panes: [], agents: [] }), createTab: async () => ({ tab_id: 't', root_pane: { pane_id: 'p' } }), sendInput: async (pane, { text }) => typed.push(text) };
  await createLauncher({ herdr, exists: () => true, autoCompactWindow: 400_000 }).start({ cwd: '/x' });
  assert.equal(typed[0], claudeCommand(400_000));
});

test('a window that is not a number never reaches the shell', () => {
  assert.equal(claudeCommand('1; rm -rf ~'), claudeCommand(1_000_000));
  assert.equal(claudeCommand(null), claudeCommand(1_000_000));
});

test('the autocompact state says the window the sessions get', () => {
  const state = (window) => createAutoCompact({ herdr: {}, contextOf: () => null, settings: {}, save: () => {}, exists: () => false, window }).state();
  assert.equal(state(400_000).window, 400_000);
  assert.equal(state(undefined).window, 1_000_000);
});

test('the orchestrator runs on the chosen model, sonnet by default', () => {
  const modelWith = (model) => {
    const { agentsPath } = writeMasterFiles({ port: 1, mcpSecret: 's', orchestratorId: 'o', runtime: mkdtempSync(join(tmpdir(), 'run-')), model });
    return JSON.parse(readFileSync(agentsPath, 'utf8'))['claudar-orchestrator'].model;
  };
  assert.equal(modelWith('opus'), 'opus');
  assert.equal(modelWith(null), 'sonnet');
});

async function shot(options) {
  const calls = [];
  const exec = async (bin, args) => {
    calls.push([bin, ...args]);
    writeFileSync(join(args.at(-1).replace(/\/s\.png$/, ''), 's.png'), 'png');
  };
  await desktopScreenshot({ exec, ...options });
  return calls[0];
}

test('without a setting the screenshot is COSMIC’s, as before', async () => {
  const full = await shot({ commands: null });
  assert.deepEqual(full.slice(0, -1), ['cosmic-screenshot', '--interactive=false', '--modal=false', '--notify=false', '-s']);
  const region = await shot({ commands: {}, isRegion: true });
  assert.deepEqual(region.slice(0, -1), ['cosmic-screenshot', '--interactive=true', '--modal=true', '--notify=false', '-s']);
});

test('a screenshot command of the profile gets the folder in {dir}', async () => {
  const call = await shot({ commands: { command: ' grim   {dir}/s.png ' } });
  assert.equal(call[0], 'grim');
  assert.match(call[1], /claudar-shot-[^/]+\/s\.png$/);
});

test('the window is saved as a whole number within what a model can take', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'p-')), 'profile.json');
  writeProfile({ autoCompactWindow: 400_000, orchestratorModel: 'opus', screenshot: { command: 'grim {dir}/s.png' } }, { path });
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { autoCompactWindow: 400_000, orchestratorModel: 'opus', screenshot: { command: 'grim {dir}/s.png' } });
  for (const bad of ['400000', 'abc', 99_999, 1_000_001, 400_000.5]) assert.throws(() => writeProfile({ autoCompactWindow: bad }, { path }), (e) => e.key === 'autoCompactWindow', String(bad));
});
