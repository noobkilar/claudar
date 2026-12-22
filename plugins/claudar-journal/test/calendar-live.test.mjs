import './tmp.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { icsEvents } from '../src/calendar-live.mjs';

const ICS = new URL('./fixtures/calendar.ics', import.meta.url).pathname;
const hasLibs = spawnSync('python3', ['-c', 'import icalendar, recurring_ical_events']).status === 0;

test('a day of an iCal feed: timed meetings only, cancelled ones gone, declined ones flagged', { skip: !hasLibs && 'python3 without icalendar and recurring_ical_events' }, () => {
  const events = icsEvents(ICS, { from: Date.parse('2026-11-06T04:00:00Z'), to: Date.parse('2026-11-07T05:00:00Z'), email: 'me@x.com' });
  assert.deepEqual(events.map((e) => [e.title, e.at, e.declined]), [
    ['DSM (Core)', '2026-11-06T14:00:00Z', false],
    ['Sprint Démo', '2026-11-06T16:00:00Z', true],
    ['Rétro', '2026-11-06T18:00:00Z', false],
  ]);
  assert.equal(events[0].detail, 'Ada · visio');
});

test('one occurrence of a recurring meeting cancelled on its own is gone', { skip: !hasLibs && 'python3 without icalendar and recurring_ical_events' }, () => {
  assert.deepEqual(icsEvents(ICS, { from: Date.parse('2026-11-13T05:00:00Z'), to: Date.parse('2026-11-14T05:00:00Z'), email: 'me@x.com' }), []);
  assert.equal(icsEvents(ICS, { from: Date.parse('2026-11-20T05:00:00Z'), to: Date.parse('2026-11-21T05:00:00Z'), email: 'me@x.com' })[0].title, 'Rétro');
});

test('the feed is downloaded at most every five minutes, and a failed download keeps the last copy', async () => {
  const { mkdtempSync, readFileSync, statSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { fetchIcs } = await import('../src/calendar-live.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'dj-ics-'));
  let calls = 0;
  const ok = async () => { calls++; return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode(`v${calls}`).buffer }; };
  const file = await fetchIcs('https://x/basic.ics', dir, { fetchImpl: ok });
  await fetchIcs('https://x/basic.ics', dir, { fetchImpl: ok });
  assert.equal(calls, 1);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  await fetchIcs('https://x/basic.ics', dir, { fetchImpl: ok, now: Date.now() + 6 * 60 * 1000 });
  assert.equal(readFileSync(file, 'utf8'), 'v2');
  const down = async () => { throw new Error('offline'); };
  await fetchIcs('https://x/basic.ics', dir, { fetchImpl: down, now: Date.now() + 12 * 60 * 1000 });
  assert.equal(readFileSync(file, 'utf8'), 'v2');
  await assert.rejects(fetchIcs('https://x/basic.ics', mkdtempSync(join(tmpdir(), 'dj-ics2-')), { fetchImpl: down }));
});
