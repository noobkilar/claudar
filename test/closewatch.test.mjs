import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createCloseWatch, CLOSE_MARKER, closeCheckPrompt } from '../server/closewatch.mjs';

test('closes a session once it replies with the marker after being armed, never before', async () => {
  const hub = new EventEmitter();
  const closed = [];
  const watch = createCloseWatch({ hub, close: async (id) => { closed.push(id); }, delayMs: 0 });
  watch.arm('s1', '2026-12-09T10:00:00Z');
  hub.emit('entries', { sessionId: 's1', entries: [{ kind: 'reply', at: '2026-12-09T09:00:00Z', text: CLOSE_MARKER }] });
  hub.emit('entries', { sessionId: 's2', entries: [{ kind: 'reply', at: '2026-12-09T11:00:00Z', text: CLOSE_MARKER }] });
  hub.emit('entries', { sessionId: 's1', entries: [{ kind: 'reply', at: '2026-12-09T10:01:00Z', text: 'Rien en attente.' }] });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(closed, []);
  assert.equal(watch.isArmed('s1'), true);
  hub.emit('entries', { sessionId: 's1', entries: [{ kind: 'reply', at: '2026-12-09T10:02:00Z', text: `Ajouté au backlog.\n${CLOSE_MARKER}` }] });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(closed, ['s1']);
  assert.equal(watch.isArmed('s1'), false);
  watch.arm('s3', '2026-12-09T10:00:00Z');
  watch.disarm('s3');
  assert.equal(watch.isArmed('s3'), false);
});

test('the prompt names the backlog check and the marker', () => {
  const p = closeCheckPrompt();
  assert.match(p, /claudar-backlog list/);
  assert.match(p, /claudar-backlog add/);
  assert.ok(p.includes(CLOSE_MARKER));
});

test('an armed close is still armed after a restart', () => {
  const store = {};
  createCloseWatch({ hub: new EventEmitter(), close: async () => {}, store }).arm('s1', '2026-12-09T10:00:00Z');
  const after = createCloseWatch({ hub: new EventEmitter(), close: async () => {}, store: JSON.parse(JSON.stringify(store)) });
  assert.equal(after.isArmed('s1'), true);
  after.disarm('s1');
  assert.deepEqual(after.armedIds(), []);
});

test('the close check lists the automation messages before the marker', () => {
  const p = closeCheckPrompt(['Summarise the session', 'Update the ticket']);
  assert.ok(p.indexOf('1. Summarise the session') > 0);
  assert.ok(p.indexOf('2. Update the ticket') < p.indexOf(CLOSE_MARKER));
  assert.doesNotMatch(closeCheckPrompt(), /automations/);
});

test('a session stays closing until its tab is closed', async () => {
  const hub = new EventEmitter();
  let release;
  const watch = createCloseWatch({ hub, close: () => new Promise((r) => { release = r; }), delayMs: 0 });
  watch.arm('s1', '2026-12-09T10:00:00Z');
  hub.emit('entries', { sessionId: 's1', entries: [{ kind: 'reply', at: '2026-12-09T10:02:00Z', text: CLOSE_MARKER }] });
  assert.equal(watch.isClosing('s1'), true);
  await new Promise((r) => setTimeout(r, 5));
  release();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(watch.isClosing('s1'), false);
});
