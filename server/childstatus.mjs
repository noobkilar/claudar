import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runtimeRoot } from './runtimeroot.mjs';

// What an orchestrator is told of its sub-sessions' statuses, without waking it up: two files Claudar
// keeps current and its hooks print. `changed` is taken by its next turn, `all` by a start, a resume
// or a compaction.

const CLOSED_SHOWN = 5;
const TITLE_CHARS = 80;
// Seen while a session starts or is compacted: it says nothing of its work.
export const isPassing = (status) => !status || status === 'unknown' || status === 'compacting';

const WORDS = { done: 'idle', blocked: 'blocked, waits on the developer' };
const wordOf = (status) => WORDS[status] ?? status;

const defaultRuntime = () => runtimeRoot();
const quoted = (path) => `'${path.replaceAll("'", "'\\''")}'`;

export function statusPaths(orchestratorId, runtime = defaultRuntime()) {
  const base = join(runtime, 'claudar', `statuses-${orchestratorId}`);
  return { all: `${base}.txt`, changed: `${base}-changed.txt` };
}

export function statusHooks({ all, changed }) {
  const told = quoted(`${changed}.told`);
  const hook = (command) => [{ hooks: [{ type: 'command', command }] }];
  return {
    UserPromptSubmit: hook(`mv ${quoted(changed)} ${told} 2>/dev/null && cat ${told}; true`),
    SessionStart: hook(`mv ${quoted(changed)} ${told} 2>/dev/null; cat ${quoted(all)} 2>/dev/null; true`),
  };
}

const lineOf = ({ title, repo, status }) => `- ${String(title ?? repo ?? '').replace(/\s+/g, ' ').trim().slice(0, TITLE_CHARS)}${repo ? ` (${repo})` : ''}: ${status}`;
const textOf = (heading, children) => (children.length ? `[claudar] ${heading}\n${children.map(lineOf).join('\n')}\n` : '');

function replaceFile(path, text) {
  if (!text) return rmSync(path, { force: true });
  writeFileSync(`${path}.tmp`, text, { mode: 0o600 });
  renameSync(`${path}.tmp`, path);
}

export function createStatusFiles({ runtime = defaultRuntime() } = {}) {
  const written = new Map();

  // `children` is [{ sessionId, title, repo, status, closedAt }], a closed one with the status `closed`.
  // What was told is kept on the orchestrator. True when that changed.
  function sync(o, children) {
    const paths = statusPaths(o.id, runtime);
    mkdirSync(join(runtime, 'claudar'), { recursive: true, mode: 0o700 });
    const before = JSON.stringify([o.told, o.telling]);
    // The hook moves the file to `.told`: a file gone with no `.told` was lost (a reboot), not read.
    const told = { ...o.told, ...(o.telling && !existsSync(paths.changed) && existsSync(`${paths.changed}.told`) ? o.telling : {}) };
    const known = children.map((c) => ({ ...c, status: isPassing(c.status) ? null : wordOf(c.status) }));
    // Closed before it was ever followed here: nothing new.
    for (const c of known) if (c.status === 'closed' && !o.telling?.[c.sessionId] && !o.seen?.[c.sessionId]) told[c.sessionId] ??= 'closed';
    const changed = known.filter((c) => c.status && told[c.sessionId] !== c.status);
    const closed = known.filter((c) => c.status === 'closed').sort((a, b) => (a.closedAt ?? '').localeCompare(b.closedAt ?? '')).slice(-CLOSED_SHOWN);
    const all = known.filter((c) => c.status !== 'closed' || closed.includes(c)).map((c) => ({ ...c, status: c.status ?? 'starting or compacting' }));
    const texts = { all: textOf('Your sessions now:', all), changed: textOf('Sessions whose status changed since your last turn:', changed) };
    const last = written.get(o.id);
    if (last?.all !== texts.all || (texts.all && !existsSync(paths.all))) replaceFile(paths.all, texts.all);
    if (last?.changed !== texts.changed || Boolean(texts.changed) !== existsSync(paths.changed)) replaceFile(paths.changed, texts.changed);
    written.set(o.id, texts);
    const ids = new Set(children.map((c) => c.sessionId));
    o.told = Object.fromEntries(Object.entries(told).filter(([id]) => ids.has(id)));
    o.telling = changed.length ? Object.fromEntries(changed.map((c) => [c.sessionId, c.status])) : null;
    return JSON.stringify([o.told, o.telling]) !== before;
  }

  // An id can be given again: the next orchestrator must not read these.
  function forget(orchestratorId) {
    const { all, changed } = statusPaths(orchestratorId, runtime);
    for (const path of [all, changed, `${changed}.told`]) rmSync(path, { force: true });
    written.delete(orchestratorId);
  }

  return { sync, forget };
}
