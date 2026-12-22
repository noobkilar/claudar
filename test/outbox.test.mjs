import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOutbox, holdsPrompt } from '../server/outbox.mjs';
import { moveSessionSettings } from '../server/cleared.mjs';

const setup = () => {
  const sent = [];
  const state = {};
  let saves = 0;
  const herdr = { prompt: async (pane, text) => { if (text === 'boom') throw new Error('refused'); sent.push([pane, text]); } };
  const outbox = createOutbox({ state, save: () => saves++, herdr });
  return { outbox, sent, state, saves: () => saves };
};

test('messages wait while the session works or waits on a question, then leave together once it rests', async () => {
  const { outbox, sent, state } = setup();
  outbox.hold('s1', { text: 'un', draft: { value: 'un', attached: [] } });
  outbox.hold('s1', { text: 'deux', draft: { value: 'deux', attached: [] } });
  assert.equal(state.outbox.s1.length, 2);
  await outbox.flush([{ sessionId: 's1', pane: 'w1:p1', status: 'blocked' }]);
  assert.deepEqual(sent, []);
  await outbox.flush([{ sessionId: 's1', pane: 'w1:p1', status: 'working' }]);
  assert.deepEqual(sent, []);
  await outbox.flush([{ sessionId: 's1', pane: 'w1:p1', status: 'done' }]);
  assert.deepEqual(sent, [['w1:p1', 'un\n\ndeux']]);
  assert.equal(state.outbox.s1, undefined);
});

test('a held message can be taken back before it leaves', async () => {
  const { outbox, sent } = setup();
  const item = outbox.hold('s1', { text: 'oups', draft: { value: 'oups', attached: [] } });
  assert.deepEqual(outbox.take('s1', item.id).draft, { value: 'oups', attached: [] });
  assert.equal(outbox.take('s1', item.id), null);
  await outbox.flush([{ sessionId: 's1', pane: 'w1:p1', status: 'idle' }]);
  assert.deepEqual(sent, []);
});

test('a refused message stays held with its error, and does not block the session forever', async () => {
  const { outbox, state } = setup();
  outbox.hold('s1', { text: 'boom', draft: { value: 'boom', attached: [] } });
  await outbox.flush([{ sessionId: 's1', pane: 'w1:p1', status: 'done' }]);
  assert.equal(state.outbox.s1[0].error, 'refused');
});

test('a session that left herdr keeps its messages', async () => {
  const { outbox, state } = setup();
  outbox.hold('gone', { text: 'x', draft: { value: 'x', attached: [] } });
  await outbox.flush([]);
  assert.equal(state.outbox.gone.length, 1);
});

test('a message is held while the session works or waits on a question, so it stays editable in Claudar', () => {
  assert.equal(holdsPrompt('working'), true);
  assert.equal(holdsPrompt('blocked'), true);
});

test('a slash command or a shell command leaves on its own, between the joined messages', async () => {
  const { outbox, sent } = setup();
  for (const text of ['a', 'b', '/compact', '! ls', 'c']) outbox.hold('s1', { text, draft: { value: text, attached: [] } });
  await outbox.flush([{ sessionId: 's1', pane: 'w1:p1', status: 'idle' }]);
  assert.deepEqual(sent.map(([, t]) => t), ['a\n\nb', '/compact', '! ls', 'c']);
});

test('every built-in command opens at once; skills, plugin commands and the built-ins that start a turn wait', async () => {
  const { opensPanel } = await import('../server/outbox.mjs');
  for (const text of ['/usage', ' /context', '/model opus', '/doctor', '/btw une question']) assert.equal(opensPanel(text, ['relaunch']), true, text);
  for (const text of ['/compact', '/clear', '/relaunch', '/mr-review:review-mr 12', '/exit', 'bonjour', '! ls', '/usage\net la suite']) assert.equal(opensPanel(text, ['relaunch']), false, text);
});

const clearedWhileSending = async (texts, settle) => {
  const state = { keepAlive: {}, selected: null };
  const prompts = [];
  const emitted = [];
  const herdr = { prompt: (pane, text) => new Promise((resolve, reject) => prompts.push({ text, resolve, reject })) };
  const outbox = createOutbox({ state, save: () => {}, herdr });
  outbox.events.on('sent', (e) => emitted.push(e.item.text));
  for (const text of texts) outbox.hold('s1', { text });
  const first = outbox.flush([{ sessionId: 's1', pane: 'w1:p1', status: 'idle' }]);
  moveSessionSettings(state, ['s1'], 's2');
  const second = outbox.flush([{ sessionId: 's2', pane: 'w1:p1', status: 'idle' }]);
  for (let i = 0; i < texts.length + 1; i++) {
    prompts.slice(i).forEach((p) => settle(p));
    await new Promise((resolve) => setImmediate(resolve));
  }
  await Promise.all([first, second]);
  return { state, emitted, sent: prompts.map((p) => p.text) };
};

test('a batch in flight when its session is cleared leaves once, and the rest follows', async () => {
  const { state, sent, emitted } = await clearedWhileSending(['/clear', 'next'], (p) => p.resolve());
  assert.deepEqual(sent, ['/clear', 'next']);
  assert.deepEqual(emitted, ['/clear', 'next']);
  assert.deepEqual(state.outbox, {});
});

test('a refusal of a moved batch marks the message where it now is', async () => {
  const { state, sent } = await clearedWhileSending(['/clear', 'next'], (p) => p.reject(new Error('refused')));
  assert.deepEqual(sent, ['/clear']);
  assert.deepEqual(Object.keys(state.outbox), ['s2']);
  assert.deepEqual(state.outbox.s2.map((x) => x.error), ['refused', undefined]);
});
