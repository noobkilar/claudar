import { existsSync, openSync, readSync, closeSync, fstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, basename } from 'node:path';

export const projectsRoot = () => join(homedir(), '.claude', 'projects');

export function transcriptPath(sessionId, { root = projectsRoot() } = {}) {
  if (!sessionId || !existsSync(root)) return null;
  for (const dir of readdirSync(root)) {
    const file = join(root, dir, `${sessionId}.jsonl`);
    if (existsSync(file)) return file;
  }
  return null;
}

const CHUNK = 1 << 20;

// Bytes are buffered, never decoded mid-line: a multi-byte character split across two writes
// stays intact. Read a chunk at a time, so a 100 MB transcript never sits in memory whole.
export class Tail {
  constructor(path, { chunkBytes = CHUNK } = {}) {
    this.path = path;
    this.chunkBytes = chunkBytes;
    this.offset = 0;
    this.pending = Buffer.alloc(0);
  }

  each(onLine) {
    if (!this.path || !existsSync(this.path)) return;
    const fd = openSync(this.path, 'r');
    try {
      const size = fstatSync(fd).size;
      if (size < this.offset) {
        this.offset = 0;
        this.pending = Buffer.alloc(0);
      }
      while (this.offset < size) {
        const buf = Buffer.alloc(Math.min(this.chunkBytes, size - this.offset));
        const n = readSync(fd, buf, 0, buf.length, this.offset);
        if (n <= 0) break;
        this.offset += n;
        const data = this.pending.length ? Buffer.concat([this.pending, buf.subarray(0, n)]) : buf.subarray(0, n);
        const end = data.lastIndexOf(0x0a);
        if (end < 0) {
          this.pending = data;
          continue;
        }
        this.pending = Buffer.from(data.subarray(end + 1));
        for (const raw of data.subarray(0, end).toString('utf8').split('\n')) {
          if (!raw.trim()) continue;
          let line;
          try {
            line = JSON.parse(raw);
          } catch {
            continue;
          }
          onLine(line);
        }
      }
    } finally {
      closeSync(fd);
    }
  }

  read() {
    const lines = [];
    this.each((line) => lines.push(line));
    return lines;
  }
}

export function subagentsOf(path) {
  const dir = join(dirname(path), basename(path, '.jsonl'), 'subagents');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^agent-.+\.jsonl$/.test(f))
    .sort()
    .map((f) => {
      const id = f.slice('agent-'.length, -'.jsonl'.length);
      const metaFile = join(dir, `agent-${id}.meta.json`);
      let meta = null;
      try {
        meta = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, 'utf8')) : null;
      } catch {}
      return { id, path: join(dir, f), meta };
    });
}

const RECENT_SUBAGENT_MS = 10 * 60_000;

// What the menu shows under a session: subagents still running, and those that ended a moment ago.
export function recentSubagents(path, nowMs = Date.now()) {
  return subagentsOf(path).flatMap((a) => {
    const isRunning = a.meta?.finished !== true;
    let mtimeMs = 0;
    try {
      mtimeMs = statSync(a.path).mtimeMs;
    } catch {}
    if (!isRunning && nowMs - mtimeMs > RECENT_SUBAGENT_MS) return [];
    return [{ id: a.id, description: a.meta?.description ?? a.id, agentType: a.meta?.agentType ?? null, toolUseId: a.meta?.toolUseId ?? null, isRunning, lastAt: mtimeMs }];
  }).sort((a, b) => Number(b.isRunning) - Number(a.isRunning) || b.lastAt - a.lastAt).map(({ lastAt, ...a }) => a);
}
