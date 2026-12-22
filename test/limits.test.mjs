import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readStatus } from '../server/limits.mjs';

test('the newest status line gives the account limits and each session its cache', () => {
  const dir = mkdtempSync(join(tmpdir(), 'status-'));
  writeFileSync(join(dir, 'a.json'), JSON.stringify({ session_id: 'a', at: 10, rate_limits: { five_hour: { used_percentage: 10, resets_at: 99 }, seven_day: { used_percentage: 5 } }, prompt_cache: { warm: true, hit_ratio: 0.8 } }));
  writeFileSync(join(dir, 'b.json'), JSON.stringify({ session_id: 'b', at: 20, rate_limits: { five_hour: { used_percentage: 17, resets_at: 100 }, seven_day: { used_percentage: 19 } }, prompt_cache: { warm: false } }));
  const s = readStatus(dir);
  assert.deepEqual(s.limits, { at: 20, fiveHour: { percent: 17, resetsAt: 100 }, sevenDay: { percent: 19, resetsAt: null } });
  assert.deepEqual(s.cacheBySession.a, { isWarm: true, hitRatio: 0.8, at: 10 });
  assert.equal(s.cacheBySession.b.isWarm, false);
});

test('no status directory gives no limits', () => {
  assert.deepEqual(readStatus('/nonexistent'), { limits: null, cacheBySession: {}, contextBySession: {}, markedSessions: new Set(), paneBySession: {} });
});

test('a session that reports only the weekly limit does not blank the five-hour one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'status-'));
  writeFileSync(join(dir, 'a.json'), JSON.stringify({ session_id: 'a', at: 10, rate_limits: { five_hour: { used_percentage: 8, resets_at: 99 }, seven_day: { used_percentage: 24, resets_at: 200 } } }));
  writeFileSync(join(dir, 'b.json'), JSON.stringify({ session_id: 'b', at: 20, rate_limits: { seven_day: { used_percentage: 17, resets_at: 200 } } }));
  assert.deepEqual(readStatus(dir).limits, { at: 10, fiveHour: { percent: 8, resetsAt: 99 }, sevenDay: { percent: 24, resetsAt: 200 } });
});

test('contextBySession carries the context Claude Code itself reports, and the raw inputs are not statuses', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctx-'));
  writeFileSync(join(dir, 's1.json'), JSON.stringify({ session_id: 's1', at: 1, rate_limits: {}, context_window: { used_percentage: 92, context_window_size: 1000000, current_usage: { input_tokens: 2, cache_creation_input_tokens: 939, cache_read_input_tokens: 365476 } } }));
  writeFileSync(join(dir, 's1.input.json'), JSON.stringify({ session_id: 's1', at: 2 }));
  const status = readStatus(dir);
  // Claude Code's percentage is of the auto-compact window (about 400k on a 1M model), read back.
  assert.deepEqual(status.contextBySession.s1, { percent: 92, size: 1000000, used: 366417, compactWindow: 400000 });
  assert.equal(status.limits.at, 1);
});

test('the percent-per-token rate reads the status time in seconds against spends in milliseconds', async () => {
  const { percentPerToken } = await import('../server/limits.mjs');
  const spends = [[1_000_000, 100], [2_000_000, 300], [9_000_000, 600]];
  const totalBetween = (from, to) => spends.reduce((n, [at, w]) => (at >= from && at <= to ? n + w : n), 0);
  assert.equal(percentPerToken({ percent: 40, start: 0, atSeconds: 2_000, now: 9_999_999 }, totalBetween), 0.1, '400 tokens up to the reading make 40 %');
  assert.equal(percentPerToken({ percent: 40, start: 5_000_000, atSeconds: 2_000, now: 0 }, totalBetween), null);
});

test('the fitted rate goes through every reading of the window, so one more tick barely moves it', async () => {
  const { fittedRate } = await import('../server/limits.mjs');
  assert.equal(fittedRate([]), null);
  assert.equal(fittedRate([[0, 3]]), null);
  const rate = fittedRate([[100, 10], [200, 21], [300, 30]]);
  assert.ok(Math.abs(rate - 0.1014) < 0.001, `rate ${rate}`);
  const next = fittedRate([[100, 10], [200, 21], [300, 30], [400, 41]]);
  assert.ok(Math.abs(next - rate) / rate < 0.01, 'a fourth reading moves the rate by less than 1 %');
});

test('a session at rest rewriting old figures with a fresh time does not pull the limit down', () => {
  const dir = mkdtempSync(join(tmpdir(), 'limits-'));
  writeFileSync(join(dir, 'busy.json'), JSON.stringify({ session_id: 'busy', at: 10, rate_limits: { five_hour: { used_percentage: 66, resets_at: 500 }, seven_day: { used_percentage: 35, resets_at: 900 } } }));
  writeFileSync(join(dir, 'idle.json'), JSON.stringify({ session_id: 'idle', at: 20, rate_limits: { five_hour: { used_percentage: 29, resets_at: 500 }, seven_day: { used_percentage: 30, resets_at: 900 } } }));
  writeFileSync(join(dir, 'old.json'), JSON.stringify({ session_id: 'old', at: 5, rate_limits: { five_hour: { used_percentage: 98, resets_at: 200 } } }));
  assert.deepEqual(readStatus(dir).limits, { at: 10, fiveHour: { percent: 66, resetsAt: 500 }, sevenDay: { percent: 35, resetsAt: 900 } });
});
