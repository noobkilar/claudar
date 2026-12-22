import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { voiceRoutes } from '../server/voiceroutes.mjs';

function rig() {
  const calls = [];
  const dictation = {
    status: async (...args) => { calls.push(['status', ...args]); return { status: 'ready', reason: null }; },
    start: async (...args) => { calls.push(['start', ...args]); return { isRecording: true, status: 'ready', reason: null }; },
    peek: async () => ({ text: 'Dans le fond', isRecording: true }),
    stop: async () => ({ text: 'Dans le fond, voilà' }),
  };
  return { calls, routes: voiceRoutes({ dictation, openTrustTab: async () => calls.push(['trust']) }) };
}
const url = (path) => new URL(path, 'http://127.0.0.1');

test('the dictation routes hand the language to the voice session and return what it says', async () => {
  const { routes, calls } = rig();
  assert.deepEqual((await routes['GET /dictation']({ url: url('/dictation?language=french&fallback=english') })).json, { status: 'ready', reason: null });
  assert.equal((await routes['POST /dictation/start']({ body: { language: '', fallback: 'french' } })).json.isRecording, true);
  assert.deepEqual((await routes['POST /dictation/peek']({ body: {} })).json, { text: 'Dans le fond', isRecording: true });
  assert.deepEqual((await routes['POST /dictation/stop']({ body: {} })).json, { text: 'Dans le fond, voilà' });
  assert.deepEqual(calls, [['status', 'french', 'english'], ['start', '', 'french']]);
});

test('a language that is not a plain name is ignored', async () => {
  const { routes, calls } = rig();
  await routes['GET /dictation']({ url: url('/dictation?language=%22%7D%7B') });
  await routes['POST /dictation/start']({ body: { language: { a: 1 } } });
  assert.deepEqual(calls, [['status', '', ''], ['start', '', '']]);
});

test('trusting the folder only opens a terminal on it', async () => {
  const { routes, calls } = rig();
  assert.deepEqual((await routes['POST /dictation/trust']({ body: {} })).json, { ok: true });
  assert.deepEqual(calls, [['trust']]);
});
