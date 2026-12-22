import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadState, saveState } from '../server/state.mjs';

test('secret file is created once at mode 0600', () => {
  const dir = join(mkdtempSync(join(tmpdir(), 'state-')), 'nested');
  const a = loadState(dir);
  assert.match(a.secret, /^[0-9a-f]{64}$/);
  assert.equal(statSync(join(dir, 'secret')).mode & 0o777, 0o600);
  assert.equal(loadState(dir).secret, a.secret);
});

test('state round-trips without the secret in state.json', () => {
  const dir = mkdtempSync(join(tmpdir(), 'state-'));
  const s = loadState(dir);
  saveState(dir, { ...s, selected: 's1', addons: ['stats'], keepAlive: { s1: true } });
  const back = loadState(dir);
  assert.deepEqual([back.selected, back.addons, back.keepAlive], ['s1', ['stats'], { s1: true }]);
  assert.equal(readFileSync(join(dir, 'state.json'), 'utf8').includes(s.secret), false);
  assert.equal(statSync(join(dir, 'state.json')).mode & 0o777, 0o600);
});

test('display settings default to empty and round-trip', () => {
  const dir = mkdtempSync(join(tmpdir(), 'state-'));
  const s = loadState(dir);
  assert.deepEqual(s.display, {});
  saveState(dir, { ...s, display: { tool_shell: 'hidden' } });
  assert.deepEqual(loadState(dir).display, { tool_shell: 'hidden' });
});

test('what a module keeps in the state survives a restart: cancelled drafts, orchestrators, auto-compact', () => {
  const dir = mkdtempSync(join(tmpdir(), 'state-'));
  const s = loadState(dir);
  const kept = { cancelledDrafts: { 'slack:Dr1': '2026-12-09T20:00:00Z' }, orchestrators: [{ id: 'o1', children: [] }], proposals: [{ id: 'p' }], autocompact: { s1: { isOn: true } } };
  saveState(dir, { ...s, ...kept });
  const back = loadState(dir);
  for (const [k, v] of Object.entries(kept)) assert.deepEqual(back[k], v, k);
  assert.equal(back.secret, s.secret);
});

test('a state.json cannot plant a secret', () => {
  const dir = mkdtempSync(join(tmpdir(), 'state-'));
  const s = loadState(dir);
  saveState(dir, { ...s });
  const raw = JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8'));
  raw.secret = 'planted'; raw.mcpSecret = 'planted';
  writeFileSync(join(dir, 'state.json'), JSON.stringify(raw));
  const back = loadState(dir);
  assert.equal(back.secret, s.secret);
  assert.equal(back.mcpSecret, s.mcpSecret);
});

test('a new install starts with its addons on, an existing one with all, saved switches win', () => {
  const fresh = mkdtempSync(join(tmpdir(), 'claudar-state-'));
  assert.equal(loadState(fresh).addonSwitches.journal, true);
  const existing = mkdtempSync(join(tmpdir(), 'claudar-state-'));
  writeFileSync(join(existing, 'secret'), 'b'.repeat(64));
  assert.equal(loadState(existing).addonSwitches.journal, true);
  writeFileSync(join(existing, 'state.json'), JSON.stringify({ addonSwitches: { journal: false, hello: false } }));
  const saved = loadState(existing).addonSwitches;
  assert.deepEqual([saved.hello, saved.journal], [false, false]);
});

test('a state file that does not parse is kept aside, not overwritten', () => {
  const dir = mkdtempSync(join(tmpdir(), 'state-'));
  writeFileSync(join(dir, 'state.json'), '{"automations":[');
  const s = loadState(dir);
  saveState(dir, s);
  assert.equal(readFileSync(join(dir, 'state.json.bad'), 'utf8'), '{"automations":[');
});
