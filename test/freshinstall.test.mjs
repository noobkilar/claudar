import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStatusbarSettings } from '../server/statusbar-settings.mjs';
import { createAutoCompact } from '../server/autocompact.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const setup = (content) => {
  const dir = mkdtempSync(join(tmpdir(), 'fresh-'));
  const claudeSettings = join(dir, 'claude', 'settings.json');
  const s = createStatusbarSettings({ stateDir: join(dir, 'state'), claudeSettings, status: dir });
  return { dir, claudeSettings, s };
};

test('with no Claude settings at all, the status line is Claudar\'s', () => {
  const { s, claudeSettings } = setup();
  assert.equal(s.adoptIfNone(), true);
  assert.deepEqual(JSON.parse(readFileSync(claudeSettings, 'utf8')), { statusLine: { type: 'command', command: '~/.local/bin/claudar-statusline' } });
});

test('a status line already configured is never replaced', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fresh-'));
  const claudeSettings = join(dir, 'settings.json');
  const before = JSON.stringify({ statusLine: { type: 'command', command: 'mine.sh' } });
  writeFileSync(claudeSettings, before);
  assert.equal(createStatusbarSettings({ stateDir: dir, claudeSettings, status: dir }).adoptIfNone(), false);
  assert.equal(readFileSync(claudeSettings, 'utf8'), before);
});

test('unreadable settings are left alone', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fresh-'));
  const claudeSettings = join(dir, 'settings.json');
  writeFileSync(claudeSettings, '{ broken');
  assert.equal(createStatusbarSettings({ stateDir: dir, claudeSettings, status: dir }).adoptIfNone(), false);
  assert.equal(readFileSync(claudeSettings, 'utf8'), '{ broken');
});

test('the page bar shows Claudar\'s terminal line when it has no settings of its own', () => {
  const { s } = setup();
  assert.equal(s.pageLine('x'), null);
  s.adoptIfNone();
  assert.equal(typeof s.pageLine('x'), 'string');
});

test('the instruction base is the median of what the open sessions measured', () => {
  const bases = { a: 20_000, b: 40_000, c: 90_000 };
  const ac = createAutoCompact({ herdr: {}, contextOf: () => null, settings: {}, save: () => {}, exists: () => false, baseOf: (id) => (id in bases ? { base: bases[id] } : null) });
  assert.equal(ac.state([{ sessionId: 'a' }, { sessionId: 'b' }, { sessionId: 'c' }, { sessionId: 'unknown' }]).baseTokens, 40_000);
  assert.equal(ac.state([{ sessionId: 'unknown' }]).baseTokens, null);
  assert.equal(ac.state().baseTokens, null);
});

test('a second install says Claudar\'s own status line is already set', () => {
  const home = mkdtempSync(join(tmpdir(), 'sl-'));
  const run = () => spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/adopt-statusline.mjs', import.meta.url))], { env: { PATH: process.env.PATH, HOME: home } }).status;
  assert.deepEqual([run(), run()], [0, 2]);
});
