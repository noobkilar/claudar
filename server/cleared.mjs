import { openSync, readSync, closeSync } from 'node:fs';

export function clearedFromOf(line) {
  if (line?.type !== 'derived-from' || !Array.isArray(line.sessions)) return [];
  // Only the first entry is the parent: after a /resume, Claude Code lists unrelated sessions behind it.
  const parent = line.sessions.find((s) => s?.via === 'clear' && s.id && s.id !== line.sessionId);
  return parent ? [parent.id] : [];
}

// /resume appends a derived-from to an old transcript: only one written before the conversation is a clear.
export const isConversationLine = (line) => line?.type === 'user' || line?.type === 'assistant';

const HEAD_BYTES = 1 << 20;

export function headClearedFromOf(path) {
  const buf = Buffer.alloc(HEAD_BYTES);
  let sizeBytes;
  try {
    const fd = openSync(path, 'r');
    try {
      sizeBytes = readSync(fd, buf, 0, buf.length, 0);
    } finally {
      closeSync(fd);
    }
  } catch {
    return [];
  }
  const parents = [];
  for (const raw of buf.toString('utf8', 0, sizeBytes).split('\n')) {
    let line;
    try {
      line = JSON.parse(raw);
    } catch {
      continue;
    }
    if (isConversationLine(line)) break;
    parents.push(...clearedFromOf(line));
  }
  return parents;
}

// Oldest first: each id comes after its own ancestors.
export function lineageOf(ids, parentsOf, sessionId) {
  const seen = new Set([sessionId]);
  const lineage = [];
  const visit = (id) => {
    if (seen.has(id)) return;
    seen.add(id);
    parentsOf(id).forEach(visit);
    lineage.push(id);
  };
  ids.forEach(visit);
  return lineage;
}

export function moveSessionSettings(state, from, to) {
  let hasMoved = false;
  const take = (byId) => {
    const values = from.filter((id) => byId && Object.hasOwn(byId, id)).map((id) => {
      const value = byId[id];
      delete byId[id];
      return value;
    });
    hasMoved ||= values.length > 0;
    return values;
  };
  if (take(state.keepAlive).length) state.keepAlive[to] = true;
  const switches = take(state.autocompact?.sessions);
  if (switches.length) state.autocompact.sessions[to] ??= switches.at(-1);
  const queued = take(state.outbox).flat();
  if (queued.length) state.outbox[to] = [...queued, ...(state.outbox[to] ?? [])];
  if (from.includes(state.selected)) {
    state.selected = to;
    hasMoved = true;
  }
  return hasMoved;
}
