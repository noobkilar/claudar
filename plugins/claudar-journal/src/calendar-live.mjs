// The calendar read live from the developer's private iCal address, so a meeting cancelled or
// declined after the fact, even the same day or once it is over, leaves the journal at the next read.
import { execFileSync } from 'node:child_process';
import { existsSync, statSync, writeFileSync, renameSync, chmodSync } from 'node:fs';
import { join } from 'node:path';

const HELPER = new URL('../bin/ics-events.py', import.meta.url).pathname;
const FRESH_MS = 5 * 60 * 1000;

export class CalendarUnavailable extends Error {}

// The meetings of a window in an iCal file, through the Python helper.
export function icsEvents(file, { from, to, email = '' }) {
  let out;
  try {
    out = execFileSync('python3', [HELPER, file, new Date(from).toISOString(), new Date(to).toISOString(), email], { encoding: 'utf8', timeout: 15000, stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    if (e.status === 3) throw new CalendarUnavailable('python3 needs icalendar and recurring_ical_events (sfw pip install --user icalendar recurring-ical-events)');
    throw new CalendarUnavailable(`the iCal feed could not be read: ${String(e.stderr || e.message).split('\n')[0]}`);
  }
  return out.split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

// Downloads the feed at most every five minutes; a failed download keeps the last copy.
export async function fetchIcs(url, dir, { fetchImpl = fetch, now = Date.now() } = {}) {
  const file = join(dir, 'calendar.ics');
  if (existsSync(file) && now - statSync(file).mtimeMs < FRESH_MS) return file;
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, Buffer.from(await res.arrayBuffer()), { mode: 0o600 });
    renameSync(tmp, file);
    chmodSync(file, 0o600);
  } catch (e) {
    if (!existsSync(file)) throw new CalendarUnavailable(`the iCal feed could not be downloaded: ${e.message}`);
  }
  return file;
}
