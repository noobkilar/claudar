import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sessionBuilds, mergeReasons } from '../server/outdated.mjs';

const rows = [{ sessionId: 's1', pane: 'p1' }, { sessionId: 's2', pane: 'p2' }, { sessionId: 's3', pane: null }];
const current = async () => ({ isOutdated: false });

test('with no addon answering, the notice in the terminal decides', async () => {
  const builds = await sessionBuilds({ rows, staleByHook: null, readNotice: async (pane) => pane === 'p2', claudeOf: current });
  assert.deepEqual(builds, {
    p1: { isLayerStale: false, isClaudeOutdated: false, reason: null },
    p2: { isLayerStale: true, isClaudeOutdated: false, reason: null },
  });
});

test('an addon that answers replaces the notice, which is not even read', async () => {
  const builds = await sessionBuilds({ rows, staleByHook: { s1: 'web' }, readNotice: async () => assert.fail('read'), claudeOf: async (pane) => (pane === 'p2' ? { isOutdated: true } : null) });
  assert.deepEqual(builds, {
    p1: { isLayerStale: true, isClaudeOutdated: false, reason: 'web' },
    p2: { isLayerStale: false, isClaudeOutdated: true, reason: null },
  });
});

test('reasons of several addons are joined, and an addon with nothing usable does not count as an answer', () => {
  assert.deepEqual(mergeReasons([{ s1: 'web' }, undefined, { s1: 'global', s2: '' }]), { s1: 'web, global' });
  assert.deepEqual(mergeReasons([{}]), {});
  assert.equal(mergeReasons([]), null);
  assert.equal(mergeReasons([null, undefined, 'x', ['y']]), null);
});
