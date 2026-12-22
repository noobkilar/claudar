import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clearedFromOf, headClearedFromOf, lineageOf, moveSessionSettings } from '../server/cleared.mjs';
import { successorOf, pendingAfterClear, goneAncestorsOf } from '../web/cleared.js';
import { S } from '../web/api.js';
import { applySessionTabs, carrySessionTabs } from '../web/dock.js';
import { recallUi, rememberUi } from '../web/uistate.js';

const entry = (id, via = 'clear') => ({ type: 'claude_code_session', id, via });
const derivedFrom = (sessionId, ...sessions) => ({ type: 'derived-from', v: 1, sessionId, sessions });

test('only a clear entry of a derived-from line counts', () => {
  assert.deepEqual(clearedFromOf(derivedFrom('s2', entry('s1'))), ['s1']);
  assert.deepEqual(clearedFromOf(derivedFrom('s2', entry('s1', 'compact'))), []);
  assert.deepEqual(clearedFromOf({ type: 'user', sessions: [entry('s1')] }), []);
  assert.deepEqual(clearedFromOf(null), []);
});

test("the session's own id is never its parent", () => {
  assert.deepEqual(clearedFromOf(derivedFrom('s3', entry('s3'), entry('s2', 'compact'), entry('s1'))), ['s1']);
});

test('only the first clear entry is the parent: the others are left over from /resume', () => {
  assert.deepEqual(clearedFromOf(derivedFrom('s4', entry('s3'), entry('s2'), entry('s2'))), ['s3']);
});

test('a lineage puts ancestors first and survives a cycle', () => {
  const parents = { s3: ['s2'], s2: ['s1'], s1: ['s3'] };
  const parentsOf = (id) => parents[id] ?? [];
  assert.deepEqual(lineageOf(['s3'], parentsOf, 's4'), ['s1', 's2', 's3']);
  assert.deepEqual(lineageOf(['s3', 's2'], parentsOf, 's4'), ['s1', 's2', 's3']);
  assert.deepEqual(lineageOf(['s2'], parentsOf, 's3'), ['s1', 's2']);
});

test('the head of a transcript gives its clear parents', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'cleared-')), 's2.jsonl');
  writeFileSync(path, `${JSON.stringify(derivedFrom('s2', entry('s1')))}\n{"type":"user","message":{"content":"derived-from"}}\n{"derived-from`);
  assert.deepEqual(headClearedFromOf(path), ['s1']);
});

test('a derived-from written after the conversation started is a resume, not a clear', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'cleared-')), 's2.jsonl');
  const lines = [{ type: 'user', message: { content: 'hi' } }, derivedFrom('s2', entry('s1'))];
  writeFileSync(path, lines.map((l) => `${JSON.stringify(l)}\n`).join(''));
  assert.deepEqual(headClearedFromOf(path), []);
});

test('every setting of a cleared session moves to the new id, once', () => {
  const keepAlive = { s1: true };
  const outbox = { s1: [{ text: 'b' }], s0: [{ text: 'a' }], s2: [{ text: 'c' }] };
  const state = { keepAlive, outbox, autocompact: { sessions: { s1: false } }, selected: 's1' };
  assert.equal(moveSessionSettings(state, ['s0', 's1'], 's2'), true);
  assert.deepEqual(keepAlive, { s2: true });
  assert.deepEqual(outbox, { s2: [{ text: 'a' }, { text: 'b' }, { text: 'c' }] });
  assert.deepEqual(state.autocompact.sessions, { s2: false });
  assert.equal(state.selected, 's2');
  assert.equal(state.keepAlive, keepAlive);
  assert.equal(state.outbox, outbox);
  const before = structuredClone(state);
  assert.equal(moveSessionSettings(state, ['s0', 's1'], 's2'), false);
  assert.deepEqual(state, before);
});

test('the newest autocompact switch wins, unless the new session has its own', () => {
  const state = { keepAlive: {}, outbox: {}, autocompact: { sessions: { s0: false, s1: true } }, selected: null };
  moveSessionSettings(state, ['s0', 's1'], 's2');
  assert.deepEqual(state.autocompact.sessions, { s2: true });
  state.autocompact.sessions.s0 = false;
  moveSessionSettings(state, ['s0'], 's2');
  assert.deepEqual(state.autocompact.sessions, { s2: true });
});

test('an unreadable transcript has no clear parents', () => {
  assert.deepEqual(headClearedFromOf(mkdtempSync(join(tmpdir(), 'cleared-'))), []);
});

test('the successor of a session is the row cleared from it', () => {
  const rows = [{ sessionId: 's0', clearedFrom: [] }, { sessionId: 's3', clearedFrom: ['s1', 's2'] }, { sessionId: 's4' }];
  assert.equal(successorOf(rows, 's1'), rows[1]);
  assert.equal(successorOf(rows, 's2'), rows[1]);
  assert.equal(successorOf(rows, 's3'), null);
  assert.equal(successorOf(rows, null), null);
});

test('the /clear sent from the page does not stay pending', () => {
  const items = [{ text: ' /clear ' }, { text: '/clearer' }, { text: 'explain /clear' }];
  assert.deepEqual(pendingAfterClear(items), items.slice(1));
});

test('the open session tabs move to the new id and survive the switch', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  S.layout = { places: { tests: { dock: 'left', order: 0 }, scripts: { dock: 'bottom', order: 0 } }, active: { left: 'tests', bottom: 'scripts' }, collapsed: {}, second: {} };
  S.selected = 's1';
  const before = S.layout;
  carrySessionTabs('s1', 's2');
  applySessionTabs('s1', 's2');
  assert.equal(S.layout, before);

  rememberUi('tabs.bySession', { a1: { tests: true } });
  carrySessionTabs('a1', 'a2');
  assert.deepEqual(recallUi('tabs.bySession'), { a2: { tests: true } });
});

test('after two clears the newest ancestor wins and older memory is dropped', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  S.layout = { places: {}, active: {}, collapsed: {}, second: {} };
  S.selected = 'other';
  rememberUi('tabs.bySession', { s1: { tests: true }, s2: { scripts: true } });
  const row = { sessionId: 's3', clearedFrom: ['s1', 's2'] };
  assert.deepEqual(goneAncestorsOf(row, new Set(['s3'])), ['s2', 's1']);
  assert.deepEqual(goneAncestorsOf(row, new Set(['s2'])), ['s1']);
  for (const fromId of goneAncestorsOf(row, new Set(['s3']))) carrySessionTabs(fromId, 's3');
  assert.deepEqual(recallUi('tabs.bySession'), { s3: { scripts: true } });
});

test('merged pending messages stay in the order they were sent', () => {
  const [first, second, third] = [1, 2, 3].map((at) => ({ text: `m${at}`, at }));
  assert.deepEqual(pendingAfterClear([second, third, first]), [first, second, third]);
});

