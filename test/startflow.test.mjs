import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startFlowOf } from '../web/format.js';

test('a new session keeps its repo, title, and prompt', () => {
  assert.deepEqual(startFlowOf({ kind: 'new', repo: 'api', title: 'T', prompt: 'fais X' }),
    { kind: 'new', repo: 'api', title: 'T', prompt: 'fais X', todo: null });
});

test('the pickers keep their search, Reprendre its tab', () => {
  assert.deepEqual(startFlowOf({ kind: 'ticket', query: 'ABC-9' }), { kind: 'ticket', query: 'ABC-9' });
  assert.deepEqual(startFlowOf({ kind: 'backlog', query: 3 }), { kind: 'backlog', query: '' });
  assert.deepEqual(startFlowOf({ kind: 'recent', tab: 'tickets', query: 'cab' }), { kind: 'recent', tab: 'tickets', query: 'cab' });
  assert.equal(startFlowOf({ kind: 'recent', tab: 'other' }).tab, 'sessions');
});

test('nothing, or something else, reopens nothing', () => {
  for (const v of [null, undefined, 'new', [], { kind: 'delete' }]) assert.equal(startFlowOf(v), null);
});

test('a new session remembers that it starts as an orchestrator', () => {
  assert.equal(startFlowOf({ kind: 'new', isOrchestrator: true }).isOrchestrator, true);
});

test('the backlog window remembers that its task starts as an orchestrator', () => {
  assert.deepEqual(startFlowOf({ kind: 'backlog', query: 'cab', isOrchestrator: true }), { kind: 'backlog', query: 'cab', isOrchestrator: true });
});
