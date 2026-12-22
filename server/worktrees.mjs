import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, sep } from 'node:path';
import { promisify } from 'node:util';
import { projectsRoot } from './transcripts.mjs';
import { transcriptFacts, activityDir } from './recent.mjs';
import { profile, ticketSource } from './profile.mjs';

const run = promisify(execFile);

export function parseWorktreeList(text, repo) {
  return String(text ?? '').trim().split(/\n\s*\n/).filter(Boolean).map((block, i) => {
    const fields = {};
    for (const line of block.split('\n')) {
      const [key, ...rest] = line.split(' ');
      fields[key] = rest.length ? rest.join(' ') : true;
    }
    return {
      repo,
      path: typeof fields.worktree === 'string' ? fields.worktree : null,
      branch: typeof fields.branch === 'string' ? fields.branch.replace(/^refs\/heads\//, '') : null,
      isMain: i === 0,
      isDetached: Boolean(fields.detached),
      isPrunable: Boolean(fields.prunable),
    };
  }).filter((w) => w.path);
}

export const ticketOf = (...texts) => { const re = new RegExp(`\\b${ticketSource()}`); return texts.map((t) => String(t ?? '').match(re)?.[0]).find(Boolean) ?? null; };

export function parseSlotCeiling(text) {
  const m = String(text ?? '').match(/slots\s+(\d+)\s+of\s+(\d+)/);
  return m ? { used: Number(m[1]), ceiling: Number(m[2]) } : null;
}

export function parseSlotContainers(text) {
  const out = {};
  for (const line of String(text ?? '').split('\n')) {
    let c;
    try { c = JSON.parse(line); } catch { continue; }
    const ticket = String(c.Labels ?? '').split(',').map((kv) => kv.split('=')).find(([k]) => k === (profile().slots?.ticketLabel ?? 'ticket'))?.[1];
    if (!ticket) continue;
    out[ticket] ??= { running: 0, total: 0 };
    out[ticket].total += 1;
    if (c.State === 'running') out[ticket].running += 1;
  }
  return out;
}

// Which ticket a session worked on, from the activity log: the branch's ticket when the session
// sat on a ticket branch, else the hint seen most often (commits, prompts), else its cwd.
export function sessionTickets(events) {
  const tally = new Map();
  for (const e of events) {
    if (!e?.session) continue;
    const t = tally.get(e.session) ?? { branch: new Map(), hint: new Map() };
    const bump = (m, k) => k && m.set(k, (m.get(k) ?? 0) + 1);
    bump(t.branch, e.ticket);
    bump(t.hint, e.hint);
    tally.set(e.session, t);
  }
  const top = (m) => [...m.entries()].sort((x, y) => y[1] - x[1])[0]?.[0] ?? null;
  return new Map([...tally].map(([id, t]) => [id, top(t.branch) ?? top(t.hint)]));
}

export function costByTicket(sessionCosts, ticketOfSession) {
  const out = new Map();
  for (const period of ['today', 'week']) {
    for (const [id, cost] of Object.entries(sessionCosts?.[period] ?? {})) {
      const ticket = ticketOfSession(id);
      if (!ticket) continue;
      const row = out.get(ticket) ?? { today: 0, week: 0 };
      row[period] += cost;
      out.set(ticket, row);
    }
  }
  return out;
}

export function groupByTicket({ worktrees, slots, containers, costs }) {
  const rows = new Map();
  const rowOf = (key) => {
    if (!rows.has(key)) rows.set(key, { ticket: key, slot: null, worktrees: [], cost: { today: 0, week: 0 } });
    return rows.get(key);
  };
  for (const w of worktrees.filter((x) => !x.isMain)) {
    const row = rowOf(ticketOf(w.branch, w.path) ?? w.branch ?? w.path);
    row.worktrees.push({ repo: w.repo, path: w.path, branch: w.branch, isPrunable: Boolean(w.isPrunable) });
  }
  for (const s of slots) {
    rowOf(s.ticket).slot = { index: s.slot, ports: s.ports ?? {}, containers: containers[s.ticket] ?? { running: 0, total: 0 } };
  }
  for (const row of rows.values()) row.cost = { ...(costs.get(row.ticket) ?? { today: 0, week: 0 }) };
  return [...rows.values()].sort((a, b) => b.cost.week - a.cost.week || b.cost.today - a.cost.today || String(a.ticket).localeCompare(String(b.ticket)));
}

const isGitCheckout = (dir) => { try { return statSync(join(dir, '.git')).isDirectory(); } catch { return false; } };

function readSlotFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    try {
      const s = JSON.parse(readFileSync(join(dir, name, 'slot.json'), 'utf8'));
      return Number.isInteger(s.slot) ? [{ ticket: s.ticket ?? name, slot: s.slot, ports: s.ports ?? {} }] : [];
    } catch {
      return [];
    }
  });
}

// The last 8 days of the activity log cover the 7-day cost window.
function readActivity(dir, days = 8) {
  if (!existsSync(dir)) return [];
  const oldest = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  return readdirSync(dir).filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f) && f >= oldest).flatMap((f) => {
    try {
      return readFileSync(join(dir, f), 'utf8').split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
    } catch {
      return [];
    }
  });
}

function sessionCwds(root = projectsRoot()) {
  const paths = new Map();
  if (!existsSync(root)) return paths;
  for (const dir of readdirSync(root)) {
    let files;
    try { files = readdirSync(join(root, dir)); } catch { continue; }
    for (const f of files) if (f.endsWith('.jsonl')) paths.set(f.slice(0, -6), join(root, dir, f));
  }
  return paths;
}

// The service's PATH lacks ~/.local/bin, where the slots command is installed.
const slotsBin = () => [join(homedir(), '.local', 'bin', 'slots'), 'slots'].find((p) => p === 'slots' || existsSync(p));

export function createWorktrees({
  exec = run,
  roots = profile().worktreeRoots,
  slotsDir = profile().slots?.dir ?? null,
  usage = () => null,
  maxAgeMs = 60_000,
} = {}) {
  let cached = null;
  let pending = null;
  // A slots tool may find the workspace from an env var the profile names; the service runs from home.
  const reposEnv = profile().slots?.reposEnv;
  const env = reposEnv ? { ...process.env, [reposEnv]: process.env[reposEnv] || roots[0] } : process.env;
  const text = async (file, args, timeout = 20_000) => {
    try { return (await exec(file, args, { timeout, maxBuffer: 16 << 20, env })).stdout; } catch { return null; }
  };

  async function compute() {
    const repos = roots.filter(existsSync).flatMap((root) => readdirSync(root).map((name) => join(root, name))).filter(isGitCheckout);
    const lists = await Promise.all(repos.map(async (dir) => parseWorktreeList(await text('git', ['-C', dir, 'worktree', 'list', '--porcelain']), dir.split(sep).pop())));
    const worktrees = lists.flat();
    const [ps, status] = await Promise.all([
      profile().slots ? text('docker', ['ps', '-a', '--filter', `label=${profile().slots.slotLabel ?? 'slot'}`, '--format', '{{json .}}']) : null,
      profile().slots ? text(slotsBin(), ['status']) : null,
    ]);
    const fromActivity = sessionTickets(readActivity(activityDir()));
    const transcripts = sessionCwds();
    const costs = costByTicket(usage()?.sessions ?? null, (id) => fromActivity.get(id) ?? ticketOf(transcriptFacts(transcripts.get(id)).cwd));
    const slots = readSlotFiles(slotsDir);
    return {
      at: Date.now(),
      ceiling: parseSlotCeiling(status),
      hasDocker: ps != null,
      hasCosts: Boolean(usage()?.sessions),
      rows: groupByTicket({ worktrees, slots, containers: parseSlotContainers(ps), costs }),
    };
  }

  return {
    async state({ force = false } = {}) {
      if (!force && cached && Date.now() - cached.at < maxAgeMs) return cached;
      pending ??= compute().then((v) => (cached = v)).finally(() => { pending = null; });
      return pending;
    },
  };
}
