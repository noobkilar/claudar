// Every moment a ticket was worked on, across all the logged days: which day, which session, when.
import { blockAnswer } from './day.mjs';

// Two moments of one session closer than this read as one: a ticket left for a minute is still worked on.
const JOIN_MS = 5 * 60 * 1000;

function joined(moments) {
  const out = [];
  for (const m of moments) {
    const last = out.at(-1);
    if (last && Date.parse(m.start) - Date.parse(last.end) <= JOIN_MS) {
      last.end = m.end;
      last.activeMinutes += m.activeMinutes;
    } else out.push({ ...m });
  }
  return out;
}

// days: [{ day, lanes (from toLanes), titles: { session: { title, automated } } }].
export function ticketMoments({ ticket, days, answers }) {
  const key = ticket.trim().toUpperCase();
  const out = { ticket: key, totalMinutes: 0, days: [] };
  for (const { day, lanes, titles = {} } of days) {
    const sessions = [];
    for (const lane of lanes) {
      const moments = joined(lane.blocks
        .filter((b) => (blockAnswer(answers, lane.session, b)?.value ?? b.ticket)?.toUpperCase() === key)
        .map((b) => ({ start: b.start, end: b.end, activeMinutes: Math.round(b.activeMinutes) })));
      if (!moments.length) continue;
      const info = titles[lane.session] ?? {};
      sessions.push({ session: lane.session, title: info.title ?? null, automated: Boolean(info.automated), repo: lane.repo ?? null, minutes: moments.reduce((m, x) => m + x.activeMinutes, 0), moments });
    }
    if (!sessions.length) continue;
    sessions.sort((a, b) => (a.moments[0].start < b.moments[0].start ? -1 : 1));
    const minutes = sessions.reduce((m, s) => m + s.minutes, 0);
    out.totalMinutes += minutes;
    out.days.push({ day, minutes, sessions });
  }
  return out;
}

// Every ticket of the given days, the most recently worked first, for the search's suggestions.
export function recentTickets(days, statuses = {}) {
  const seen = new Map();
  for (const { day, lanes } of days) {
    for (const lane of lanes) {
      for (const b of lane.blocks) {
        if (!b.ticket) continue;
        const t = seen.get(b.ticket) ?? { ticket: b.ticket, title: statuses[b.ticket]?.title ?? null, last: day, minutes: 0 };
        t.last = day > t.last ? day : t.last;
        t.minutes += Math.round(b.activeMinutes);
        seen.set(b.ticket, t);
      }
    }
  }
  return [...seen.values()].sort((a, b) => (a.last === b.last ? b.minutes - a.minutes : a.last < b.last ? 1 : -1));
}
