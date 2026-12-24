import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layerLineOf } from '../web/format.js';

const row = { pane: 'w1:p1', status: 'idle' };
const view = (over = {}) => layerLineOf({ claude: null, row, ...over });
const chips = (v) => v?.chips.map((c) => c.text) ?? null;
const outdated = { running: '2.1.339', newest: '2.1.341', isOutdated: true };

test('nothing to say: no line', () => {
  assert.equal(view(), null);
  assert.equal(view({ claude: { running: '2.1.341', newest: '2.1.341', isOutdated: false } }), null);
  assert.equal(view({ claude: { running: null, newest: '2.1.341', isOutdated: false } }), null);
});

test('an older Claude Code: its chip and « Relancer »', () => {
  const v = view({ claude: outdated });
  assert.deepEqual([chips(v), v.text, v.canRelaunch], [['Claude Code : 2.1.339 → 2.1.341'], null, true]);
});

test('a session stale for a reason an addon gave says what changed', () => {
  const v = view({ reason: 'web, global' });
  assert.deepEqual([v.text.text, v.canRelaunch], ['Ouverte avant un changement : web, global', true]);
});

test('no pane (a closed session): nothing, no relaunch', () => {
  assert.equal(view({ row: { pane: null }, reason: 'web', claude: outdated, inactive: ['API'] }), null);
  assert.equal(view({ row: null }), null);
});

test('addons switched on since the session opened are named, with the relaunch button', () => {
  const v = view({ inactive: ['API', 'Navigateur'] });
  assert.deepEqual([chips(v), v.canRelaunch], [['Pas actif dans cette session : API, Navigateur'], true]);
});

test('a profile that kept the old setting is sent to the addon, with nothing to relaunch', () => {
  const v = view({ needsAddon: true });
  assert.deepEqual([chips(v), v.canRelaunch], [['Mise à jour de la couche : installe l’addon « Couche Claude »'], false]);
  assert.equal(view({ needsAddon: true, row: null }).canRelaunch, false);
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
