import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarize } from '../server/ccusage.mjs';

test('the summary splits today, the last 7 days and this month, and keeps the active block', () => {
  const daily = { daily: [{ period: '2026-11-30', totalCost: 50 }, { period: '2026-12-03', totalCost: 10 }, { period: '2026-12-09', totalCost: 5, totalTokens: 9 }] };
  const blocks = { blocks: [{ isActive: true, startTime: 'a', endTime: 'b', costUSD: 3, burnRate: { costPerHour: 2 }, projection: { totalCost: 4, remainingMinutes: 30 } }] };
  const s = summarize({ daily, blocks, now: new Date(2026, 11, 9, 10) });
  assert.deepEqual([s.today.cost, s.week.cost, s.month.cost], [5, 15, 15]);
  assert.deepEqual(s.block, { start: 'a', end: 'b', cost: 3, tokens: 0, costPerHour: 2, projectedCost: 4, remainingMinutes: 30 });
});

test('summarize: session costs keyed by session id, for today and the last 7 days', () => {
  const sessionsToday = { session: [{ period: 'a', totalCost: 1.5 }, { period: 'b', totalCost: 0 }] };
  const sessionsWeek = { session: [{ period: 'a', totalCost: 9 }, { period: 'c', totalCost: 4 }] };
  const s = summarize({ daily: null, blocks: null, sessionsToday, sessionsWeek, now: new Date(2026, 11, 9, 10) });
  assert.deepEqual(s.sessions, { today: { a: 1.5 }, week: { a: 9, c: 4 } });
  assert.equal(summarize({ daily: null, blocks: null }).sessions, null);
});
