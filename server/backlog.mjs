import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { BadRequest } from './http.mjs';

export const BACKLOG_ID = /^[0-9a-f]{6}$/;
const MAX = { title: 200, note: 4000, repo: 100, sessionId: 64, ticketUrl: 2000 };
const STATUSES = new Set(['open', 'done']);

function textOf(value, key) {
  if (value == null) return null;
  if (typeof value !== 'string' || value.trim().length > MAX[key]) throw new BadRequest(`${key}: a text of ${MAX[key]} characters at most`);
  return value.trim() || null;
}

function titleOf(value) {
  const title = textOf(value, 'title');
  if (!title) throw new BadRequest('title required');
  return title;
}

function ticketOf(value) {
  const url = textOf(value, 'ticketUrl');
  if (!url) return null;
  if (!/^https?:\/\/\S+$/i.test(url) || !URL.canParse(url)) throw new BadRequest('ticket: an http or https URL');
  return { url };
}

const FIELDS = {
  title: (v) => ['title', titleOf(v)],
  note: (v) => ['note', textOf(v, 'note')],
  repo: (v) => ['repo', textOf(v, 'repo')],
  ticketUrl: (v) => ['ticket', ticketOf(v)],
  status: (v) => {
    if (!STATUSES.has(v)) throw new BadRequest('status: open or done');
    return ['status', v];
  },
};

const isTask = (t) => [t?.id, t?.title, t?.status, t?.createdAt].every((v) => typeof v === 'string');

const unreadable = () => Object.assign(new Error('backlog.json cannot be read, fix or move it first'), { status: 409, code: 'unreadable_backlog' });

// Read from disk on every call: a file the developer repairs by hand is taken up without a restart.
export function createBacklog({ dir, now = Date.now }) {
  const path = join(dir, 'backlog.json');
  const stamp = () => new Date(now()).toISOString();
  function read() {
    if (!existsSync(path)) return [];
    try {
      const { tasks } = JSON.parse(readFileSync(path, 'utf8'));
      return Array.isArray(tasks) && tasks.every(isTask) ? tasks : null;
    } catch {
      return null;
    }
  }
  function writable() {
    const tasks = read();
    if (!tasks) throw unreadable();
    return tasks;
  }
  function write(tasks) {
    writeFileSync(`${path}.tmp`, JSON.stringify({ tasks }, null, 2), { mode: 0o600 });
    renameSync(`${path}.tmp`, path);
  }
  const newId = (tasks) => {
    const id = randomBytes(3).toString('hex');
    return tasks.some((t) => t.id === id) ? newId(tasks) : id;
  };

  return {
    list() {
      const tasks = read();
      return tasks ? { isAvailable: true, tasks } : { isAvailable: false, why: 'unreadable', tasks: [] };
    },
    get: (id) => (read() ?? []).find((t) => t.id === id) ?? null,
    add(input) {
      const tasks = writable();
      const at = stamp();
      const task = {
        id: newId(tasks), title: titleOf(input.title), note: textOf(input.note, 'note'), repo: textOf(input.repo, 'repo'),
        status: 'open', ticket: ticketOf(input.ticketUrl), sessionId: textOf(input.sessionId, 'sessionId'), createdAt: at, updatedAt: at,
      };
      write([...tasks, task]);
      return task;
    },
    update(id, patch) {
      const tasks = writable();
      const task = tasks.find((t) => t.id === id);
      if (!task) return null;
      const changes = Object.entries(FIELDS).filter(([key]) => patch[key] !== undefined).map(([key, clean]) => clean(patch[key]));
      Object.assign(task, Object.fromEntries(changes), { updatedAt: stamp() });
      write(tasks);
      return task;
    },
    remove(id) {
      const tasks = writable();
      const kept = tasks.filter((t) => t.id !== id);
      if (kept.length === tasks.length) return false;
      write(kept);
      return true;
    },
  };
}
