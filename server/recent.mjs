import { isDefaultName } from './names.mjs';
import { existsSync, readdirSync, readFileSync, openSync, readSync, closeSync, fstatSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

export const activityDir = () => process.env.CLAUDAR_JOURNAL_ACTIVITY_DIR || join(homedir(), '.local', 'state', 'claudar', 'journal', 'activity');
const DAY_MS = 86_400_000;
const HEAD_BYTES = 64 * 1024;
const TAIL_BYTES = 64 * 1024;
const TODO = /\[todo:([0-9a-f]{6})\]/;
// A date or a time in a title says when, not what: cron sessions differ only by it.
const WHEN = /\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}:\d{2}\b/g;
const SUMMARY_LINES = 5;
const SUMMARY_WIDTH = 100;
const NOISE = /https?:\/\/\S+|(?:^|\s)~?\/[^\s/]+\/\S*|\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b|\b[0-9a-f]{16}\b/gi;
const DEFAULT_BRANCHES = new Set(['', 'main', 'master', 'HEAD']);

function readJsonLines(path) {
  try {
    return readFileSync(path, 'utf8').split('\n').flatMap((raw) => {
      try {
        return raw.trim() ? [JSON.parse(raw)] : [];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
}

const SESSION_FILE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/;
const entriesOf = (dir) => { try { return readdirSync(dir); } catch { return []; } };

// Sessions read from Claude Code's own transcripts, those written between `after` and `before`.
function transcriptSessions({ projectsDir, after, before }) {
  return entriesOf(projectsDir).flatMap((project) => entriesOf(join(projectsDir, project)).flatMap((name) => {
    const sessionId = SESSION_FILE.exec(name)?.[1];
    if (!sessionId) return [];
    const path = join(projectsDir, project, name);
    let mtimeMs;
    try { mtimeMs = statSync(path).mtimeMs; } catch { return []; }
    if (mtimeMs < after || mtimeMs >= before) return [];
    const { isHeadless, ...facts } = transcriptFacts(path);
    if (isHeadless || !facts.cwd || !facts.title) return [];
    const lastAt = new Date(mtimeMs).toISOString();
    return [{ sessionId, firstAt: lastAt, lastAt, prompts: null, repo: basename(facts.cwd), tickets: [], ticket: null, branch: null, ...facts }];
  }));
}

// The log day-journal reads: one line per prompt and per stop, written by a Claude Code hook.
function loggedSessions({ dir, days, now }) {
  if (!existsSync(dir)) return [];
  const oldest = new Date(now - days * DAY_MS).toISOString().slice(0, 10);
  const byId = new Map();
  for (const file of readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f) && f.slice(0, 10) >= oldest).sort()) {
    for (const e of readJsonLines(join(dir, file))) {
      if (!e.session || !e.at) continue;
      const row = byId.get(e.session) ?? { sessionId: e.session, firstAt: e.at, lastAt: e.at, prompts: 0, repo: null, branch: null, tickets: [] };
      if (e.at > row.lastAt) row.lastAt = e.at;
      if (e.event === 'UserPromptSubmit') row.prompts += 1;
      if (e.repo) row.repo = e.repo;
      if (e.branch) row.branch = e.branch;
      if (e.ticket && !row.tickets.includes(e.ticket)) row.tickets.push(e.ticket);
      byId.set(e.session, row);
    }
  }
  return [...byId.values()];
}

// The activity log needs the journal plugin: what it does not reach back to comes from the transcripts.
export function recentSessions({ activityDir: dir = activityDir(), projectsDir = null, days = 30, now = Date.now(), titleOf = () => ({}) } = {}) {
  const logged = loggedSessions({ dir, days, now }).map((r) => {
    const { isHeadless, branch, ...facts } = titleOf(r.sessionId);
    return { ...r, ticket: r.tickets.at(-1) ?? null, ...facts, branch: r.branch ?? branch ?? null };
  });
  const logStart = logged.reduce((first, r) => Math.min(first, Date.parse(r.firstAt)), Infinity);
  const known = new Set(logged.map((r) => r.sessionId));
  const unlogged = projectsDir ? transcriptSessions({ projectsDir, after: now - days * DAY_MS, before: logStart }).filter((r) => !known.has(r.sessionId)) : [];
  return [...logged, ...unlogged].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

function slice(fd, start, length) {
  const buf = Buffer.alloc(length);
  const n = readSync(fd, buf, 0, length, start);
  return buf.subarray(0, n).toString('utf8');
}

const parse = (raw) => {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

// What was asked, one line per prompt: no ids, paths or links, the first two and the last three when long.
export function summaryOf(prompts) {
  const seen = new Set();
  const lines = [];
  for (const prompt of prompts) {
    const first = String(prompt ?? '').split('\n').map((l) => l.replace(NOISE, ' ').replace(/\s+/g, ' ').trim()).find(Boolean) ?? '';
    const key = first.toLowerCase();
    if (first.length < 3 || seen.has(key)) continue;
    seen.add(key);
    lines.push(first.length > SUMMARY_WIDTH ? `${first.slice(0, SUMMARY_WIDTH).replace(/\s+\S*$/, '')}…` : first);
  }
  return lines.length > SUMMARY_LINES ? [...lines.slice(0, 2), ...lines.slice(-(SUMMARY_LINES - 2))] : lines;
}

const promptText = (l) => {
  if (l.type !== 'user' || l.isMeta) return null;
  const c = l.message?.content;
  const text = typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b?.type === 'text').map((b) => b.text).join('\n') : '';
  return text.trimStart().startsWith('<') ? null : text || null;
};

const cache = new Map();

export function transcriptFacts(path) {
  if (!path) return {};
  let mtime;
  try {
    mtime = statSync(path).mtimeMs;
  } catch {
    return {};
  }
  const hit = cache.get(path);
  if (hit?.mtime === mtime) return hit.facts;
  const fd = openSync(path, 'r');
  let facts;
  try {
    const size = fstatSync(fd).size;
    const head = slice(fd, 0, Math.min(HEAD_BYTES, size)).split('\n').map(parse).filter(Boolean);
    const tailStart = Math.max(0, size - TAIL_BYTES);
    const tail = slice(fd, tailStart, size - tailStart).split('\n').map(parse).filter(Boolean);
    const cwd = head.find((l) => l.cwd)?.cwd ?? tail.find((l) => l.cwd)?.cwd ?? null;
    const firstUser = head.find((l) => l.type === 'user' && !l.isMeta && typeof l.message?.content === 'string' && !l.message.content.trimStart().startsWith('<'));
    const firstPrompt = firstUser ? firstUser.message.content.trim().slice(0, 200) : null;
    const lines = [...head, ...tail];
    const lastOf = (type, field) => lines.filter((l) => l.type === type && l[field]).at(-1)?.[field] ?? null;
    // The start dialog's default once went through as the session's name: it names nothing.
    const custom = isDefaultName(lastOf('custom-title', 'customTitle')) ? null : lastOf('custom-title', 'customTitle');
    const title = custom ?? lastOf('ai-title', 'aiTitle') ?? lastOf('summary', 'summary') ?? firstPrompt;
    const marker = head.filter((l) => l.type === 'user').map((l) => (typeof l.message?.content === 'string' ? l.message.content : JSON.stringify(l.message?.content ?? ''))).join('\n').match(TODO);
    const branch = lines.filter((l) => l.gitBranch).at(-1)?.gitBranch;
    const isHeadless = lines.filter((l) => l.entrypoint).at(-1)?.entrypoint === 'sdk-cli';
    facts = { ...(branch && { branch }), ...(isHeadless && { isHeadless }), title, customTitle: custom, cwd, firstPrompt, summary: summaryOf(lines.map(promptText).filter(Boolean)), todo: marker ? marker[1] : null };
  } finally {
    closeSync(fd);
  }
  cache.set(path, { mtime, facts });
  return facts;
}

export function subjectOf(row) {
  if (row.todo) return { key: `todo:${row.todo}`, kind: 'todo', label: row.todo };
  if (row.ticket) return { key: `ticket:${row.ticket}`, kind: 'ticket', label: row.ticket };
  if (row.branch && !DEFAULT_BRANCHES.has(row.branch)) return { key: `branch:${row.repo ?? ''}:${row.branch}`, kind: 'branch', label: `${row.repo ?? '?'} · ${row.branch}` };
  const normalized = String(row.title ?? row.sessionId).replace(WHEN, '').replace(/\s+/g, ' ').trim().toLowerCase();
  return { key: `title:${normalized}`, kind: 'title', label: row.title ?? row.sessionId };
}

export function groupBySubject(rows) {
  const groups = new Map();
  for (const row of rows) {
    const subject = subjectOf(row);
    const group = groups.get(subject.key) ?? { ...subject, sessions: [] };
    group.sessions.push(row);
    groups.set(subject.key, group);
  }
  return [...groups.values()]
    .map((g) => {
      const sessions = g.sessions.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
      return { ...g, sessions, count: sessions.length, liveCount: sessions.filter((s) => s.isLive).length, lastAt: sessions[0].lastAt };
    })
    .sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}
