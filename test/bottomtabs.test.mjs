import './team-profile.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runningOf } from '../server/bgtasks.mjs';
import { familyShownOf, familyTreeOf, sessionKindOf } from '../web/format.js';

const NOW = Date.parse('2026-12-15T12:00:00Z');

test('the menu lists every kind a bottom tab holds under the session that runs it', () => {
  const running = runningOf({
    status: 'working',
    now: NOW,
    foreground: { id: 'f1', command: 'node build.mjs', startedAt: '2026-12-15T11:59:00Z' },
    tasks: [
      { id: 't1', state: 'running', kind: 'command', command: 'npm test', description: 'tests' },
      { id: 't2', state: 'running', kind: 'command', command: 'sleep 99', description: 'wait' },
      { id: 't3', state: 'running', kind: 'monitor', description: 'watch a file' },
    ],
    subagents: [{ id: 'a1', isRunning: true, description: 'explore' }],
  });
  assert.deepEqual(running.map((r) => r.kind).sort(), ['agent', 'script', 'task', 'test', 'watch']);
  const menu = readFileSync(new URL('../web/menu.js', import.meta.url), 'utf8');
  const declared = /const RUN_KIND = \{([\s\S]*?)\n\};/.exec(menu)[1];
  for (const kind of ['test', 'script', 'task', 'watch', 'agent']) assert.match(declared, new RegExp(`\\b${kind}:`), kind);
});

test('a sub-session stands under its orchestrator in the menu, the fifth kind', () => {
  const rows = [{ sessionId: 'm', pane: 'p1', status: 'idle' }, { sessionId: 'c', pane: 'p2', status: 'working' }];
  const orchestrators = [{ pane: 'p1', sessionId: 'm', children: [{ sessionId: 'c', pane: 'p2' }] }];
  assert.deepEqual(familyTreeOf(rows, orchestrators).childrenOf.get(rows[0]).map((r) => r.sessionId), ['c']);
  assert.equal(sessionKindOf(rows[1], orchestrators), 'sub');
});

test('the sub-sessions tab lists the open ones and those closed in the last ten minutes', () => {
  const family = { history: [
    { sessionId: 'open', closedAt: null },
    { sessionId: 'fresh', closedAt: '2026-12-15T11:55:00Z' },
    { sessionId: 'old', closedAt: '2026-12-15T11:30:00Z' },
  ] };
  const rows = [{ sessionId: 'open', pane: 'p2' }];
  assert.deepEqual(familyShownOf(family, rows, NOW).map((h) => h.sessionId), ['open', 'fresh']);
  assert.deepEqual(familyShownOf(null, rows, NOW), []);
});
