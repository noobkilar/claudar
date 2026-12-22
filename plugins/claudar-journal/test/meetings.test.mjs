import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendarEvents, pairMeetings } from '../src/meetings.mjs';

const ev = (source, at, end, title, extra = {}) => ({ source, at: `2026-11-06T${at}:00Z`, end: `2026-11-06T${end}:00Z`, title, detail: null, ticket: null, ...extra });

test('a recorded meeting takes the title of the calendar event it overlaps most, and keeps its own times', () => {
  const out = pairMeetings([ev('agenda', '14:00', '14:15', 'DSM (Core)'), ev('agenda', '14:15', '14:45', 'Planning (Core)'), ev('réunions', '14:10', '14:30', "Tour d'équipe", { detail: 'Core team' })]);
  const met = out.find((e) => e.source === 'réunions');
  assert.equal(met.title, 'Planning (Core)');
  assert.equal(met.note, "Tour d'équipe");
  assert.deepEqual([met.at, met.end, met.detail], ['2026-11-06T14:10:00Z', '2026-11-06T14:30:00Z', 'Core team']);
  assert.deepEqual(met.planned, { title: 'Planning (Core)', at: '2026-11-06T14:15:00Z', end: '2026-11-06T14:45:00Z' });
});

test('a paired calendar event is no longer shown on its own, an unpaired one stays', () => {
  const out = pairMeetings([ev('agenda', '14:00', '14:15', 'DSM (Core)'), ev('agenda', '18:00', '18:30', 'Rétro'), ev('réunions', '14:05', '14:20', 'Tour')]);
  assert.deepEqual(out.filter((e) => e.source === 'agenda').map((e) => e.title), ['Rétro']);
});

test('a declined invitation is shown only when a recording proves it was attended', () => {
  const declined = ev('agenda', '16:00', '16:45', 'Sprint Démo', { declined: true });
  assert.deepEqual(pairMeetings([declined]), []);
  const [met] = pairMeetings([declined, ev('réunions', '16:18', '16:31', 'Démo de l’accueil')]);
  assert.equal(met.title, 'Sprint Démo');
  assert.equal('declined' in met, false);
});

test('a recorded meeting that overlaps no calendar event keeps its title, and the same calendar event is listed once', () => {
  const out = pairMeetings([ev('réunions', '19:20', '19:27', 'Setup AI'), ev('agenda', '18:00', '18:30', 'Rétro'), ev('agenda', '18:00', '18:30', 'Rétro')]);
  assert.deepEqual(out.map((e) => e.title).sort(), ['Rétro', 'Setup AI']);
  assert.equal(out.find((e) => e.title === 'Setup AI').note, undefined);
});

test('calendar events are read from the connector response: timed events only, declined flagged, times in UTC', () => {
  const response = {
    events: [
      { summary: 'DSM (Core)', start: { dateTime: '2026-11-06T09:00:00-05:00' }, end: { dateTime: '2026-11-06T09:15:00-05:00' }, conferenceUrl: 'https://meet', attendees: [{ email: 'me@x', self: true, responseStatus: 'accepted' }, { email: 'ada@x' }, { displayName: 'Core team', email: 'gd@x' }] },
      { summary: 'Sprint Démo', start: { dateTime: '2026-11-06T11:00:00-05:00' }, end: { dateTime: '2026-11-06T11:45:00-05:00' }, attendees: [{ email: 'me@x', self: true, responseStatus: 'declined' }] },
      { summary: 'Férié', start: { date: '2026-11-06' }, end: { date: '2026-11-07' } },
      { summary: 'Annulé', status: 'cancelled', start: { dateTime: '2026-11-06T13:00:00-05:00' }, end: { dateTime: '2026-11-06T14:00:00-05:00' } },
    ],
  };
  assert.deepEqual(calendarEvents(response), [
    { at: '2026-11-06T14:00:00Z', end: '2026-11-06T14:15:00Z', title: 'DSM (Core)', detail: 'ada@x, Core team · visio', declined: false },
    { at: '2026-11-06T16:00:00Z', end: '2026-11-06T16:45:00Z', title: 'Sprint Démo', detail: null, declined: true },
  ]);
});

test('calendar events can also be given already trimmed, with any UTC offset', () => {
  assert.deepEqual(calendarEvents([{ at: '2026-11-06T09:00:00-05:00', end: '2026-11-06T09:15:00-05:00', title: 'DSM' }, { title: 'no times' }]), [
    { at: '2026-11-06T14:00:00Z', end: '2026-11-06T14:15:00Z', title: 'DSM', detail: null, declined: false },
  ]);
});
