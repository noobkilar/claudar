// The developer's own sources: each executable in a directory is run with the day and prints one JSON
// event per line. Nothing ships in the plugin; a workstation adds what it has.
import { accessSync, constants, existsSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const TIMEOUT_MS = 10000;

function executable(path) {
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function eventsOf(source, out) {
  const events = [];
  for (const raw of out.split('\n')) {
    let e;
    try {
      e = JSON.parse(raw);
    } catch {
      continue;
    }
    const start = Date.parse(e?.at);
    const end = Date.parse(e?.end);
    if (!(start < end) || typeof e.title !== 'string') continue;
    events.push({ source, at: e.at, end: e.end, title: e.title, detail: typeof e.detail === 'string' ? e.detail : null, ticket: typeof e.ticket === 'string' ? e.ticket : null });
  }
  return events;
}

export function readSources(dir, day) {
  const result = { events: [], errors: [] };
  if (!existsSync(dir)) return result;
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (!executable(path)) continue;
    try {
      result.events.push(...eventsOf(name, execFileSync(path, [day], { encoding: 'utf8', timeout: TIMEOUT_MS, stdio: ['ignore', 'pipe', 'pipe'] })));
    } catch (e) {
      result.errors.push({ source: name, message: String(e.stderr || e.message).trim().slice(0, 300) });
    }
  }
  return result;
}
