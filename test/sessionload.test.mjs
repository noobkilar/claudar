import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadWithRetry } from '../web/sessionload.js';

const fast = { timeoutMs: 20, delaysMs: [1], wait: async () => {} };

test('a failed load is asked again until it answers', async () => {
  const answers = [{ ok: false, status: 404 }, new TypeError('offline'), { ok: true, status: 200, data: 'the session' }];
  const failures = [];
  const data = await loadWithRetry(async () => {
    const a = answers.shift();
    if (a instanceof Error) throw a;
    return a;
  }, { ...fast, isWanted: () => true, onFail: (f) => failures.push(f.reason) });
  assert.equal(data, 'the session');
  assert.deepEqual(failures, ['404', 'offline']);
});

test('a request that never answers is aborted and asked again', async () => {
  let calls = 0;
  const data = await loadWithRetry((signal) => new Promise((resolve, reject) => {
    if (++calls > 1) return resolve({ ok: true, data: 'late but there' });
    signal.addEventListener('abort', () => reject(signal.reason));
  }), { ...fast, isWanted: () => true });
  assert.equal(data, 'late but there');
  assert.equal(calls, 2);
});

test('loading stops once another session is picked', async () => {
  let calls = 0;
  const data = await loadWithRetry(async () => ({ ok: false, status: 500, n: ++calls }), { ...fast, isWanted: () => calls < 3 });
  assert.equal(data, null);
  assert.equal(calls, 3);
});
