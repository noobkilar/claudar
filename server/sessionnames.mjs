import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Claude Code 2.1.348 writes one <pid>.json per live session there, next to secret .key files that are never opened.
export function sessionFiles(dir) {
  let files;
  try { files = readdirSync(dir); } catch { return []; }
  return files.filter((f) => f.endsWith('.json')).flatMap((file) => {
    try {
      const session = JSON.parse(readFileSync(join(dir, file), 'utf8'));
      return typeof session?.sessionId === 'string' ? [{ ...session, pid: Number(file.slice(0, -'.json'.length)) }] : [];
    } catch {
      // Caught half written: not a session yet.
      return [];
    }
  });
}

// When each live session's Claude process started, by session id.
export function sessionStarts(dir) {
  return new Map(sessionFiles(dir).filter((s) => Number.isFinite(s.startedAt)).map((s) => [s.sessionId, new Date(s.startedAt).toISOString()]));
}

export function sessionNames(dir) {
  return new Map(sessionFiles(dir).filter((s) => typeof s.name === 'string' && s.name).map((s) => [s.sessionId, s.name]));
}
