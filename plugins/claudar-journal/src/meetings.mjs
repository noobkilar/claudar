// Meetings from two kinds of sources: `agenda` says what was planned, every other source (a meeting
// recorder) says what happened. One meeting seen by both is shown once.
import { isoSeconds } from './days.mjs';

const PLANNED = 'agenda';
const MAX_PEOPLE = 8;

const overlapMs = (a, b) => Math.max(0, Math.min(Date.parse(a.end), Date.parse(b.end)) - Math.max(Date.parse(a.at), Date.parse(b.at)));

// A recorded meeting keeps its own times and takes the title of the planned event it overlaps most.
// A planned event that was declined is shown only when a recording proves it was attended.
export function pairMeetings(events) {
  const seen = new Set();
  const planned = events.filter((e) => e.source === PLANNED && !seen.has(`${e.at}|${e.title}`) && seen.add(`${e.at}|${e.title}`));
  const paired = new Set();
  const out = [];
  for (const e of events.filter((x) => x.source !== PLANNED)) {
    const best = planned.map((p) => [p, overlapMs(p, e)]).filter(([, ms]) => ms > 0).sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!best) {
      out.push(e);
      continue;
    }
    paired.add(best);
    out.push({ ...e, title: best.title, note: e.title, planned: { title: best.title, at: best.at, end: best.end } });
  }
  for (const p of planned) {
    if (paired.has(p) || p.declined) continue;
    const { declined, ...rest } = p;
    out.push(rest);
  }
  return out;
}

const utc = (value) => (value && !Number.isNaN(Date.parse(value)) ? isoSeconds(Date.parse(value)) : null);

// Accepts the Google Calendar connector's list_events response, or events already trimmed to
// { at, end, title, detail?, declined? }.
export function calendarEvents(input) {
  const raw = Array.isArray(input) ? input : input?.events ?? [];
  return raw.flatMap((e) => {
    if (e.status === 'cancelled') return [];
    const at = utc(e.at ?? e.start?.dateTime);
    const end = utc(e.end?.dateTime ?? (typeof e.end === 'string' ? e.end : null));
    if (!at || !end || end <= at) return [];
    const self = (e.attendees ?? []).find((a) => a.self);
    const people = (e.attendees ?? []).filter((a) => !a.self).slice(0, MAX_PEOPLE).map((a) => a.displayName ?? a.email);
    const detail = e.detail ?? ((people.join(', ') + (e.conferenceUrl ? ' · visio' : '')).replace(/^ · /, '') || null);
    return [{ at, end, title: e.title ?? e.summary ?? '(sans titre)', detail, declined: e.declined ?? self?.responseStatus === 'declined' }];
  });
}
