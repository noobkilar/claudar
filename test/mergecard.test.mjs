import './team-profile.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
const { gateButtons } = await import('../web/orchestrator.js');

const labels = (p) => gateButtons(p).map(({ label, action }) => [label, action]);

test('the merge gate offers Merger, Sauter, Arrêter; a retry replaces Merger', () => {
  assert.deepEqual(labels({ gate: 'merge' }), [['Merger', 'send'], ['Sauter', 'skip'], ['Arrêter', 'drop']]);
  assert.deepEqual(labels({ gate: 'merge', isRetry: true }), [['Réessayer', 'send'], ['Sauter', 'skip'], ['Arrêter', 'drop']]);
});

test('another gate keeps Approuver', () => {
  assert.deepEqual(labels({ gate: 'plan' })[0], ['Approuver', 'send']);
});
