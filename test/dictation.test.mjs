import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDictation, dictationReason, isMicBlocked } from '../web/dictation.js';

const ok = (data) => ({ ok: true, data });

function rig({ starts = [{ isRecording: true }], peeks = [], stopText = 'final' } = {}) {
  const world = { states: [], writes: [], toasts: [], calls: [], tick: null };
  const backend = {
    dictationStart: async () => { world.calls.push('start'); return ok(starts.length > 1 ? starts.shift() : starts[0]); },
    dictationPeek: async () => ok(peeks.shift() ?? { text: '', isRecording: true }),
    dictationStop: async () => { world.calls.push('stop'); return ok({ text: stopText }); },
    dictationTrust: async () => { world.calls.push('trust'); return ok({ ok: true }); },
  };
  const dictation = createDictation({
    backend, notify: (text) => world.toasts.push(text), sleep: async () => {},
    every: (fn) => { world.tick = fn; return () => { world.tick = null; }; },
    onState: (state) => world.states.push(state),
    write: (text, { isFinal }) => world.writes.push([text, isFinal]),
  });
  return { dictation, world };
}

test('a session still starting is asked again until it records', async () => {
  const { dictation, world } = rig({ starts: [{ isRecording: false, status: 'starting' }, { isRecording: false, status: 'starting' }, { isRecording: true }] });
  await dictation.start();
  assert.equal(world.calls.filter((c) => c === 'start').length, 3);
  assert.deepEqual(world.states, ['starting', 'recording']);
  assert.equal(dictation.isActive, true);
});

test('the text grows while speaking and the settled text replaces it at the end', async () => {
  const { dictation, world } = rig({ peeks: [{ text: 'Dans le', isRecording: true }] });
  await dictation.start();
  await world.tick();
  await dictation.stop();
  assert.deepEqual(world.writes, [['Dans le', false], ['final', true]]);
  assert.equal(world.states.at(-1), 'off');
  assert.equal(dictation.isActive, false);
});

test('releasing before the session is ready records nothing', async () => {
  const { dictation, world } = rig({ starts: [{ isRecording: false, status: 'starting' }] });
  const started = dictation.start();
  await dictation.stop();
  await started;
  assert.equal(world.states.at(-1), 'off');
  assert.deepEqual(world.writes, []);
});

test('a recording that begins after the release is stopped at once', async () => {
  const { dictation, world } = rig();
  const started = dictation.start();
  const stopped = dictation.stop();
  await Promise.all([started, stopped]);
  assert.deepEqual(world.calls, ['start', 'stop']);
  assert.equal(world.tick, null);
});

test('a recording the server ended keeps the text already written', async () => {
  const { dictation, world } = rig({ peeks: [{ text: 'gardé', isRecording: true }, { text: '', isRecording: false }], stopText: '' });
  await dictation.start();
  await world.tick();
  await world.tick();
  assert.deepEqual(world.writes, [['gardé', false], ['gardé', true]]);
  assert.equal(dictation.isActive, false);
});

test('a recording with no text says so', async () => {
  const { dictation, world } = rig({ stopText: '' });
  await dictation.start();
  await dictation.stop();
  assert.deepEqual(world.toasts, ['Rien entendu : vérifie le micro.']);
});

test('an untrusted folder opens the terminal where the developer answers', async () => {
  const { dictation, world } = rig({ starts: [{ isRecording: false, status: 'unavailable', reason: 'folder_not_trusted' }] });
  await dictation.start();
  assert.deepEqual(world.calls, ['start', 'trust']);
  assert.equal(world.states.at(-1), 'off');
});

test('the button is blocked, with its reason, for what a click cannot fix', () => {
  assert.equal(isMicBlocked({ status: 'unavailable', reason: 'no_tmux' }), true);
  assert.equal(isMicBlocked({ status: 'unavailable', reason: 'folder_not_trusted' }), false);
  assert.equal(isMicBlocked({ status: 'starting', reason: null }), false);
  assert.equal(isMicBlocked(null), false);
  assert.match(dictationReason('no_tmux'), /tmux/);
  assert.match(dictationReason('no_recorder'), /enregistreur/);
  assert.equal(isMicBlocked({ status: 'unavailable', reason: 'no_recorder' }), true);
  assert.equal(dictationReason(null), '');
});

test('a second stop waits for the first one, so the final text is there', async () => {
  const { dictation, world } = rig();
  await dictation.start();
  const first = dictation.stop();
  await dictation.stop();
  assert.deepEqual(world.writes, [['final', true]]);
  await first;
});

test('a release before the recording began says nothing was listened to', async () => {
  const { dictation, world } = rig();
  const started = dictation.start();
  await Promise.all([started, dictation.stop()]);
  assert.deepEqual(world.toasts, ['Dictée arrêtée avant d’écouter : attends que le micro soit actif.']);
});

test('a second tab is told a dictation is running', async () => {
  const { dictation, world } = rig({ starts: [{ isRecording: false, status: 'unavailable', reason: 'busy' }] });
  await dictation.start();
  assert.deepEqual(world.toasts, ['Une dictée est déjà en cours dans un autre onglet.']);
});
