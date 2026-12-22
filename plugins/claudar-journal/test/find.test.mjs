import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ticketMoments } from '../src/find.mjs';

const block = (session, start, end, ticket, extra = {}) => ({ id: `${session}~${start}`, start, end, activeMinutes: (Date.parse(end) - Date.parse(start)) / 60000, ticket, repo: 'api', branch: `stories/${ticket}-x`, ...extra });
const lane = (session, blocks) => ({ session, repo: 'api', blocks });

test('every moment a ticket was worked on, grouped by day then session, with the time spent', () => {
  const days = [
    { day: '2026-11-05', lanes: [lane('a', [block('a', '2026-11-05T14:00:00Z', '2026-11-05T14:30:00Z', 'ABC-1'), block('a', '2026-11-05T15:00:00Z', '2026-11-05T15:10:00Z', 'ABC-2')])], titles: { a: { title: 'Liste V3' } } },
    { day: '2026-11-06', lanes: [lane('a', [block('a', '2026-11-06T13:00:00Z', '2026-11-06T13:20:00Z', 'ABC-1')]), lane('b', [block('b', '2026-11-06T18:00:00Z', '2026-11-06T18:45:00Z', 'ABC-1')])], titles: { b: { title: 'Revue' } } },
  ];
  const r = ticketMoments({ ticket: 'abc-1', days, answers: [] });
  assert.equal(r.ticket, 'ABC-1');
  assert.equal(r.totalMinutes, 95);
  assert.deepEqual(r.days.map((d) => [d.day, d.minutes, d.sessions.map((s) => [s.session, s.title, s.moments.length])]), [
    ['2026-11-05', 30, [['a', 'Liste V3', 1]]],
    ['2026-11-06', 65, [['a', null, 1], ['b', 'Revue', 1]]],
  ]);
  assert.deepEqual(r.days[0].sessions[0].moments[0], { start: '2026-11-05T14:00:00Z', end: '2026-11-05T14:30:00Z', activeMinutes: 30 });
});

test('a block attached to the ticket by an answer is found, and one moved away by an answer is not', () => {
  const days = [{ day: '2026-11-05', lanes: [lane('a', [block('a', '2026-11-05T14:00:00Z', '2026-11-05T14:30:00Z', null), block('a', '2026-11-05T15:00:00Z', '2026-11-05T15:10:00Z', 'ABC-1')])], titles: {} }];
  const answers = [
    { day: '2026-11-05', target: 'block:a~2026-11-05T14:00:00Z', kind: 'ticket', value: 'ABC-1' },
    { day: '2026-11-05', target: 'block:a~2026-11-05T15:00:00Z', kind: 'ticket', value: 'ABC-9' },
  ];
  const r = ticketMoments({ ticket: 'ABC-1', days, answers });
  assert.deepEqual(r.days[0].sessions[0].moments.map((m) => m.start), ['2026-11-05T14:00:00Z']);
});

test('a ticket never worked on gives no day and no minutes', () => {
  assert.deepEqual(ticketMoments({ ticket: 'ABC-404', days: [], answers: [] }), { ticket: 'ABC-404', totalMinutes: 0, days: [] });
});

test('moments of one session a few minutes apart read as one', () => {
  const days = [{ day: '2026-11-06', lanes: [lane('a', [
    block('a', '2026-11-06T13:00:00Z', '2026-11-06T13:10:00Z', 'ABC-1'),
    block('a', '2026-11-06T13:13:00Z', '2026-11-06T13:20:00Z', 'ABC-1'),
    block('a', '2026-11-06T14:00:00Z', '2026-11-06T14:05:00Z', 'ABC-1'),
  ])], titles: {} }];
  const [s] = ticketMoments({ ticket: 'ABC-1', days, answers: [] }).days[0].sessions;
  assert.deepEqual(s.moments.map((m) => [m.start, m.end, m.activeMinutes]), [
    ['2026-11-06T13:00:00Z', '2026-11-06T13:20:00Z', 17],
    ['2026-11-06T14:00:00Z', '2026-11-06T14:05:00Z', 5],
  ]);
});

test('the tickets of the recent days, the latest first, with their titles when known', async () => {
  const { recentTickets } = await import('../src/find.mjs');
  const days = [
    { day: '2026-11-05', lanes: [lane('a', [block('a', '2026-11-05T14:00:00Z', '2026-11-05T14:30:00Z', 'ABC-1'), block('a', '2026-11-05T15:00:00Z', '2026-11-05T15:10:00Z', null)])] },
    { day: '2026-11-06', lanes: [lane('b', [block('b', '2026-11-06T13:00:00Z', '2026-11-06T13:20:00Z', 'ABC-2')])] },
  ];
  assert.deepEqual(recentTickets(days, { 'ABC-2': { title: 'Revue' } }), [
    { ticket: 'ABC-2', title: 'Revue', last: '2026-11-06', minutes: 20 },
    { ticket: 'ABC-1', title: null, last: '2026-11-05', minutes: 30 },
  ]);
});
