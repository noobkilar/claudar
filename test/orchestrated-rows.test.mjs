import './team-profile.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { familyTreeOf, sessionKindOf, orchestratorChildRows, rowMarkOf, childrenAwaitingDeveloper } from '../web/format.js';

const row = (sessionId, pane) => ({ sessionId, pane, status: 'idle' });
const ids = (rows) => rows.map((r) => r.sessionId);

test('one list: the sessions an orchestrator started sit under it, the others stay at the top', () => {
  const rows = [row('master', 'p1'), row('child', 'p2'), row('starting', 'p3'), row('mine', 'p4')];
  const orchestrators = [{ pane: 'p1', sessionId: 'master', children: [{ sessionId: 'child', pane: 'p2' }, { sessionId: null, pane: 'p3' }] }];
  const tree = familyTreeOf(rows, orchestrators);
  assert.deepEqual(ids(tree.top), ['master', 'mine']);
  assert.deepEqual(ids(tree.childrenOf.get(rows[0])), ['child', 'starting']);
  assert.deepEqual(rows.map((r) => sessionKindOf(r, orchestrators)), ['orchestrator', 'sub', 'sub', null]);
});

test('a sub-session whose orchestrator is closed stands on its own, still marked', () => {
  const rows = [row('child', 'p2')];
  const orchestrators = [{ pane: 'gone', sessionId: 'master', children: [{ sessionId: 'child', pane: 'p2' }] }];
  assert.deepEqual(ids(familyTreeOf(rows, orchestrators).top), ['child']);
  assert.equal(sessionKindOf(rows[0], orchestrators), 'sub');
});

test('a pane herdr gave to another session is no sub-session', () => {
  const orchestrators = [{ pane: 'gone', sessionId: 'master', children: [{ sessionId: 'closed', pane: 'p2' }] }];
  assert.deepEqual(orchestratorChildRows(orchestrators[0], [row('new', 'p2')]), []);
  assert.equal(sessionKindOf(row('new', 'p2'), orchestrators), null);
});

test('the mark of a row', () => {
  assert.deepEqual(rowMarkOf('orchestrator', false), { isLine: false, icon: 'orchestration' });
  assert.deepEqual(rowMarkOf('orchestrator', true), { isLine: true, icon: 'orchestration' });
  assert.deepEqual(rowMarkOf('sub', true), { isLine: true, icon: null });
  assert.deepEqual(rowMarkOf('sub', false), { isLine: false, icon: 'sub' });
  assert.deepEqual(rowMarkOf(null, false), { isLine: false, icon: null });
});

test('the sub-sessions waiting on a permission or a dialog are the ones the orchestrator cannot answer', () => {
  const children = [{ sessionId: 'a', status: 'blocked' }, { sessionId: 'b', status: 'working' }, { sessionId: 'c', status: 'idle' }, { sessionId: 'd', status: 'blocked' }];
  assert.deepEqual(ids(childrenAwaitingDeveloper(children)), ['a', 'd']);
  assert.deepEqual(childrenAwaitingDeveloper([]), []);
});
