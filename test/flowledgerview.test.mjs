import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ledgerOf, selectedOf } from '../server/flowledgerview.mjs';

const shipped = JSON.parse(readFileSync(new URL('../flows/default.json', import.meta.url), 'utf8'));
const HEAD = 'a'.repeat(40);
const gatesOf = (view) => Object.fromEntries(view.gates.map((g) => [g.id, g.state]));

const workOf = (id, over = {}) => ({ id, repo: 'api', request: 'Add the export', flow: shipped, planFolder: null, isStopped: false, proofs: {}, sessions: {}, failures: {}, startedAt: '2026-12-17T08:10:00.000Z', ...over });

test('a running, a stopped and a done work take the contract shape', () => {
  const running = workOf('w1', { failures: { plan: 1 }, log: [{ at: 'T', gate: 'plan', outcome: 'fail', text: 'x' }], questions: [{ at: 'T', gate: 'plan', text: 'q?', answeredBy: null }] });
  const stopped = workOf('w2', { isStopped: true });
  const done = workOf('w3', { isDone: true });
  const { works } = ledgerOf([running, stopped, done], 'api', {});
  assert.deepEqual(works.map((w) => [w.id, w.isDone, w.isStopped]), [['w3', true, false], ['w2', false, true], ['w1', false, false]]);
  const view = works[2];
  assert.deepEqual(Object.keys(view), ['id', 'repo', 'request', 'isDone', 'isStopped', 'startedAt', 'gates', 'log', 'questions']);
  assert.equal(view.startedAt, '2026-12-17T08:10:00.000Z');
  assert.deepEqual(view.gates.find((g) => g.id === 'plan'), { id: 'plan', lot: null, state: 'ready', failures: 1 });
  assert.deepEqual([view.log, view.questions], [running.log, running.questions]);
  assert.deepEqual([works[0].log, works[0].questions, works[0].startedAt], [[], [], '2026-12-17T08:10:00.000Z']);
});

test('a work with no start date or log still lists', () => {
  const { startedAt, ...old } = workOf('w1');
  assert.equal(ledgerOf([old], null, {}).works[0].startedAt, null);
});

test('5 works per repo and 30 in all, newest first, a request cut to 200 characters', () => {
  const api = Array.from({ length: 8 }, (_, i) => workOf(`a${i}`, { request: 'r'.repeat(300) }));
  assert.deepEqual(ledgerOf(api, 'api', {}).works.map((w) => w.id), ['a7', 'a6', 'a5', 'a4', 'a3']);
  assert.equal(ledgerOf(api, 'api', {}).works[0].request.length, 200);
  const repos = Array.from({ length: 8 }, (_, r) => Array.from({ length: 5 }, (_, i) => workOf(`r${r}-${i}`, { repo: `repo${r}` }))).flat();
  const all = ledgerOf(repos, null, {}).works;
  assert.equal(all.length, 30);
  assert.equal(all[0].id, 'r7-4');
  assert.equal(selectedOf(repos, 'repo1').length, 5);
  assert.deepEqual(ledgerOf(repos, 'nobody', {}).works, []);
});

test('the states come from the head given, and without one still compute', () => {
  const proofs = { plan: { kind: 'plan', head: HEAD, isClean: true, seq: 1 } };
  const work = workOf('w1', { proofs, planFolder: '/p', seq: 1 });
  assert.equal(gatesOf(ledgerOf([work], null, { w1: HEAD }).works[0]).plan, 'passed');
  assert.equal(gatesOf(ledgerOf([work], null, { w1: null }).works[0]).plan, 'passed');
  assert.equal(gatesOf(ledgerOf([work], null, {}).works[0]).plan, 'passed');
});
