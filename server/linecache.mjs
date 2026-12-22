import { existsSync, statSync } from 'node:fs';
import { Tail } from './transcripts.mjs';

// What `pick` keeps of each transcript line, per file and read incrementally: the tabs poll every few
// seconds and a long session's transcript runs to hundreds of MB. `memo` is the file's own scratch.
export function createLineCache(pick, { maxFiles = 12 } = {}) {
  const cache = new Map();
  return (path) => {
    if (!path || !existsSync(path)) return [];
    let entry = cache.get(path);
    if (!entry || statSync(path).size < entry.tail.offset) entry = { tail: new Tail(path), lines: [], memo: {} };
    cache.delete(path);
    cache.set(path, entry);
    while (cache.size > maxFiles) cache.delete(cache.keys().next().value);
    entry.tail.each((line) => {
      const kept = pick(line, entry.memo);
      if (kept !== undefined) entry.lines.push(kept);
    });
    return entry.lines;
  };
}
