import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layerLineOf } from '../web/format.js';

const row = { pane: 'w1:p1', status: 'idle' };
const fresh = { isStale: false, sessionBuild: null };
const status = (over = {}) => ({ behindCount: 0, installed: { build: '1.32.107', seq: 139 }, latest: { build: '1.32.107', seq: 139 }, run: { state: 'idle', lineCount: 0, lastError: null, exitCode: null }, ...over });
const run = (over) => ({ state: 'idle', lineCount: 0, lastError: null, exitCode: null, ...over });
const view = (over = {}) => layerLineOf({ status: status(), notice: fresh, claude: null, row, isLogOpen: false, ...over });
const chips = (v) => v?.chips.map((c) => c.text) ?? null;

test('nothing to say: no line', () => {
  assert.equal(view(), null);
  assert.equal(view({ status: null }), null);
  assert.equal(view({ status: status({ behindCount: null }) }), null);
});

test('the layer behind: its chip, in the singular and the plural, and « Mettre à jour »', () => {
  assert.deepEqual(chips(view({ status: status({ behindCount: 1 }) })), ['Couche Claude : 1 build en retard']);
  const v = view({ status: status({ behindCount: 6 }) });
  assert.deepEqual(chips(v), ['Couche Claude : 6 builds en retard']);
  assert.equal(v.button.action, 'update');
  assert.equal(v.text, null);
  assert.equal(v.hasLogToggle, false);
});

test('the layer behind and this session on an older Claude Code: two chips, one « Mettre à jour »', () => {
  const v = view({ status: status({ behindCount: 6 }), claude: { running: '2.1.339', newest: '2.1.341', isOutdated: true } });
  assert.deepEqual(chips(v), ['Couche Claude : 6 builds en retard', 'Claude Code : 2.1.339 → 2.1.341']);
  assert.equal(v.button.action, 'update');
});

test('the workstation current, this session on an older Claude Code: its chip and « Relancer »', () => {
  const v = view({ claude: { running: '2.1.339', newest: '2.1.341', isOutdated: true } });
  assert.deepEqual(chips(v), ['Claude Code : 2.1.339 → 2.1.341']);
  assert.equal(v.button.action, 'relaunch');
});

test('a Claude Code that is current, or not known, makes no chip', () => {
  assert.equal(view({ claude: { running: '2.1.341', newest: '2.1.341', isOutdated: false } }), null);
  assert.equal(view({ claude: { running: null, newest: '2.1.341', isOutdated: false } }), null);
});

test('the workstation current, this session on an older layer build: the sentence, with its build or without, and « Relancer »', () => {
  const v = view({ notice: { isStale: true, sessionBuild: '1.32.101' } });
  assert.equal(v.text.tone, 'warning');
  assert.equal(v.button.action, 'relaunch');
});

test('no pane (a closed session): no session chip, no relaunch', () => {
  assert.equal(view({ row: { pane: null }, notice: { isStale: true, sessionBuild: '1.32.101' }, claude: { running: '2.1.339', newest: '2.1.341', isOutdated: true } }), null);
  assert.deepEqual(chips(view({ row: null, status: status({ behindCount: 2 }) })), ['Couche Claude : 2 builds en retard']);
});

test('a run under way: the text, the log toggle, a disabled button', () => {
  const v = view({ status: status({ behindCount: 6, run: run({ state: 'running', lineCount: 3 }) }) });
  assert.equal(v.text.text, 'Mise à jour en cours…');
  assert.equal(v.text.tone, 'running');
  assert.deepEqual(v.button, { action: 'update', isDisabled: true, title: v.button.title });
  assert.equal(v.hasLogToggle, true);
  assert.deepEqual(chips(v), []);
});

test('a failed run: its last error, cut to one line, then its exit code, then nothing; « Réessayer »', () => {
  const failed = (over) => view({ status: status({ behindCount: 6, run: run({ state: 'failed', lineCount: 9, ...over }) }) });
  assert.equal(failed({ lastError: 'sudo: a password is required' }).text.text, 'Mise à jour échouée : sudo: a password is required');
  const long = failed({ lastError: `E: ${'x'.repeat(300)}` });
  assert.ok(long.text.text.length <= 140 && long.text.text.endsWith('…'));
  assert.equal(long.text.title, `E: ${'x'.repeat(300)}`);
  assert.equal(failed({ exitCode: 2 }).text.text, 'Mise à jour échouée (code 2)');
  assert.equal(failed({}).text.text, 'Mise à jour échouée');
  assert.equal(failed({}).button.action, 'retry');
  assert.equal(failed({}).text.tone, 'failed');
});

test('a failed run the workstation has since got past (setup run by hand) no longer shows', () => {
  assert.equal(view({ status: status({ behindCount: 0, run: run({ state: 'failed', exitCode: 1, lineCount: 4 }) }) }), null);
});

test('a finished run: the log stays reachable while it is open, the chips come back if still behind', () => {
  const done = view({ status: status({ run: run({ state: 'succeeded', exitCode: 0, lineCount: 40 }) }), isLogOpen: true });
  assert.equal(done.text.text, 'Mise à jour terminée');
  assert.equal(done.text.tone, 'success');
  assert.equal(done.button, null);
  assert.equal(done.hasLogToggle, true);
  assert.equal(view({ status: status({ run: run({ state: 'succeeded', exitCode: 0, lineCount: 40 }) }) }), null);
  const still = view({ status: status({ behindCount: 1, run: run({ state: 'succeeded', exitCode: 0, lineCount: 40 }) }) });
  assert.deepEqual(chips(still), ['Couche Claude : 1 build en retard']);
  assert.equal(still.hasLogToggle, true);
});

test('after a run, the relaunch line keeps the log reachable', () => {
  const v = view({ status: status({ run: run({ state: 'succeeded', exitCode: 0, lineCount: 40 }) }), notice: { isStale: true, sessionBuild: '1.32.101' } });
  assert.equal(v.button.action, 'relaunch');
  assert.equal(v.hasLogToggle, true);
});

test('a session opened before the update says so, with both builds', () => {
  const v = view({ notice: { isStale: true, sessionBuild: '1.32.101' } });
  assert.equal(v.text.text, 'Ouverte avant la mise à jour (1.32.101 → 1.32.107)');
  assert.equal(view({ notice: { isStale: true, sessionBuild: null } }).text.text, 'Ouverte avant la mise à jour');
});

test('a session with background work is not relaunched with the others', async () => {
  const { relaunchTargetsOf } = await import('../web/format.js');
  const rows = [{ pane: 'w:a', status: 'idle', waitingOn: [{ id: 't1' }] }];
  assert.deepEqual(relaunchTargetsOf(rows, { 'w:a': { isLayerStale: true } }), []);
});

test('the sessions to relaunch together: followed, at rest, behind, never an orchestrator whose sub-session works', async () => {
  const { relaunchTargetsOf } = await import('../web/format.js');
  const builds = {
    'w:a': { isLayerStale: true, isClaudeOutdated: false },
    'w:b': { isLayerStale: false, isClaudeOutdated: true },
    'w:c': { isLayerStale: true, isClaudeOutdated: true },
    'w:d': { isLayerStale: false, isClaudeOutdated: false },
    'w:e': { isLayerStale: true, isClaudeOutdated: false },
    'w:f': { isLayerStale: true, isClaudeOutdated: false },
  };
  const rows = [
    { pane: 'w:a', sessionId: 'a', status: 'idle' },
    { pane: 'w:b', sessionId: 'b', status: 'done' },
    { pane: 'w:c', sessionId: 'c', status: 'working' },
    { pane: 'w:d', sessionId: 'd', status: 'idle' },
    { pane: 'w:e', sessionId: 'e', status: 'idle' },
    { pane: null, sessionId: 'g', status: 'idle' },
    { pane: 'w:f', sessionId: 'f', status: 'blocked' },
  ];
  const targets = relaunchTargetsOf(rows, builds, (r) => r.pane === 'w:e');
  assert.deepEqual(targets.map((r) => r.sessionId), ['a', 'b']);
});

test('addons switched on since the session opened are named, with the relaunch button', () => {
  const v = view({ inactive: ['API', 'Navigateur'] });
  assert.deepEqual(v.chips.map((c) => c.text), ['Pas actif dans cette session : API, Navigateur']);
  assert.equal(v.button.action, 'relaunch');
  assert.equal(view({ inactive: [] }), null);
});

test('a session stale for a reason an addon gave says what changed', () => {
  const v = view({ notice: { isStale: true, sessionBuild: null, reason: 'web, global' } });
  assert.equal(v.text.text, 'Ouverte avant un changement : web, global');
  assert.equal(v.button.action, 'relaunch');
});
