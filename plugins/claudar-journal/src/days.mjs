// Local days in a time zone, with no library: activity timestamps are UTC, a journal day is the
// developer's own.

function wallClock(ms, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  );
  return parts;
}

function offsetMs(ms, timeZone) {
  const p = wallClock(ms, timeZone);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}

function localMidnight(day, timeZone) {
  const naive = Date.parse(`${day}T00:00:00Z`);
  let guess = naive - offsetMs(naive, timeZone);
  guess = naive - offsetMs(guess, timeZone);
  return guess;
}

// The instant a local wall time of a day falls on.
export function localInstant(day, hhmm, timeZone) {
  const naive = Date.parse(`${day}T${hhmm}:00Z`);
  let guess = naive - offsetMs(naive, timeZone);
  guess = naive - offsetMs(guess, timeZone);
  return guess;
}

export function nextDay(day) {
  return new Date(Date.parse(`${day}T12:00:00Z`) + 86400000).toISOString().slice(0, 10);
}

export function previousDay(day) {
  return new Date(Date.parse(`${day}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
}

export function dayBounds(day, timeZone) {
  return [localMidnight(day, timeZone), localMidnight(nextDay(day), timeZone)];
}

export function localDay(ms, timeZone) {
  const p = wallClock(ms, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

export function localHHMM(ms, timeZone) {
  const p = wallClock(ms, timeZone);
  return `${p.hour}:${p.minute}`;
}

export function isoSeconds(ms) {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}
