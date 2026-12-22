import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentRunsNow, agentEndedAt } from '../web/format.js';

const NOW = Date.parse('2026-12-13T12:00:00Z');
const agent = (id, startedAt, durationMs, isRunning = false) => ({ id, startedAt, durationMs, isRunning });

test('agentRunsNow keeps the running agents and those ended in the last ten minutes, running first then newest', () => {
  const list = [
    agent('old', '2026-12-13T11:00:00Z', 60_000),
    agent('recent', '2026-12-13T11:40:00Z', 15 * 60_000),
    agent('newer', '2026-12-13T11:58:00Z', 30_000),
    agent('long', '2026-12-13T10:00:00Z', 1_000, true),
  ];
  assert.deepEqual(agentRunsNow(list, NOW).map((a) => a.id), ['long', 'newer', 'recent']);
});

test('agentRunsNow leaves out a finished agent with no known time', () => {
  assert.deepEqual(agentRunsNow([agent('x', null, null)], NOW), []);
});

test('agentEndedAt is the start plus the duration, and nothing while the agent runs', () => {
  assert.equal(agentEndedAt(agent('a', '2026-12-13T11:00:00Z', 60_000)), '2026-12-13T11:01:00.000Z');
  assert.equal(agentEndedAt(agent('b', '2026-12-13T11:00:00Z', 60_000, true)), null);
});
