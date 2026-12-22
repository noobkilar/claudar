import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRunnerEntries } from '../server/runnerusage.mjs';
import { runnerRoutes } from '../server/runnerroutes.mjs';

const runner = { base: 'http://127.0.0.1:3021', token: 'tok' };
const answer = (status, body) => async (url, init) => { answer.last = { url: String(url), init }; return new Response(JSON.stringify(body), { status }); };
const failing = async () => { throw new Error('ECONNREFUSED'); };

test('the runner is asked for the period with its own token, and its body comes back as is', async () => {
  const body = { since: '2026-12-01', until: null, entries: [{ jobId: 'j1' }] };
  const fetchImpl = answer(200, body);
  assert.deepEqual(await readRunnerEntries(runner, { since: '2026-12-01', until: null }, { fetchImpl }), body);
  assert.equal(answer.last.url, 'http://127.0.0.1:3021/usage/entries?since=2026-12-01');
  assert.equal(answer.last.init.headers.authorization, 'Bearer tok');
});

test('a date that is not a day is dropped, never forwarded', async () => {
  await readRunnerEntries(runner, { since: '2026-12-01&x=1', until: '../etc' }, { fetchImpl: answer(200, { entries: [] }) });
  assert.equal(answer.last.url, 'http://127.0.0.1:3021/usage/entries?');
});

test('every way the runner can fail has a code', async () => {
  const code = (runnerArg, fetchImpl) => readRunnerEntries(runnerArg, {}, { fetchImpl }).then(() => null, (e) => [e.code, e.status]);
  assert.deepEqual(await code(null, answer(200, {})), ['runner_missing', 503]);
  assert.deepEqual(await code(runner, failing), ['runner_unreachable', 502]);
  assert.deepEqual(await code(runner, answer(401, {})), ['runner_refused', 502]);
  assert.deepEqual(await code(runner, answer(404, {})), ['runner_old', 502]);
  assert.deepEqual(await code(runner, answer(500, {})), ['runner_error', 502]);
});

test('the route answers the entries, or the code and status of the failure', async () => {
  const ok = runnerRoutes({ runner, fetchImpl: answer(200, { entries: [] }) });
  assert.deepEqual((await ok['GET /runner/entries']({ url: new URL('http://x/runner/entries?since=2026-12-01') })).json, { entries: [] });
  const down = runnerRoutes({ runner, fetchImpl: failing });
  assert.deepEqual(await down['GET /runner/entries']({ url: new URL('http://x/runner/entries') }), { status: 502, json: { code: 'runner_unreachable' } });
  const none = runnerRoutes({ runner: null });
  assert.deepEqual(await none['GET /runner/entries']({ url: new URL('http://x/runner/entries') }), { status: 503, json: { code: 'runner_missing' } });
});
