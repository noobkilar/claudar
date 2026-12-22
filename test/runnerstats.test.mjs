import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeLink, PRESET_KEYS, NONE, tokensOf, deltaOf, sum, groupBy, facetValue, matchesFilters, presetRange } from '../web/runnerstats.js';

const entry = (over = {}) => ({ at: '2026-12-10T10:00:00Z', caller: 'claudar', purpose: 'explain', repo: null, ref: null, status: 'done', turns: 2, durationMs: 1000, models: ['haiku'], inputTokens: 10, outputTokens: 5, cacheReadTokens: 100, cacheWriteTokens: 1, limits: null, ...over });

test('tokens add the four counters, a missing one counting as zero', () => {
  assert.equal(tokensOf(entry()), 116);
  assert.equal(tokensOf({ inputTokens: 3 }), 3);
});

test('a window gives its estimated points, else the readings difference, never below zero', () => {
  assert.equal(deltaOf({ jobPoints: 0.5, start: 1, end: 9 }), 0.5);
  assert.equal(deltaOf({ start: 10, end: 14 }), 4);
  assert.equal(deltaOf({ start: 90, end: 3 }), 0, 'the window reset during the job');
  assert.equal(deltaOf({ start: null, end: null }), 0);
  assert.equal(deltaOf(null), 0);
});

test('sum counts jobs, failures, tokens, time and the measured windows', () => {
  const rows = [entry(), entry({ status: 'failed', limits: { fiveHour: { start: 1, end: 3 }, sevenDay: { jobPoints: 0.25 } } })];
  assert.deepEqual(sum(rows), { jobs: 2, failed: 1, tokens: 232, cacheRead: 200, cacheWrite: 2, out: 10, ms: 2000, turns: 4, measured: 1, five: 2, week: 0.25 });
});

test('groupBy keeps each key once with the sums of its rows', () => {
  const groups = groupBy([entry(), entry({ purpose: 'translate' }), entry()], (e) => e.purpose);
  assert.deepEqual(groups.map((g) => [g.key, g.jobs]), [['explain', 2], ['translate', 1]]);
});

test('a facet reads a row, with a word for what is missing', () => {
  assert.equal(facetValue('family', entry({ purpose: 'analysis:security' })), 'analysis');
  assert.equal(facetValue('ref', entry()), null);
  assert.equal(facetValue('model', entry({ models: ['a', 'b'] })), 'a, b');
  assert.equal(facetValue('caller', entry({ caller: '' })), null);
});

test('filters keep the rows every facet agrees on, and one facet can be left out', () => {
  const rows = [entry(), entry({ caller: 'board', purpose: 'review' })];
  assert.equal(rows.filter((e) => matchesFilters(e, { caller: 'board' })).length, 1);
  assert.equal(rows.filter((e) => matchesFilters(e, { caller: 'board', purpose: 'explain' })).length, 0);
  assert.equal(rows.filter((e) => matchesFilters(e, { caller: 'board' }, 'caller')).length, 2);
  assert.equal(rows.filter((e) => matchesFilters(e, { ref: NONE })).length, 2, 'a row without a ref matches the none filter');
});

test('presets give the days to read, the month starting on its first', () => {
  const now = new Date('2026-12-15T12:00:00Z');
  assert.deepEqual(presetRange('today', now), ['2026-12-15', '2026-12-15']);
  assert.deepEqual(presetRange('7', now), ['2026-12-09', '2026-12-15']);
  assert.deepEqual(presetRange('month', now), ['2026-12-01', '2026-12-15']);
  assert.deepEqual(presetRange('30', now), ['2026-11-16', '2026-12-15']);
  assert.deepEqual(presetRange('all', now), ['', '']);
});

test('presets are listed from the shortest period to all', () => {
  assert.deepEqual(PRESET_KEYS, ['today', '7', 'month', '30', 'all']);
});

test('a link from the ledger is followed only when it is http or https', () => {
  assert.equal(safeLink('https://github.com/x/y/pull/1'), 'https://github.com/x/y/pull/1');
  assert.equal(safeLink('javascript:alert(1)'), null);
  assert.equal(safeLink('data:text/html,x'), null);
  assert.equal(safeLink(null), null);
});
